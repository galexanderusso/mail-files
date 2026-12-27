// mail_change_draft (1.5.0): a draft changed, instead of a second one made beside it. Since 1.5.1 (as decided on
// 20 December 2026) the same on every account: the window on the Mac comes first, then a new version is placed in Drafts and read back,
// and only then the old one goes to the Trash (on Exchange to Deleted Items). After every change Mail's own copy is looked at, and the
// reply says first whether Mail shows the new version yet. It also goes on with a request whose time ran out (the token of that reply
// alone). The work itself is in core/draftchange.js.
import crypto from 'node:crypto';
import { z } from 'zod';
import { UserError } from '../lib/errors.js';
import { showSize, readContent } from '../lib/content.js';
import { draftOpen } from '../lib/mailwindows.js';
import { NOT_OPEN } from '../lib/mailapp.js';
import * as graph from '../lib/graph.js';
import { readIds } from '../core/show.js';
import { otherDrafts, otherDraftLines } from '../core/otherdrafts.js';
import { draftRoute, seenByMail, mailLook } from '../core/serverdraft.js';
import { SAVED_ANEW, otherTitles, markedSubject, lookByImap, lookByGraph, ownSizes, plan, newVersion, changeByImap, finishMove, graphJob, changeByGraph, tooLargeToChange, stepWords, markWords, graphSaysSo, LEFT_OUT, tooLargeToSend, shownFiles } from '../core/draftchange.js';
import { tresoritUsed, usesTresorit } from '../core/request.js';
import { lackedByMail, mailCopyLine } from '../core/mailcopy.js';

const REQUEST_MS = 55_000; // what the app gives one request
const bare = (s) => String(s || '').replace(/\.$/, ''); // (a reason, whether or not it ends with a full stop)
const MAIL_MOVE_NEEDS = 12_000; // a move of one message by Mail, and the look whether it is there
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const fold = (s) => String(s || '').toLowerCase().replace(/^<|>$/g, '');

export default function register(ctx, tool, kit) {
  const { requireChecked, requireOnServer, refuseLater, boxesByKind, issue, redeem, permission, readRecipients, takeFiles, moveToTrash } = kit;
  const REFUSE_WAY = (m, why) => `Draft #${m.id} is not changed: ${why}. A draft is changed on the account's server only. Either set the account's credential (mail_set_credential), and ask again; or move the old draft to the Trash with mail_delete_messages and make a new one with mail_create_draft. Nothing was changed.`;

  // Mail's windows: a draft that is open in Mail would be saved again by Mail over the change. Asked only when Mail is running.
  async function refuseOpen(subject) {
    if (!(await ctx.mail.isRunning())) return;
    let open; try { open = await draftOpen(ctx.mail, subject, otherTitles(subject)); } catch (e) { throw new UserError(`Whether this draft is open in a window of Mail could not be asked (${e.message}). Mail saves an open draft again by itself, over any change, so nothing was changed. Try again in a moment.`); }
    if (open === 'unknown') throw new UserError('This draft has no subject, so a window of Mail in which it is open cannot be told by its title, and Mail shows a window other than its main windows (one that is minimised or on another desktop counts too). Mail saves an open draft again by itself, over any change. Close every window of Mail but its main windows and ask again; a draft that was open may have been saved anew, with a new number: search for it again in the mailbox "drafts". Nothing was changed.');
    // (1.5.3-rc.2, point 4) Closed with saving, such a window put a copy without the file in the place of the good draft (the trials of rc.1).
    if (open === 'marked') throw new UserError(`A window of Mail shows this draft under the subject "${markedSubject(subject)}", which it had only while its files went up. Mail took that copy then, and it may lack the files; the draft on the server holds its real subject. Close that window WITHOUT saving (what was typed in it is lost): saved, that copy would take the place of the draft on the server. Then search for the draft again in the mailbox "drafts" (it may have a new number) and look with mail_list_attachments whether it still holds its files, before anything else is done with it. If it does not, make it anew with mail_create_draft. Nothing was changed.`);
    if (open) throw new UserError('A window of Mail with the subject of this draft is open. Mail saves an open draft again by itself, over any change. Close that window in Mail (saving the draft, if Mail asks). The draft may have been saved anew, with a new number: search for it again in the mailbox "drafts" and ask with that number. Nothing was changed.');
  }
  function workOut(a) {
    let m; try { m = ctx.store.get(readIds(a.draft, 1)[0]); } catch (e) { if (e instanceof UserError && /^There is no message number/.test(e.message)) throw new UserError(`${e.message} ${SAVED_ANEW}.`); throw e; }
    if (!m.mailbox) throw new UserError(`The mailbox of message #${m.id} is not known. Nothing was changed.`);
    refuseLater([m]);
    // (1.5.0-rc.2, finding 6 of the trials) At Google a draft just made was first in Mail's index under "All Mail" only.
    if (m.mailbox.kind === 'archive' && (m.mailbox.account.kind === 'google' || /^\[gmail\]\//i.test(String(m.mailbox.path || '')))) throw new UserError(`#${m.id} is in "All Mail" only, as Mail's index has it, not in Drafts. A draft just made at Google is shown there first: Mail shows it in Drafts after its next look at the server (Mailbox > Synchronize asks Mail to). Then search for it again in the mailbox "drafts" and ask with the number it has there. If it is not a draft, it is not changed. Nothing was changed.`);
    if (m.mailbox.kind !== 'drafts') throw new UserError(`#${m.id} is in ${m.mailboxLabel}, not in Drafts. Only a draft can be changed; mail that was sent or received never is. Nothing was changed.`);
    const acc = m.mailbox.account;
    if (acc.local) throw new UserError('A draft in "On My Mac" is on no server and is not changed here: change it by hand in Mail. Nothing was changed.');
    requireChecked('Changing a draft', [acc]);
    if (!m.messageId) throw new UserError(`Mail's index holds no Message-ID for draft #${m.id}, so it cannot be found on the server for certain. Nothing was changed.`);
    const asked = {};
    if (a.subject !== undefined) { asked.subject = String(a.subject).replace(/\s+/g, ' ').trim(); if (!asked.subject) throw new UserError('The new subject is empty. Nothing was changed.'); }
    for (const k of ['to', 'cc', 'bcc']) if (a[k] !== undefined) asked[k] = readRecipients(a[k], k);
    if (a.body !== undefined) asked.text = String(a.body).replace(/\r\n?/g, '\n');
    if (a.add_files !== undefined && a.add_files.length) asked.add = takeFiles(a.add_files);
    if (a.remove_files !== undefined && a.remove_files.length) asked.remove = a.remove_files.map((x) => String(x).trim()).filter(Boolean);
    if (!Object.keys(asked).length) throw new UserError('Say what to change: subject, body, to, cc, bcc, add_files or remove_files. What is not named stays as it is.');
    const key = `${m.id}|${crypto.createHash('sha256').update(JSON.stringify([asked.subject, asked.to, asked.cc, asked.bcc, asked.text, (asked.add || []).map((f) => [f.path, f.size, f.mtimeMs]), asked.remove])).digest('hex')}`;
    return { m, acc, asked, key };
  }
  async function look(w, deadline) {
    const route = await draftRoute(ctx, w.acc);
    if (route.way === 'mail') throw new UserError(REFUSE_WAY(w.m, route.why));
    try {
      if (route.way === 'imap') {
        const ofTrash = boxesByKind(w.acc, 'trash').filter((b) => b.listed !== false).map((b) => b.path);
        return { route, now: await lookByImap(route, ofTrash, w.m.messageId, deadline) };
      }
      const who = await graph.me(route.user, { deadline });
      if (![who.mail, who.upn].map((x) => String(x).toLowerCase()).includes(route.user)) throw new UserError(`The Microsoft sign-in kept for "${w.acc.name}" is for another account than ${route.user}. Sign in again with mail_set_credential. Nothing was changed.`);
      return { route, now: await lookByGraph(route.user, w.m.messageId, { deadline }) };
    } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError(`The draft could not be read on the server of "${w.acc.name}": ${graphSaysSo(e)} Nothing was changed.`);
    }
  }
  // Without MOVE on the server, the old version goes to the Trash through Mail, under the same click.
  function trashOfMail(w) {
    const t = boxesByKind(w.acc, 'trash');
    if (t.length !== 1) throw new UserError(`The account "${w.acc.name}" has ${t.length ? 'more than one' : 'no'} Trash mailbox the connector can tell, so the old version could not be moved there. Nothing was changed.`);
    requireOnServer(t);
    return t[0];
  }
  async function throughMail(w) {
    const t = trashOfMail(w);
    // (Point B of the check of the plan) Asked before anything is placed: otherwise two drafts would be left.
    if (!(await ctx.mail.isRunning())) throw new UserError(`The server of "${w.acc.name}" does not offer to move a message in one step, so the old version of the draft goes to the Trash through Mail. ${NOT_OPEN} Nothing was changed.`);
    return t;
  }

  async function preview(w, at, top = []) {
    const { now } = at;
    // (1.5.2, small finding a) The size of a file taken out of a draft on Exchange is the size of the file itself, carried in the token.
    // Not for a draft that is refused below for its size (answer 1 of the check of 1.5.1: never read whole above 25 MB).
    let p = plan(now, w.asked);
    const own = now.way === 'graph' && !tooLargeToChange(now, p.change) && (p.change.remove || []).length ? await ownSizes(now, w.asked.remove, { deadline: Date.now() + 20_000 }) : null;
    if (own) { withOwn(now, own); p = plan(now, w.asked); }
    if (!p.lines.length) throw new UserError(`Nothing would change. ${p.notes.join(' ')}`);
    const byMail = now.way === 'imap' && !now.canMove;
    if (byMail) await throughMail(w);
    if (now.way === 'imap') newVersion(now, p.change, at.route.user); // (its size and its parts: seen before anything is asked)
    else if (tooLargeToChange(now, p.change)) throw new UserError(tooLargeToChange(now, p.change)); // (answer 1 of the check of the plan)
    await refuseOpen(now.subject);
    const total = [...now.files.filter((f) => !(p.change.remove || []).includes(f)), ...(p.change.add || [])].reduce((n, f) => n + f.size, 0);
    // (1.5.2-rc.2, point 1) On Exchange: files the server holds and this change keeps, which Mail's copy on this Mac does not hold yet.
    const lacks = now.way === 'graph' ? lackedByMail(ctx, w.m, now.files.filter((f) => !f.inline && !(p.change.remove || []).includes(f)).map((f) => f.name)) : [];
    const copyLines = lacks.length ? [`MAIL'S COPY OF THIS DRAFT ON THIS MAC DOES NOT HOLD ${lacks.length === 1 ? 'A FILE' : 'FILES'} THE SERVER HOLDS: ${lacks.join('; ')}. This change keeps ${lacks.length === 1 ? 'it' : 'them'} as the server holds ${lacks.length === 1 ? 'it' : 'them'}. Do not send this draft from Mail, and do not open and save it there, until Mail holds ${lacks.length === 1 ? 'it' : 'them'}: Mail may send or save it without ${lacks.length === 1 ? 'that file' : 'those files'}.`, ''] : [];
    const token = issue('change-draft', w.key, { print: now.print, own });
    ctx.log('PREVIEW', `#${w.m.id} ${now.subject}`, `change the draft on ${w.acc.name}: ${Object.keys(p.change).join(', ')}`);
    return [...top, 'PREVIEW. Nothing has been changed yet.', '', `Draft #${w.m.id} of the account "${w.acc.name}": ${now.subject || '(no subject)'}`, '', 'What would change:', ...p.lines.map((l) => `  ${l}`), ...p.notes.map((n) => `  (${n})`), '', `What stays: ${p.stays.join('; ')}.`, '', ...copyLines,
      now.way === 'graph' ? 'How: a new version is placed in "Drafts", read back, and only then the old one is moved to Deleted Items, where it can be taken back. Nothing is erased.'
        : `How: the server does not let a draft be changed, so a new version is placed in "${now.folder}", read back, and only then the old one is moved to the Trash ("${now.trash}"${byMail ? ', through Mail, because the server does not offer to do it in one step' : ''}). Nothing is erased.${now.trashSaid ? ` (The Trash is ${now.trashSaid}.)` : ''}`,
      ...(now.way === 'graph' ? ['If the new version does not come back as it should, Mail Files moves it to Deleted Items, and the old one stays as it is.'] : now.canMove ? [`If the new version does not come back as it should, Mail Files moves it to the Trash ("${now.trash}"), and the old one stays as it is.`] : []),
      ...(now.way === 'graph' && tooLargeToSend(total) ? [tooLargeToSend(total)] : []), 'Nothing is sent.', '',
      `Show this to the user and wait for an explicit yes. Then call mail_change_draft again with the same values and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; tell the user to expect it. Only a click on "Change" there changes the draft.`].join('\n');
  }

  const withOwn = (now, own) => { for (const f of now.files) if (own && own[f.ref] != null) f.own = own[f.ref]; };
  // A request that goes on with another: the same change, approved already, and nothing else.
  // (1.5.3, point 5: a request that goes on with files from Tresorit says what such a reply has to say.)
  const goOnToken = (go) => { const used = usesTresorit(); return issue('go-on', 'go-on', { go: (end) => { if (used) tresoritUsed(); return go(end); } }); };
  const GO_ON = (token) => `To go on, call mail_change_draft with confirm_token "${token}" alone (valid for 10 minutes). It finishes this one draft and can do nothing else; no new window opens.`;
  const NOT_SENT = 'It has NOT been sent: the connector cannot send. The user reads it in Mail and sends it himself.';

  function heldLines(now, held, wrong, files = null) {
    const shown = files || held.files;
    const people = (l) => l.map((p) => p.address).join(', ') || 'nobody';
    return ['What the server holds now, read back by Mail Files:', `  Subject: ${held.subject || '(none)'}`, `  To: ${people(held.to)}`, ...(held.cc.length ? [`  Cc: ${people(held.cc)}`] : []), ...(held.bcc.length ? [`  Bcc (blind copy): ${people(held.bcc)}`] : []),
      `  Files: ${shown.length ? shown.map((f) => `${f.name} (${showSize(f.size)}${f.counted ? ', as Exchange counts it' : ''})`).join('; ') : 'none'}`, `  ${wrong.length ? `NOT AS IT SHOULD BE: ${wrong.join('; ')}` : 'All of it is as asked, and what was not named is as before'}.`];
  }
  // (1.5.1, decision 2 of 20 December 2026 and point B of the check of the plan) After every change, on every account: Mail's
  // own copy. Shown only when Mail lists the new version in Drafts by its Message-ID and, for a change of the text, its copy on this Mac
  // begins with the new text. And whether Mail still lists the old one. Both are said in the first lines, so that neither is sent from Mail
  // by mistake.
  async function after(w, subject, newId, deadline, { text, subjectChanged = false, files = [], soon = true, beside = '' } = {}) {
    const seen = newId ? await seenByMail(ctx, w.acc, newId, Math.max(500, Math.min(5000, deadline + 2500 - Date.now()))) : null; // (the reply must be out in time)
    const others = otherDrafts(ctx, w.acc, { subject, conversations: [w.m.conversation], notIds: [w.m.id, ...(seen ? [seen.id] : [])], notMessageIds: [w.m.messageId, ...(newId ? [newId] : [])] });
    const ownText = text !== undefined && text.trim();
    let copy = null;
    if (seen && ownText) { try { const l = ctx.store.load(seen); copy = l && l.raw && !l.partial ? readContent(l.raw, { maxMs: 3000 }).text : null; } catch { copy = null; } }
    const hasText = !ownText || (copy !== null && flat(copy).startsWith(flat(text).slice(0, 200)));
    // (Point B) The old one by its Message-ID among the drafts Mail lists, whatever its number there.
    let old = null; try { old = ctx.store.find({ account: w.acc.name, mailbox: 'drafts', limit: 5000 }).rows.find((r) => fold(r.messageId) === fold(w.m.messageId)) || null; } catch { old = null; }
    const look = 'To see whether it has: search the mailbox "drafts" for its subject, and read it with mail_read_message.';
    const first = [];
    if (!seen) first.push(`MAIL DOES NOT SHOW THE NEW VERSION YET. Do not send this draft from Mail until it does. It appears in Drafts when Mail next looks at the server (Mailbox > Synchronize asks Mail to). ${look}`);
    else if (!hasText) first.push(`MAIL DOES NOT SHOW THE NEW VERSION YET. Do not send this draft from Mail until it does. Mail lists it in Drafts as #${seen.id}, but its copy on this Mac does not hold the new text yet${copy === null ? ' (it is not downloaded yet)' : ''}. ${look}`);
    if (old) first.push(`MAIL STILL LISTS THE OLD VERSION (#${old.id}) IN DRAFTS: it is not to be sent, nor opened and saved. It leaves Drafts when Mail next looks at the server.`);
    const shown = seen && hasText ? `Mail shows the new version in Drafts as #${seen.id}${ownText ? ', with the new text' : subjectChanged && flat(seen.subject) === flat(subject) ? ', with the new subject' : ''}.` : '';
    // (1.5.2-rc.2, point 1) On Exchange: whether Mail's copy on this Mac holds the files of the new version, read from that copy only.
    const ofFiles = files.length && w.acc.kind === 'exchange' ? mailCopyLine(seen ? seen.id : null, files, seen ? lackedByMail(ctx, seen, files) : files, { soon, beside }) : '';
    return { seen, others: otherDraftLines(others), first, shown, copy: ofFiles };
  }

  // ---- iCloud and Google ----
  async function imapReply(w, at, p, version, r, deadline) {
    const { now } = at; const subject = p.change.subject === undefined ? now.subject : p.change.subject;
    const both = 'Both are in Drafts now: the old one and the new one.';
    const log = (what) => ctx.log('CHANGE DRAFT', `#${w.m.id} ${now.subject}`, `${w.acc.name}, by IMAP: ${Object.keys(p.change).join(', ')}; ${what}; not sent; approved in the window on the Mac`);
    if (r.stage === 'changed') { log('nothing done: the draft had changed'); throw new UserError('The draft has changed on the server since the preview (or is no longer there). Nothing was done. Ask again without a token to see it as it is now.'); }
    if (r.stage === 'not placed') { log(`nothing done: ${r.why}`); throw new UserError(`The draft was NOT changed: ${bare(r.why)}. The old one is in Drafts as it was. Nothing was sent.`); }
    if (r.stage === 'unknown') { log(`whether the new version was placed is not known: ${r.why}`); throw new UserError(`Whether the new version was placed is NOT known: it was handed to the server, and then ${bare(r.why)}. The old one (#${w.m.id}) is in Drafts as it was. Look in Drafts in Mail (after Mailbox > Synchronize) before asking again, so that there are not two. Nothing was sent.`); }
    if (r.withdrawn) { log(`the new version was placed, but ${r.why} (${r.wrong.join('; ')}); Mail Files moved it to "${now.trash}"${r.withdrawn === 'seen' ? '' : ' (not seen there)'}; the old one was left in Drafts as it was`); throw new UserError(`THE CHANGE WAS NOT MADE. The new version did not come back as it should (${r.wrong.join('; ')}), so Mail Files moved it to the Trash ("${now.trash}"), where it can be taken back${r.withdrawn === 'seen' ? '' : ' (it is gone from Drafts, but Mail Files did not find it in the Trash when it looked)'}. The old draft (#${w.m.id}) is in Drafts as it was. Nothing was sent.`); }
    if (r.wrong.length || (!r.held && r.stage !== 'done')) { log(`the new version was placed, but ${r.why}; the old one was left in Drafts${r.withdrawTried ? `; moving the new one to the Trash did not work (${r.withdrawWhy})` : ''}`); throw new UserError(`TWO DRAFTS ARE THERE NOW. The new version was placed, but ${r.why}${r.wrong.length ? ` (${r.wrong.join('; ')})` : ''}. So the old one (#${w.m.id}) was left in Drafts as it was, and not moved.${r.withdrawTried ? ` Mail Files tried to move the new version to the Trash, and that did not work (${bare(r.withdrawWhy)}).` : ''} Look at both in Mail before either is used. One that is not wanted goes to the Trash with mail_delete_messages. Nothing was sent.`); }
    let trash = `"${now.trash}"`;
    if (r.stage !== 'done' && !now.canMove && !r.why && deadline - Date.now() < MAIL_MOVE_NEEDS) { r.why = 'the time of this request ran out'; r.late = true; }
    if (r.stage !== 'done' && !now.canMove && !r.why) {
      const t = trashOfMail(w); trash = t.label;
      try { const x = await moveToTrash(w.m, t); if (x.moved.length) r.stage = 'done'; else r.why = x.failed ? x.error.message : 'Mail took the request, and Mail Files does not see the old version in the Trash'; } catch (e) { r.why = e.message; }
    }
    const x = await after(w, subject, version.messageId, deadline, { text: p.change.text, subjectChanged: p.change.subject !== undefined });
    const head = x.first.length ? [...x.first, ''] : [];
    if (r.stage === 'done') {
      log(`new version placed and read back, the old one moved to ${trash}${x.seen ? `; now #${x.seen.id}` : ''}`);
      return [...head, ...x.others, `The draft is changed, on the server of the account "${w.acc.name}". ${NOT_SENT}`, '', ...p.lines, '', `The new version is in "${now.folder}"; the old one was moved to the Trash (${trash}) and can be taken back from there. Nothing was erased.`, `${x.shown ? `${x.shown} ` : ''}The number #${w.m.id} no longer stands for this draft.`, '', ...heldLines(now, r.held || { subject, to: p.change.to || now.to, cc: p.change.cc || now.cc, bcc: p.change.bcc || now.bcc, files: [] }, [])].join('\n');
    }
    log(`new version placed and read back; the old one NOT moved to the Trash (${r.why})`);
    if (r.moveUnknown) return [`The new version of the draft is in Drafts. Whether the old one (#${w.m.id}) was moved to the Trash is NOT known: ${bare(r.why)}. Look in Drafts in Mail (after Mailbox > Synchronize) before either is sent, so that there are not two. ${NOT_SENT}`, '', ...head, ...x.others, ...(x.shown ? [x.shown] : [])].join('\n');
    const token = r.notSeen || (!now.canMove && !r.late) ? '' : goOnToken(async (d) => {
      if (!now.canMove) { await throughMail(w); return imapReply(w, at, p, version, { ...r, why: '', late: false }, d); }
      return imapReply(w, at, p, version, { ...r, why: '', ...(await finishMove(at.route, now, version.messageId, d)) }, d);
    });
    return [r.notSeen ? `LOOK FOR THE OLD VERSION: ${bare(r.why)}.` : `TWO DRAFTS ARE THERE NOW. The new version is in Drafts, but the old one (#${w.m.id}) was not moved to the Trash: ${bare(r.why)}. ${both} Only the new one is to be sent.`, '', ...head, ...x.others, ...(x.shown ? [x.shown] : []), NOT_SENT, ...(token ? ['', `${GO_ON(token)} Or the user moves the old one to the Trash, with mail_delete_messages.`] : r.notSeen ? [] : ['', 'Move the old one to the Trash with mail_delete_messages, with the user\'s yes.'])].join('\n');
  }
  async function changeImap(w, at, p, deadline) {
    const version = newVersion(at.now, p.change, at.route.user);
    if (!at.now.canMove) await throughMail(w);
    return imapReply(w, at, p, version, await changeByImap(at.route, at.now, p.change, version, deadline), deadline);
  }

  // ---- Exchange (1.5.1): a new version, and only then the old one to Deleted Items ----
  const goGraph = async (w, at, p, x, deadline, goingOn) => graphReply(w, at, p, await changeByGraph(x, deadline, { goingOn }), deadline);
  async function graphReply(w, at, p, x, deadline) {
    const { now } = at; const subject = p.change.subject === undefined ? now.subject : p.change.subject;
    const log = (what) => ctx.log('CHANGE DRAFT', `#${w.m.id} ${now.subject}`, `${w.acc.name}, through Microsoft Graph: ${Object.keys(p.change).join(', ')}; ${what}; not sent; approved in the window on the Mac`);
    const look = 'Look at both in Mail before either is used. One that is not wanted goes to the Trash with mail_delete_messages.';
    const why = bare(x.why);
    // (1.5.2-rc.4) A larger new version without a recipient: what came of the mark in its subject, and of its real subject.
    const sw = markWords(x.job, x.held, 'THE NEW VERSION');
    if (x.result === 'changed') { log('nothing done: the draft had changed'); throw new UserError('The draft has changed on the server since the preview (or is no longer there, or was saved again). Nothing was done. Ask again without a token to see it as it is now.'); }
    if (x.result === 'refused') { log(`nothing done: ${why}`); throw new UserError(`The draft is not changed: ${why}.${p.change.text !== undefined ? ' The subject, the recipients and the files can be changed all the same; the text is changed by hand in Mail, or the draft is made again with mail_create_draft and the old one moved to the Trash with mail_delete_messages.' : ''} Nothing was changed.`); }
    if (x.result === 'not placed') { log(`nothing done: ${why}`); throw new UserError(`The draft was NOT changed: ${why}. The old one is in Drafts as it was. Nothing was sent.`); }
    if (x.result === 'unknown') { log(`whether the new version was placed is not known: ${why}`); throw new UserError(`Whether the new version was placed is NOT known: it was handed to the server, and then ${why}. The old one (#${w.m.id}) is in Drafts as it was. Look in Drafts in Mail (after Mailbox > Synchronize) before asking again, so that there are not two. Nothing was sent.`); }
    if (x.result === 'amiss' && x.withdrawn) { log(`the new version was placed, but ${why} (${x.wrong.join('; ')})${sw.amiss ? sw.log : ''}; Mail Files moved it to Deleted Items${x.withdrawn === 'seen' ? '' : ' (not seen there)'}; the old one was left in Drafts as it was`); throw new UserError(`THE CHANGE WAS NOT MADE. The new version did not come back as it should (${x.wrong.join('; ')}), so Mail Files moved it to Deleted Items, where it can be taken back${x.withdrawn === 'seen' ? '' : ' (it is gone from Drafts, but Mail Files did not find it in Deleted Items when it looked)'}. The old draft (#${w.m.id}) is in Drafts as it was. Nothing was sent.${sw.amiss ? ` ${sw.why}` : ''}`); }
    if (x.result === 'amiss') { log(`the new version was placed, but ${why}${sw.amiss ? sw.log : ''}; the old one was left in Drafts${x.withdrawTried ? `; moving the new one to Deleted Items did not work (${x.withdrawWhy})` : ''}`); throw new UserError(`TWO DRAFTS ARE THERE NOW. ${sw.amiss ? `${sw.first[0]} ` : ''}The new version was placed, but ${why}${x.wrong.length ? ` (${x.wrong.join('; ')})` : ''}. So the old one (#${w.m.id}) was left in Drafts as it was, and not moved.${x.withdrawTried ? ` Mail Files tried to move the new version to Deleted Items, and that did not work (${bare(x.withdrawWhy)}).` : ''} ${look} Nothing was sent.`); }
    if (x.result === 'old changed') { log('the new version was placed and read back; the old one had changed meanwhile and was NOT moved'); return [`TWO DRAFTS ARE THERE NOW. The new version is in Drafts, but the old one (#${w.m.id}) changed on the server after the preview, so it was not moved. ${look}`, NOT_SENT].join('\n'); }
    if (x.result === 'left' || x.result === 'failed' || x.result === 'waited') {
      const done = ['the letter', ...(x.job ? x.job.done.map(stepWords) : [])]; const todo = x.job ? x.job.steps.map(stepWords) : [];
      if (x.result === 'waited') { log('the old one changed while the work waited; nothing more done'); return [`TWO DRAFTS ARE THERE NOW. The old one (#${w.m.id}) changed on the server while the work waited, so nothing more was done. The new version in Drafts is ${x.stage === 'move' ? 'finished and was read back' : `NOT finished (not done: ${todo.join('; ') || 'reading it back'})`}.${sw.still ? ` ${sw.still}` : ''} ${look}`, NOT_SENT].join('\n'); }
      log(`new version placed in part: done ${done.join('; ')}; not done ${todo.join('; ')}${x.result === 'failed' ? ` (${why})` : ' (time)'}${sw.still ? sw.log : ''}; the old one left in Drafts`);
      const token = x.result === 'left' ? goOnToken((d) => goGraph(w, at, p, x, d, true)) : '';
      return [`TWO DRAFTS ARE THERE NOW, AND THE NEW VERSION IS NOT FINISHED: it ${todo.some((t) => t === 'the recipients') ? 'has no recipients yet and ' : ''}is not to be sent like this.${sw.still ? ` ${sw.still}` : ''} The old one (#${w.m.id}) is in Drafts as it was. ${NOT_SENT}`, '', `Done: ${done.join('; ')}.`, `NOT done: ${todo.join('; ') || 'nothing more'}.`,
        x.result === 'failed' ? `Why it stopped: ${why}. The unfinished new version goes to the Trash with mail_delete_messages; the old one stays as it was.` : `Why it stopped: ${why || 'the time of one request ran out'}.`, ...(x.job ? LEFT_OUT(x.job) : []), ...(token ? ['', GO_ON(token)] : [])].join('\n');
    }
    const y = await after(w, subject, x.newMessageId, deadline, { text: p.change.text, subjectChanged: p.change.subject !== undefined, files: (x.held ? x.held.files : []).filter((f) => !f.inline).map((f) => f.name), soon: !sw.missed, beside: sw.beside });
    const copy = y.copy ? [y.copy] : [];
    const head = y.first.length ? [...y.first, ''] : [];
    if (x.result === 'done') {
      log(`new version placed and read back, the old one moved to Deleted Items${sw.log}${y.seen ? `; now #${y.seen.id}` : ''}`);
      const notAttached = x.job ? LEFT_OUT(x.job) : []; // (1.5.0-rc.2, point 4 of the check of rc.1: first, after what Mail shows)
      const total = (x.held ? x.held.files : []).reduce((n, f) => n + f.size, 0);
      return [...head, ...(notAttached.length ? [...notAttached, ''] : []), ...y.others, `The draft is changed, on the Exchange server of the account "${w.acc.name}". ${NOT_SENT}`, '', ...p.lines, '',
        'The new version is in "Drafts"; the old one was moved to Deleted Items and can be taken back from there. Nothing was erased.',
        ...(x.parts ? ['The new version was handed over in parts, because it is larger than Graph takes at once: first the letter, then the files one after another, and the recipients last.'] : []), ...(sw.note ? [sw.note] : []), ...(tooLargeToSend(total) ? [tooLargeToSend(total)] : []),
        ...(x.conversationNote ? [x.conversationNote] : []),
        ...(x.marksLost.length ? [`The server does not hold ${x.marksLost.length === 2 ? 'the two marks' : 'one of the two marks'} Mail puts on its drafts on the new version. Without them Mail was seen to leave a draft in Drafts after it had been sent: after sending, look whether it is still listed there, and delete it by hand if so.`] : x.marksUnknown ? ['The server did not say whether the two marks Mail puts on its drafts are on the new version: after sending, look whether the draft is still listed in Drafts, and delete it by hand if so.'] : []),
        `${y.shown ? `${y.shown} ` : ''}The number #${w.m.id} no longer stands for this draft.`, ...copy, '', ...heldLines(now, x.held, x.wrong, shownFiles(x))].join('\n');
    }
    log(`new version placed and read back; the old one NOT moved to Deleted Items (${why})`);
    if (x.result === 'move unknown') return [`The new version of the draft is in Drafts. Whether the old one (#${w.m.id}) was moved to Deleted Items is NOT known: ${why}. Look in Drafts in Mail (after Mailbox > Synchronize) before either is sent, so that there are not two. ${NOT_SENT}`, '', ...head, ...y.others, ...(y.shown ? [y.shown] : []), ...copy].join('\n');
    if (x.result === 'not seen') return [`LOOK FOR THE OLD VERSION: ${why}.`, '', ...head, ...y.others, ...(y.shown ? [y.shown] : []), ...copy, NOT_SENT].join('\n');
    const token = goOnToken((d) => goGraph(w, at, p, x, d, true));
    return [`TWO DRAFTS ARE THERE NOW. The new version is in Drafts, but the old one (#${w.m.id}) was not moved to Deleted Items: ${why}. Both are in Drafts now: the old one and the new one. Only the new one is to be sent.`, '', ...head, ...y.others, ...(y.shown ? [y.shown] : []), ...copy, NOT_SENT, '', `${GO_ON(token)} Or the user moves the old one to the Trash, with mail_delete_messages.`].join('\n');
  }

  tool('mail_change_draft', {
    title: 'Change a draft',
    description: 'Changes a draft that is there already, instead of making a second one beside it: its subject, its text, its recipients, its files. What is not named stays as it is, and a reply stays in its thread. It never sends. Only a message in Drafts, on an iCloud, Google or Exchange account whose credential is set (mail_set_credential); for another account the reply says what to do instead. Every time: call it once to get a preview and a token, show the preview to the user, wait for an explicit yes in the conversation, then call again with the same values and the token. A window then opens on the Mac; after the click there a new version is placed in Drafts and read back, and only then the old one is moved to the Trash (on Exchange to Deleted Items), where it can be taken back. If the new version does not come back as it should, Mail Files moves that new version to the Trash (on Exchange to Deleted Items) instead, and the old one stays as it was: the reply then begins THE CHANGE WAS NOT MADE. Where the server cannot move a message in one step (iCloud), both drafts stay instead, and the reply begins TWO DRAFTS ARE THERE NOW. The window is answered by the user, never by you. The reply says first whether Mail shows the new version yet and whether it still lists the old one: until Mail shows the new version, the draft is not to be sent from Mail; pass that on. It also says what the server holds afterwards and whether other drafts of the same conversation or subject are there, each with its kind: pass that on and ask the user whether both are meant. When a reply of this tool or of mail_create_draft gives a token to go on (its time ran out), call this tool with that confirm_token alone.',
    inputSchema: {
      draft: z.union([z.number(), z.string()]).optional().describe('The number of the draft (#12345), from a search in the mailbox "drafts". Not needed when going on with a token alone.'),
      subject: z.string().optional().describe('The new subject.'),
      body: z.string().optional().describe("The user's own text, as plain text, without a signature block. On a new draft it replaces the whole text; on a reply the text above the quote, on a forward the text above the forwarded message. When that place cannot be told, the change is refused."),
      to: z.union([z.string(), z.array(z.string())]).optional().describe('The complete new list of recipients, in the place of the old one. The same holds for cc and bcc; an empty list takes all of them out.'),
      cc: z.union([z.string(), z.array(z.string())]).optional(),
      bcc: z.union([z.string(), z.array(z.string())]).optional(),
      add_files: z.array(z.string()).optional().describe('Files on this Mac to add, named as for attachments in mail_create_draft, with the same rules for Tresorit.'),
      remove_files: z.array(z.string()).optional().describe('Files to take out of the draft, by their names in it.'),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes; or, alone, the token to go on with a request whose time ran out.'),
    }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, async (a, extra) => {
    const began = Date.now(); const end = began + REQUEST_MS - 6000;
    if (a.draft === undefined) {
      if (!a.confirm_token) throw new UserError('Give the number of the draft to change (draft).');
      const t = redeem(a.confirm_token, 'go-on', 'go-on');
      return t.preview.go(end);
    }
    const w = workOut(a);
    if (!a.confirm_token) return preview(w, await look(w, began + 35_000));
    const t = redeem(a.confirm_token, 'change-draft', w.key);
    const at = await look(w, began + 20_000);
    if (at.now.print !== t.preview.print) return preview(w, at, ['THE DRAFT HAS CHANGED SINCE THE PREVIEW (on the server, or saved again by Mail). Nothing was done. This is a new preview, of the draft as it is now:', '']);
    withOwn(at.now, t.preview.own); // (the same draft as in the preview: its print is the same)
    const p = plan(at.now, w.asked);
    await refuseOpen(at.now.subject);
    const asks = (how) => permission('mail_change_draft', `Change this draft?\n\nAccount: ${w.acc.name}\nDraft: ${(at.now.subject || '(no subject)').slice(0, 120)}\n\n${p.lines.map((l) => (l.length > 260 ? `${l.slice(0, 257)}...` : l)).join('\n')}\n\nClaude has asked the connector to do this. ${how} Nothing is sent.`, 'Do not change', 'Change', extra && extra.signal);
    // (The window may be answered late: with too little time left, nothing is begun, and the next request goes on after the same click.)
    const late = (go) => `The user chose "Change", but too little time was left in this request, so nothing has been changed yet.\n\n${GO_ON(goOnToken(go))}`;
    const again = (go) => async (deadline) => { const n = await look(w, deadline - 10_000); if (n.now.print !== at.now.print) throw new UserError('The draft has changed on the server since the preview. Nothing was done. Ask again without a token to see it as it is now.'); await refuseOpen(n.now.subject); return go(deadline); };
    if (at.now.way === 'imap') {
      if (!at.now.canMove) await throughMail(w);
      await asks(`A new version is placed in Drafts, and the old one is then moved to the Trash ("${at.now.trash}"), where it can be taken back. Nothing is erased.`);
      const go = (deadline) => changeImap(w, at, p, deadline);
      return end - Date.now() < 7000 ? late(again(go)) : go(end);
    }
    await asks('A new version is placed in Drafts, and the old one is then moved to Deleted Items, where it can be taken back. Nothing is erased.');
    const x = graphJob(at.now, p.change, mailLook(ctx, w.acc)); const go = (deadline) => goGraph(w, at, p, x, deadline, false);
    return end - Date.now() < 9000 ? late(again(go)) : go(end);
  });
  return { goOnToken, GO_ON };
}
