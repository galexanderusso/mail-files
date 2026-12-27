// Changing a draft that is there already, on the account's server, always as a new version (1.5.1): by IMAP on iCloud and
// Google, the old one then moved to the Trash; through Microsoft Graph on Exchange, the old one then moved to Deleted Items. And
// the larger files of a draft on Exchange, which go up one after another. Nothing is sent and nothing is erased. The user's click in
// the window on the Mac comes before anything is placed. The tool is tools/changedraft.js; what is asked and shown is there.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { UserError } from '../lib/errors.js';
import { readContent, showSize, oneLine } from '../lib/content.js';
import { htmlToText } from '../lib/htmltext.js';
import { header, partBytes } from '../lib/mime.js';
import { changedDraft, replaceOwnText, bareOfThread, newMessageId, typeOf, DRAFT_MARKS } from '../lib/compose.js';
import { imapSession, ImapRefused, IMAP_DRAFT_MOST } from '../lib/imap.js';
import * as graph from '../lib/graph.js';

const fold = (s) => String(s || '').toLowerCase();
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
export const nameKey = (n) => fold(String(n || '').normalize('NFC'));
const MARKS = DRAFT_MARKS.map((x) => fold(x.name));

// ---- A draft as the server has it: the same shape for both ways -------------------------------------------------------
// { way, subject, from, to, cc, bcc, files: [{ name, size, ref }], text, print (by which a later change is seen), ... }
function fromBytes(raw) {
  const c = readContent(raw, { maxMs: 3000 });
  return { subject: c.subject, from: c.from[0] || null, to: c.to, cc: c.cc, bcc: c.bcc, files: c.attachments.map((x) => ({ name: x.name, size: x.size, ref: x.part })), text: c.text,
    inReplyTo: oneLine(header(c.root, 'in-reply-to')), references: oneLine(header(c.root, 'references')), messageId: c.messageId };
}
const person = (x) => { if (!x || !x.emailAddress) return null; const address = String(x.emailAddress.address || ''); const name = String(x.emailAddress.name || ''); return { address, name: fold(name) === fold(address) ? '' : name }; };
function fromGraph(d) {
  const list = (k) => (d[k] || []).map(person).filter(Boolean);
  const html = String(d.body && d.body.content || ''); const heads = Array.isArray(d.internetMessageHeaders) ? d.internetMessageHeaders : null;
  const h = (n) => { const x = (heads || []).find((y) => fold(y.name) === n); return x ? oneLine(x.value) : ''; };
  return { subject: oneLine(d.subject), from: person(d.from) || person(d.sender), to: list('toRecipients'), cc: list('ccRecipients'), bcc: list('bccRecipients'),
    files: (d.attachments || []).map((x) => ({ name: String(x.name || ''), size: Number(x.size) || 0, ref: x.id, inline: Boolean(x.isInline) })), html, text: htmlToText(html, { maxMs: 3000 }),
    inReplyTo: h('in-reply-to'), references: h('references'), messageId: String(d.internetMessageId || ''), conversation: String(d.conversationId || ''), isDraft: d.isDraft,
    marks: heads ? MARKS.filter((m) => h(m)) : null, changeKey: String(d.changeKey || ''), id: d.id };
}
export const graphSaysSo = (e) => String(e && e.message || e).slice(0, 240);
// (1.5.0-rc.2, finding 2 of the trials) Mail saves a draft anew, also when nothing in it was changed: it then has a new number and a new
// Message-ID. (1.5.0, remark b of the trials of rc.2) That was seen when the window was opened as well as when it was closed: "may have".
export const SAVED_ANEW = 'A draft that was open in Mail may have been saved anew, with a new number: search for it again in the mailbox "drafts" and ask with that number';
const NOT_ONE = (n, where) => (n ? `${where} holds ${n} drafts with the same Message-ID, so Mail Files cannot tell which one is meant` : `${where} does not hold this draft (any more): it was sent, removed or saved anew since Mail last looked, or Mail has not put it on the server yet. ${SAVED_ANEW}`);

export async function lookByImap(route, trashOfMail, messageId, deadline) {
  return imapSession(route.host, { user: route.login, pass: route.pass, deadline, what: 'draft' }, async (s) => {
    const folder = await s.drafts(route.ofMail);
    const trash = await s.trash(trashOfMail);
    const canMove = await s.offers('MOVE');
    const { uidValidity } = await s.examine(folder);
    const hits = await s.searchMessageId(messageId);
    if (hits.length !== 1) throw new UserError(`${NOT_ONE(hits.length, `"${folder}" on the server`)}. Nothing was changed.`);
    const raw = await s.readBack(hits[0]);
    if (!raw) throw new UserError('The server did not give the draft to be read. Nothing was changed.');
    return { way: 'imap', ...fromBytes(raw), raw, folder, trash: trash.name, trashSaid: trash.said, canMove, uid: hits[0], uidValidity, print: `${uidValidity}:${hits[0]}:${crypto.createHash('sha256').update(raw).digest('hex')}` };
  });
}
export async function lookByGraph(address, messageId, opts) {
  const ids = await graph.findDrafts(address, messageId, opts);
  if (ids.length !== 1) throw new UserError(`${NOT_ONE(ids.length, 'The Drafts folder on the Exchange server')}. Nothing was changed.`);
  const now = fromGraph(await graph.readDraft(address, ids[0], opts));
  if (now.isDraft !== true) throw new UserError(`The server ${now.isDraft === false ? 'holds it as an ordinary message, not as a draft' : 'does not say that it is a draft'}, so Mail Files does not change it. Nothing was changed.`);
  return { way: 'graph', address, ...now, print: now.changeKey };
}

// (1.5.2, small finding a of the trials of 1.5.1-rc.1) Graph gives the size of an attachment with more than the file in it. For the
// files to be taken out, their own sizes are read from the draft as the server gives it whole, read only: { [Graph's id]: bytes }, or
// null when the server could not give it. Each file is found once, by its name, among the parts, as for the change itself.
export async function ownSizes(now, names, opts) {
  let mime; try { mime = await graph.draftMime(now.address, now.id, opts); } catch { return null; }
  const c = readContent(mime, { maxMs: 5000 }); const out = {};
  for (const f of now.files.filter((y) => !y.inline && names.some((n) => nameKey(n) === nameKey(y.name)))) {
    const hits = c.attachments.filter((p) => nameKey(p.name) === nameKey(f.name) && p.onThisMac !== false);
    if (hits.length === 1) out[f.ref] = Buffer.from(partBytes(mime, hits[0].node)).length;
  }
  return out;
}

// ---- What would change ------------------------------------------------------------------------------------------------
const showList = (l) => (l.length ? l.map((p) => (p.name ? `${p.name} <${p.address}>` : p.address)).join(', ') : 'nobody');
const sameList = (a, b) => JSON.stringify(a.map((p) => [fold(p.address), p.name || '']).sort()) === JSON.stringify(b.map((p) => [fold(p.address), p.name || '']).sort());
const WHERE = { all: 'the whole text of the draft', quote: 'the text above the quote', forward: 'the text above the forwarded message' };
// asked: { subject, to, cc, bcc, text, add: [files], remove: [names] }, only what the user named. Returns { change, lines (what
// changes), stays, notes, html }; throws a UserError when something cannot be done as asked.
export function plan(now, asked) {
  const change = {}; const lines = []; const notes = []; let html = null; let where = '';
  if (asked.subject !== undefined) { if (asked.subject === now.subject) notes.push('The subject is that already.'); else { change.subject = asked.subject; lines.push(`Subject: "${now.subject}" becomes "${asked.subject}"`); } }
  // (1.5.0-rc.2, finding 3 of the trials) An address given without a name keeps the name the draft has for it, so that the same
  // address is no change and a name is never dropped by the way.
  const named = new Map(); for (const p of [...now.to, ...now.cc, ...now.bcc]) if (p.name && !named.has(fold(p.address))) named.set(fold(p.address), p.name);
  for (const [k, word] of [['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc (blind copy)']]) {
    if (asked[k] === undefined) continue;
    asked = { ...asked, [k]: asked[k].map((p) => (p.name || !named.has(fold(p.address)) ? p : { ...p, name: named.get(fold(p.address)) })) };
    if (sameList(asked[k], now[k])) { notes.push(`"${word}" is that already.`); continue; }
    change[k] = asked[k]; lines.push(`${word}: ${showList(now[k])} becomes ${showList(asked[k])}`);
  }
  const gone = [];
  for (const n of asked.remove || []) {
    const hits = now.files.filter((f) => nameKey(f.name) === nameKey(n));
    if (hits.length !== 1) throw new UserError(`${hits.length ? `The draft holds ${hits.length} files named "${n}", so Mail Files cannot tell which one to take out` : `The draft holds no file named "${n}"`}. Its files are: ${now.files.map((f) => f.name).join('; ') || 'none'}. Nothing was changed.`);
    if (!gone.includes(hits[0])) gone.push(hits[0]);
  }
  if (gone.length) { change.remove = gone; lines.push(`Taken out: ${gone.map((f) => `${f.name} (${f.own != null ? showSize(f.own) : `${showSize(f.size)}${now.way === 'graph' ? ', as Exchange counts it' : ''}`})`).join('; ')}${now.way === 'graph' ? `; ${gone.length === 1 ? 'it stays' : 'they stay'} in the old version, in Deleted Items` : ''}`); }
  const names = now.files.filter((f) => !gone.includes(f)).map((f) => nameKey(f.name));
  for (const f of asked.add || []) { if (names.includes(nameKey(f.name))) throw new UserError(`The draft would hold two files named "${f.name}". To put a new one in the place of the old one, name it in remove_files as well. Nothing was changed.`); names.push(nameKey(f.name)); }
  if (asked.add && asked.add.length) { change.add = asked.add; lines.push(`Added: ${asked.add.map((f) => `${f.name} (${showSize(f.size)})`).join('; ')}`); }
  if (asked.text !== undefined) {
    let r;
    if (now.way === 'graph') {
      const thread = Boolean(now.inReplyTo || now.references) || bareOfThread(now.subject) !== flat(now.subject);
      r = replaceOwnText(now.html, asked.text, { thread });
      if (!r.refused) html = r.html;
    } else r = changedDraft(now.raw, { text: asked.text });
    if (r.refused) throw new UserError(`The text of this draft is not changed: ${r.refused}. Mail Files does not guess. The subject, the recipients and the files can be changed all the same; the text is changed by hand in Mail. Nothing was changed.`);
    if (r.what === 'all' && !asked.text.trim()) throw new UserError('The draft would be left without any text. Nothing was changed.');
    change.text = asked.text; where = WHERE[r.what];
    lines.push(`Text: ${where} is replaced by the new text (${asked.text.trim().length} characters), in Tahoma 15`);
    if (r.lost.length) lines.push(`  LOST with the old text: its ${r.lost.join(', ')}`);
  }
  const stays = [];
  if (change.subject === undefined) stays.push(`the subject "${now.subject}"`);
  for (const [k, word] of [['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc']]) if (change[k] === undefined && now[k].length) stays.push(`${word} ${showList(now[k])}`);
  if (change.text === undefined) stays.push('the text'); else if (where !== WHERE.all) stays.push(where === WHERE.quote ? 'the quote' : 'the forwarded message');
  const left = now.files.filter((f) => !gone.includes(f)); if (left.length) stays.push(`${left.length === 1 ? 'the file' : 'the files'} ${left.map((f) => f.name).join('; ')}`);
  // (1.5.0-rc.2, finding 4 of the trials) Exchange gives every message a conversation, a new draft too: only the headers of a
  // reply or a forward give it a place in a thread.
  stays.push(now.inReplyTo || now.references ? 'its place in the thread' : 'its sender');
  return { change, lines, stays, notes, html };
}
// What the draft must hold afterwards, to be held against what the server then gives back. (1.5.2, point 5 of the request) `own`: the
// sizes of the kept files themselves, from the old version's MIME form, on Exchange; Graph's count for the old version is never the yardstick.
function wanted(now, change, own = null) {
  const gone = change.remove || [];
  // (1.5.1, point A of the check of the plan) Exchange gives a new draft a conversation of its own, and may count a reply whose subject is
  // changed to another one: the conversation is held against the old one only for a reply or a forward whose subject stays.
  const thread = Boolean(now.inReplyTo || now.references) && change.subject === undefined;
  return { subject: change.subject === undefined ? now.subject : change.subject, to: change.to || now.to, cc: change.cc || now.cc, bcc: change.bcc || now.bcc,
    files: [...now.files.filter((f) => !gone.includes(f)).map((f) => (own && own.has(f) ? { name: f.name, size: own.get(f) } : f)), ...(change.add || []).map((f) => ({ name: f.name, size: f.size }))], text: change.text, quote: '', inReplyTo: now.inReplyTo, conversation: thread ? now.conversation : '' };
}
// `loose`: Exchange counts a file some bytes larger than it is. Each returns what is not as it should be, in words.
export function filesNotAsWanted(files, there, loose) {
  const wrong = []; const rest = [...there];
  for (const f of files) {
    const i = rest.findIndex((x) => nameKey(x.name) === nameKey(f.name));
    if (i < 0) { wrong.push(`the file ${f.name} is missing`); continue; }
    const [x] = rest.splice(i, 1);
    if (loose ? x.size < f.size || x.size > f.size * 1.02 + 65_536 : x.size !== f.size) wrong.push(`the file ${f.name} is there with ${x.size.toLocaleString('en')} bytes, not ${f.size.toLocaleString('en')}`);
  }
  for (const x of rest) wrong.push(`the file ${x.name} is there as well, and should not be`);
  return wrong;
}
export function notAsWanted(want, held, { loose = false } = {}) {
  const wrong = [];
  if (flat(held.subject) !== flat(want.subject)) wrong.push(`the subject is "${held.subject}"`);
  for (const [k, word] of [['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc']]) {
    const have = new Set(held[k].map((p) => fold(p.address))); const should = new Set(want[k].map((p) => fold(p.address)));
    const miss = [...should].filter((x) => !have.has(x)); const more = [...have].filter((x) => !should.has(x));
    if (miss.length) wrong.push(`missing in ${word}: ${miss.join(', ')}`); if (more.length) wrong.push(`still in ${word}: ${more.join(', ')}`);
  }
  wrong.push(...filesNotAsWanted(want.files, held.files, loose));
  if (want.text !== undefined && want.text.trim() && !flat(held.text).startsWith(flat(want.text).slice(0, 200))) wrong.push('the new text is not at its beginning');
  if (want.was && !flat(held.text).includes(want.was)) wrong.push('the text that was to stay is not there as before');
  if (want.inReplyTo && held.inReplyTo && held.inReplyTo !== want.inReplyTo) wrong.push('it names another message as the one it answers');
  if (want.inReplyTo && !loose && !held.inReplyTo) wrong.push('it no longer names the message it answers');
  if (want.conversation && held.conversation && held.conversation !== want.conversation) wrong.push('the server counts it to another conversation');
  return wrong;
}

// ---- The new version by IMAP --------------------------------------------------------------------------------------------
const bytesOf = (f) => {
  if (f.bytes) return f.bytes;
  let st; try { st = fs.statSync(f.path); } catch { throw new UserError(`The file ${f.name} is not where it was when the preview was made, so it was not attached.`); }
  if (st.size !== f.size || (f.mtimeMs && st.mtimeMs !== f.mtimeMs)) throw new UserError(`The file ${f.name} has changed since the preview, so it was not attached.`);
  return fs.readFileSync(f.path);
};
export function newVersion(now, change, address) {
  const r = changedDraft(now.raw, { subject: change.subject, to: change.to, cc: change.cc, bcc: change.bcc, text: change.text, remove: (change.remove || []).map((f) => f.ref), add: (change.add || []).map((f) => ({ name: f.name, type: typeOf(f.name), bytes: bytesOf(f) })) }, { messageId: newMessageId(address) });
  if (r.refused) throw new UserError(`The draft is not changed: ${r.refused}. Nothing was changed.`);
  if (r.bytes.length > IMAP_DRAFT_MOST) throw new UserError(`The draft would come to ${showSize(r.bytes.length)} as written for the server (attached files grow by about a third in a message), more than the ${IMAP_DRAFT_MOST / 1024 / 1024} MB Mail Files places by IMAP. Nothing was changed. Leave out a file, or attach the larger ones by hand in Mail.`);
  return r;
}
// Places the new version, reads it back, and only then moves the old one to the Trash, in one step. Returns
// { stage: 'changed' | 'not placed' | 'unknown' | 'placed' | 'done', why, wrong, uid, held, moveUnknown }. `placed`: the new one is there and the old one too.
// `left`: the time kept for the move; less than that, and it is left for the next request.
const MOVE_NEEDS = 5000;
export async function changeByImap(route, now, change, version, deadline) {
  const out = { stage: 'not placed', why: '', wrong: [], uid: null, held: null, moveUnknown: false, inTrash: null };
  const want = wanted(now, change); if (change.text === undefined) want.was = flat(now.text).slice(0, 200);
  try {
    await imapSession(route.host, { user: route.login, pass: route.pass, deadline, what: 'draft' }, async (s) => {
      // The old one is still the one of the preview: a message never changes under its number.
      const at = await s.examine(now.folder); const hits = await s.searchMessageId(now.messageId);
      if (at.uidValidity !== now.uidValidity || hits.length !== 1 || hits[0] !== now.uid) { out.stage = 'changed'; return; }
      const put = await s.append(now.folder, version.bytes, (st) => { if (st === 'sent') out.stage = 'unknown'; if (st === 'refused') out.stage = 'not placed'; if (st === 'taken') out.stage = 'placed'; });
      await s.examine(now.folder);
      out.uid = put.uid;
      if (!out.uid) { const h = await s.searchMessageId(version.messageId); out.uid = h.length === 1 ? h[0] : null; }
      const back = out.uid ? await s.readBack(out.uid) : null;
      if (!back) { out.why = 'the server did not give the new version back to be read'; return; }
      out.held = fromBytes(back); out.wrong = notAsWanted(want, out.held);
      if (out.wrong.length) {
        out.why = 'the server does not hold all of the new version';
        if (now.canMove && deadline - Date.now() >= MOVE_NEEDS) await withdrawImap(s, now, version, out);
        return;
      }
      if (!now.canMove) return; // (Mail moves the old one: the caller asks it)
      if (deadline - Date.now() < MOVE_NEEDS) { out.why = 'the time of this request ran out'; out.late = true; return; }
      await moveOld(s, now, out);
    });
  } catch (e) {
    if (e instanceof UserError) throw e;
    out.why = e instanceof ImapRefused ? e.message : `the connection failed (${String(e.message).slice(0, 200)})`;
  }
  return out;
}
// The one move of a draft by IMAP: one message of Drafts, by its number, into the Trash.
const toTrash = (s, now, uid) => s.draftToTrash({ drafts: now.folder, uid, uidValidity: now.uidValidity, trash: now.trash });
// (1.5.2, point 6 of the request) A new version that did not come back as it should goes to the Trash by the same move as the old one in
// 1.5.1, so that one draft is left, as it was: only the one just placed (by its number), and only while the old one is there under its
// number, unchanged (a message never changes under its number). Sets out.withdrawn ('seen' | 'not seen'), or out.withdrawTried with
// out.withdrawWhy; when the old one is not as before, nothing is tried, and the reply is as in 1.5.1.
async function withdrawImap(s, now, version, out) {
  try {
    await s.examine(now.folder); const old = await s.searchMessageId(now.messageId);
    if (old.length !== 1 || old[0] !== now.uid || !out.uid) return;
  } catch { return; }
  out.withdrawTried = true; let moved = false;
  try {
    await toTrash(s, now, out.uid); moved = true;
    const still = await s.searchMessageId(version.messageId);
    if (still.length) { out.withdrawWhy = 'the server said it moved it, but it still lies in Drafts'; return; }
    await s.examine(now.trash); const there = await s.searchMessageId(version.messageId);
    out.withdrawn = there.length ? 'seen' : 'not seen';
  } catch (e) { if (moved) out.withdrawn = 'not seen'; else out.withdrawWhy = e instanceof ImapRefused ? e.message : String(e.message).slice(0, 200); }
}
async function moveOld(s, now, out) {
  out.moveUnknown = true;
  try { await toTrash(s, now, now.uid); } catch (e) { if (e instanceof ImapRefused) out.moveUnknown = false; throw e; }
  // Seen for itself: gone from Drafts, there in the Trash.
  const still = await s.searchMessageId(now.messageId);
  await s.examine(now.trash); const there = await s.searchMessageId(now.messageId);
  out.moveUnknown = false; out.inTrash = there.length > 0;
  if (still.length) { out.why = 'the server said it moved the old version, but it still lies in Drafts'; return; }
  if (!there.length) { out.why = `the server said it moved the old version; it is gone from Drafts, but Mail Files does not find it in "${now.trash}"`; out.notSeen = true; return; }
  out.stage = 'done';
}
// The old version to the Trash, later: in a request that goes on with one whose time ran out, after the same click.
export async function finishMove(route, now, newId, deadline) {
  const out = { stage: 'placed', why: '', moveUnknown: false, inTrash: null };
  try {
    await imapSession(route.host, { user: route.login, pass: route.pass, deadline, what: 'draft' }, async (s) => {
      const at = await s.examine(now.folder); const old = await s.searchMessageId(now.messageId); const fresh = await s.searchMessageId(newId);
      if (!fresh.length) { out.why = 'the new version is no longer in Drafts, so the old one was left where it is'; return; }
      if (!old.length) { await s.examine(now.trash); const t = await s.searchMessageId(now.messageId); if (t.length) out.stage = 'done'; else { out.why = `the old version is no longer in Drafts, and Mail Files does not find it in "${now.trash}"`; out.notSeen = true; } return; }
      if (at.uidValidity !== now.uidValidity || old.length !== 1 || old[0] !== now.uid) { out.why = 'the old version is not the one of the preview any more, so it was left where it is'; return; }
      await moveOld(s, now, out);
    });
  } catch (e) { out.why = e instanceof ImapRefused ? e.message : `the connection failed (${String(e.message).slice(0, 200)})`; }
  return out;
}

// ---- Files one after another, through Graph ----------------------------------------------------------------------------
// A job: { address, id, steps: [{ do: 'add', file } | { do: 'patch', fields }], done: [], leftOut: [], speed }, on a draft or a new version that
// Mail Files has just placed, never on one that was there before. Its steps are done in order until the time is nearly over; what is left is
// done in the next request. The first failure stops it. A file for which the whole time of a request was not enough would never go up: it is
// left out when the work goes on, and that is said. The last step sets the recipients.
// (1.5.2-rc.4) Unless there is no recipient at all: then two more steps stand around the others, { do: 'mark', subject } before the first file and
// { do: 'real', subject } as the last of all (setMark and setReal, below). Neither stops the job: what came of them is kept in job.mark and job.real,
// and the draft is then read back with its subject held against the real one.
const ASSUMED_SPEED = 1_000_000; // bytes a second, until one file has been measured
const REAL_NEEDS = 6000; // (the last request, a second try of it)
const needs = (job, st) => (st.do === 'add' ? 4000 + (st.file.size * 1000) / (job.speed || ASSUMED_SPEED) : st.do === 'real' ? REAL_NEEDS : 3000);
export async function runJob(job, deadline) {
  const opts = { deadline }; let first = true;
  // The last file was handed over and no answer came: the server is asked whether it is there, so that it is not added twice.
  if (job.unsure && job.steps.length && job.steps[0].do === 'add') {
    let there; try { there = (await graph.readDraft(job.address, job.id, opts)).attachments || []; } catch (e) { return { failed: job.steps[0], why: graphSaysSo(e) }; }
    if (there.some((x) => nameKey(x.name) === nameKey(job.steps[0].file.name))) job.done.push(job.steps.shift());
  }
  job.unsure = false;
  while (job.steps.length) {
    const st = job.steps[0];
    // A file that would not fit any more is not begun; the first step of a request always is.
    if (Date.now() + needs(job, st) > deadline && (st.do === 'real' || !first || deadline - Date.now() < 5000)) return { left: true };
    const whole = first; first = false;
    try {
      if (st.do === 'patch') await graph.setRecipients(job.address, job.id, st.fields, opts);
      else if (st.do === 'mark') { job.mark = await setMark(job, st, deadline); if (job.mark.set === false) { job.steps.shift(); continue; } } // (not done, so not called done)
      else if (st.do === 'real') { const last = await setReal(job, st, deadline); if (last.left) return { left: true }; job.real = last; }
      else {
        const file = { name: st.file.name, type: typeOf(st.file.name), bytes: bytesOf(st.file) }; const t = Date.now();
        if (file.bytes.length < graph.FILE_IN_ONE) await graph.addSmallFile(job.address, job.id, file, opts); else await graph.addLargeFile(job.address, job.id, file, opts);
        if (file.bytes.length > 500_000) job.speed = Math.max(50_000, (file.bytes.length * 1000) / Math.max(1, Date.now() - t));
      }
    } catch (e) {
      if (e.outOfTime && !whole) { job.unsure = true; return { left: true }; }
      if (e.outOfTime) { (job.leftOut = job.leftOut || []).push(job.steps.shift().file); return { tooSlow: st.file, why: `the time of one request ran out while ${st.file.name} was going up` }; }
      const noAnswer = Boolean(e.sentNoAnswer) && !e.status; job.unsure = noAnswer;
      return { failed: st, noAnswer, why: e instanceof UserError ? e.message : graphSaysSo(e) };
    }
    job.done.push(job.steps.shift());
  }
  return {};
}
export const stepWords = (st) => (st.do === 'add' ? `the file ${st.file.name} (${showSize(st.file.size)})` : st.do === 'mark' ? 'the mark in its subject' : st.do === 'real' ? 'its real subject' : 'the recipients');
const toGraph = (l) => l.map((p) => ({ emailAddress: { address: p.address, ...(p.name ? { name: p.name } : {}) } }));
export const recipientFields = ({ to, cc, bcc }) => ({ toRecipients: toGraph(to), ccRecipients: toGraph(cc), bccRecipients: toGraph(bcc) });
// The steps of a draft or a new version placed in parts, after its letter: the files, then its recipients; and, only when it has none at all, the
// mark in its subject before the first file and its real subject last.
export function partSteps(files, people, subject) {
  const none = people.to.length + people.cc.length + people.bcc.length === 0; const real = String(subject || '');
  return [...(none ? [{ do: 'mark', subject: real }] : []), ...files, { do: 'patch', last: true, fields: recipientFields(people) }, ...(none ? [{ do: 'real', subject: real }] : [])];
}
// The real subject is the one the server gave back when the letter was placed, where it gave one: that is what is set at the end.
export function realSubject(job, given) { if (typeof given === 'string') for (const st of job.steps) if (st.do === 'mark' || st.do === 'real') st.subject = given; }

// ---- The subject marked while the files go up (1.5.2-rc.4) ---------------------------------------------------------------
// Found in the trials of 1.5.2-rc.2 and rc.3 on 22 December 2026. Mail takes its first copy of a larger draft when the letter is placed, without
// the files, and does not take the draft again when a file is added. With a recipient, the last step (the recipients) makes Mail take it again.
// Without one, only a subject other than the one Mail holds does. The subject changed and put back within a second (rc.3) was not noticed. So the
// mark is set before the files, and the real subject after them, once Mail has seen the mark. The letter itself is placed with its real subject:
// one placed with the mark was counted to another conversation by the server, and stayed there. The mark is plain words that do no harm if they are
// ever seen. A subject at the server's limit of length is cut to take it.
export const SUBJECT_MARK = ' (draft)';
const SUBJECT_MOST = 255; // (the characters Exchange takes as a subject)
export function markedSubject(real) {
  const s = String(real || ''); const fit = (chars) => { const c = [...chars]; while (c.join('').length + SUBJECT_MARK.length > SUBJECT_MOST) c.pop(); return c; };
  let head = fit(s); let marked = `${head.join('')}${SUBJECT_MARK}`.trim();
  if (flat(marked) === flat(s)) { head = head.slice(0, -1); marked = `${head.join('')}${SUBJECT_MARK}`.trim(); }
  return flat(marked) === flat(s) ? SUBJECT_MARK.trim() : marked;
}
// (1.5.3, point 3) The titles under which a draft with this subject on the server may be open in a window of Mail, besides that subject: the marked
// one, which Mail may still show after the real one is back; and, when the server still holds the marked one, the real one. `begins`: the subject
// was cut to take the mark, so only the beginning of the real one is known.
export function otherTitles(subject) {
  const s = flat(subject); const out = { exact: [markedSubject(s)], begins: '' };
  if (!s.endsWith(SUBJECT_MARK) && s !== SUBJECT_MARK.trim()) return { ...out, marked: out.exact[0] }; // (1.5.3-rc.2, point 4: the server holds the real subject)
  const head = s.slice(0, -SUBJECT_MARK.length).trim();
  if (head) out.exact.push(head); else out.noSubject = true; // (a draft without a subject carries the mark alone)
  if (head && s.length >= SUBJECT_MOST - 5) out.begins = head; // (a pair of letters that counts double, or a blank, may shorten it a little)
  return out;
}
// The mark, once. Returns { real, marked, set (true; false: refused, or not handed over; null: no answer, so not known), why }.
async function setMark(job, st, deadline) {
  const marked = markedSubject(st.subject);
  try { await graph.setSubject(job.address, job.id, marked, { deadline }); return { real: st.subject, marked, set: true, why: '' }; } catch (e) { return { real: st.subject, marked, set: e.sentNoAnswer && !e.status ? null : false, why: graphSaysSo(e) }; }
}
// The real subject, as the last request. Before it Mail's own copy is looked at (job.look, given by the caller: 'closed' when Mail is not open, 'marked'
// or 'files' when Mail's copy shows the mark or holds the files, '' otherwise): only while it says '' is it waited for, at most WAIT_MOST in all requests of the job
// together, and never into the time kept for the last request. Too little time for a wait: { left: true }, and the next request goes on with it.
// Without the mark (refused) there is nothing to wait for. The last request may be made twice: the same subject set twice does no harm.
// Returns { back, why, saw ('' : the wait ran out, or there was none), waited (milliseconds) }.
const WAIT_MOST = 30_000; const LOOK_EVERY = 2000;
async function setReal(job, st, deadline) {
  let saw = ''; job.waited = job.waited || 0;
  if (job.mark && job.mark.set !== false) {
    const names = job.done.filter((x) => x.do === 'add').map((x) => x.file.name);
    for (let t = Date.now(); ;) {
      try { saw = await job.look(job.mark.marked, names); } catch { saw = ''; }
      if (saw || job.waited >= WAIT_MOST) break;
      if (Date.now() + LOOK_EVERY + REAL_NEEDS > deadline) return { left: true };
      await new Promise((go) => setTimeout(go, Math.min(LOOK_EVERY, WAIT_MOST - job.waited)));
      const n = Date.now(); job.waited += n - t; t = n;
    }
  }
  if (deadline - Date.now() < 3000) return { left: true }; // (a slow look at Mail's copy)
  let back = false; let why = '';
  for (const until of [deadline - 3000, deadline]) {
    if (back || until - Date.now() < 1000) continue;
    try { await graph.setSubject(job.address, job.id, st.subject, { deadline: until }); back = true; } catch (e) { why = graphSaysSo(e); }
  }
  return { back, why, saw, waited: job.waited };
}
// What the reply and the log say of it. `held`: the draft as read back after the job (null: it was not given back); `what`: 'THIS DRAFT' or
// 'THE NEW VERSION'. `first`: said first in the reply, in capitals, when the subject is not the real one, or may not be; `note`: one line otherwise;
// `beside`: said beside Mail's copy while that lacks a file, because Mail may keep its first copy, or could not be looked at (then `missed`);
// `log`: for the access log; `amiss`: the subject is not right, with `why` as one sentence; `still`: a job not finished has left the mark on the draft.
const MARK_WHY = 'Mail Files marks the subject of a larger draft without a recipient while its files go up, so that Mail takes the draft again with them';
export function markWords(job, held, what = 'THIS DRAFT') {
  const none = { first: [], note: '', beside: '', log: '', amiss: false, missed: false, why: '', still: '' };
  const m = job && job.mark; const s = job && job.real; if (!m) return none;
  const end = (t) => String(t || '').replace(/\.$/, '');
  if (!s) return m.set === false ? none : { ...none, still: `Its subject ${m.set === null ? 'may carry' : 'carries'} "${SUBJECT_MARK.trim()}" until it is finished: "${m.marked}".`, log: '; its subject still carries the mark' };
  const unseen = s.saw !== 'marked' && s.saw !== 'files'; const waited = `${Math.round(s.waited / 1000)} s waited`;
  const seen = m.set === false ? `the mark in its subject was NOT set (${end(m.why)}), so Mail may keep its first copy`
    : `its subject marked while its files went up: ${{ marked: 'Mail showed the mark', files: 'Mail held its files already', closed: 'Mail was not open' }[s.saw] || 'Mail did NOT show the mark'}, ${waited}${m.set === null ? ' (the server had not answered when the mark was set)' : ''}`;
  if (held && flat(held.subject) !== flat(m.real)) {
    const how = s.back ? 'the server still gives the marked one' : `could not set the real one again (${end(s.why)})`;
    return { ...none, first: [`THE SUBJECT OF ${what} IS NOT RIGHT YET: it is "${held.subject}", and it should be "${m.real}". ${MARK_WHY}, and ${how}. Correct the subject in Mail, or with mail_change_draft, before the draft is sent.`], amiss: true, missed: unseen, why: `Its subject: ${MARK_WHY}, and ${how}.`,
      log: `; ITS REAL SUBJECT WAS NOT SET AGAIN (it is "${held.subject}"); ${seen}` };
  }
  if (!held && !s.back && m.set !== false) {
    return { ...none, first: [`THE SUBJECT OF ${what} MAY NOT BE RIGHT: it should be "${m.real}", and it may be "${m.marked}". ${MARK_WHY}, could not set the real one again (${end(s.why)}), and the server did not give the draft back to be read. Look at it in Mail, and correct the subject there, or with mail_change_draft, before the draft is sent.`], amiss: true, missed: unseen, why: `Its subject: ${MARK_WHY}, and could not set the real one again (${end(s.why)}).`,
      log: `; ITS REAL SUBJECT MAY NOT HAVE BEEN SET AGAIN (${end(s.why)}); ${seen}` };
  }
  if (m.set === false) return { ...none, missed: true, beside: `This draft has no recipient, and Mail Files could not mark its subject while its files went up, which makes Mail take such a draft again (${end(m.why)}). So Mail may keep its first copy of it, without the files: look at what Mail holds of it before it is sent from Mail or saved there.`, log: `; ${seen}` };
  const note = `It has no recipient, so its subject carried "${SUBJECT_MARK.trim()}" while its files went up, and its real subject was set last: without that, Mail was seen to keep its first copy of such a draft, without the files.${s.saw === 'closed' ? '' : ' Mail may go on showing the mark until it next takes the draft.'}`;
  if (s.saw === 'closed') return { ...none, note, missed: true, beside: 'Mail was not open, so Mail Files could not see what Mail holds of this draft: look at it with mail_list_attachments once Mail is open, before it is sent.', log: `; ${seen}` };
  if (!s.saw) return { ...none, note, missed: true, beside: `Mail did not show the marked subject within ${WAIT_MOST / 1000} seconds, so it may keep its first copy of this draft, without the files. Do not send it from Mail or save it there: give it its recipient with mail_change_draft, which places a new version that Mail does take.`, log: `; ${seen}` };
  return { ...none, note, log: `; ${seen}` };
}
// The draft read back after a job, and what of it is not as it should be (null: it could not be read).
export async function heldByGraph(job, want, deadline) {
  let held; let raw; try { raw = await graph.readDraft(job.address, job.id, { deadline }); held = fromGraph(raw); } catch (e) { return { held: null, why: graphSaysSo(e), wrong: [] }; }
  cameAfterAll(job, held.files);
  const wrong = notAsWanted(typeof want === 'function' ? want(job) : want, held, { loose: true });
  if (held.isDraft !== true) wrong.push('the server no longer says that it is a draft');
  return { raw, held, wrong, marksLost: marksLost(job.now ? job.now.marks : MARKS, held.marks), marksUnknown: held.marks === null };
}

// ---- A new version through Graph (1.5.1) ---------------------------------------------------------------------------------
// As decided on 20 December 2026: on Exchange too a change is a new version, placed in Drafts with the two marks of a draft
// and read back; only then the old one goes to Deleted Items. A change in place was not shown by Mail. The old version is read whole, in
// MIME form, and written anew by lib/compose.js (changedDraft), as by IMAP. Its bytes are kept in memory only, never on disk, and only
// while the work goes on (at most the 10 minutes of a token); they are dropped as soon as they are not needed, and at once when the work
// fails or its token ends (answer 2 of the check of the plan). Before each going on, and once more just before the move, the old one is looked at again: if
// it changed meanwhile, nothing more is done, and both drafts are named.
export const WHOLE_MOST = 25_000_000;
export function tooLargeToChange(now, change) {
  const old = now.files.reduce((n, f) => n + f.size, 0);
  const after = [...now.files.filter((f) => !(change.remove || []).includes(f)), ...(change.add || [])].reduce((n, f) => n + f.size, 0);
  const most = Math.max(old, after);
  return most > WHOLE_MOST ? `The files of this draft ${after >= old ? 'would' : 'already'} come to ${showSize(most)}, more than 25 MB. On Exchange Mail Files changes a draft by reading it whole and placing a new version of it, and it does so up to 25 MB of files only. Nothing was changed. To change it all the same: make it again with mail_create_draft, and move the old one to the Trash with mail_delete_messages.` : '';
}
const GRAPH_MOVE_NEEDS = 6000;
const bareId = (x) => fold(x).replace(/^<|>$/g, '');
// `look`: (Message-ID, marked subject, names of the files) -> what Mail's own copy shows (see setReal).
export function graphJob(now, change, look) {
  const x = { address: now.address, now, change, look, stage: 'read', bytes: null, newId: null, newMessageId: '', job: null, parts: false, held: null, wrong: [], why: '', marksLost: [], marksUnknown: false, conversationNote: '', done: false };
  // (Dropped at the latest when the token of the work would end.)
  setTimeout(() => dropBytes(x), 10 * 60_000 + 30_000).unref();
  return x;
}
export function dropBytes(x) { x.bytes = null; if (x.job) x.job.steps = x.job.steps.map((st) => (st.file && st.file.bytes ? { ...st, file: { ...st.file, bytes: null, dropped: true } } : st)); }
// (1.5.2, point 6 of the request) A new version placed by this change that did not come back as it should goes to Deleted Items by the
// same move as the old one in 1.5.1 (only if Graph calls it a draft), so that one draft is left, as it was: only while the old one is as at
// the preview. Sets x.withdrawn ('seen' | 'not seen'), or x.withdrawTried with x.withdrawWhy; when the old one is not as before, nothing is
// tried, and the reply is as in 1.5.1.
async function withdraw(x, opts) {
  try { if (!(await oldAsBefore(x, opts))) return; } catch { return; }
  x.withdrawTried = true; let moved = false;
  try {
    await graph.draftToDeletedItems(x.address, x.newId, opts); moved = true;
    const still = await graph.findDrafts(x.address, x.newMessageId, opts);
    if (still.length) { x.withdrawWhy = 'the server said it moved it, but it still lies in Drafts'; return; }
    const there = await graph.findDeleted(x.address, x.newMessageId, opts);
    x.withdrawn = there.length ? 'seen' : 'not seen';
  } catch (e) { if (moved) x.withdrawn = 'not seen'; else x.withdrawWhy = bare(graphSaysSo(e)); }
}
// The old one is still as at the preview: alone in Drafts under its Message-ID, under its id, with the same fingerprint.
async function oldAsBefore(x, opts) {
  const ids = await graph.findDrafts(x.address, x.now.messageId, opts);
  if (ids.length !== 1 || ids[0] !== x.now.id) return false;
  const d = await graph.readDraft(x.address, x.now.id, opts);
  return Boolean(d) && String(d.changeKey || '') === x.now.changeKey && d.isDraft === true;
}
// Returns x with x.result: 'changed' | 'refused' | 'not placed' | 'unknown' (nothing of the old one was touched in any of these),
// 'left' | 'failed' (the new version is there, not finished), 'amiss' (read back not as it should be), 'old changed', 'waited',
// 'late' | 'move refused' | 'still there' | 'not seen' | 'move unknown', 'done'. `goingOn`: a request that goes on with the work.
export async function changeByGraph(x, deadline, { goingOn = false } = {}) {
  const opts = { deadline }; const { now, change } = x; x.why = '';
  const end = (result, why = '') => { x.result = result; if (why) x.why = why; if (!(result === 'left' && x.stage === 'files')) dropBytes(x); return x; };
  try {
    if (goingOn && x.newId && !(await oldAsBefore(x, opts))) return end('waited');
    if (x.stage === 'read') {
      if (!(await oldAsBefore(x, opts))) return end('changed');
      const mime = await graph.draftMime(x.address, now.id, opts);
      if (!(await oldAsBefore(x, opts))) return end('changed');
      const c = readContent(mime, { maxMs: 5000 });
      if (bareId(c.messageId) !== bareId(now.messageId)) return end('refused', 'the server gave another message when it was asked for this draft whole');
      // The files as Graph lists them, each found once, by its name, among the parts of the whole message.
      const parts = new Map();
      for (const f of now.files.filter((y) => !y.inline)) {
        const hits = c.attachments.filter((p) => nameKey(p.name) === nameKey(f.name));
        if (hits.length !== now.files.filter((y) => !y.inline && nameKey(y.name) === nameKey(f.name)).length || hits.some((p) => p.onThisMac === false)) return end('refused', `the draft as the server gives it whole does not hold the file ${f.name} as the server lists it`);
        parts.set(f, hits[now.files.filter((y) => !y.inline && nameKey(y.name) === nameKey(f.name)).indexOf(f)]);
      }
      x.ownSizes = new Map([...parts].map(([f, p]) => [f, partBytes(mime, p.node).length])); // (1.5.2, point 5)
      // (1.5.2-rc.2, point 5 and small finding a of the trials of rc.1) A picture inside the text is held against its own size too, when
      // it is found once, by its name, among the parts; otherwise against Graph's count, as before.
      for (const f of now.files.filter((y) => y.inline)) {
        const hits = c.attachments.filter((p) => nameKey(p.name) === nameKey(f.name) && p.onThisMac !== false);
        if (hits.length === 1 && now.files.filter((y) => nameKey(y.name) === nameKey(f.name)).length === 1) x.ownSizes.set(f, partBytes(mime, hits[0].node).length);
      }
      const added = (change.add || []).map((f) => ({ name: f.name, type: typeOf(f.name), bytes: bytesOf(f) }));
      const people = { to: change.to || now.to, cc: change.cc || now.cc, bcc: change.bcc || now.bcc }; // (as Graph lists them, whatever the whole message names)
      const messageId = newMessageId(x.address);
      const gone = (change.remove || []).map((f) => parts.get(f).part);
      const whole = changedDraft(mime, { subject: change.subject, ...people, text: change.text, remove: gone, add: added }, { messageId });
      if (whole.refused) return end('refused', change.text !== undefined ? `its text cannot be changed as the server keeps it whole: ${whole.refused}. Mail Files does not guess` : whole.refused);
      x.newMessageId = messageId;
      if (graph.asSentToGraph(whole.bytes) <= graph.GRAPH_REQUEST_MOST) x.bytes = whole.bytes;
      else {
        // Larger than Graph takes at once: the letter first, without its files and WITHOUT ITS RECIPIENTS, then the files, the recipients last.
        const kept = [...parts.entries()].filter(([f]) => !(change.remove || []).includes(f));
        const letter = changedDraft(mime, { subject: change.subject, to: [], cc: [], bcc: [], text: change.text, remove: [...parts.values()].map((p) => p.part) }, { messageId });
        if (letter.refused) return end('refused', letter.refused);
        if (graph.asSentToGraph(letter.bytes) > graph.GRAPH_REQUEST_MOST) return end('refused', `the letter alone, without any file, would come to ${showSize(graph.asSentToGraph(letter.bytes))} as handed to Microsoft Graph, which takes about ${graph.GRAPH_REQUEST_MOST / 1e6} MB at once`);
        x.bytes = letter.bytes; x.parts = true;
        x.job = { address: x.address, id: null, done: [], leftOut: [], now, change, look: (marked, names) => x.look(x.newMessageId, marked, names),
          steps: partSteps([...kept.map(([f, p]) => { const b = Buffer.from(partBytes(mime, p.node)); return { do: 'add', file: { name: f.name, size: b.length, bytes: b } }; }), ...(change.add || []).map((f) => ({ do: 'add', file: { name: f.name, size: f.size, path: f.path, mtimeMs: f.mtimeMs } }))], people, change.subject === undefined ? now.subject : change.subject) };
      }
      x.stage = 'place';
    }
    if (x.stage === 'place') {
      let back;
      try { back = await graph.placeDraft(x.address, x.bytes, opts); } catch (e) {
        if (e.draftMade && e.id) back = { id: e.id };
        else if (e.draftUnknown) return end('unknown', graphSaysSo(e));
        else return end('not placed', graphSaysSo(e));
      }
      x.newId = back.id; x.bytes = null;
      if (x.job) { x.job.id = back.id; realSubject(x.job, back.subject); }
      x.stage = x.job ? 'files' : 'check';
    }
    if (x.stage === 'files') {
      const r = await runJob(x.job, deadline - 4000);
      if (r.left || r.tooSlow) return end('left', r.why || '');
      if (r.failed) return end('failed', r.why);
      x.stage = 'check';
    }
    if (x.stage === 'check') {
      const job = x.job || { address: x.address, id: x.newId, now, leftOut: [] };
      // (A file given up is not wanted; one that arrived after all is: heldByGraph looks at that first.)
      const want = (j) => { const v = wanted(now, change, x.ownSizes); if (change.text === undefined) v.was = flat(now.text).slice(0, 200); v.files = v.files.filter((f) => !(j.leftOut || []).some((y) => nameKey(y.name) === nameKey(f.name))); return v; };
      const h = await heldByGraph(job, want, deadline);
      if (!h.held) return end('amiss', `the server did not give the new version back to be read (${bare(h.why)})`);
      x.held = h.held; x.wrong = h.wrong; x.marksLost = h.marksLost; x.marksUnknown = h.marksUnknown;
      if (h.wrong.length) {
        // (1.5.2-rc.2, choice 6, decided on 21 December 2026) The whole change: a new version this change placed, in this request or in an
        // earlier one of the same change, is moved, on the same conditions.
        if (x.newId && deadline - Date.now() >= GRAPH_MOVE_NEEDS) await withdraw(x, opts);
        return end('amiss', 'the server does not hold all of the new version');
      }
      if (now.conversation && h.held.conversation && h.held.conversation !== now.conversation && (now.inReplyTo || now.references)) x.conversationNote = 'Exchange counts the new version to another conversation than the old one, as its subject changed. In Mail and Outlook it may stand apart from the earlier messages; it still names the message it answers.';
      x.stage = 'move';
    }
    if (x.stage === 'move') {
      if (deadline - Date.now() < GRAPH_MOVE_NEEDS) return end('late', 'the time of this request ran out');
      if (!(await oldAsBefore(x, opts))) return end('old changed');
      let moved;
      try { moved = await graph.draftToDeletedItems(x.address, now.id, opts); } catch (e) { return end(e.sentNoAnswer && !e.status ? 'move unknown' : 'move refused', graphSaysSo(e)); }
      x.movedSaid = true;
      // Seen for itself: gone from Drafts, there in Deleted Items.
      const still = await graph.findDrafts(x.address, now.messageId, opts);
      if (still.length) return end('still there', 'the server said it moved the old version, but it still lies in Drafts');
      const there = await graph.findDeleted(x.address, now.messageId, opts);
      if (!there.length) return end('not seen', 'the server said it moved the old version; it is gone from Drafts, but Mail Files does not find it in Deleted Items');
      x.movedId = (moved && moved.id) || there[0];
      x.stage = 'done'; x.done = true;
      return end('done');
    }
    return end(x.stage === 'done' ? 'done' : 'refused', x.stage === 'done' ? '' : 'the work was in no known step');
  } catch (e) {
    if (e instanceof UserError) { dropBytes(x); throw e; }
    if (!x.newId) return end(x.stage === 'place' && e.sentNoAnswer ? 'unknown' : 'not placed', graphSaysSo(e));
    if (x.movedSaid) return end('not seen', `the server said it moved the old version, but Mail Files could not look where it lies now (${bare(graphSaysSo(e))})`);
    return end(x.stage === 'move' ? (e.sentNoAnswer && !e.status ? 'move unknown' : 'move refused') : 'failed', graphSaysSo(e));
  }
}
const bare = (s) => String(s || '').replace(/\.$/, '');
// (Point A of the check of the plan) The two marks of a draft, without which Mail was seen to leave a sent draft in Drafts.
const marksLost = (before, after) => (before && after ? before.filter((m) => !after.includes(m)) : []);
// A file that was given up may have arrived all the same, after the last look: then it is not called left out.
export function cameAfterAll(job, there) {
  job.leftOut = (job.leftOut || []).filter((f) => !there.some((x) => nameKey(x.name) === nameKey(f.name) && !filesNotAsWanted([f], [x], true).length));
}
// (1.5.2-rc.2, point 5) The files of the new version as a reply shows them: each with its own size where Mail Files knows it (a file
// kept from the old version, a picture inside the text, a file added) and the server holds it within the margin; otherwise with the
// size Graph gives, said to be Exchange's count.
export function shownFiles(x) {
  const known = [...[...(x.ownSizes || new Map())].filter(([f]) => !(x.change.remove || []).includes(f)).map(([f, n]) => ({ name: f.name, size: n })), ...(x.change.add || []).map((f) => ({ name: f.name, size: f.size }))];
  return (x.held ? x.held.files : []).map((h) => {
    const i = known.findIndex((f) => nameKey(f.name) === nameKey(h.name) && !filesNotAsWanted([f], [h], true).length);
    if (i < 0) return { name: h.name, size: h.size, counted: true };
    return { name: h.name, size: known.splice(i, 1)[0].size };
  });
}
export const LEFT_OUT = (job) => (job.leftOut && job.leftOut.length ? [`NOT ATTACHED: ${job.leftOut.map((f) => `${f.name} (${showSize(f.size)})`).join('; ')}. On this connection the time of one request is not enough for it. It is attached by hand in Mail.`] : []);
const LARGE_WARNING = 25_000_000;
export const tooLargeToSend = (bytes) => (bytes > LARGE_WARNING ? `The files come to ${showSize(bytes)}. An Exchange account may by default send 35 MB and receive 36 MB, and files grow by a third on the way: a letter this large can be refused when it is sent, or by the recipient's server.` : '');
