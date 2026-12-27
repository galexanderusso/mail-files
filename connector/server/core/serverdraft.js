// Drafts placed on the server (1.4.0): by IMAP on iCloud and Google, through Microsoft Graph on Exchange, for an
// account whose credential is in the Keychain. The draft is written by Mail Files itself (lib/compose.js), so its text is
// ordinary text at quote level 0, not Mail's "quoted" form (finding 15). Nothing is sent: the draft lies in the
// account's own Drafts folder on the server, and Mail shows it there at its next look at the server.
// "Placed" only when the server has accepted it; what it holds is read back from the server; "Mail shows it" only
// when Mail's index lists it in Drafts by its Message-ID.
import fs from 'node:fs';
import { UserError } from '../lib/errors.js';
import { readContent, showPeople, showPerson, showSize, oneLine } from '../lib/content.js';
import { htmlToText } from '../lib/htmltext.js';
import { describe, partText, partBytes, header } from '../lib/mime.js';
import { composeDraft, newMessageId, typeOf, DRAFT_FONT, DRAFT_SIZE, QUOTE_HTML_MOST } from '../lib/compose.js';
import { imapSession, ImapRefused, IMAP_DRAFT_MOST } from '../lib/imap.js';
import * as graph from '../lib/graph.js';
import { getSecret } from '../lib/keychain.js';
import { registration } from '../lib/signin.js';
import { showLongDate } from '../lib/render.js';
import { plural } from './show.js';
import { runJob, partSteps, realSubject, markWords, heldByGraph as lookAgain, filesNotAsWanted, tooLargeToSend, LEFT_OUT } from './draftchange.js';
import { keptLogin, draftsOfMail } from './credentials.js';
import { lackedByMail, mailCopyLine } from './mailcopy.js';

export const IMAP_HOST = { icloud: 'imap.mail.me.com', google: 'imap.gmail.com' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Why a draft carries no name beside its sender's address. (1.5.0) Three cases, told apart: none set, not given, not asked.
export const noNameWhy = (acc) => (acc.fullName === '' ? 'Mail has no full name for this account'
  : acc.nameNotGiven ? 'whether Mail has a full name for this account is not known, because Mail did not give it when it was asked (the next self-check with Mail asks again)'
    : 'Mail has not been asked for the full name of this account yet (the self-check with Mail asks)');

// The way a draft of this account takes: 'imap', 'graph', or 'mail' (the 1.3.0 route) with the reason.
export async function draftRoute(ctx, acc) {
  const address = String(acc.user || '').trim().toLowerCase();
  if (acc.kind === 'icloud' || acc.kind === 'google') {
    const pass = address ? await getSecret(address) : null;
    return pass ? { way: 'imap', host: IMAP_HOST[acc.kind], user: address, login: keptLogin(ctx, address), pass, ofMail: draftsOfMail(acc) } : { way: 'mail', why: `no app password for ${acc.kindLabel} is kept for this account (mail_set_credential sets one)` };
  }
  if (acc.kind === 'exchange') {
    if (!registration()) return { way: 'mail', why: 'the Microsoft sign-in is not set up yet (the app is not registered, or its identifiers are not in the settings)' };
    const kept = address ? await getSecret(address) : null;
    return kept ? { way: 'graph', user: address } : { way: 'mail', why: 'this Exchange account is not signed in to Microsoft in Mail Files (mail_set_credential signs it in)' };
  }
  return { way: 'mail', why: `drafts go on the server for iCloud, Google and Exchange accounts only; this one is ${acc.kindLabel}` };
}

// (1.4.0-rc.2, point 8) The account's own addresses, left out of a reply as Mail's own reply to all leaves them out: the
// one it signs in with, those Mail gave for the account at the last self-check with Mail, and on iCloud the same name at
// icloud.com, me.com and mac.com, which are always the same account.
const ICLOUD_DOMAINS = ['icloud.com', 'me.com', 'mac.com'];
export function ownAddresses(ctx, acc, address) {
  const own = new Set([fold(address).trim()]);
  try {
    const said = ctx.store.saidNow || (ctx.store.mailSays ? ctx.store.mailSays() : null);
    for (const x of (said && said.addresses && said.addresses[String(acc.id).toUpperCase()]) || []) if (x) own.add(fold(x).trim());
  } catch { /* Mail's answer is not at hand: the address it signs in with only */ }
  if (acc.kind === 'icloud') for (const x of [...own]) { const [name, domain] = x.split('@'); if (ICLOUD_DOMAINS.includes(domain)) for (const d of ICLOUD_DOMAINS) own.add(`${name}@${d}`); }
  return own;
}
const htmlOf = (content, raw) => describe(content.root).html.map((p) => partText(raw, p)).join('\n');
const fold = (s) => String(s || '').toLowerCase();

// Everything the server needs, from what workOutDraft found. Throws a UserError before anything is placed when a rule
// is not met.
function message(ctx, w, route) {
  const { a, kind, body, to, cc, bcc, files, orig, content, loaded, account } = w;
  const address = route.user;
  // The name is the one set in Mail for the account, as Mail gave it at the last self-check with Mail; never one found in sent mail.
  const from = { name: account.fullName || '', address };
  const own = files.map((f) => ({ name: f.name, type: typeOf(f.name), bytes: fs.readFileSync(f.path), mine: true, path: f.path, size: f.size, mtimeMs: f.mtimeMs }));
  const fileList = [...own]; const notOnMac = []; const attached = own.map((f) => `${f.name} (${showSize(f.bytes.length)})`);
  let subject = String(a.subject || '').trim();
  let quote = null; let forward = null; let rTo = [...to]; let rCc = [...cc]; const ownLeft = new Set(); let added = 0;
  const references = [];
  if (orig) {
    const id = content.messageId;
    const refs = String(header(content.root, 'references') || '').match(/<[^<>\s]+>/g) || [];
    if (kind !== 'forward' && id) references.push(...refs.slice(-20), id);
    if (kind === 'forward') {
      if (!subject) subject = /^(fwd?|enc|wg)\s*:/i.test(content.subject || orig.subject) ? (content.subject || orig.subject) : `Fwd: ${content.subject || orig.subject}`;
      const head = ['Begin forwarded message:', '', `From: ${showPeople(content.from) || orig.fromAddress}`, `Subject: ${content.subject || orig.subject}`, `Date: ${showLongDate(orig.sent || orig.received)}`];
      if (content.to.length) head.push(`To: ${showPeople(content.to)}`);
      if (content.cc.length) head.push(`Cc: ${showPeople(content.cc)}`);
      forward = { head, text: content.text, html: htmlOf(content, loaded.raw) };
      if (a.original_attachments !== false) {
        for (const att of content.attachments.filter((x) => !x.inline)) {
          if (!att.onThisMac) { notOnMac.push(att.name); continue; }
          const bytes = partBytes(loaded.raw, att.node);
          fileList.push({ name: att.name, type: att.type || typeOf(att.name), bytes }); attached.push(`${att.name} (${showSize(bytes.length)}, from the original)`);
        }
      }
    } else {
      if (!subject) { const s = content.subject || orig.subject || ''; subject = /^re\s*:/i.test(s) ? s : `Re: ${s}`; }
      const who = content.from[0] ? (content.from[0].name || content.from[0].address) : (orig.fromName || orig.fromAddress);
      quote = { line: `On ${showLongDate(orig.sent || orig.received)}, ${who} wrote:`, text: content.text, html: htmlOf(content, loaded.raw) };
      // The recipients of a reply, as Mail's reply gives them: the sender (or the address the sender asked replies to
      // go to); for a reply to all also everybody in To and Cc, without the account's own addresses; then those added.
      const back = content.replyTo.length ? content.replyTo : content.from;
      const mine = ownAddresses(ctx, account, address);
      const seen = new Set([...to.map((p) => fold(p.address)), ...cc.map((p) => fold(p.address)), ...bcc.map((p) => fold(p.address))]);
      const take = (list) => list.filter((p) => {
        const x = fold(p.address).trim();
        if (!x || seen.has(x)) return false;
        if (mine.has(x)) { ownLeft.add(x); return false; }
        seen.add(x); return true;
      });
      rTo = [...take(back), ...to];
      added = to.length + cc.length + bcc.length;
      if (kind === 'reply_all') { rTo = [...rTo, ...take(content.to)]; rCc = [...take(content.cc), ...cc]; }
    }
  }
  return { from, subject, text: body, quote, forward, files: fileList, attached, notOnMac, to: rTo, cc: rCc, bcc, added, ownLeft: [...ownLeft], inReplyTo: references.length ? references[references.length - 1] : null, references };
}

// What the server holds, read back: the recipients, the files and the text that were asked for.
// (1.4.0-rc.4, finding g) And the sender: the account's own address, or one of `own` (a set, in small letters).
function lookAt(m, held, own) {
  const want = [...m.to, ...m.cc, ...m.bcc].map((p) => fold(p.address));
  const people = want.filter((x) => !held.people.includes(x));
  const files = m.files.map((f) => f.name).filter((n) => !held.files.includes(n.normalize('NFC').toLowerCase()));
  const probe = String(m.text || '').split('\n').find((l) => l.trim()) || '';
  const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  return { people, files, text: !probe.trim() || flat(held.text).includes(flat(probe).slice(0, 80)), quoteLevel0: !/^\s*>/.test(String(held.text || '').split('\n').find((l) => l.trim()) || ''), want: want.length, filesWanted: m.files.length,
    from: held.from && held.from.address ? showPerson(held.from) : '', fromOk: Boolean(held.from && own.has(fold(held.from.address).trim())) };
}

// (1.4.0-rc.5) A message placed through Graph could be kept as an ordinary message and not as a draft: what Graph says of it.
const notDraft = (is) => (is === true ? '' : is === false ? 'holds it as an ordinary message, not as a draft' : 'does not say that it is a draft');

export async function placeOnServer(ctx, w, route, deadline) {
  const m = message(ctx, w, route);
  if (route.way === 'imap') {
    const composed = composeDraft({ ...m, messageId: newMessageId(route.user) });
    if (composed.bytes.length > IMAP_DRAFT_MOST) throw new UserError(`This draft would come to ${showSize(composed.bytes.length)} as written for the server (attached files grow by about a third in a message), more than the ${IMAP_DRAFT_MOST / 1024 / 1024} MB Mail Files places by IMAP: iCloud and Google are likely to refuse it. Nothing was placed and nothing was sent. Leave out a file, or attach the larger ones by hand in Mail. Drafts made through Mail take files up to 25 MB in all: they go that way again for this account once its app password is removed (mail_forget_credential).`);
    let res; let stage = 'before'; let where = 'Drafts';
    try {
      res = await imapSession(route.host, { user: route.login, pass: route.pass, deadline, what: 'draft' }, async (s) => {
        const folder = await s.drafts(route.ofMail); where = folder; const said = s.draftsSaid;
        const put = await s.append(folder, composed.bytes, (st) => { stage = st; });
        await s.examine(folder);
        let uid = put.uid;
        if (!uid) { const hits = await s.searchMessageId(composed.messageId); uid = hits.length === 1 ? hits[0] : null; }
        const back = uid ? await s.readBack(uid) : null;
        return { folder, said, uid, back };
      });
    } catch (e) {
      const why = e instanceof ImapRefused ? e.message : `the connection failed (${String(e.message).slice(0, 200)})`;
      // (1.4.0-rc.2, point 1) Once the server has taken the draft, it is there, whatever fails after.
      if (stage === 'taken') throw left(ctx, w, m, `by IMAP, in "${where}"`, 'read it back', why);
      if (stage === 'sent') throw unknown(ctx, w, m, `by IMAP, to "${where}"`, why);
      throw new UserError(`The draft was NOT placed on the server of "${w.account.name}": ${why} Nothing was sent. Mail was not asked.`);
    }
    const held = res.back ? heldInBytes(res.back) : null;
    return { m, how: 'by IMAP', where: res.folder, whereSaid: res.said, messageId: composed.messageId, picturesLeft: composed.picturesLeft, quoteFromText: composed.quoteFromText, look: held ? lookAt(m, held, ownAddresses(ctx, w.account, route.user)) : null };
  }
  // Graph (1.4.0-rc.4): the same message, placed in the form it is written in.
  const composed = composeDraft({ ...m, messageId: newMessageId(route.user) });
  const asSent = graph.asSentToGraph(composed.bytes);
  if (asSent > graph.GRAPH_REQUEST_MOST) return placeLarger(ctx, w, route, m, deadline);
  const opts = { deadline };
  try {
    const who = await graph.me(route.user, opts);
    if (![who.mail, who.upn].map(fold).includes(route.user)) throw new UserError(`The Microsoft sign-in kept for "${w.account.name}" is for another account than ${route.user}, so nothing was placed. Sign in again with mail_set_credential.`);
    const back = await graph.placeDraft(route.user, composed.bytes, opts).catch((e) => {
      // (1.4.0-rc.2, point 1) Graph made the draft and a later step failed: it lies in Drafts.
      if (e.draftMade) throw left(ctx, w, m, 'through Microsoft Graph', e.step, String(e.message).slice(0, 200));
      if (e.draftUnknown) throw unknown(ctx, w, m, 'through Microsoft Graph', String(e.message).slice(0, 200));
      throw e;
    });
    const own = new Set([...ownAddresses(ctx, w.account, route.user), fold(who.mail), fold(who.upn)].filter(Boolean));
    return placedByGraph(m, back, composed, own);
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError(`The draft was NOT placed on the Exchange server of "${w.account.name}": ${String(e.message).slice(0, 240)} Nothing was sent.${e instanceof graph.GraphBusy ? ' Try again in a minute.' : ''}`);
  }
}
// (1.5.0) A draft larger than Graph takes in one request. First the letter without its files and WITHOUT ITS RECIPIENTS, so that a
// half-finished one cannot go out; then one file after another; the recipients last, in one request; then read back, each file
// with its name and size. What does not fit in the time of one request is done in the next (core/draftchange.js, runJob).
async function placeLarger(ctx, w, route, m, deadline) {
  const bytes = m.files.reduce((n, f) => n + f.bytes.length, 0);
  const composed = composeDraft({ ...m, files: [], to: [], cc: [], bcc: [], messageId: newMessageId(route.user) });
  const asSent = graph.asSentToGraph(composed.bytes);
  if (asSent > graph.GRAPH_REQUEST_MOST) throw new UserError(`The letter alone, without any file, would come to ${showSize(asSent)} as handed to Microsoft Graph, which takes about ${graph.GRAPH_REQUEST_MOST / 1e6} MB at once. Nothing was placed and nothing was sent. The text or the ${w.kind === 'forward' ? 'forwarded message' : 'quoted message'} is too long for this way: write a new draft without it (kind "new"), or make it by hand in Mail.`);
  if (bytes > graph.FILE_MOST) throw new UserError(`The files of this draft come to ${showSize(bytes)}. Microsoft takes up to ${graph.FILE_MOST / 1e6} MB, and an Exchange account may by default send no more than 35 MB. Nothing was placed and nothing was sent. Leave out a file.`);
  const opts = { deadline }; let who; let back;
  try {
    who = await graph.me(route.user, opts);
    if (![who.mail, who.upn].map(fold).includes(route.user)) throw new UserError(`The Microsoft sign-in kept for "${w.account.name}" is for another account than ${route.user}, so nothing was placed. Sign in again with mail_set_credential.`);
    back = await graph.placeDraft(route.user, composed.bytes, opts);
  } catch (e) {
    if (e instanceof UserError) throw e;
    const bare = { ...m, subject: m.subject };
    if (e.draftMade) throw left(ctx, w, bare, 'through Microsoft Graph, WITHOUT its files and its recipients so far', `${e.step}, so it did not go on with them`, String(e.message).slice(0, 200));
    if (e.draftUnknown) throw unknown(ctx, w, bare, 'through Microsoft Graph, without its files and its recipients so far', String(e.message).slice(0, 200));
    throw new UserError(`The draft was NOT placed on the Exchange server of "${w.account.name}": ${String(e.message).slice(0, 240)} Nothing was sent.${e instanceof graph.GraphBusy ? ' Try again in a minute.' : ''}`);
  }
  const messageId = back.internetMessageId || composed.messageId; const look = mailLook(ctx, w.account);
  const job = { address: route.user, id: back.id, done: [], leftOut: [], look: (marked, names) => look(messageId, marked, names),
    steps: partSteps(m.files.map((f) => ({ do: 'add', file: f.path ? { name: f.name, size: f.bytes.length, path: f.path, mtimeMs: f.mtimeMs } : { name: f.name, size: f.bytes.length, bytes: f.bytes } })), { to: m.to, cc: m.cc, bcc: m.bcc }, m.subject) };
  realSubject(job, back.subject);
  // (The files themselves are not kept in memory while the work waits for the next request: they are read again, and refused if they have changed.)
  const x = { job, m: { ...m, files: m.files.map((f) => ({ name: f.name, size: f.bytes.length })) }, composed: { messageId, picturesLeft: composed.picturesLeft, quoteFromText: composed.quoteFromText }, bytes,
    own: new Set([...ownAddresses(ctx, w.account, route.user), fold(who.mail), fold(who.upn)].filter(Boolean)) };
  return goOnLarger(x, deadline);
}
// Returns what placeOnServer returns, or { unfinished: x, r } when something is left to do.
export async function goOnLarger(x, deadline) {
  const r = await runJob(x.job, deadline - 4000);
  if (r.failed || r.left || r.tooSlow) return { unfinished: x, r, m: x.m, messageId: x.composed.messageId };
  const h = await lookAgain(x.job, { subject: x.m.subject, to: x.m.to, cc: x.m.cc, bcc: x.m.bcc, files: x.m.files }, deadline);
  const gone = x.job.leftOut.map((f) => f.name);
  const m = { ...x.m, files: x.m.files.filter((f) => !gone.includes(f.name)), attached: x.m.attached.filter((l) => !gone.some((n) => l.startsWith(`${n} (`))) };
  const p = h.raw ? placedByGraph(m, h.raw, x.composed, x.own) : { m, how: 'through Microsoft Graph', where: 'Drafts', ...x.composed, look: null };
  if (p.look) p.look.sizes = filesNotAsWanted(m.files, h.held.files, true).filter((l) => !/ is missing$/.test(l));
  // (1.5.2-rc.4) Without a recipient the subject was marked while the files went up: what came of it, the subject read back held against the real one.
  const sw = markWords(x.job, h.held);
  const note = [`Handed over in parts, because it is larger than Graph takes at once: first the letter, then ${m.files.length === 1 ? 'the file' : 'the files one after another'}, and the recipients last.`, sw.note, tooLargeToSend(x.bytes),
    h.marksLost && h.marksLost.length ? 'The server no longer holds all of the marks Mail puts on its drafts. Without them Mail was seen to leave a draft in Drafts after it had been sent: look there after sending.' : h.marksUnknown ? 'The server did not say whether the marks Mail puts on its drafts are still there: after sending, look whether the draft is still listed in Drafts.' : ''].filter(Boolean);
  // (1.5.0-rc.2, point 4 of the check of rc.1) A file left out is said first in the reply, as the other warnings are: the recipients
  // are set all the same, so that the draft could otherwise be sent without it.
  return { ...p, parts: note, notAttached: LEFT_OUT(x.job), subjectFirst: sw.first, markLog: sw.log, markMissed: sw.missed, beside: sw.beside };
}
// What a draft read back holds, in the shape lookAt takes: from the bytes the server gave (IMAP), or from Graph's answer.
const nameOf = (x) => String(x.name || '').normalize('NFC').toLowerCase();
function heldInBytes(raw) { const c = readContent(raw, { maxMs: 3000 }); return { from: c.from[0] || null, people: [...c.to, ...c.cc, ...c.bcc].map((p) => fold(p.address)), files: c.attachments.map(nameOf), text: c.text }; }
// (Graph gives the address as the name when there is none)
const personOf = (x) => { if (!x || !x.emailAddress) return null; const address = String(x.emailAddress.address || ''); const name = String(x.emailAddress.name || ''); return { address, name: fold(name) === fold(address) ? '' : name }; };
function heldByGraph(back) {
  return { from: personOf(back.from) || personOf(back.sender), people: ['toRecipients', 'ccRecipients', 'bccRecipients'].flatMap((k) => (back[k] || []).map((p) => fold(personOf(p) && personOf(p).address))),
    files: (back.attachments || []).map(nameOf), text: htmlToText(String(back.body && back.body.content || ''), { maxMs: 3000 }) };
}
function placedByGraph(m, back, composed, own) {
  return { m: { ...m, subject: oneLine(back.subject) || m.subject }, how: 'through Microsoft Graph', where: 'Drafts', messageId: back.internetMessageId || composed.messageId, picturesLeft: composed.picturesLeft, quoteFromText: composed.quoteFromText, look: { ...lookAt(m, heldByGraph(back), own), notDraft: notDraft(back.isDraft) } };
}

// (1.4.0-rc.2, point 1) The server has taken the draft, and a later step failed: it is in Drafts, and
// the reply says so, never "not placed", so that the draft is not made twice. A line in the log, as for any draft.
const plainEnd = (s) => String(s).replace(/\.(\)?)$/, '$1');
function left(ctx, w, m, how, step, why) {
  ctx.log('DRAFT', `${w.orig ? `#${w.orig.id} ` : ''}${m.subject}`, `${w.kind.replace('_', ' ')} draft placed in Drafts on the server of ${w.account.name} ${how}, but Mail Files could not ${step}: ${plainEnd(why)}; not sent`);
  return new UserError(`A draft WAS placed in Drafts on the server of "${w.account.name}" (${how}), but Mail Files could not ${step}: ${plainEnd(why)}. It has NOT been sent. Look at it in Mail (it appears in Drafts when Mail next looks at the server; Mailbox > Synchronize asks Mail to); if it is not as wanted, delete it there by hand before asking again, so that there are not two.`);
}
// The draft was handed over and no answer came: whether the server has it is not known.
function unknown(ctx, w, m, how, why) {
  ctx.log('DRAFT', `${w.orig ? `#${w.orig.id} ` : ''}${m.subject}`, `${w.kind.replace('_', ' ')} draft handed to the server of ${w.account.name} ${how}; whether it was placed is not known (${plainEnd(why)}); not sent`);
  return new UserError(`Whether a draft was placed in Drafts on the server of "${w.account.name}" is NOT known: Mail Files handed it over ${how}, but then ${plainEnd(why).replace(/^The /, 'the ')}, before the server said whether it took it. It has NOT been sent. Look in Drafts in Mail (after Mailbox > Synchronize) before asking again, so that there are not two.`);
}

// Mail's index, for a few seconds (`ms` below zero: one look only): is the draft there, by its Message-ID, received in the last `back` milliseconds?
export async function seenByMail(ctx, account, messageId, ms = 8000, back = 300_000) {
  const since = new Date(Date.now() - back); const until = Date.now() + ms;
  const id = fold(messageId).replace(/^<|>$/g, '');
  for (;;) {
    try { const r = ctx.store.find({ account: account.name, mailbox: 'drafts', after: since, limit: 20 }); const hit = r.rows.find((x) => fold(x.messageId).replace(/^<|>$/g, '') === id); if (hit) return hit; } catch { /* the index is being read again */ }
    if (Date.now() > until) return null;
    await sleep(700);
  }
}

// (1.5.2-rc.4) What Mail shows of a draft whose subject is marked while its files go up: 'closed' (Mail is not open), 'files' (its copy on this Mac holds
// them all), 'marked' (it shows the marked subject), or '' (neither yet, or it does not list the draft). Mail itself is asked nothing: whether it is open is asked
// of the system, the rest is read from Mail's index and Mail's copy. (A draft may be up to a quarter of an hour old when the work goes on after a token.)
export const mailLook = (ctx, account) => async (messageId, marked, names) => {
  if (!(await ctx.mail.isRunning())) return 'closed';
  const row = await seenByMail(ctx, account, messageId, -1, 15 * 60_000);
  if (!row) return '';
  if (names.length && !lackedByMail(ctx, row, names).length) return 'files';
  return oneLine(row.subject) === oneLine(marked) ? 'marked' : '';
};

// Where the sender's name of a draft is set, for the reply and the status.
export const NAME_SET_AT = 'It is set in Mail, under Settings, Accounts, the account, Account Information, Email Address; Mail Files takes it up at the next self-check with Mail.';

// (1.4.0-rc.4, finding i) For a reply, told apart: those taken from the original, and those added to them.
function recipientsThere(w, p, L) {
  if (!w.kind.startsWith('reply')) return L.want ? `all ${L.want} there` : 'none were asked for';
  const added = p.m.added || 0; const from = L.want - added;
  return `${from ? `from the original, ${from} there` : "none from the original (it names nobody but this account's own addresses)"}${added ? `; added, ${added} there` : ''}`;
}

// `copy` (1.5.2-rc.2, point 1): what Mail's copy on this Mac holds of the files of a draft on Exchange, { names, lacks }, or null.
export function serverLines(w, p, seen, copy = null) {
  const what = { new: 'New draft', reply: 'Reply draft', reply_all: 'Reply-to-all draft', forward: 'Forward draft' }[w.kind];
  const L = p.look;
  const badSizes = (L && L.sizes) || [];
  const amiss = L && (L.people.length || L.files.length || badSizes.length || !L.text || !L.fromOk || L.notDraft);
  const list = (people) => people.map((x) => x.address).join(', ');
  const out = [...(amiss ? ['LOOK AT THIS DRAFT BEFORE IT IS USED: what the server holds is not all of what Mail Files placed (see the list below).', ...(L.notDraft ? [`The server ${L.notDraft}: it may not open in Mail as a letter that can be changed and sent.`] : []), ...(L.fromOk ? [] : [`Its sender is not this account's address: ${L.from || 'the server holds none'}.`]), ''] : []),
    `${what} placed in Drafts on the server of the account "${w.account.name}" (${p.how}). It has NOT been sent: the connector cannot send. The user reads it in Mail and sends it himself.`, '', `Subject: ${p.m.subject}`, `From: ${L ? L.from || 'NONE' : showPerson(p.m.from)}`];
  if (!p.m.from.name) out.push(`The sender has no name beside the address: ${noNameWhy(w.account)}. ${NAME_SET_AT}`);
  if (p.whereSaid) out.push(`Placed in ${p.whereSaid}.`);
  if (p.parts) out.push(...p.parts);
  if (p.m.to.length) out.push(`To: ${list(p.m.to)}`);
  if (p.m.cc.length) out.push(`Cc: ${list(p.m.cc)}`);
  if (p.m.bcc.length) out.push(`Bcc (blind copy): ${list(p.m.bcc)}`);
  if (w.orig) out.push(`${w.kind === 'forward' ? 'Forwarding' : 'In reply to'}: #${w.orig.id} ${w.orig.subject || '(no subject)'}`);
  if (p.m.ownLeft && p.m.ownLeft.length) out.push(`Left out of the recipients, as addresses of this account (as Mail's own reply to all does): ${p.m.ownLeft.join(', ')}.`);
  if (w.fetchedOrig) out.push(`The original: ${w.fetchedOrig}`);
  if (p.m.attached.length) out.push(`Attached: ${p.m.attached.join('; ')}`);
  if (w.fromTresorit.length) out.push(`From Tresorit (${plural(w.fromTresorit.length, 'file')}). Before the draft is sent, see that each is the file that is meant:`, ...w.fromTresorit.map((f) => `  ${f.tresorit}  (${showSize(f.size)})`));
  if (p.m.notOnMac.length) out.push(`NOT attached, because not on this Mac: ${p.m.notOnMac.join(', ')}. Opening the original in Mail downloads ${p.m.notOnMac.length === 1 ? 'it' : 'them'}.`);
  if (p.picturesLeft) out.push(`The original holds ${plural(p.picturesLeft, 'picture')} inside the message; ${p.picturesLeft === 1 ? 'it is' : 'they are'} not carried into the quote and ${p.picturesLeft === 1 ? 'is' : 'are'} shown there as [picture].`);
  if (p.quoteFromText) out.push(`The original's formatted part is larger than ${QUOTE_HTML_MOST / 1024 / 1024} MB, so the ${w.kind === 'forward' ? 'forwarded message' : 'quote'} is made from its plain text, without its formatting.`);
  out.push(`Typeface: ${DRAFT_FONT} ${DRAFT_SIZE}. Signature: none added.`);
  // (1.4.0) In the trials Mail removed every such draft on all three accounts; the second half of the line costs nothing.
  out.push('Mail removes it from Drafts when it is sent; if it is still listed there afterwards, delete it by hand.');
  out.push(seen ? `Mail shows it: in Drafts as message #${seen.id}.` : 'Mail does not show it yet: it appears in Drafts in Mail when Mail next looks at the server (Mail can be asked to with Mailbox > Synchronize).');
  if (copy && copy.names.length) out.push(mailCopyLine(seen ? seen.id : null, copy.names, copy.lacks, { soon: !p.markMissed, beside: p.beside }));
  out.push('', 'What the server holds, read back by Mail Files:');
  if (!L) out.push('  The server did not give the draft back to be read, so Mail Files cannot say what it holds. Look at it in Mail before it is used.');
  else {
    if (L.notDraft !== undefined) out.push(`  Kind: ${L.notDraft ? `NOT AS IT SHOULD BE: the server ${L.notDraft}` : 'a draft'}.`);
    out.push(`  Sender: ${L.fromOk ? `${L.from}, this account's` : `NOT THIS ACCOUNT'S: ${L.from || 'none'}. Set "From" in Mail before it is sent`}.`);
    out.push(`  Recipients: ${L.people.length ? `NOT ALL THERE. Missing: ${L.people.join(', ')}` : recipientsThere(w, p, L)}.`);
    out.push(`  Attached files: ${!L.filesWanted ? 'none were asked for' : L.files.length ? `NOT ALL THERE. Missing: ${L.files.join(', ')}` : badSizes.length ? `NOT AS THEY SHOULD BE: ${badSizes.join('; ')}` : `all there (${L.filesWanted}${L.sizes ? ', each with its size' : ''})`}.`);
    out.push(`  Text: ${L.text ? 'there' : 'NOT THERE'}.`);
    out.push('  Form: ordinary text, written by Mail Files: not Mail\'s "quoted" form, with no empty first line.');
  }
  return out;
}
