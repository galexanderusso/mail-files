// The acting half: drafts, read and flag marks, moving, and moving to the Trash. Each of these is done by Mail
// itself, asked through the one door in lib/mailapp.js, one small request at a time. Nothing here sends mail, and
// nothing here writes to Mail's store. Moving, deleting and creating a mailbox need a click in the connector's
// own window on this Mac, after a preview.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { UserError } from '../lib/errors.js';
import { testSetting } from '../lib/config.js';
import { needWhole, fetchOne, REQUEST_MS } from '../core/fetch.js';
import { coveredBoxes } from '../core/background.js';
import { matchBoxes, closestNames, showBoxName, mailboxKind } from '../lib/store.js';
import { readContent, showPeople, showSize, quotedForm, firstLineEmpty, oneLine } from '../lib/content.js';
import { partBytes, parseAddresses } from '../lib/mime.js';
import { attachmentFileName, freshName, cleanName } from '../lib/places.js';
import { showLongDate } from '../lib/render.js';
import { messageTarget, SWITCH_OFF, SwitchOff, MailBusy } from '../lib/mailapp.js';
import { WINDOW_SECONDS } from '../lib/confirm.js';
import { windowRules, makeByWindow, REQUEST_SECONDS, showTimes } from '../lib/newmailbox.js';
import { deleteWindowRules, deleteByMenu, showDeleteTimes } from '../lib/deletemailbox.js';
import { readIds, readPeople, plural, showDate } from '../core/show.js';
import { draftRoute, placeOnServer, goOnLarger, seenByMail, serverLines } from '../core/serverdraft.js';
import { noteDeleted, deletedOn, forgetDeleted } from '../core/deleted.js';
import { otherDrafts, otherDraftLines } from '../core/otherdrafts.js';
import { lackedByMail } from '../core/mailcopy.js';
import * as graphApi from '../lib/graph.js';
import registerChange from './changedraft.js';
import { stepWords, markWords, LEFT_OUT } from '../core/draftchange.js';

export const CAP = 50; // messages per request for marks, moves and deletes
export const SWITCH_ON_LINE = 'Claude Helper (Plugin) is switched on: programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data Access when you are not making folders on the Exchange account or deleting mailboxes.';
// (Remark 1 of the check of rc.11: when the switch cannot be read, the reminder is given as well, worded for a switch that may be on.)
export const SWITCH_UNKNOWN_LINE = 'Mail Files could not tell whether Claude Helper (Plugin) is switched on. If it is, programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data Access when you are not making folders on the Exchange account or deleting mailboxes.';
const CHANGES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idList = z.array(z.union([z.number(), z.string()]));
const short = (m) => `#${m.id} ${showDate(m.received)} ${m.fromName || m.fromAddress}: ${m.subject || '(no subject)'}`;
const refOf = (box) => [box.account.local ? '' : box.account.id, box.path];
// Files taken from Tresorit for one draft: at most so many, and so much together (revision 3 of the brief).
const TRESORIT_MOST = 10; const TRESORIT_BYTES = 25_000_000;
const DRAFT_FONT = 'Tahoma'; const DRAFT_SIZE = 15; // the standard font for drafts, decided on 27 November 2026

// The texts and copied attachments handed to Mail for drafts are kept for a day (Mail may still be reading them) and
// then cleared away: when the connector starts, and whenever a draft is made.
export function clearOutgoing(dataDir) {
  const root = path.join(dataDir, 'outgoing');
  try { for (const n of fs.readdirSync(root)) { const p = path.join(root, n); if (Date.now() - fs.statSync(p).mtimeMs > 24 * 3_600_000) fs.rmSync(p, { recursive: true, force: true }); } } catch { /* none yet */ }
}

export default function register(ctx, tool) {
  // ---- Plainer words when Mail is busy ----------------------------------------------------------------------------
  // The small question asked of Mail before every draft and change brings back how many pieces of background work
  // Mail has under way. When the request that follows runs out of time or is refused, the reply says so. Nothing
  // more is asked of Mail for this, and it does not claim to know what the work is (rebuilding is one example).
  let background = 0;
  const ready = async () => { const r = await ctx.mail.ready(); background = Number(r && r.background) || 0; return r; };
  const request = async (script, args, options) => {
    try { return await ctx.mail.request(script, args, options); } catch (e) {
      if (background > 0 && e instanceof UserError && !/background work at the moment/.test(e.message)) e.message += ` Mail is busy with background work at the moment: it reported ${plural(background, 'piece')} of work just before this request (for example downloading, or rebuilding its mailboxes). Try again when Mail is at rest.`;
      throw e;
    }
  };

  // ---- What must hold before Mail is asked for anything -----------------------------------------------------------
  // The acting half is off until the self-check with Mail has passed on this Mac for this version and this macOS,
  // and then only for the accounts in which Mail was seen to know the messages under the connector's names.
  function requireChecked(what, accounts) {
    const mark = ctx.acting();
    if (!mark) throw new UserError(`${what} is switched off: the self-check with Mail has not passed on this Mac for this version (or macOS has been updated since). Run mail_preflight with with_mail set to true while Mail is open. It asks Mail a few questions and changes nothing. Until it passes the connector only reads.`);
    for (const acc of accounts) {
      if (acc.off) throw new UserError(`The account "${acc.name}" is switched off in Mail on this Mac and is not covered here.`);
      if (acc.removed) throw new UserError(`${what} is not available for the account "${acc.name}": it was removed from Mail on this Mac, and its mail is in Mail's store only. It is read only and never changed. Nothing was asked of Mail.`);
      if (!mark.accounts.includes(acc.id) && !(acc.local && mark.accounts.includes('local'))) throw new UserError(`${what} is not available for the account "${acc.name}": in the self-check, Mail did not recognise its messages under the names the connector has for them. Nothing was asked of Mail. mail_connector_status shows the accounts for which it is available.`);
    }
  }
  // (1.4.0-rc.3, point 3) Messages scheduled with Send Later, and the mailbox Mail keeps them in: left alone, and refused
  // before any preview or window. By the mailbox itself, or by the name given for it (with or without its account).
  const LEFT_ALONE = 'Mail Files leaves messages scheduled with Send Later alone. To cancel or change one, open Send Later in Mail and do it there by hand.';
  const isLater = (box) => mailboxKind(box.segments.slice(0, 1)) === 'scheduled';
  function namesLater(name) {
    const p = String(name || '').split('/').map((x) => x.trim()).filter(Boolean);
    if (p.length > 1 && ctx.store.mailboxes().accounts.some((a) => plainName(a.name) === plainName(p[0]))) p.shift();
    return mailboxKind(p.slice(0, 1)) === 'scheduled';
  }
  function refuseLater(rows, boxes = [], names = []) {
    const held = rows.filter((m) => isLater(m.mailbox));
    if (held.length) throw new UserError(`${LEFT_ALONE} Scheduled: ${held.map((m) => `#${m.id}`).join(', ')}. Nothing was changed, and nothing was asked of Mail.`);
    if (names.some(namesLater) || boxes.some(isLater)) throw new UserError(`${LEFT_ALONE} Nothing was changed, and nothing was asked of Mail.`);
  }
  // (1.4.0-rc.4) The name itself is not given to a mailbox at the top level of an account: it is Mail's own.
  const LATER_NAME = (n) => `"${n}" is the name of the mailbox in which Mail itself keeps messages scheduled with Send Later, and Mail Files would leave a mailbox of that name alone from then on. Choose another name, or make it inside another mailbox. Nothing was asked of Mail.`;
  const boxesByKind = (acc, kind) => acc.mailboxes.filter((b) => b.kind === kind);
  // On an Exchange account nothing is moved into a mailbox the server does not have. The sign is in Mail's own
  // index: for every folder of such an account Mail keeps the server's identifier of that folder. A mailbox that a
  // script made there had none, was not on the server, and messages moved into it left Mail's view while they
  // stayed where they were on the server (findings 18 and 19 of the tests on real mail). Whoever made the mailbox.
  function requireOnServer(boxes) {
    for (const b of boxes) {
      // (1.1.2, finding 23 for iCloud, Google and other IMAP accounts) Not into an entry left in Mail's index.
      if (b.account.scheme !== 'ews' && b.listed === false) throw new UserError(`Nothing is moved into "${b.label}": it is an entry left in Mail's index that Mail does not show (it did not show it when the self-check with Mail asked). There is nothing to remove in Mail. Nothing was asked of Mail.`);
      if (b.account.scheme !== 'ews' || b.onServer === true) continue;
      if (b.onServer == null) throw new UserError(`Nothing is moved on the Exchange account "${b.account.name}": Mail's index on this Mac does not hold the table in which Mail keeps the server's identifier of each mailbox (its layout is not the one this version knows), so the connector cannot make sure that the mailbox is on the server. Nothing was asked of Mail.`);
      if (b.listed === false) throw new UserError(`Nothing is moved into "${b.label}": it is an entry left in Mail's index after the folder was deleted on the Exchange server (Mail did not show it when the self-check with Mail asked), so the server does not have it. There is nothing to remove in Mail. Nothing was asked of Mail.`);
      throw new UserError(`Nothing is moved into "${b.label}": Mail on this Mac shows this mailbox, but it holds no identifier of the Exchange server for it, so the mailbox is not on the server. (A mailbox that a program made on an Exchange account is like that.) A message moved into it would disappear from view in Mail and stay where it was on the server. Remove this mailbox by hand in Mail and make a new one by hand (menu Mailbox, New Mailbox); the connector can then move messages into that one. Nothing was asked of Mail.`);
    }
  }
  // Mailboxes made through the connector since it started. Mail writes a new, empty mailbox into its index only
  // after some minutes (seen on real mail), and until then the connector, which reads that index, cannot see it.
  const madeBoxes = new Map();
  // (1.1.0, finding 24) Those of them that have since been seen in Mail's index. Once seen, a mailbox that is missing
  // from the index is reported as missing, and not as one that Mail lists late.
  const seenMade = new Set();
  const plainName = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^\/+|\/+$/g, '');
  const agoOf = (t) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'less than a minute ago' : `${plural(m, 'minute')} ago`; };
  const madeAgo = (acc, name) => { const k = `${acc.id}/${plainName(name)}`; const t = madeBoxes.get(k); if (!t || seenMade.has(k) || Date.now() - t > 30 * 60_000) return ''; return agoOf(t); };
  const madeAndSeen = (acc, name) => { const k = `${acc.id}/${plainName(name)}`; const t = madeBoxes.get(k); return t && seenMade.has(k) ? agoOf(t) : ''; };
  // (1.4.0-rc.4, finding k) Those made on the Exchange server through Microsoft Graph: Mail does not show them at once either.
  const madeOnServer = new Set();
  const rememberMade = (acc, name, onServer = false) => { const k = `${acc.id}/${plainName(name)}`; madeBoxes.set(k, Date.now()); seenMade.delete(k); if (onServer) madeOnServer.add(k); else madeOnServer.delete(k); deletedBoxes.delete(k); forgetDeleted(ctx, acc.id, name); }; // (1.5.0) one of that name deleted earlier no longer stands in its way
  // (1.3.0) Mailboxes deleted through the connector since it started. Mail's index can keep a deleted mailbox for a
  // while (seen on Google); meanwhile no tool here uses it.
  const deletedBoxes = new Map();
  const rememberDeleted = (acc, name) => deletedBoxes.set(`${acc.id}/${plainName(name)}`, Date.now());
  const deletedAgo = (acc, name) => { const t = deletedBoxes.get(`${acc.id}/${plainName(name)}`); return t && Date.now() - t < 30 * 60_000 ? agoOf(t) : ''; };
  // (1.5.2, the note for 1.5.2) The folders Mail Files made on an Exchange server through Microsoft Graph, kept for 30 minutes in its
  // data folder, so that every copy of the connector knows them: the account, the path, the identifier Graph gave for the folder, the
  // folder Graph named as its parent, the time. A folder inside one of them, and a move into one, need not wait for Mail's index.
  const RECORD_MS = 30 * 60_000;
  const recordFile = path.join(ctx.dataDir, 'folders-made.json');
  const recorded = () => { try { return JSON.parse(fs.readFileSync(recordFile, 'utf8')).filter((r) => r && Date.now() - r.when < RECORD_MS); } catch { return []; } };
  function record(acc, full, made) {
    const list = recorded().filter((r) => !(r.account === acc.id && plainName(r.path) === plainName(full)));
    list.push({ account: acc.id, path: full, id: String(made && made.id || ''), parent: String(made && made.parentFolderId || ''), when: Date.now() });
    try { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(recordFile, JSON.stringify(list)); } catch { /* then Mail's index is waited for, as before 1.5.2 */ }
  }
  // The entry for a mailbox named so, by its path (with or without the account) or by its last name alone, while Mail's index holds no
  // real mailbox of that path, or holds the very folder Graph made (by its identifier): then `box` is that mailbox. Another folder of that
  // path in Mail's index, under another identifier: no entry, and the mailbox is found as before 1.5.2.
  function fromRecord(acc, name) {
    if (acc.kind !== 'exchange') return null;
    const want = plainName(String(name || '').split('/').map((x) => x.trim()).filter(Boolean).join('/'));
    if (!want) return null;
    const mine = recorded().filter((x) => x.account === acc.id && x.id);
    let hit = mine.filter((x) => plainName(x.path) === want || plainName(`${acc.name}/${x.path}`) === want);
    if (!hit.length && !want.includes('/') && !acc.mailboxes.some((b) => plainName(b.segments[b.segments.length - 1]) === want && !leftOver(b))) hit = mine.filter((x) => plainName(x.path.split('/').pop()) === want);
    if (hit.length !== 1) return null;
    const r = hit[0];
    const listed = realFirst(acc.mailboxes.filter((b) => sameName(b.path, r.path))).filter((b) => !leftOver(b));
    const box = listed.find((b) => b.serverId && graphForm(b.serverId) === r.id) || null;
    if (listed.length && !box) return null;
    return { ...r, box, ago: agoOf(r.when) };
  }
  // A mailbox of the record that Mail does not list yet, in the shape the tools use, with the entry beside it.
  const recordedBox = (acc, r) => ({ account: acc, path: r.path, segments: r.path.split('/'), label: `${acc.name}/${r.path}`, id: `made:${r.id}`, kind: '', recorded: r });
  const notListedYet = (r) => `made by Mail Files ${r.ago} on the Exchange server; Mail does not list it yet`;
  // (1.5.0, point 2 of the list) An entry left in Mail's index after the folder itself was deleted: Mail did not show it when
  // the self-check asked, or Mail Files deleted it; also while a folder of its name, just made anew on the server, is not in Mail yet. Not such
  // an entry: one Mail shows although the server does not have it.
  const anewOnServer = (b) => b.account.scheme === 'ews' && b.onServer === false && madeOnServer.has(`${b.account.id}/${plainName(b.path)}`) && Boolean(madeAgo(b.account, b.path));
  const leftOver = (b) => Boolean(deletedAgo(b.account, b.path)) || anewOnServer(b) || (b.account.scheme === 'ews' ? b.onServer === false && (b.listed === false || Boolean(deletedOn(ctx, b))) : b.listed === false);
  // Of several mailboxes of one name the real one, never a left-over entry beside it.
  const realFirst = (list) => { const real = list.filter((b) => !leftOver(b)); return real.length ? real : list; };
  const leftOverWords = (b) => `"${b.label}" in Mail's index is only a left-over: ${deletedOn(ctx, b) ? `the folder was deleted by Mail Files on ${deletedOn(ctx, b)}` : deletedAgo(b.account, b.path) ? `the mailbox was deleted through Mail Files ${deletedAgo(b.account, b.path)}` : 'Mail did not show it when the self-check with Mail asked'}`;
  function findAccount(name) {
    const { accounts } = ctx.store.mailboxes();
    const f = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = f(name);
    let hit = accounts.filter((a) => f(a.name) === want || f(a.id) === want || f(a.user) === want);
    if (!hit.length) hit = accounts.filter((a) => f(a.name).includes(want) || f(a.user).includes(want));
    if (!hit.length) throw new UserError(`No account named "${name}". The accounts are: ${accounts.filter((a) => !a.off).map((a) => a.name).join('; ')}.`);
    if (hit.length > 1) throw new UserError(`"${name}" fits more than one account: ${hit.map((a) => a.name).join('; ')}. Give the full name.`);
    return hit[0];
  }
  // (1.1.0) `notes`: a list to which a sentence is added when the mailbox was found under another name than the
  // one given (blanks at its start or end, or the identifier of an Exchange folder): the reply passes it on.
  function findBox(acc, name, notes = []) {
    const f = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = f(name).replace(/^\/+|\/+$/g, '');
    let hit = acc.mailboxes.filter((b) => f(b.path) === want || f(b.label) === want);
    if (!hit.length) hit = acc.mailboxes.filter((b) => f(b.segments[b.segments.length - 1]) === want);
    if (!hit.length) hit = acc.mailboxes.filter((b) => b.kind === want);
    if (!hit.length) { const m = matchBoxes(acc.mailboxes, name); hit = m.hit; if (m.note && hit.length === 1) notes.push(`The mailbox was ${m.note}.`); }
    // (1.5.0) The real mailbox, never a left-over entry of the same name; and while only such an entry stands for a mailbox just
    // made anew, Mail has not taken in the new one yet, and that is what is said.
    hit = realFirst(hit);
    const anew = hit.length === 1 && leftOver(hit[0]) && madeAgo(acc, hit[0].path) ? hit[0].path : '';
    if (anew) { hit = []; name = anew; }
    for (const b of hit) if (!leftOver(b)) seenMade.add(`${acc.id}/${plainName(b.path)}`);
    if (hit.length === 1 && deletedAgo(acc, hit[0].path)) throw new UserError(`"${hit[0].label}" was deleted through Mail Files ${deletedAgo(acc, hit[0].path)}. Mail's index still lists it for a while; Mail Files does not use it. Nothing was asked of Mail.`);
    // (1.4.0-rc.4, finding l) And for as long as it stays there, when it was deleted through Microsoft Graph.
    if (hit.length === 1 && deletedOn(ctx, hit[0])) throw new UserError(`"${hit[0].label}" was deleted by Mail Files on ${deletedOn(ctx, hit[0])}, on the Exchange server. It is only left in Mail's index; Mail Files does not use it, and there is nothing to remove in Mail. Nothing was asked of Mail.`);
    if (!hit.length && madeAndSeen(acc, name)) throw new UserError(`The account "${acc.name}" has no mailbox named "${name}" in Mail's index any more. It was made through the connector ${madeAndSeen(acc, name)} and Mail's index listed it afterwards; it has been removed or renamed since (on the server, or in Mail). Nothing was changed. Its mailboxes are: ${acc.mailboxes.map((b) => b.path).join('; ')}.`);
    if (!hit.length && madeAgo(acc, name)) throw new UserError(`The mailbox "${name}" was created through the connector ${madeAgo(acc, name)}, and Mail has not written it into its index yet, so the connector cannot see it. Nothing is wrong, and nothing was changed. ${acc.kind === 'google' ? "Mail's index was seen to show a new mailbox on a Google account only after Mail had been quit and opened again: quit Mail, open it again, and then ask again. (Mail Files never quits or starts Mail. The mailbox shows in Mail itself at once.)" : madeOnServer.has(`${acc.id}/${plainName(name)}`) ? 'It was made on the Exchange server through Microsoft Graph: Mail shows it after its next look at the server. Try again in a few minutes.' : 'Try again in a few minutes. (Mail lists a new, empty mailbox late. It shows in Mail itself at once.)'}`);
    if (!hit.length && renamedLater(acc, name)) throw new UserError(renamedLater(acc, name));
    if (!hit.length) { const close = closestNames(acc.mailboxes, name); throw new UserError(`The account "${acc.name}" has no mailbox named "${name}".${close.length ? ` The closest names: ${close.join('; ')}.` : ''} mail_list_accounts shows all of them. (mail_create_mailbox makes a new one.)`); }
    if (hit.length > 1) throw new UserError(`"${name}" fits more than one mailbox of "${acc.name}": ${hit.map((b) => showBoxName(b.path)).join('; ')}. Give the full name, exactly.`);
    return hit[0];
  }
  // (1.1.0) Renames of Exchange folders handed over to the Microsoft 365 connector, kept in the data folder so that
  // every copy of the connector knows them, for an hour: while Mail has not caught up with one, the folder is still
  // listed under its old name, and a request by the new name is told so.
  const renamesFile = path.join(ctx.dataDir, 'renames-handed.json');
  const handedRenames = () => { try { return JSON.parse(fs.readFileSync(renamesFile, 'utf8')).filter((r) => Date.now() - r.when < 3600_000); } catch { return []; } };
  function noteHanded(acc, box, newName) {
    const list = handedRenames().filter((r) => !(r.account === acc.id && r.serverId === box.serverId));
    list.push({ account: acc.id, serverId: box.serverId, old: box.path, wanted: [...box.segments.slice(0, -1), newName].join('/'), when: Date.now() });
    try { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(renamesFile, JSON.stringify(list)); } catch { /* the reply still says it */ }
  }
  function renamedLater(acc, name) {
    const want = plainName(name).split('/').map((x) => x.trim()).join('/');
    for (const r of handedRenames()) {
      if (r.account !== acc.id) continue;
      const w = plainName(r.wanted).split('/').map((x) => x.trim()).join('/');
      if (want !== w && want !== w.split('/').pop()) continue;
      const still = acc.mailboxes.find((b) => b.serverId === r.serverId);
      if (still && !sameName(still.path, r.wanted)) return `Mail has not caught up with a rename yet: the folder renamed to "${r.wanted}" through the Microsoft 365 connector is still listed in Mail's index as ${showBoxName(still.label)}. Try again in a few minutes, or name it by its present name or by its identifier (${graphForm(r.serverId)}).`;
    }
    return '';
  }
  ctx.store.renamedSays = (name, list) => { const accs = [...new Set(list.map((b) => b.account))]; for (const acc of accs) { const t = renamedLater(acc, name); if (t) return t; } return ''; };
  // Waits a moment for Mail to write a change into its index, then says whether the connector can see it.
  async function seen(test, ms = 4000) {
    const until = Date.now() + (ctx.scratch ? 0 : ms); // (the self-check's stand-in for Mail changes nothing, so there is nothing to wait for)
    for (;;) {
      try { ctx.store.refresh({ force: true }); if (test()) return true; } catch { /* looked at again */ }
      if (Date.now() > until) return false;
      await sleep(300);
    }
  }

  // ---- Permission: a preview, a token, then a click in the connector's own window ---------------------------------
  const tokens = new Map();
  function issue(kind, key, preview) {
    for (const [t, v] of tokens) if (v.expires < Date.now()) tokens.delete(t);
    const token = crypto.randomBytes(6).toString('hex');
    tokens.set(token, { kind, key, preview, expires: Date.now() + 10 * 60_000 });
    return token;
  }
  function redeem(token, kind, key) {
    const t = tokens.get(String(token || ''));
    if (!t || t.expires < Date.now()) throw new UserError('This confirmation token is not valid (any more). Call the tool again without a token to get a fresh preview, show it to the user, and use the new token.');
    if (t.kind !== kind || t.key !== key) throw new UserError('This confirmation token belongs to a different request (other messages or another place). Nothing was done. Call the tool again without a token to get a preview of exactly what is asked now.');
    tokens.delete(String(token));
    return t;
  }
  async function permission(name, message, keep, action, signal) {
    if (!ctx.windowAvailable()) throw new UserError('The permission window cannot be shown on this computer, so nothing was done.'); // (every refusal is written to the log where the tools are registered)
    // (Finding 20: a request stopped in the Claude app was seen not to reach the connector, so the window says
    // itself what to do then. The button is named as it stands in this window.)
    const closes = `This window closes by itself after ${WINDOW_SECONDS} seconds. If you have stopped the request in Claude, choose ${keep === 'Keep' ? keep : `"${keep}"`}.`;
    // (While the switch for Claude Helper (Plugin) is on, a program could press the button of this window itself.
    // The user is told so in the window, every time: decided on 29 November 2026, in place of Touch ID. When
    // the switch cannot be read, the user is told that it may be on.)
    const sw = await ctx.mail.switchState();
    const reminder = sw === 'on' ? `\n\n${SWITCH_ON_LINE}` : sw === 'off' ? '' : `\n\n${SWITCH_UNKNOWN_LINE}`;
    const answer = await ctx.ask(`${message}${reminder}\n\n${closes}`, keep, action, { signal });
    if (answer === 'yes') return;
    if (answer === 'no') throw new UserError(`The user chose "${keep}" in the window on the Mac. Nothing was changed.`);
    if (answer === 'stopped') throw new UserError('The request was stopped in the Claude app while the window was open. The window was closed. Nothing was changed.');
    throw new UserError(`There was no answer in the window on the Mac within ${WINDOW_SECONDS} seconds, or the window was closed. Nothing was changed. (It can only be answered at the Mac itself. Ask again when the user is at the Mac.)`);
  }
  // (1.4.0, Part 2 item 18) When Mail Files had opened Mail's main window before asking, the reply after "Keep", no
  // answer or a stopped request says so as well: that window stays open.
  async function permissionAfterOpening(openedAt, ...args) {
    try { await permission(...args); } catch (e) {
      if (openedAt && e instanceof UserError) throw new UserError(`${e.message} Mail Files had opened Mail's main window before asking (Mail had none open); that window stays open.`);
      throw e;
    }
  }
  const listFor = (rows, max = 12) => rows.slice(0, max).map((m) => `- ${showDate(m.received).slice(0, 10)}  ${(m.fromName || m.fromAddress).slice(0, 40)}: ${(m.subject || '(no subject)').slice(0, 70)}`).join('\n') + (rows.length > max ? `\n... and ${rows.length - max} more (the full list was shown in the conversation)` : '');
  const groupLabels = (rows) => [...new Set(rows.map((m) => m.mailboxLabel))];

  // ---- Drafts ---------------------------------------------------------------------------------------------------
  function outgoingFolder() {
    const root = path.join(ctx.dataDir, 'outgoing');
    clearOutgoing(ctx.dataDir);
    const dir = path.join(root, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${crypto.randomBytes(3).toString('hex')}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  const quote = (text) => text.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
  const entriesFor = (kind, list) => list.map((p) => `${kind}:${p.address}${p.name ? `\t${p.name}` : ''}`);
  function readRecipients(value, what) {
    const out = [];
    for (const item of readPeople(value)) {
      const parsed = parseAddresses(item);
      if (!parsed.length || parsed.some((p) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.address))) throw new UserError(`"${item}" (${what}) is not an e-mail address. Recipients are given as addresses, for example ana@example.com or Ana Souza <ana@example.com>.`);
      out.push(...parsed);
    }
    return out;
  }

  // What Mail had saved of a draft when the connector looked: read from the draft's own file, not from what was
  // asked. Mail on current versions of macOS keeps text from a script in its "quoted" form, and it was seen to
  // save a draft without what it had been handed, with no error (finding 15 of the tests on real mail). Mail also
  // saves a draft again by itself some minutes later, so this is the draft as it was at that moment.
  const QUOTED_MEANS = 'Mail on this version of macOS keeps text that a program hands it in its "quoted" form, and sends it so; the connector cannot go round that. In Apple Mail the letter looks like ordinary text. In the plain-text version that Mail sends, every line begins with ">"; some mail servers write that version anew on the way out, others do not. A mail program that does not honour the formatting may show the text indented. For a letter that must arrive clean, paste the text into a new message in Mail instead of sending this draft. Tell the user this before he sends it.';
  function lookAtDraft(found, asked) {
    let loaded = null; try { loaded = ctx.store.load(found); } catch { loaded = null; }
    if (!loaded) return null;
    const c = readContent(loaded.raw);
    const have = new Set([...c.to, ...c.cc, ...c.bcc].map((p) => String(p.address || '').toLowerCase()));
    const people = asked.people.filter((a) => !have.has(a.toLowerCase()));
    const names = c.attachments.map((x) => String(x.name || '').normalize('NFC').toLowerCase());
    const files = asked.files.filter((n) => !names.includes(n.normalize('NFC').toLowerCase()));
    // (The connector's own reading shows a quotation with ">" before each line: those marks are left out here.)
    const flat = (t) => String(t || '').split('\n').map((l) => l.replace(/^(\s*>)+ ?/, '')).join(' ').replace(/\s+/g, ' ').trim();
    const probe = flat(asked.text.split('\n').find((l) => l.trim()) || '').slice(0, 80);
    return { people, files, text: !probe || flat(c.text).includes(probe), quoted: quotedForm(loaded.raw), empty: firstLineEmpty(loaded.raw), asked };
  }
  function draftLines(look) {
    const a = look.asked; const n = a.people.length; const f = a.files.length;
    return ['What Mail had saved when the connector looked (Mail saves a draft again by itself, so this is the draft as it was at that moment):',
      `  Recipients: ${!n ? 'none were asked for' : look.people.length ? `NOT ALL THERE. Missing: ${look.people.join(', ')}` : `all ${n} there`}.`,
      `  Attached files: ${!f ? 'none were asked for' : look.files.length ? `NOT ALL THERE. Missing: ${look.files.join(', ')}` : `all there (${f})`}.`,
      `  Text: ${look.text ? 'there' : 'NOT THERE'}.`,
      `  First line: ${look.empty ? 'EMPTY. Mail puts an empty line above the text it was handed (part of its "quoted" form; the connector cannot leave it out). Delete it in Mail before the draft is sent.' : 'the text begins on it.'}`,
      `  Form: ${look.quoted ? `IN MAIL'S "QUOTED" FORM. ${QUOTED_MEANS}` : 'ordinary text (not in Mail\'s "quoted" form).'}`];
  }

  // The files named for a draft, each allowed by lib/places.js.
  function takeFiles(names) {
    const files = names.map((f) => ctx.places.file(f));
    // Files that lie inside Tresorit: each named exactly and allowed by lib/places.js; and not too many or too much.
    const fromTresorit = files.filter((f) => f.tresorit);
    if (fromTresorit.length > TRESORIT_MOST) throw new UserError(`${fromTresorit.length} files from Tresorit were named for this draft. At most ${TRESORIT_MOST} are attached in one draft, so nothing was attached and no draft was made.`);
    const tresoritBytes = fromTresorit.reduce((n, f) => n + f.size, 0);
    if (tresoritBytes > TRESORIT_BYTES) throw new UserError(`The files from Tresorit named for this draft are ${showSize(tresoritBytes)} together. At most ${Math.round(TRESORIT_BYTES / 1e6)} MB are attached from Tresorit in one draft, so nothing was attached and no draft was made.`);
    return files;
  }
  // (1.4.0, restructuring) A draft in three steps: work out what is asked (the kind, the recipients, the files and
  // their rules, the original by its number and its Message-ID, the account, the self-check gate); place it (until
  // 1.4.0 always by Mail's scripting); and report on it (the read-back from Mail's index and the reply).
  async function workOutDraft(a) {
    const kind = a.kind;
    const body = String(a.body ?? '').replace(/\r\n?/g, '\n');
    if (!body.trim() && kind !== 'forward') throw new UserError('The draft has no text.');
    const to = readRecipients(a.to, 'to'); const cc = readRecipients(a.cc, 'cc'); const bcc = readRecipients(a.bcc, 'bcc');
    const files = takeFiles(a.attachments || []);
    const fromTresorit = files.filter((f) => f.tresorit);
    let orig = null; let content = null; let loaded = null; let account; let fetchedOrig = '';
    if (kind === 'new') {
      if (!a.account) throw new UserError('Name the account to write from (account). mail_list_accounts shows the accounts.');
      if (!to.length) throw new UserError('A new draft needs at least one recipient (to).');
      if (!String(a.subject || '').trim()) throw new UserError('A new draft needs a subject.');
      account = findAccount(a.account);
    } else {
      if (a.message == null) throw new UserError(`Give the number of the message to ${kind === 'forward' ? 'forward' : 'reply to'} (message).`);
      orig = ctx.store.get(readIds(a.message, 1)[0]);
      if (!orig.mailbox) throw new UserError(`The mailbox of message #${orig.id} is not known, so Mail cannot be asked about it.`);
      // (1.1.0) Brought down first if Mail has not downloaded it, within half a minute: the draft itself needs time too.
      fetchedOrig = await needWhole(ctx, orig, `a ${kind.replace('_', ' ')} draft`, Date.now() + 25_000);
      loaded = ctx.store.load(orig);
      if (!loaded) throw new UserError(`Message #${orig.id} is NOT ON THIS MAC (Mail has not downloaded it), so its text cannot be quoted. Open it in Mail first; Mail then downloads it.${fetchedOrig ? ` ${fetchedOrig}` : ''}`);
      content = readContent(loaded.raw);
      account = kind === 'forward' && a.account ? findAccount(a.account) : orig.mailbox.account;
      if (kind === 'forward' && !to.length) throw new UserError('A forward needs at least one recipient (to).');
    }
    if (account.local) throw new UserError('A draft cannot be written from "On My Mac": name a mail account.');
    requireChecked('Creating drafts', orig && kind !== 'forward' ? [orig.mailbox.account] : [account]);
    return { a, kind, body, to, cc, bcc, files, fromTresorit, orig, content, loaded, account, fetchedOrig };
  }
  async function placeByMail(w) {
    const { a, kind, body, to, cc, bcc, files, orig, content, loaded, account } = w;
    const dir = outgoingFolder();
    const bodyFile = path.join(dir, 'text.txt');
    const entries = [...entriesFor('to', to), ...entriesFor('cc', cc), ...entriesFor('bcc', bcc)];
    const attached = files.map((f) => `${f.name} (${showSize(f.size)})`);
    const fileNames = files.map((f) => f.name); // the names under which Mail was handed files
    let subject = String(a.subject || '').trim(); let lines; let notOnMac = [];
    let handed = body; // the text as it is handed to Mail
    if (kind === 'new') {
      fs.writeFileSync(bodyFile, `${body}\n`);
      entries.push(...files.map((f) => `file:${f.path}`));
      lines = await request('draft-new', [account.id, '', subject, bodyFile, DRAFT_FONT, DRAFT_SIZE, ...entries], { seconds: 90 });
    } else if (kind === 'forward') {
      if (!subject) subject = /^(fwd?|enc|wg)\s*:/i.test(content.subject || orig.subject) ? (content.subject || orig.subject) : `Fwd: ${content.subject || orig.subject}`;
      const head = ['Begin forwarded message:', '', `From: ${showPeople(content.from) || orig.fromAddress}`, `Subject: ${content.subject || orig.subject}`, `Date: ${showLongDate(orig.sent || orig.received)}`];
      if (content.to.length) head.push(`To: ${showPeople(content.to)}`);
      if (content.cc.length) head.push(`Cc: ${showPeople(content.cc)}`);
      handed = `${body}${body.trim() ? '\n\n' : ''}${head.join('\n')}\n\n${content.text}`;
      fs.writeFileSync(bodyFile, `${handed}\n`);
      if (a.original_attachments !== false) {
        const taken = new Set(files.map((f) => f.name.toLowerCase()));
        for (const att of content.attachments.filter((x) => !x.inline)) {
          if (!att.onThisMac) { notOnMac.push(att.name); continue; }
          const name = freshName(attachmentFileName(att.name), taken); const p = path.join(dir, name);
          const bytes = partBytes(loaded.raw, att.node); fs.writeFileSync(p, bytes);
          entries.push(`file:${p}`); attached.push(`${name} (${showSize(bytes.length)}, from the original)`); fileNames.push(name);
        }
      }
      entries.push(...files.map((f) => `file:${f.path}`));
      lines = await request('draft-new', [account.id, '', subject, bodyFile, DRAFT_FONT, DRAFT_SIZE, ...entries], { seconds: 90 });
    } else {
      const who = content.from[0] ? (content.from[0].name || content.from[0].address) : (orig.fromName || orig.fromAddress);
      fs.writeFileSync(bodyFile, `${body}\n\nOn ${showLongDate(orig.sent || orig.received)}, ${who} wrote:\n\n${quote(content.text)}\n`);
      entries.push(...files.map((f) => `file:${f.path}`));
      lines = await request('draft-reply', [...messageTarget(orig), kind === 'reply_all' ? 'all' : 'one', bodyFile, DRAFT_FONT, DRAFT_SIZE, ...entries], { seconds: 90 });
    }
    const [word, , notes = '', mailSubject = ''] = String(lines[0] || '').split('\t');
    if (word !== 'draft') throw new UserError(`Mail gave an answer the connector does not understand (${String(lines[0]).slice(0, 120)}). Look in Drafts in Mail to see whether the draft is there.`);
    if (mailSubject) subject = mailSubject;
    if (!subject && orig) subject = `Re: ${orig.subject}`;
    return { subject, handed, attached, fileNames, notOnMac, notes };
  }
  // (1.5.0) Another draft of the same letter in Drafts: in the first lines of the reply, so that not both are sent.
  const othersOf = (w, subject, notIds, notMessageIds) => otherDraftLines(otherDrafts(ctx, w.account, { subject, conversations: w.orig ? [w.orig.conversation] : [], notIds, notMessageIds }));
  async function reportDraft(w, placed) {
    const { kind, to, cc, bcc, fromTresorit, orig, account, fetchedOrig } = w;
    const { subject, handed, attached, fileNames, notOnMac, notes } = placed;
    const drafts = boxesByKind(account, 'drafts').map((b) => b.id);
    let found = null;
    const since = new Date(Date.now() - 120_000);
    await seen(() => { if (!drafts.length) return true; const r = ctx.store.find({ account: account.name, mailbox: 'drafts', after: since, limit: 5 }); found = r.rows.find((m) => oneLine(m.subject) === oneLine(subject)) || null; return Boolean(found); }, 6000);
    const asked = { people: [...to, ...cc, ...bcc].map((p) => p.address), files: fileNames, text: handed };
    const look = found ? lookAtDraft(found, asked) : null;
    const amiss = look && (look.people.length || look.files.length || !look.text);
    const what = { new: 'New draft', reply: 'Reply draft', reply_all: 'Reply-to-all draft', forward: 'Forward draft' }[kind];
    ctx.log('DRAFT', `${orig ? `#${orig.id} ` : ''}${subject}`, `${what.toLowerCase()} on ${account.name}${to.length ? `, to ${to.map((p) => p.address).join(', ')}` : ''}${attached.length ? `, ${attached.length} attachment(s)` : ''}; left in Drafts, not sent${look ? `; as Mail had saved it: recipients ${look.asked.people.length - look.people.length} of ${look.asked.people.length}, files ${look.asked.files.length - look.files.length} of ${look.asked.files.length}, text ${look.text ? 'there' : 'NOT there'}, ${look.quoted ? "in Mail's quoted form" : 'ordinary text'}` : '; the connector could not look at the draft'}`);
    const out = [...othersOf(w, subject, found ? [found.id] : [], []), ...(amiss ? ['LOOK AT THIS DRAFT IN MAIL BEFORE IT IS USED: what Mail had saved is not all of what it was handed (see the list below). Mail reported no error.', ''] : []), `${what} created in Mail on the account "${account.name}" and left in Drafts. It has NOT been sent: the connector cannot send. The user reads it in Mail and sends it himself.`, '', `Subject: ${subject}`];
    // (Each kind of recipient in its own words: a copy and a blind copy are not "To".)
    const list = (people) => people.map((p) => p.address).join(', ');
    if (kind.startsWith('reply')) { if (to.length || cc.length || bcc.length) out.push(`Added recipients: ${[to.length ? `to ${list(to)}` : '', cc.length ? `cc ${list(cc)}` : '', bcc.length ? `bcc (blind copy) ${list(bcc)}` : ''].filter(Boolean).join('; ')}`); } else {
      if (to.length) out.push(`To: ${list(to)}`);
      if (cc.length) out.push(`Cc: ${list(cc)}`);
      if (bcc.length) out.push(`Bcc (blind copy): ${list(bcc)}`);
    }
    if (kind.startsWith('reply')) out.push(`In reply to: ${short(orig)}`, 'Mail has filled in the recipients of the reply; the original is quoted below the text.');
    if (kind === 'forward') out.push(`Forwarding: ${short(orig)}`);
    if (fetchedOrig) out.push(`The original: ${fetchedOrig}`);
    if (attached.length) out.push(`Attached: ${attached.join('; ')}`);
    if (fromTresorit.length) {
      out.push(`From Tresorit (${plural(fromTresorit.length, 'file')}). Before the draft is sent, see that each is the file that is meant:`, ...fromTresorit.map((f) => `  ${f.tresorit}  (${showSize(f.size)})`));
      for (const f of fromTresorit) ctx.log('ATTACH', `${orig ? `#${orig.id} ` : ''}${subject}`, `from Tresorit: ${f.tresorit} (${showSize(f.size)}), to the ${what.toLowerCase()} on ${account.name}`);
    }
    if (notOnMac.length) out.push(`NOT attached, because not on this Mac: ${notOnMac.join(', ')}. Opening the original in Mail downloads ${notOnMac.length === 1 ? 'it' : 'them'}.`);
    out.push(`Typeface: ${/font-not-set/.test(notes) ? 'Mail did not accept the typeface; the draft is in Mail\'s own default. Set it to Tahoma 15 in Mail if needed.' : `${DRAFT_FONT} ${DRAFT_SIZE}.`} Signature: ${/signature-not-cleared/.test(notes) ? 'Mail did not let the connector clear the signature; check that the draft carries none of Mail\'s own.' : 'none added.'}`);
    out.push(found ? `In Mail's Drafts as message #${found.id}.` : 'Mail has taken the draft. It was not yet visible in Mail\'s index when the connector looked; it appears in Drafts within moments.');
    if (look) out.push('', ...draftLines(look));
    else out.push('', `The connector could not look at the draft: ${found ? 'its file was not on this Mac yet' : 'it was not in Mail\'s index yet'}. So it cannot say whether the recipients, the files and the text are all there, nor in which form Mail keeps the text. Look at it in Mail before it is used. ${QUOTED_MEANS.replace('Mail on this version of macOS keeps', 'Mail on current versions of macOS usually keeps')}`);
    return out.join('\n');
  }

  // The log and the reply for a draft placed on the server.
  async function placedReply(w, p) {
    if (p.unfinished) return halfWay(w, p);
    const seen = p.messageId ? await seenByMail(ctx, w.account, p.messageId, 6000) : null;
    const L = p.look;
    ctx.log('DRAFT', `${w.orig ? `#${w.orig.id} ` : ''}${p.m.subject}`, `${w.kind.replace('_', ' ')} draft placed in Drafts on the server of ${w.account.name} ${p.how}${p.m.to.length ? `, to ${p.m.to.map((x) => x.address).join(', ')}` : ''}${p.m.attached.length ? `, ${p.m.attached.length} attachment(s)` : ''}; not sent${p.markLog || ''}; read back: ${L ? `${L.notDraft ? 'NOT held as a draft, ' : ''}sender ${L.fromOk ? 'there' : 'NOT this account\'s'}, recipients ${L.want - L.people.length} of ${L.want}, files ${L.filesWanted - L.files.length} of ${L.filesWanted}, text ${L.text ? 'there' : 'NOT there'}` : 'not given back'}; ${seen ? `Mail shows it as #${seen.id}` : 'not yet in Mail'}`);
    for (const f of w.fromTresorit) ctx.log('ATTACH', `${w.orig ? `#${w.orig.id} ` : ''}${p.m.subject}`, `from Tresorit: ${f.tresorit} (${showSize(f.size)}), to the draft on ${w.account.name}`);
    // (1.5.2-rc.2, point 1) On Exchange: whether Mail's copy on this Mac holds the files the server holds, read from that copy only.
    const names = w.account.kind === 'exchange' ? p.m.files.map((f) => f.name).filter((n) => !(L && L.files.includes(n))) : [];
    const copy = names.length ? { names, lacks: seen ? lackedByMail(ctx, seen, names) : names } : null;
    // (1.5.2-rc.3, point 1) A subject that is not the real one at the end is said first of all.
    return [...(p.subjectFirst && p.subjectFirst.length ? [...p.subjectFirst, ''] : []), ...(p.notAttached && p.notAttached.length ? [...p.notAttached, ''] : []), ...othersOf(w, p.m.subject, seen ? [seen.id] : [], [p.messageId]), ...serverLines(w, p, seen, copy)].join('\n');
  }
  // (1.5.0) A larger draft on Exchange that is not finished: it lies in Drafts without its recipients. Said first, with the way on.
  async function halfWay(w, p) {
    const { job } = p.unfinished; const { r } = p; const done = ['the letter', ...job.done.map(stepWords)]; const todo = job.steps.map(stepWords);
    const seen = p.messageId ? await seenByMail(ctx, w.account, p.messageId, 2000) : null;
    const why = r.left ? 'the time of one request ran out' : r.why; const sw = markWords(job, null); // (1.5.2-rc.4) the mark is still in its subject
    ctx.log('DRAFT', `${w.orig ? `#${w.orig.id} ` : ''}${p.m.subject}`, `${w.kind.replace('_', ' ')} draft placed in Drafts on the server of ${w.account.name} through Microsoft Graph, NOT finished and without its recipients: done ${done.join('; ')}; not done ${todo.join('; ')} (${why})${sw.log}; not sent`);
    const token = changing.goOnToken(async (deadline) => placedReply(w, await goOnLarger(p.unfinished, deadline - 6000)));
    return ['THIS DRAFT IS NOT FINISHED, AND IT HAS NO RECIPIENTS YET, so that it cannot go out as it is. '
      + `It lies in Drafts on the server of the account "${w.account.name}". It has NOT been sent.${sw.still ? ` ${sw.still}` : ''}`, '', `Subject: ${p.m.subject}`, `Done: ${done.join('; ')}.`, `NOT done: ${todo.join('; ')}.`, `Why it stopped: ${String(why).replace(/\.$/, '')}.${r.noAnswer ? ' Whether that last step was done is not known; Mail Files looks first when it goes on.' : ''}`, ...LEFT_OUT(job), '',
    changing.GO_ON(token), `If the user does not want it any more: it goes to the Trash with mail_delete_messages, with the user's yes${seen ? ` (it is #${seen.id})` : ', once Mail shows it in Drafts (Mailbox > Synchronize asks Mail to look)'}.`].join('\n');
  }

  tool('mail_create_draft', {
    title: 'Create a draft in Mail',
    description: 'Creates a draft and leaves it in Drafts for the user to read and send himself. The connector cannot send. To change a draft that is there already use mail_change_draft, not this tool: the reply of this tool names other drafts of the same conversation or subject when there are any, each with its kind, and that is to be passed on, asking the user whether both are meant. kind "new": a new message on the account named. kind "reply" or "reply_all": a reply to a message (give its number), with the original quoted below the text. kind "forward": the message forwarded, with its attachments. Files on this Mac can be attached. The text is set in Tahoma 15; no signature is added (the mail server adds it). A draft takes one of two routes, and the reply says which. BY MAIL, when no credential of the account is set: Mail has to be open, and Mail on current versions of macOS keeps text that a program hands it in its "quoted" form, and sends it so. BY THE SERVER, when the credential of the account is set (iCloud, Google, Exchange; mail_set_credential): Mail Files writes the draft itself, as ordinary text, and places it in the account\'s Drafts folder on the server; Mail need not be open. On both routes the connector reads the draft back, and the reply says what was saved (recipients, files, text) and, for a draft by Mail, whether the text is in that form and what that means for the reader of the letter: pass it on to the user, and do not call such a draft ready to send as it is.',
    inputSchema: {
      kind: z.enum(['new', 'reply', 'reply_all', 'forward']).describe('What sort of draft.'),
      body: z.string().describe('The text of the draft, as plain text. Do not add a signature block.'),
      account: z.string().optional().describe('For a new draft or a forward: the name of the account to write from, as mail_list_accounts shows it. Required for "new". A reply is written from the account that received the message.'),
      to: z.union([z.string(), z.array(z.string())]).optional().describe('Recipients: addresses, as a list or separated by ";". Required for "new" and "forward". For a reply Mail fills in the recipients; addresses given here are added.'),
      cc: z.union([z.string(), z.array(z.string())]).optional(),
      bcc: z.union([z.string(), z.array(z.string())]).optional(),
      subject: z.string().optional().describe('The subject. Required for "new". For a reply or a forward Mail\'s usual "Re:" or "Fwd:" subject is used unless one is given for a forward.'),
      message: z.union([z.number(), z.string()]).optional().describe('For a reply or a forward: the number of the message (#12345).'),
      attachments: z.array(z.string()).optional().describe('Files on this Mac to attach: a name in Downloads ("report.pdf"), a path from the home folder ("Desktop/a.pdf") or a full path. A file inside a tresor of Tresorit can be attached as well: give its path exactly, as the Tresorit Files connector shows it (beginning with the name of the tresor, for example "Vault/Offers/Offer 12.pdf"), or as a full path. This connector does not search Tresorit: find the file with Tresorit Files first. At most 10 files and 25 MB from Tresorit in one draft. Nothing is attached from a folder that is closed to this connector, or from a folder with "IP_quarantine" in its name.'),
      original_attachments: z.boolean().optional().describe('For a forward: also attach the attachments of the original (default true).'),
    }, annotations: { ...CHANGES, openWorldHint: true }, // (1.4.0) it may reach the account's server
  }, async (a) => {
    const w = await workOutDraft(a);
    // (1.4.0) On the server when the account's credential is kept; otherwise by Mail's scripting, as in 1.3.0.
    const route = await draftRoute(ctx, w.account);
    if (route.way !== 'mail') {
      return placedReply(w, await placeOnServer(ctx, w, route, Date.now() + REQUEST_MS - 8000));
    }
    // (1.4.0-rc.4) On this route Mail itself is asked to make the reply or the forward from the original; on the server
    // route a scheduled original is only read from Mail's store, as reading is.
    if (w.orig && isLater(w.orig.mailbox)) throw new UserError(`#${w.orig.id} is scheduled with Send Later, and Mail Files leaves such a message alone: it asks Mail nothing about it. Drafts of "${w.account.name}" go by Mail's scripting (${route.why}), and there Mail itself would be asked to make the ${w.kind === 'forward' ? 'forward' : 'reply'} from that message. To go on: read its text with mail_read_message and quote it by hand in a new draft (kind "new"); or set the account's credential, with which Mail Files writes the draft itself. Nothing was asked of Mail, and no draft was made.`);
    await ready();
    return `${await reportDraft(w, await placeByMail(w))}\n\nRoute: by Mail's scripting, because ${route.why}.`;
  });

  // (1.5.0) Changing a draft that is there already: tools/changedraft.js, with the rules, the tokens and the window of this file.
  const changing = registerChange(ctx, tool, { requireChecked, requireOnServer, refuseLater, boxesByKind, issue, redeem, permission, readRecipients, takeFiles, moveToTrash: async (m, trash) => { const destOf = () => trash; const r = await moveSure([m], destOf, 'DELETE', ' (the Trash)'); logMoves('DELETE', r, destOf, ' (the Trash)'); return r; } });

  // ---- Read and flag marks ----------------------------------------------------------------------------------------
  tool('mail_set_status', {
    title: 'Mark as read or unread, flag or unflag',
    description: `Marks messages as read or unread, and sets or clears their flag, in Mail. No permission window: the change is small and can be undone the same way, and each one is in the access log. At most ${CAP} messages per request. Not a message scheduled with Send Later. Mail has to be open.`,
    inputSchema: {
      ids: idList.describe('The numbers of the messages.'),
      read: z.boolean().optional().describe('true: mark as read. false: mark as unread.'),
      flagged: z.boolean().optional().describe('true: set the flag. false: clear it.'),
    }, annotations: { ...CHANGES, idempotentHint: true },
  }, async (a) => {
    if (a.read == null && a.flagged == null) throw new UserError('Say what to change: read (true or false), flagged (true or false), or both.');
    const rows = readIds(a.ids, CAP).map((id) => ctx.store.get(id));
    const noBox = rows.find((m) => !m.mailbox); if (noBox) throw new UserError(`The mailbox of message #${noBox.id} is not known, so Mail cannot be asked about it.`);
    refuseLater(rows); // (1.4.0-rc.4) its read mark and flag too: what a change by a script does to the schedule is not known
    requireChecked('Changing messages', [...new Set(rows.map((m) => m.mailbox.account))]);
    await ready();
    const steps = [];
    for (const m of rows) { if (a.read != null) steps.push({ m, what: a.read ? 'read' : 'unread' }); if (a.flagged != null) steps.push({ m, what: a.flagged ? 'flag' : 'unflag' }); }
    const r = await ctx.mail.series(steps, (s) => request('set-status', [...messageTarget(s.m), s.what]));
    const words = { read: 'marked as read', unread: 'marked as unread', flag: 'flagged', unflag: 'flag cleared' };
    for (const d of r.done) ctx.log('MARK', `#${d.item.m.id} ${d.item.m.subject}`, words[d.item.what]);
    const doneIds = [...new Set(r.done.map((d) => d.item.m.id))];
    const ok = doneIds.length ? await seen(() => doneIds.every((id) => { const m = ctx.store.get(id); return r.done.filter((d) => d.item.m.id === id).every((d) => (d.item.what === 'read' ? m.read : d.item.what === 'unread' ? !m.read : d.item.what === 'flag' ? m.flagged : !m.flagged)); })) : false;
    const asked = [a.read == null ? '' : a.read ? 'marked as read' : 'marked as unread', a.flagged == null ? '' : a.flagged ? 'flagged' : 'flag cleared'].filter(Boolean).join(' and ');
    const out = [`${plural(doneIds.length, 'message')} ${asked}${r.failed ? ` (of ${rows.length} asked for)` : ''}. ${doneIds.length ? (ok ? 'Mail\'s index shows the change.' : 'Mail has been asked; its index did not show the change yet when the connector looked.') : ''}`.trim()];
    const unsure = r.failed && r.error.maybeDone ? r.failed.m.id : null; // Mail gave no answer in time: it may or may not have done it
    if (r.failed) { out.push(`STOPPED at #${r.failed.m.id}: ${r.error.message}`, `${r.left ? `${plural(r.left, 'further change')} not attempted. ` : ''}What was done before the stop stays done.`); }
    out.push('', ...rows.map((m) => `${short(m)}${m.id === unsure ? '   (NOT KNOWN whether changed: look in Mail)' : doneIds.includes(m.id) ? '' : '   (NOT changed)'}`));
    if (r.failed && !r.done.length) throw new UserError(`${out.join('\n')}${unsure ? '' : '\nNothing was changed.'}`);
    return out.join('\n');
  });

  // ---- Moving -----------------------------------------------------------------------------------------------------
  async function moveAll(rows, destOf) {
    const r = await ctx.mail.series(rows, (m) => { const d = destOf(m); return request('move', [...messageTarget(m), ...refOf(d)], { seconds: 30 }); });
    return r;
  }
  // Where each moved message is now: the message with the same Message-ID in the mailbox it was moved to.
  async function whereNow(moved, destOf, ms = 4000) {
    const now = new Map();
    await seen(() => {
      for (const m of moved) {
        if (now.has(m.id)) continue;
        const d = destOf(m);
        const hit = ctx.store.find({ account: d.account.name, mailbox: d.label, includeDeleted: false, limit: 5000, after: m.received ? new Date(m.received.getTime() - 1000) : null, before: m.received ? new Date(m.received.getTime() + 1000) : null }).rows
          .find((x) => (m.messageId ? x.messageId === m.messageId : x.subject === m.subject && x.fromAddress === m.fromAddress));
        if (hit) now.set(m.id, hit.id);
      }
      return now.size === moved.length;
    }, ms);
    return now;
  }

  // A move counts as moved only when the connector has seen the message in its new place (finding 19 of the tests
  // on real mail: Mail accepted a move, reported no error, and the messages were then in no mailbox it showed).
  // One message first: it must be seen in its place before the second is asked for. Seen in neither place, or
  // still where it was: the series stops there, and the others are not touched.
  const isStill = (m) => { try { const x = ctx.store.get(m.id); return Boolean(x.mailbox) && x.mailbox.id === m.mailbox.id && (m.messageId ? x.messageId === m.messageId : x.subject === m.subject); } catch { return false; } };
  async function moveSure(rows, destOf, word, tail) {
    const out = { asked: [], now: new Map(), failed: null, error: null, left: 0, stoppedUnseen: false, firstNoted: null };
    const take = async (list, ms) => {
      const r = await moveAll(list, destOf);
      const done = r.done.map((d) => d.item); out.asked.push(...done);
      if (r.failed) { out.failed = r.failed; out.error = r.error; }
      if (done.length) for (const [k, v] of await whereNow(done, destOf, ms)) out.now.set(k, v);
      return r;
    };
    // (The self-check's stand-in for Mail changes nothing in its made-up store, so there is nothing to be seen
    // there: it is asked for every message, and judged by what it was asked.)
    if (ctx.scratch) { const r = await take(rows); out.left = r.left; for (const m of out.asked) if (!out.now.has(m.id)) out.now.set(m.id, null); return { ...out, moved: [...out.asked], still: [], lost: [] }; }
    const first = await take(rows.slice(0, 1), 6000);
    if (first.failed) out.left = rows.length - 1;
    else if (!out.now.has(rows[0].id)) { out.stoppedUnseen = true; out.left = rows.length - 1; } else if (rows.length > 1) {
      // The first message has been made sure of: its line goes into the log now, before the others are asked for,
      // so that the order can be read from the log (asked for after the round on rc.9).
      const m = rows[0]; out.firstNoted = m;
      const note = () => ctx.log(word, `#${m.id} ${m.subject}`, `${m.mailboxLabel} -> ${destOf(m).label}${tail}${out.now.get(m.id) ? ` (now #${out.now.get(m.id)})` : ''}; the first of ${rows.length}, moved alone and seen in its new place before the others were asked for; approved in the window on the Mac`);
      note(); const rest = await take(rows.slice(1)); out.left = rest.left;
    }
    const moved = out.asked.filter((m) => out.now.has(m.id));
    const unseen = out.asked.filter((m) => !out.now.has(m.id));
    const still = unseen.filter(isStill);
    return { ...out, moved, still, lost: unseen.filter((m) => !still.includes(m)) };
  }
  // The warning that goes first in the reply when a message is seen in neither place, and what else was not as asked.
  function unseenLines(r, destOf) {
    const lines = [];
    if (r.lost.length) {
      const one = r.lost.length === 1;
      lines.push(`LOOK FOR ${one ? 'THIS MESSAGE' : 'THESE MESSAGES'} BEFORE ANYTHING ELSE IS DONE: ${r.lost.map((m) => `#${m.id}`).join(', ')}. Mail accepted the request and reported no error, but the connector now sees ${one ? 'the message' : 'them'} neither in ${[...new Set(r.lost.map((m) => destOf(m).label))].join('; ')} nor in ${[...new Set(r.lost.map((m) => m.mailboxLabel))].join('; ')}. On the server ${one ? 'it is' : 'they are'} most likely still in ${[...new Set(r.lost.map((m) => m.mailboxLabel))].join('; ')}: look there in the mail page of the account in the browser (for an Exchange account, Outlook in the browser). Move or delete nothing else on this account until ${one ? 'it has' : 'they have'} been found.`, '');
    }
    if (r.still.length) lines.push(`NOT MOVED, although Mail accepted the request and reported no error: ${r.still.map((m) => `#${m.id}`).join(', ')} ${r.still.length === 1 ? 'is' : 'are'} still where ${r.still.length === 1 ? 'it was' : 'they were'}.`, '');
    if (r.stoppedUnseen && r.left) lines.push(`${plural(r.left, 'further message')} ${r.left === 1 ? 'was' : 'were'} not touched: the first message was not seen in its new place, so the series was stopped there.`, '');
    return lines;
  }
  const afterMove = (m, r, destOf, there) => (r.moved.includes(m) ? there
    : r.lost.includes(m) ? `NOT SEEN, neither in ${destOf(m).label} nor in ${m.mailboxLabel}. Look for it on the server (see above)`
      : r.still.includes(m) ? `still in ${m.mailboxLabel}: not moved`
        : r.failed === m && r.error.maybeDone ? 'NOT KNOWN whether moved: Mail gave no answer in time. Look in Mail' : 'NOT moved');
  function logMoves(word, r, destOf, tail) {
    for (const m of r.moved) if (m !== r.firstNoted) ctx.log(word, `#${m.id} ${m.subject}`, `${m.mailboxLabel} -> ${destOf(m).label}${tail}${r.now.get(m.id) ? ` (now #${r.now.get(m.id)})` : ''}; approved in the window on the Mac`); // (the first of several has its line already)
    for (const m of r.lost) ctx.log(word, `#${m.id} ${m.subject}`, `ASKED of Mail and NOT SEEN afterwards, neither in ${destOf(m).label} nor in ${m.mailboxLabel}; approved in the window on the Mac`);
    for (const m of r.still) ctx.log(word, `#${m.id} ${m.subject}`, `asked of Mail, still in ${m.mailboxLabel}: not moved; approved in the window on the Mac`);
  }

  // (1.5.2, point 2) A move into a folder Mail Files made through Graph that Mail does not list yet: after the click, Mail's index is
  // looked at every few seconds, within the time of the request, until it lists the very folder (by the identifier Graph gave for it).
  // Time is kept for the move itself. Returns the folders not listed yet; a folder listed under another name refuses the move.
  const LOOK_EVERY_MS = 3000; const KEPT_FOR_MOVING_MS = 15_000;
  // (1.5.2-rc.2, point 6 of the request) The time a move of n messages through Mail needs: the first alone and made sure of (up to 6 s), then
  // about a second for each of the others (seen on real mail: 5 in 4 s on 21 December 2026, 4 in 3 s on 20 December), and a margin.
  const MOVE_NEEDS_MS = (n) => 6000 + Math.max(0, n - 1) * 1000 + 3000;
  async function untilListed(waits, dest, started, saw = {}) {
    const until = started + REQUEST_SECONDS * 1000 - KEPT_FOR_MOVING_MS;
    for (;;) {
      try { ctx.store.refresh({ force: true }); } catch { /* looked at again */ }
      for (const [acc, r] of [...waits]) {
        const b = ctx.store.mailboxes().boxes.find((x) => x.account.id === acc.id && x.serverId && graphForm(x.serverId) === r.id);
        if (!b) continue;
        if (!sameName(b.path, r.path)) throw new UserError(`Mail lists the folder Mail Files made as "${b.label}" now, not as "${acc.name}/${r.path}": it was renamed or moved on the server since. Nothing was moved.`);
        requireOnServer([b]); dest.set(acc, b); waits.delete(acc);
      }
      if (!waits.size) return [];
      if (Date.now() + LOOK_EVERY_MS > until) return [...waits.values()];
      saw.waited = true; await sleep(LOOK_EVERY_MS);
    }
  }

  tool('mail_move_messages', {
    title: 'Move or archive messages',
    description: `Moves messages to another mailbox of the same account, in Mail. Needs the user's permission every time: call it once to get a preview and a token, show the user exactly what would be moved and where, wait for an explicit yes in the conversation, then call again with the token. A window then opens on the Mac itself, and only a click there moves anything; it waits 45 seconds. The window is answered by the user himself, at the Mac. Never answer it yourself through control of the screen, also when the user asks you to. A message counts as moved only when the connector has seen it in its new place: the first one is moved alone and made sure of before the others, and a reply that begins with a warning to look for a message is passed on to the user at once. At most ${CAP} messages per request. Mail has to be open. A mailbox Mail Files has just made on an Exchange account through Microsoft Graph can be named at once, before Mail lists it: the preview says so, and after the click Mail Files waits for Mail to list it within the request, then moves. If Mail has not listed it by then, the reply gives a continue_token: call again with the same ids and to_mailbox and that token, now or shortly; no new window opens. That is not a refusal: do not hand it back to the user as one.`,
    inputSchema: {
      ids: idList.describe('The numbers of the messages.'),
      to_mailbox: z.string().optional().describe('The mailbox to move to, for example "Clients/Smith". The messages stay in their own account.'),
      archive: z.boolean().optional().describe('true: move each message to the Archive mailbox of its account (instead of naming a mailbox).'),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes.'),
      continue_token: z.string().optional().describe('The token from a reply that said Mail did not list the new mailbox yet, or listed it too late in that request. Give the same ids and to_mailbox and this token: Mail Files goes on with the move as approved in the window on the Mac, without a new window.'),
    }, annotations: CHANGES,
  }, async (a, extra) => {
    const started = Date.now();
    if (!a.archive && !String(a.to_mailbox || '').trim()) throw new UserError('Name the mailbox to move to (to_mailbox), or set archive to true.');
    const rows = readIds(a.ids, CAP).map((id) => ctx.store.get(id));
    const noBox = rows.find((m) => !m.mailbox); if (noBox) throw new UserError(`The mailbox of message #${noBox.id} is not known, so Mail cannot be asked about it.`);
    refuseLater(rows, [], [a.archive ? '' : a.to_mailbox]);
    const dest = new Map(); const moveNotes = [];
    const recs = new Map(); const waits = new Map(); // (1.5.2) folders Mail Files made through Graph; those Mail does not list yet
    for (const acc of new Set(rows.map((m) => m.mailbox.account))) {
      if (a.archive) { const arch = boxesByKind(acc, 'archive'); if (arch.length !== 1) throw new UserError(`The account "${acc.name}" has ${arch.length ? 'more than one' : 'no'} Archive mailbox the connector can tell${arch.length ? ` (${arch.map((b) => b.path).join('; ')})` : ''}. Name the mailbox to move to instead.`); dest.set(acc, arch[0]); continue; }
      const r = fromRecord(acc, a.to_mailbox);
      if (r) recs.set(acc, r);
      if (r && !r.box) { waits.set(acc, r); dest.set(acc, recordedBox(acc, r)); } else dest.set(acc, findBox(acc, a.to_mailbox, moveNotes));
    }
    refuseLater([], [...dest.values()]);
    const destOf = (m) => dest.get(m.mailbox.account);
    const already = rows.filter((m) => destOf(m).id === m.mailbox.id);
    if (already.length) throw new UserError(`${plural(already.length, 'message')} ${already.length === 1 ? 'is' : 'are'} already in ${destOf(already[0]).label} (${already.map((m) => `#${m.id}`).join(', ')}). Nothing was moved.`);
    requireChecked('Moving messages', [...dest.keys()]);
    requireOnServer([...dest.values()].filter((b) => !b.recorded));
    // (1.5.2) A folder of the record stands in the key by the identifier Graph gave for it, whether Mail lists it yet or not.
    const key = `${rows.map((m) => m.id).join(',')}>${[...dest].map(([acc, b]) => (recs.has(acc) ? `made:${recs.get(acc).id}` : b.id)).join(',')}`;
    const toLabels = [...new Set([...dest.values()].map((b) => (b.recorded ? `${b.label} (${notListedYet(b.recorded)})` : b.label)))];
    const fromTo = `From: ${groupLabels(rows).join('; ')}\nTo:   ${toLabels.join('; ')}`;
    const waitWords = 'After the click in the window, Mail Files waits for Mail to list it (it looks every few seconds, within the time of the request) and then moves the messages through Mail, each one seen in its new place. If Mail has not listed it by then, the reply gives a token to go on, without a new window.';
    if (!a.confirm_token && !a.continue_token) {
      const token = issue('move', key);
      ctx.log('PREVIEW', `move ${rows.map((m) => `#${m.id}`).join(' ')}`, `to ${toLabels.join('; ')}`);
      return [`PREVIEW. Nothing has been moved yet.`, ...moveNotes, '', `${plural(rows.length, 'message')} would be moved.`, fromTo, ...(waits.size ? [waitWords] : []), '', ...rows.map(short), '',
        `Show this to the user and wait for an explicit yes. Then call mail_move_messages again with the same ids and place and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; tell the user to expect it. Only a click on "Move" there moves the messages.`].join('\n');
    }
    const continued = Boolean(a.continue_token);
    if (continued) redeem(a.continue_token, 'move-more', key); else redeem(a.confirm_token, 'move', key);
    const approved = continued ? 'approved in the window on the Mac in an earlier request' : 'approved in the window on the Mac';
    await ready();
    if (!continued) await permission('mail_move_messages', `Move ${plural(rows.length, 'message')}?\n\n${fromTo}\n\n${listFor(rows)}\n\nClaude has asked the connector to do this. Mail will move them; they can be moved back.${waits.size ? ' The folder is new: Mail Files waits until Mail lists it.' : ''}`, 'Do not move', 'Move', extra && extra.signal);
    const waited = [];
    if (waits.size) {
      const looked = Date.now(); const all = [...waits.values()];
      const saw = {}; const left = await untilListed(waits, dest, started, saw);
      const secs = Math.round((Date.now() - looked) / 1000);
      const late = [...new Set(left.map((x) => `${rows.find((m) => m.mailbox.account.id === x.account).mailbox.account.name}/${x.path}`))];
      if (left.length) {
        const token = issue('move-more', key);
        ctx.log('MOVE', rows.map((m) => `#${m.id}`).join(' '), `not moved yet: Mail does not list ${late.join('; ')} yet (looked for ${secs} s); a token to go on given; ${approved}`);
        return [`Mail does not list ${late.join('; ')} yet, so nothing has been moved yet (${approved}).`, `Mail Files looked for ${secs} s. The folder is on the Exchange server; Mail takes it in at its next look at the server.`, '',
          `To go on, call mail_move_messages again with the same ids and to_mailbox and continue_token "${token}" (valid for 10 minutes). No new window opens on the Mac: the move was approved in it. Go on with it now, or try again shortly; this is not a refusal.`].join('\n');
      }
      for (const x of all) waited.push(`Mail listed ${dest.get([...dest.keys()].find((acc) => acc.id === x.account)).label} after ${secs} s.`);
      // (1.5.2-rc.2, point 6) Mail listed it late (in the wait, or while the window was open), and what is left of the request is too little for the move: the token to go
      // on, in place of a move that could not end within the request. (Listed at the first look of a request that goes on, the move starts as any move does: a token given again would have no end.)
      const leftMs = started + REQUEST_SECONDS * 1000 - Date.now();
      if ((saw.waited || !continued) && leftMs < MOVE_NEEDS_MS(rows.length)) {
        const token = issue('move-more', key);
        ctx.log('MOVE', rows.map((m) => `#${m.id}`).join(' '), `not moved yet: Mail listed it after ${secs} s, too late in this request to move ${plural(rows.length, 'message')} within it; a token to go on given; ${approved}`);
        return [`${waited.join(' ')} Too little of this request's time is left to move ${plural(rows.length, 'message')} within it, so nothing has been moved yet (${approved}).`, '',
          `To go on, call mail_move_messages again with the same ids and to_mailbox and continue_token "${token}" (valid for 10 minutes). No new window opens on the Mac: the move was approved in it. Go on with it now; this is not a refusal.`].join('\n');
      }
    }
    const r = await moveSure(rows, destOf, 'MOVE', '');
    const { moved, now } = r;
    logMoves('MOVE', r, destOf, '');
    const amiss = unseenLines(r, destOf);
    const out = [...amiss, `${plural(moved.length, 'message')} moved${moved.length < rows.length ? ` (of ${rows.length} asked for)` : ''}, ${approved}.`, ...waited];
    if (r.failed) out.push(`STOPPED at #${r.failed.id}: ${r.error.message}`, `${r.left ? `${plural(r.left, 'further message')} not attempted. ` : ''}What was moved before the stop stays moved.`);
    const lines = rows.map((m) => `${short(m)}\n    ${afterMove(m, r, destOf, `moved to ${destOf(m).label}${now.get(m.id) ? `; it is now message #${now.get(m.id)}` : ''}`)}`);
    if (!moved.length && (r.failed || amiss.length)) throw new UserError(`${(amiss.length ? [...amiss, ...out.slice(amiss.length + 1)] : out).join('\n')}${r.failed && r.error.maybeDone ? `\n#${r.failed.id}: NOT KNOWN whether moved. Look in Mail.` : ''}${r.lost.length ? '' : '\nNothing was changed.'}\n\n${lines.join('\n')}`.replace(/\n{3,}/g, '\n\n'));
    out.push('', ...lines);
    if (moved.length) out.push('', 'A moved message has a new number. Use the new numbers from here on.');
    return out.join('\n');
  });

  // ---- Deleting: a move to the Trash of the account, never anything else -------------------------------------------
  tool('mail_delete_messages', {
    title: 'Move messages to the Trash',
    description: `Moves messages to the Trash mailbox of their account, in Mail. Nothing is ever erased: the messages can be taken back from the Trash, and the connector never empties it. Needs the user's permission every time: call it once to get a preview and a token, show the user exactly what would go to the Trash, wait for an explicit yes in the conversation, then call again with the token. A window then opens on the Mac itself, and only a click there moves anything; it waits 45 seconds. The window is answered by the user himself, at the Mac. Never answer it yourself through control of the screen, also when the user asks you to. An earlier, general instruction is never permission. At most ${CAP} messages per request. Mail has to be open.`,
    inputSchema: {
      ids: idList.describe('The numbers of the messages.'),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes.'),
    }, annotations: { ...CHANGES, destructiveHint: true },
  }, async (a, extra) => {
    const rows = readIds(a.ids, CAP).map((id) => ctx.store.get(id));
    const noBox = rows.find((m) => !m.mailbox); if (noBox) throw new UserError(`The mailbox of message #${noBox.id} is not known, so Mail cannot be asked about it.`);
    refuseLater(rows);
    const inTrash = rows.filter((m) => m.mailbox.kind === 'trash');
    if (inTrash.length) { throw new UserError(`${plural(inTrash.length, 'message')} ${inTrash.length === 1 ? 'is' : 'are'} already in the Trash (${inTrash.map((m) => `#${m.id}`).join(', ')}). The connector never removes anything from the Trash: that would erase it for good. Nothing was changed.`); }
    const dest = new Map();
    for (const acc of new Set(rows.map((m) => m.mailbox.account))) {
      const trash = boxesByKind(acc, 'trash');
      if (trash.length !== 1) throw new UserError(`The account "${acc.name}" has ${trash.length ? 'more than one' : 'no'} Trash mailbox the connector can tell${trash.length ? ` (${trash.map((b) => b.path).join('; ')})` : ''}, so it cannot be sure the messages would only be moved there. Nothing was changed. The user can delete them in Mail himself.`);
      dest.set(acc, trash[0]);
    }
    const destOf = (m) => dest.get(m.mailbox.account);
    requireChecked('Moving messages to the Trash', [...dest.keys()]);
    requireOnServer([...dest.values()]);
    const key = `${rows.map((m) => m.id).join(',')}>trash`;
    const fromTo = `From: ${groupLabels(rows).join('; ')}\nTo:   ${[...new Set([...dest.values()].map((b) => b.label))].join('; ')}`;
    if (!a.confirm_token) {
      const token = issue('delete', key);
      ctx.log('PREVIEW', `delete ${rows.map((m) => `#${m.id}`).join(' ')}`, `to ${[...new Set([...dest.values()].map((b) => b.label))].join('; ')}`);
      return ['PREVIEW. Nothing has been changed yet.', '', `${plural(rows.length, 'message')} would be moved to the Trash.`, fromTo, '', ...rows.map(short), '',
        `Show this to the user and wait for an explicit yes. Then call mail_delete_messages again with the same ids and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; tell the user to expect it. Only a click on "Move to Trash" there moves the messages. Nothing is erased: they stay in the Trash.`].join('\n');
    }
    redeem(a.confirm_token, 'delete', key);
    await ready();
    await permission('mail_delete_messages', `Move ${plural(rows.length, 'message')} to the Trash?\n\n${fromTo}\n\n${listFor(rows)}\n\nClaude has asked the connector to do this. The messages go to the Trash mailbox of their account and can be taken back from there. Nothing is erased.`, 'Keep', 'Move to Trash', extra && extra.signal);
    const r = await moveSure(rows, destOf, 'DELETE', ' (the Trash)');
    const { moved, now } = r;
    logMoves('DELETE', r, destOf, ' (the Trash)');
    const amiss = unseenLines(r, destOf);
    const out = [...amiss, `${plural(moved.length, 'message')} moved to the Trash${moved.length < rows.length ? ` (of ${rows.length} asked for)` : ''}, approved in the window on the Mac. Nothing was erased.`];
    if (r.failed) out.push(`STOPPED at #${r.failed.id}: ${r.error.message}`, `${r.left ? `${plural(r.left, 'further message')} not attempted. ` : ''}What was moved before the stop stays in the Trash.`);
    const lines = rows.map((m) => `${short(m)}\n    ${afterMove(m, r, destOf, `in ${destOf(m).label}${now.get(m.id) ? ` as message #${now.get(m.id)}` : ''}`)}`);
    if (!moved.length && (r.failed || amiss.length)) throw new UserError(`${(amiss.length ? [...amiss, ...out.slice(amiss.length + 1)] : out).join('\n')}${r.failed && r.error.maybeDone ? `\n#${r.failed.id}: NOT KNOWN whether moved. Look in Mail.` : ''}${r.lost.length ? '' : '\nNothing was changed.'}\n\n${lines.join('\n')}`.replace(/\n{3,}/g, '\n\n'));
    out.push('', ...lines);
    if (moved.length) out.push('', 'To take a message back, move it from the Trash to a mailbox with mail_move_messages, or in Mail.');
    return out.join('\n');
  });

  // ---- A new mailbox ----------------------------------------------------------------------------------------------
  // Made at the top level of a mail account, in the way that was seen to reach the server for its kind on 29 November
  // 2026: on iCloud, Google and other IMAP accounts by Mail's own scripting; on an Exchange account through Mail's
  // own window "New Mailbox" (findings 18, 19 and 21: a mailbox Mail's scripting makes there exists on this Mac
  // only). "On My Mac": not made. (1.2.0) Inside a mailbox: on iCloud and Google by Mail's scripting, on Exchange by
  // the sidebar route; several at once, at most 10.
  const SWITCH_NOTICE = 'Making a folder on the Exchange account needs Claude Helper (Plugin) switched on: System Settings > Privacy & Security > Device Control and Data Access. Switch it on, then ask Claude again. Nothing was done.';
  const BY_HAND = 'Make the mailbox by hand in Mail (menu Mailbox, New Mailbox); the connector can then move messages into it. Nothing was asked of Mail.';
  const KIND_UNKNOWN = (acc, what) => `The kind of the account "${acc.name}" is not known yet, so Mail Files does not ${what} there. Run mail_preflight with with_mail set to true while Mail is open: it asks Mail for each account's type and changes nothing. Nothing was asked of Mail.`;
  const sameName = (x, y) => String(x).normalize('NFC').toLowerCase() === String(y).normalize('NFC').toLowerCase();
  // Accounts on which Mail Files has made a mailbox before (kept in its data folder): on an "other IMAP" account the
  // first one is to be looked for once in the webmail, since no server of that kind was asked on 29 November.
  const madeOnFile = path.join(ctx.dataDir, 'mailboxes-made.json');
  const madeBefore = (acc) => { try { return Boolean(JSON.parse(fs.readFileSync(madeOnFile, 'utf8'))[acc.id]); } catch { return false; } };
  const noteMade = (acc) => { let all = {}; try { all = JSON.parse(fs.readFileSync(madeOnFile, 'utf8')); } catch { /* none yet */ } if (!all[acc.id]) { all[acc.id] = new Date().toISOString(); try { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(madeOnFile, JSON.stringify(all)); } catch { /* the line about the webmail is then given again */ } } };

  // (1.2.0) Several at once, at most so many, under one parent or at the top level (the note for 1.2.0, point 3).
  const MOST_NAMES = 10;
  // (1.2.0) Mailboxes inside which nothing is made.
  const NO_PARENT = new Set(['trash', 'junk', 'drafts', 'outbox', 'scheduled']);
  // (1.2.0) What one more folder on the Exchange account needs of the request's time: the selection, the wait for
  // "New Mailbox", filling it in and a short look in Mail's index. With less left, the series goes on in the next
  // request, with the token the reply gives (decided on 10 December 2026).
  const NEXT_FOLDER_SECONDS = 25;
  // (1.4.0, Part 2 item 5) What one more mailbox needs of the request's time on iCloud, Google and other IMAP accounts:
  // Mail's script, the look whether Mail shows it inside its parent, and the last look at Mail's index.
  const NEXT_SCRIPT_FOLDER_SECONDS = 20;
  function parentRefusal(acc, box) {
    if (isLater(box)) return LEFT_ALONE;
    if (NO_PARENT.has(box.kind) || /^\[(gmail|google mail)\]$/i.test(box.segments[0] || '')) return `Nothing is made inside "${box.label}": it is one of the account's own mailboxes (Trash, Junk, Drafts, Outbox, or Google's own).`;
    if (box.listed === false) return `Mail does not show "${box.label}": it is an entry left in Mail's index (Mail did not show it when the self-check with Mail asked), and nothing is made inside it.`;
    if (acc.kind === 'imap') return `Mail Files makes a mailbox inside a mailbox on iCloud, Google and Exchange accounts only (on another IMAP account it has not been tried). ${BY_HAND.replace('Make the mailbox', 'Make it').replace(' Nothing was asked of Mail.', '')}`;
    if (acc.kind === 'exchange') {
      if (box.onServer == null) return NO_TABLE(acc);
      if (!box.serverId) return `Mail holds no identifier of the Exchange server for "${box.label}", so it is not on the server, and nothing is made inside it.`;
    }
    return '';
  }

  // (1.4.0) Folders on an Exchange account through Microsoft Graph, when the account is signed in to Microsoft in Mail
  // Files; otherwise the 1.3.0 route through Mail's windows. The folder's identifier on the server is Mail's own (in
  // Graph's form), so Graph is asked about the very folder Mail shows.
  async function viaGraph(acc) { if (acc.kind !== 'exchange') return null; const r = await draftRoute(ctx, acc); return r.way === 'graph' ? r : null; }
  const GRAPH_TIME = () => Date.now() + REQUEST_SECONDS * 1000 - 5000;
  // (1.5.2-rc.2, point 4 of the request) After a folder is made through Graph: a move into it need not wait for Mail.
  const MOVE_AT_ONCE = (n) => `A move into ${n === 1 ? 'it' : 'one of them'} can be asked for at once: after the click in the window, Mail Files waits for Mail's index to hold the folder, and then moves.`;
  // (1.4.0-rc.4) As the trial on real mail showed: a folder deleted so was not in Deleted Items afterwards.
  const GRAPH_DELETE_WORDS = 'It does not go to Deleted Items; do not count on getting it back.';
  const GRAPH_DELETED_WORDS = 'It did not go to Deleted Items; do not count on getting it back.';
  // (1.4.0-rc.2, point 3) Before a rename or a delete through Graph: the folder Graph has under the identifier Mail
  // holds must be the mailbox meant, by its name (capitals aside) and by where it lies (its parent, or the top level of
  // the account). As 1.3.0 made sure of the very mailbox before "Delete". Returns '' or why not.
  async function graphSameFolder(user, acc, box, f) {
    const want = box.segments[box.segments.length - 1];
    const got = String(f && f.displayName || '');
    if (!sameName(got, want)) return `the folder the server has under its identifier is named "${got}", not "${want}"`;
    const opts = { deadline: GRAPH_TIME() };
    if (box.segments.length === 1) {
      const root = await graphApi.folder(user, 'msgfolderroot', opts);
      return f.parentFolderId === root.id ? '' : 'the folder the server has under its identifier lies inside another folder, not at the top level of the account';
    }
    const parentName = box.segments[box.segments.length - 2];
    const pb = realFirst(acc.mailboxes.filter((b) => sameName(b.path, box.segments.slice(0, -1).join('/'))))[0];
    if (pb && pb.serverId && graphForm(pb.serverId) === f.parentFolderId) return '';
    const parent = await graphApi.folder(user, f.parentFolderId, opts);
    return sameName(parent.displayName, parentName) ? '' : `the folder the server has under its identifier lies inside "${parent.displayName}", not inside "${parentName}"`;
  }
  // (1.5.2, point 1) A folder of the record, asked of Graph by the identifier Graph gave for it: it must be there as recorded, with its
  // name and in its place. Returns '' or why not.
  async function recordedAsMade(user, r) {
    let f; try { f = await graphApi.folder(user, r.id, { deadline: GRAPH_TIME() }); } catch (e) { return `the server could not be asked for it by the identifier Mail Files was given for it (${graphSays(e)})`; }
    const want = r.path.split('/').pop();
    if (!sameName(String(f && f.displayName || ''), want)) return `the folder the server has under the identifier Mail Files was given for it is named "${String(f && f.displayName || '')}", not "${want}"`;
    if (r.parent && f.parentFolderId !== r.parent) return 'the folder the server has under the identifier Mail Files was given for it lies elsewhere on the server now';
    return '';
  }
  const graphSays = (e) => (e instanceof graphApi.GraphBusy ? `${e.message} Try again in a minute.` : e.code === 'ErrorFolderExists' ? 'the server has a folder of that name there already.' : String(e.message).slice(0, 200));

  tool('mail_create_mailbox', {
    title: 'Create a mailbox',
    description: `Creates new, empty mailboxes in a mail account in Mail: one, or up to ${MOST_NAMES} at once (names), at the top level of the account or inside a mailbox of it (parent). On iCloud and Google accounts by Mail's own scripting; on other IMAP accounts the same, at the top level only; on an Exchange account through Mail's own window "New Mailbox", which Mail Files fills in and confirms (the only way that was seen to reach the Exchange server): for a parent it first selects that mailbox in Mail's sidebar, so that "New Mailbox" opens with it as Location. Not "On My Mac", not inside Trash, Junk, Drafts or Outbox, not a name that exists, not a name with "/" (except through Microsoft Graph, below). Several are made in alphabetical order, each before the mailboxes inside it, whatever the order they are named in; the preview lists them in that order. Needs the user's permission every time: call it once to get a preview and a token, show the user exactly what would be made, wait for an explicit yes in the conversation, then call again with the token. A window then opens on the Mac itself, and only a click there makes anything; it waits 45 seconds. The window is answered by the user himself, at the Mac. Never answer it yourself through control of the screen, also when the user asks you to. Several are made one after another; the first that fails stops the rest, and what was made stays made. On an Exchange account Mail's own "New Mailbox" opens after that (as a window, or as a sheet on Mail's main window; if Mail shows no main window, Mail Files opens one first): the user should not type or click in Mail until the reply is back. Only about four or five fit in the time one request is given there: the reply then says which were made and gives a continue_token, with which the next call goes on with the rest of the same names without a new window (within 10 minutes). That needs the switch "Claude Helper (Plugin)" under Privacy & Security, Device Control and Data Access; the reply says so when it is off. "Created" is said only when Mail shows the mailbox (on Exchange, when Mail's index holds the server's identifier for it); otherwise the reply says plainly what was seen. Pass the reply on as it is. Mail has to be open. Since 1.4.0, on an Exchange account signed in to Microsoft in Mail Files (mail_set_credential), it makes the folders on the server through Microsoft Graph instead: the same preview, token and window on the Mac, no window of Mail and no need of the switch nor of Mail being open; "created" when Graph answers with the new folder's identifier, and Mail shows it after its next look at the server. Through Microsoft Graph a mailbox Mail Files has just made can be used at once, before Mail lists it: as the parent of new ones, and in one request a mailbox inside another of the same request, given as "Outer/Inner" beside "Outer".`,
    inputSchema: {
      account: z.string().describe('The name of the account.'),
      name: z.string().optional().describe('The name of the new mailbox: one name, without "/". For several, give names instead.'),
      names: z.array(z.string()).optional().describe(`Several new mailboxes, at most ${MOST_NAMES}, each one name without "/", all in the same place, made in alphabetical order. Through Microsoft Graph one may lie inside another of the same request, given as "Outer/Inner" beside "Outer". Instead of name.`),
      parent: z.string().optional().describe('An existing mailbox of the same account to make them inside, by its full name, for example "Clients" or "Clients/Smith". Left out: at the top level of the account.'),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes.'),
      continue_token: z.string().optional().describe('The token from a reply that made the first of the names in the time one request allows. Give the same account and parent, the names that reply lists as not made yet, and this token: Mail Files goes on with them as approved in the window on the Mac, without a new window.'),
    }, annotations: { ...CHANGES, openWorldHint: true },
  }, async (a, extra) => {
    const started = Date.now(); // (on Exchange the whole request is kept within the time the Claude app gives it)
    const acc = findAccount(a.account);
    if (a.name != null && a.names != null) throw new UserError('Give either name or names, not both. Nothing was asked of Mail.');
    const given = a.names != null ? a.names : [a.name];
    if (!given.length) throw new UserError('Give the new mailbox a name.');
    if (given.length > MOST_NAMES) throw new UserError(`At most ${MOST_NAMES} mailboxes are made in one request; ${given.length} were given. Nothing was asked of Mail.`);
    refuseLater([], [], [a.parent]);
    if (acc.local) throw new UserError(`Mail Files does not make a mailbox "On My Mac": such a mailbox lives on this Mac only and never reaches a server. ${BY_HAND.replace('Make the mailbox', 'Make it, if it is wanted there,')}`);
    let leaves = [];
    const slashed = (parts) => new UserError(`"${parts.join('/')}" holds "/": each new mailbox is given as one name, and the mailbox to make it in as parent (here parent "${parts.slice(0, -1).join('/')}" and name "${parts[parts.length - 1]}"). Mail was seen to take a name with "/" as one piece. Nothing was asked of Mail.`);
    for (const g of given) {
      const parts = String(g || '').split('/').map((x) => cleanName(x, 100)).filter(Boolean);
      if (!parts.length) throw new UserError(given.length > 1 ? 'One of the names is empty. Nothing was asked of Mail.' : 'Give the new mailbox a name.');
      const n = parts.join('/');
      if (/^on my mac$/i.test(parts[0])) throw new UserError('A mailbox named "On My Mac" is not made: Mail uses that name for the mailboxes on this Mac only. Choose another name. Nothing was asked of Mail.');
      if (!String(a.parent || '').trim() && mailboxKind([parts[0]]) === 'scheduled') throw new UserError(LATER_NAME(parts[0]));
      if (leaves.some((x) => sameName(x, n))) throw new UserError(`"${n}" is given twice. Nothing was asked of Mail.`);
      leaves.push(n);
    }
    // (1.5.2) A name with "/" is a folder inside another folder of the same request ("Outer" and "Outer/Inner"), made through Microsoft
    // Graph only (see below); any other name with "/" is refused, as before.
    const nested = leaves.filter((n) => n.includes('/'));
    for (const n of nested) { const parts = n.split('/'); if (!leaves.some((x) => sameName(x, parts.slice(0, -1).join('/')))) throw slashed(parts); }
    // (1.5.2, decided on 21 December 2026) In alphabetical order, capitals and accents aside, each folder before the folders inside
    // it, whatever the order they were named in: Mail shows new folders in the order they were made.
    const byName = (x, y) => { const p = x.split('/'); const q = y.split('/'); for (let i = 0; i < Math.min(p.length, q.length); i++) { const c = p[i].localeCompare(q[i], 'en', { sensitivity: 'base', numeric: true }) || p[i].localeCompare(q[i], 'en'); if (c) return c; } return p.length - q.length; };
    leaves = [...leaves].sort(byName);
    const notes = [];
    // (1.5.2, point 1) A parent Mail Files made through Graph that Mail does not list yet: taken by the identifier Graph gave for it.
    const fromRec = String(a.parent || '').trim() ? fromRecord(acc, a.parent) : null;
    const parent = fromRec && !fromRec.box ? recordedBox(acc, fromRec) : String(a.parent || '').trim() ? findBox(acc, a.parent, notes) : null;
    const parentGraph = parent ? (parent.recorded ? parent.recorded.id : graphForm(parent.serverId)) : null;
    const fulls = leaves.map((n) => (parent ? `${parent.path}/${n}` : n));
    const lefts = []; // (1.5.0) names for which Mail's index holds a left-over entry
    for (const f of fulls) {
      const there = realFirst(acc.mailboxes.filter((b) => sameName(b.path, f)))[0];
      if (there && !leftOver(there)) throw new UserError(`The account "${acc.name}" already has a mailbox named "${f}".`);
      if (madeAgo(acc, f)) throw new UserError(`The mailbox "${f}" was created through the connector ${madeAgo(acc, f)}. Mail has not written it into its index yet, so it does not show here, but it need not be created again. Nothing was asked of Mail.`);
      if (there) lefts.push({ full: f, box: there });
    }
    requireChecked('Creating a mailbox', [acc]);
    if (acc.kind === 'unknown') throw new UserError(KIND_UNKNOWN(acc, 'make a mailbox'));
    if (!['exchange', 'icloud', 'google', 'imap'].includes(acc.kind)) throw new UserError(`Mail Files makes mailboxes on iCloud, Google, other IMAP and Exchange accounts only. "${acc.name}" is ${acc.kindLabel}. ${BY_HAND}`);
    if (parent && !parent.recorded) { const why = parentRefusal(acc, parent); if (why) throw new UserError(`${notes.length ? `${notes.join(' ')} ` : ''}${why} Nothing was asked of Mail.`); }
    const onExchange = acc.kind === 'exchange';
    const graphWay = onExchange ? await viaGraph(acc) : null;
    if (nested.length && !graphWay) throw slashed(nested[0].split('/'));
    if (parent && parent.recorded && !graphWay) findBox(acc, a.parent, notes); // (no longer signed in: found as before 1.5.2, and said why not)
    const recordedAmiss = async () => { const why = parent && parent.recorded ? await recordedAsMade(graphWay.user, parent.recorded) : ''; if (why) throw new UserError(`"${parent.label}" was made by Mail Files ${parent.recorded.ago} and Mail does not list it yet, but ${why}. Nothing was made.`); };
    if (!a.confirm_token && !a.continue_token) await recordedAmiss();
    // (1.5.0, point 2 of the list) A left-over entry is called one. On the Exchange server it stands in nobody's way: the server
    // is asked whether it has a folder of that name. Through Mail it does: Mail's index would hold two of one name.
    if (lefts.length && !graphWay) {
      const l = lefts[0];
      throw new UserError(`The account "${acc.name}" has no mailbox "${l.full}" any more, but its name is still taken in Mail's index. ${leftOverWords(l.box)}. There is nothing to remove in Mail. Made through Mail, a new mailbox would meet that entry, so Mail Files does not make it. ${onExchange ? 'Signed in to Microsoft (mail_set_credential), Mail Files makes it on the server all the same; otherwise choose another name' : 'Choose another name'}. Nothing was asked of Mail.`);
    }
    if (lefts.length && !a.confirm_token && !a.continue_token) {
      let names; try { names = (await graphApi.childFolders(graphWay.user, parentGraph, { deadline: GRAPH_TIME() })).map((f) => String(f.displayName || '')); } catch (e) { throw new UserError(`${leftOverWords(lefts[0].box)}. Whether the Exchange server has a folder of that name could not be asked (${graphSays(e)}). Nothing was made.`); }
      for (const l of lefts) {
        const leaf = l.full.split('/').pop();
        if (nested.some((n) => sameName(parent ? `${parent.path}/${n}` : n, l.full))) { notes.push(`${leftOverWords(l.box)}. The folder it would be made in is made in this same request, so the entry does not stand in the way.`); continue; }
        if (names.some((n) => sameName(n, leaf))) throw new UserError(`The Exchange server has a folder "${l.full}" already, and Mail does not show it yet. (${leftOverWords(l.box)}; the folder on the server is another one.) Nothing was made.`);
        notes.push(`${leftOverWords(l.box)}. The Exchange server has no folder of that name (asked just now), so the entry does not stand in the way.`);
      }
    }
    const placeName = acc.mailName || acc.name; // what Mail's list "Location" calls the account
    const many = fulls.length > 1;
    const key = `${acc.id}|${parent ? parent.id : ''}|${fulls.map(plainName).join('\n')}`;
    const there = parent ? `inside "${parent.path}"${parent.recorded ? ` (${notListedYet(parent.recorded)})` : ''} in the account ${acc.name}` : `at the top level of the account ${acc.name}`;
    const how = graphWay ? `How: through Microsoft Graph, straight on the Exchange server${parent ? `, inside "${parent.path}"${parent.recorded ? ', which Graph is asked for by the identifier it gave for it when Mail Files made it' : ''}` : ''}.${nested.length ? ' A name with "/" is made inside the folder of this request it names, as soon as that one is made, by the identifier the server gives for it.' : ''} Mail was not asked; Mail shows ${many ? 'them' : 'it'} after its next look at the server.`
      : onExchange ? `How: ${parent ? `Mail Files selects "${parent.path}" in Mail's sidebar by Mail's own scripting, so that Mail's own "New Mailbox" opens with it as Location, then fills in the name and confirms; it never chooses in the list "Location" for this. The mailbox selected in Mail's main window changes.` : 'through Mail\'s own "New Mailbox", which Mail Files fills in and confirms.'} Mail may come to the front; the user should not type or click in Mail until the reply is back. If Mail shows no main window, Mail Files opens one first, before the window on the Mac. This needs the switch "Claude Helper (Plugin)" under Privacy & Security, Device Control and Data Access.`
      : acc.kind === 'google' ? `How: by Mail's own scripting${parent ? ', giving Mail the name with its path' : ''}. Google takes the new mailbox at once, but Mail's index on this Mac was seen to show a new Google mailbox only after Mail had been quit and opened again, so Mail Files may only be able to use it then.`
        : `How: by Mail's own scripting${parent ? ', giving Mail the name with its path' : ''}.`;
    if (!a.confirm_token && !a.continue_token) {
      const token = issue('mailbox', key);
      ctx.log('PREVIEW', `create mailbox ${acc.name}/${fulls.join(', ')}`, acc.kindLabel);
      return ['PREVIEW. Nothing has been created yet.', ...notes, '',
        many ? `${fulls.length} new, empty mailboxes would be created ${there} (${acc.kindLabel}), one after another, in this order:\n${leaves.map((n) => `  ${n}`).join('\n')}` : `A new, empty mailbox would be created ${there} (${acc.kindLabel}): ${leaves[0]}`,
        ...(parent ? [`In Mail's sidebar ${many ? 'they' : 'it'} will appear inside "${parent.path}".`] : []),
        how,
        ...(many ? ['The first that cannot be made stops the rest; what was made stays made.'] : []),
        ...(many && onExchange && !graphWay ? ['On the Exchange account only about four or five fit in the time one request is given. The reply then says which were made, and gives a token with which Claude goes on with the rest of these same names in the next request, without a new window on the Mac (within 10 minutes).'] : []),
        '', `Show this to the user and wait for an explicit yes. Then call mail_create_mailbox again with the same account${parent ? ', parent' : ''} and ${many ? 'names' : 'name'} and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; only a click on "Create" there creates ${many ? 'them' : 'it'}.`].join('\n');
    }
    const continued = Boolean(a.continue_token);
    if (continued) {
      redeem(a.continue_token, 'mailbox-more', key);
    } else redeem(a.confirm_token, 'mailbox', key);
    const approved = continued ? 'approved in the window on the Mac in an earlier request' : 'approved in the window on the Mac';
    if (!graphWay) await ready();
    let openedAt = 0; let firstLook = '1';
    if (onExchange && !graphWay) {
      // Before the window is shown: the switch, and Mail's window. With no main window, one is opened now, so that it
      // settles while the user reads the window on the Mac (rc.12, finding 22); Mail is left in the background.
      // (The switch off: a reminder on the Mac as well, decided on 29 November 2026. Not when it cannot be read.)
      const switchOff = () => new UserError(`${SWITCH_OFF}${ctx.notice(SWITCH_NOTICE) ? ' Mail Files has also said so in a window on the Mac.' : ''}`);
      const sw = await ctx.mail.switchState();
      if (sw === 'off') throw switchOff();
      if (sw !== 'on') throw new UserError(`Mail Files could not find out whether the switch "Claude Helper (Plugin)" is on (${sw.replace(/^not known: /, '')}). Nothing was done.`);
      try { ({ openedAt } = await windowRules(ctx.mail, { open: true })); } catch (e) { if (e instanceof SwitchOff) throw switchOff(); throw e; }
      firstLook = openedAt ? 'none (one opened)' : '1';
    }
    if (!continued) {
      const list = fulls.map((f) => `${acc.name}/${f}`).join('\n');
      const exchangeLines = graphWay ? '\n\nMail Files makes it on the Exchange server through Microsoft Graph. Mail shows it after its next look at the server.' : onExchange ? `${openedAt ? "\n\nMail Files opened Mail's main window (Mail had none open). Leave it open." : ''}\n\n${parent ? `Mail Files selects "${parent.path}" in Mail's sidebar, then ` : ''}Mail's own "New Mailbox" will open${many ? ' once for each' : ''}, and Mail Files fills it in and presses OK. Do not type or click in Mail until it is done.${many ? ' If they do not all fit in one request, Claude goes on with the rest of these same names without asking here again.' : ''}` : '';
      await permissionAfterOpening(openedAt, 'mail_create_mailbox', `${many ? `Create ${fulls.length} new mailboxes?` : 'Create a new mailbox?'}\n\n${list}\n\nClaude has asked the connector to do this. ${many ? 'The mailboxes are empty; they can be removed again in Mail.' : 'The mailbox is empty; it can be removed again in Mail.'}${exchangeLines}`, 'Do not create', 'Create', extra && extra.signal);
    }
    const boxAt = (f) => { const b = realFirst(ctx.store.mailboxes().boxes.filter((x) => x.account.id === acc.id && sameName(x.path, f)))[0]; if (b && !leftOver(b)) seenMade.add(`${acc.id}/${plainName(f)}`); return b; };
    if (graphWay) await recordedAmiss(); // (1.5.2, point 1: once more, just before anything is made inside it)
    const madeIds = new Map(); // (1.5.2) the identifier Graph gave for each folder of this request, for the folders inside it

    // One after another; the first that fails stops the rest (the series rule of 1.0.0).
    const fate = []; let failed = false; let rest = []; let single = '';
    for (let i = 0; i < fulls.length; i++) {
      const leaf = leaves[i]; const full = fulls[i];
      if (graphWay) {
        // (1.4.0) Through Graph: "created" when the server has answered with the new folder's identifier.
        try {
          const up = leaf.includes('/') ? madeIds.get(plainName(leaf.split('/').slice(0, -1).join('/'))) : parentGraph;
          if (leaf.includes('/') && !up) throw new Error('the folder it was to be made in was not made in this request'); // (never at the top level by mistake)
          const made = await graphApi.makeFolder(graphWay.user, { parentId: up || null, name: leaf.split('/').pop() }, { deadline: GRAPH_TIME() });
          rememberMade(acc, full, true); madeIds.set(plainName(leaf), String(made && made.id || '')); record(acc, full, made);
          ctx.log('MAILBOX', `${acc.name}/${full}`, `created on the Exchange server through Microsoft Graph (its identifier ${String(made && made.id || '').slice(0, 24)}…); ${approved}`); noteMade(acc);
          single = `Created on the Exchange server: ${acc.name}/${full}, ${approved}, through Microsoft Graph, which answered with the new folder's identifier. Mail shows it after its next look at the server. ${MOVE_AT_ONCE(1)}`;
          fate.push({ full, made: true, text: `  ${acc.name}/${full}: created on the Exchange server through Microsoft Graph.` });
          continue;
        } catch (e) {
          const why = `Graph did not make it: ${graphSays(e)}`;
          ctx.log('MAILBOX', `${acc.name}/${full}`, `NOT made through Microsoft Graph: ${why}; ${approved}`);
          if (!many && !continued) throw new UserError(`${acc.name}/${full} was NOT made. ${why} Nothing else was changed.`);
          fate.push({ full, text: `  ${acc.name}/${full}: NOT made. ${why}` }); failed = true; break;
        }
      }
      if (onExchange) {
        const deadline = started + REQUEST_SECONDS * 1000;
        if (i > 0 && deadline - Date.now() < NEXT_FOLDER_SECONDS * 1000) { rest = leaves.slice(i); break; }
        const r = await makeByWindow(ctx.mail, { accountName: placeName, accountId: acc.id, inside: parent ? parent.segments : null, name: leaf, deadline, openedAt: i ? 0 : openedAt, firstLook: i ? null : firstLook });
        const times = [showTimes(r.times || {}), r.looks || ''].filter(Boolean).join('; ');
        const tail = `${approved}${continued ? ' (continued)' : ''}${times ? `; ${times}` : ''}`;
        if (r.outcome !== 'pressed') {
          ctx.log('MAILBOX', `${acc.name}/${full}`, `NOT made through Mail's window: ${r.log}; ${tail}`);
          if (!many && !continued) throw new UserError(r.text);
          fate.push({ full, text: `  ${acc.name}/${full}: NOT made. ${r.text.replace(/\n/g, ' ')}` }); failed = true; break;
        }
        rememberMade(acc, full);
        let box = null;
        const signed = await seen(() => { box = boxAt(full); return Boolean(box && box.onServer === true); }, Math.max(500, Math.min(10_000, deadline - Date.now() - 1000)));
        const lead = r.text ? `${r.text}\n` : '';
        if (signed) {
          ctx.log('MAILBOX', `${acc.name}/${full}`, `created through Mail's window, with the server's identifier; ${tail}`); noteMade(acc);
          single = `${lead}Created: ${acc.name}/${full}, ${approved}. Mail's index has it, with the Exchange server's identifier for it, so the server has it.`;
          fate.push({ full, made: true, text: `  ${acc.name}/${full}: created; Mail's index has it, with the Exchange server's identifier for it.` });
          continue;
        }
        ctx.log('MAILBOX', `${acc.name}/${full}`, `made through Mail's window; ${box ? "the server's identifier NOT in Mail's index yet" : "NOT in Mail's index yet"}; ${tail}`);
        single = box ? `${lead}Mail has made it: ${acc.name}/${full}, ${approved}. The server's sign is not in Mail's index yet, so nothing is moved into it until it is; mail_connector_status lists it meanwhile among the mailboxes without the server's identifier. If it is still listed there after a few minutes, it is a mailbox Mail made on this Mac only: remove it by hand in Mail at once, and do not open Account Info in Mail while it exists (that can make Mail crash).`
          : `${lead}Mail's "New Mailbox" closed after "OK" (${approved}), but Mail's index did not show ${acc.name}/${full} in the time the request allowed. Mail has made it; the server's sign is not in Mail's index yet. Look in Mail; do not ask for it to be made a second time. mail_connector_status shows later whether Mail holds the server's identifier for it.`;
        fate.push({ full, text: `  ${acc.name}/${full}: made by Mail, but ${box ? "the server's identifier is not in Mail's index yet" : "not in Mail's index yet"}, so nothing more was made. mail_connector_status shows later whether Mail holds the server's identifier for it; if it is still without one after a few minutes, remove it by hand in Mail, and do not open Account Info in Mail while it exists.` });
        failed = true; break;
      }
      if (i > 0 && started + REQUEST_SECONDS * 1000 - Date.now() < NEXT_SCRIPT_FOLDER_SECONDS * 1000) { rest = leaves.slice(i); break; }
      // iCloud, Google and other IMAP accounts: by Mail's scripting. Inside a mailbox (1.2.0), "made" only when Mail's
      // scripting shows it inside the parent (Mail's index can be minutes late, Google's until Mail is opened again).
      try {
        if (parent) await request('make-inside', [acc.id, parent.path, leaf], { seconds: 30 }); else await request('make-mailbox', [acc.id, leaf], { seconds: 30 });
      } catch (e) {
        ctx.log('MAILBOX', `${acc.name}/${full}`, `NOT made: Mail refused (${e.message}); ${approved}`);
        if (!many) throw e;
        fate.push({ full, text: `  ${acc.name}/${full}: NOT made. ${e.message}` }); failed = true; break;
      }
      rememberMade(acc, full);
      if (parent) {
        let shows = null;
        try { const lines = await request('inside-listed', [acc.id, String(parent.segments.length), ...parent.segments, leaf], { seconds: 20 }); shows = lines.some((l) => l === `${leaf}\ttrue`); } catch { /* not known */ }
        if (!shows) {
          ctx.log('MAILBOX', `${acc.name}/${full}`, `asked of Mail; Mail's scripting ${shows === false ? 'does NOT show it inside its parent' : 'could not be asked whether it shows it'}; ${approved}`);
          const said = `Mail accepted the request to make ${acc.name}/${full} (${approved}), but ${shows === false ? `Mail does not show it inside "${parent.path}"` : 'Mail could not be asked afterwards whether it shows it'}. Look in Mail before asking again${many ? '; nothing more was made' : ''}.`;
          if (!many) throw new UserError(said);
          fate.push({ full, text: `  ${acc.name}/${full}: NOT made as asked. ${said}` }); failed = true; break;
        }
      }
      fate.push({ full, made: true });
    }
    // iCloud, Google and other IMAP accounts: what Mail's index shows of them, after one short look (as in 1.1.2).
    if (!onExchange) {
      const madeNow = fate.filter((f) => f.made).map((f) => f.full);
      const shown = await seen(() => madeNow.every((f) => boxAt(f)), Math.max(500, Math.min(10_000, started + REQUEST_SECONDS * 1000 - Date.now() - 2000)));
      const first = acc.kind === 'imap' && !madeBefore(acc);
      if (madeNow.length) noteMade(acc);
      const webmail = first && madeNow.length ? ` This is the first mailbox Mail Files has made on this account: ask the user to look once in the webmail of ${acc.name} whether "${madeNow[0]}" is there.` : '';
      for (const f of fate) {
        if (!f.made) continue;
        const inIndex = shown || Boolean(boxAt(f.full));
        const at = `${acc.name}/${f.full}`;
        ctx.log('MAILBOX', at, `${inIndex ? "created; in Mail's index" : parent ? "created; Mail's scripting shows it inside its parent; NOT in Mail's index yet" : "asked of Mail; NOT in Mail's index yet"}; ${approved}`);
        single = inIndex ? `Created: ${at}, ${approved}. Mail's index shows it.${webmail}`
          : acc.kind === 'google' ? `Created at Google: ${at}, ${approved}.${parent ? ' Mail shows it.' : ''} Mail Files can use it after Mail has been quit and opened again (Mail's index on this Mac shows a new Google mailbox only then; Mail Files never quits or starts Mail). Do not ask for it to be made a second time.`
            : parent ? `Created: ${at}, ${approved}. Mail shows it, but it is not in Mail's index yet. Nothing can be moved into it until it is. Do not ask for it to be made a second time.`
              : `Mail has been asked to make it: ${at}, ${approved}. It is not in Mail's index yet. Nothing can be moved into it until it is. Do not ask for it to be made a second time.${webmail}`;
        f.text = `  ${at}: ${inIndex ? "created; Mail's index shows it." : acc.kind === 'google' ? `created at Google${parent ? '; Mail shows it' : ''}; Mail Files can use it after Mail has been quit and opened again.` : parent ? "created; Mail shows it; not in Mail's index yet." : "asked of Mail; not in Mail's index yet."}`;
      }
      if (!many) return single;
      const madeCount = madeNow.length;
      const out = [`${madeCount} of ${fulls.length} mailboxes created ${there}, ${approved}:`, ...fate.map((f) => f.text), ...leaves.slice(fate.length).filter((n) => !rest.includes(n)).map((n) => `  ${acc.name}/${parent ? `${parent.path}/` : ''}${n}: not tried (the series stopped).`)];
      if (rest.length) {
        const token = issue('mailbox-more', `${acc.id}|${parent ? parent.id : ''}|${rest.map((n) => plainName(parent ? `${parent.path}/${n}` : n)).join('\n')}`);
        ctx.log('MAILBOX', `${acc.name}/${rest.map((n) => (parent ? `${parent.path}/${n}` : n)).join(', ')}`, `not made yet: the time one request is given ran out; a token to go on given; ${approved}`);
        out.push(...rest.map((n) => `  ${acc.name}/${parent ? `${parent.path}/` : ''}${n}: not made yet (the time one request is given ran out).`), '',
          `To go on with the rest, call mail_create_mailbox again with the same account${parent ? ' and parent' : ''}, names ${JSON.stringify(rest)} and continue_token "${token}" (valid for 10 minutes). No new window opens on the Mac: these names were approved with the others.`);
      }
      if (webmail) out.push('', webmail.trim());
      if (failed) throw new UserError(out.join('\n'));
      return out.join('\n');
    }
    if (!many && !continued && !rest.length) return single;
    const madeCount = fate.filter((f) => f.made).length;
    const tried = fate.length;
    const out = [`${madeCount} of ${fulls.length} mailboxes created ${there}, ${approved}:`, ...fate.map((f) => f.text)];
    if (graphWay && madeCount) out.push('', `Mail shows ${madeCount === 1 ? 'it' : 'them'} after its next look at the server. ${MOVE_AT_ONCE(madeCount)}`);
    if (rest.length) {
      const token = issue('mailbox-more', `${acc.id}|${parent ? parent.id : ''}|${rest.map((n) => plainName(parent ? `${parent.path}/${n}` : n)).join('\n')}`);
      ctx.log('MAILBOX', `${acc.name}/${rest.map((n) => (parent ? `${parent.path}/${n}` : n)).join(', ')}`, `not made yet: the time one request is given ran out; a token to go on given; ${approved}`);
      out.push(...rest.map((n) => `  ${acc.name}/${parent ? `${parent.path}/` : ''}${n}: not made yet (the time one request is given ran out).`), '',
        `To go on with the rest, call mail_create_mailbox again with the same account${parent ? ' and parent' : ''}, names ${JSON.stringify(rest)} and continue_token "${token}" (valid for 10 minutes). No new window opens on the Mac: these names were approved in it. The user should still not type or click in Mail until the reply is back.`);
    } else out.push(...leaves.slice(tried).map((n) => `  ${acc.name}/${parent ? `${parent.path}/` : ''}${n}: not tried (the series stopped).`));
    if (failed) throw new UserError(out.join('\n'));
    return out.join('\n');
  });

  // ---- Renaming a mailbox -----------------------------------------------------------------------------------------
  // On iCloud, Google and other IMAP accounts by Mail's own scripting, the form seen both ways on iCloud and Google
  // on 29 November 2026: the same row of Mail's index took the new name at once. On an Exchange account Mail Files
  // changes nothing: it gives the folder's identifier for the Microsoft 365 connector, which renamed one that night.
  const graphForm = (id) => String(id).replace(/\+/g, '_').replace(/\//g, '-');
  const NO_SERVER_ID = (box) => box.listed === false ? `Mail holds no identifier of the Exchange server for "${box.label}": it is an entry left in Mail's index after the folder was deleted on the server (Mail did not show it when the self-check with Mail asked). There is nothing to remove in Mail, and nothing is moved into it.`
    : `Mail holds no identifier of the Exchange server for "${box.label}": it is a mailbox Mail made on this Mac only, and the server does not have it. Remove it by hand in Mail at once, and do not open Account Info in Mail while it exists (that can make Mail crash). Nothing is moved into it meanwhile.`;
  const NO_TABLE = (acc) => `Mail's index on this Mac does not hold the table in which Mail keeps the Exchange server's identifier of each mailbox (its layout is not the one this version knows), so Mail Files cannot give it for the account "${acc.name}".`;
  const M365 = (id, newName) => `On the Exchange account, rename it with the Microsoft 365 connector: read mail:///folders/${id} to confirm the name, then outlook_update_label with kind folder and the new name${newName ? ` ("${newName}")` : ''}. Mail shows the new name after its next sync with the server.`;
  const STANDARD = new Set(['inbox', 'sent', 'drafts', 'trash', 'junk', 'archive', 'outbox', 'scheduled']);
  // One of an account's standard mailboxes: Inbox, Sent, Drafts, Trash, Junk, Archive, Outbox, Google's own, and the
  // folders an Exchange or Google account keeps for itself.
  const standardBox = (box) => STANDARD.has(box.kind) || /^\[(gmail|google mail)\]$/i.test(box.segments[0] || '') || /^(notes|conversation history|sync issues|calendar|contacts|tasks|journal|rss feeds|scheduled|snoozed|important|starred)$/i.test(box.path);
  function renameRefusal(acc, box, { exchange = false } = {}) {
    if (isLater(box)) return LEFT_ALONE;
    if (standardBox(box)) return `"${box.label}" is one of the account's standard mailboxes, which are not renamed.`;
    if (exchange) return ''; // (on Exchange nothing is renamed here: the identifier is given for any folder)
    // (1.1.0) Inside a mailbox: on iCloud and Google, as the trials of 30 November 2026 showed; elsewhere not tried.
    if (box.segments.length > 1 && !['icloud', 'google'].includes(acc.kind)) return `"${box.label}" lies inside another mailbox. Mail Files renames a mailbox inside a mailbox on iCloud and Google accounts only (elsewhere it has not been tried).`;
    if (acc.mailboxes.some((b) => b.path.startsWith(`${box.path}/`))) return `"${box.label}" holds mailboxes of its own. Mail Files does not rename such a mailbox (it has not been tried).`;
    return '';
  }

  // How many of Mail's rules name the mailbox: one question to Mail that only reads, when Mail is open.
  async function renameRulesLine(acc, box, notOpenTail) {
    let rules;
    if (await ctx.mail.isRunning()) {
      try { const [n] = await request('rules-naming', [acc.id, box.path], { seconds: 20 }); rules = /^\d+$/.test(String(n).trim()) ? Number(n) : `Mail's rules could not be counted (Mail answered "${String(n).slice(0, 40)}").`; } catch (e) { rules = `Mail's rules could not be counted: ${e.message}`; }
    } else rules = `Mail is not open, so Mail's rules were not counted.${notOpenTail}`;
    return typeof rules === 'number' ? (rules ? `${plural(rules, "of Mail's rules", "of Mail's rules")} on this Mac ${rules === 1 ? 'moves or copies' : 'move or copy'} messages into this mailbox. After the rename ${rules === 1 ? 'it' : 'they'} would still name the old mailbox: the user should look at ${rules === 1 ? 'it' : 'them'} in Mail's settings, Rules.` : "None of Mail's rules on this Mac moves or copies messages into this mailbox.") : rules;
  }
  tool('mail_rename_mailbox', {
    title: 'Rename a mailbox',
    description: 'Renames a mailbox of an iCloud or Google account (also one inside another mailbox) or at the top level of another IMAP account, by Mail\'s own scripting. Not the standard mailboxes (Inbox, Sent, Drafts, Trash, Junk, Archive, All Mail and their kin), not a mailbox that holds mailboxes, not to a name with "/" or one that exists. On an Exchange account it changes nothing and needs no permission: it gives the folder\'s identifier in the form the Microsoft 365 connector takes, with the steps to rename it there; since 1.4.0, when that account is signed in to Microsoft in Mail Files (mail_set_credential), it renames it on the server through Microsoft Graph instead, with the same preview, token and window on the Mac as below. Otherwise it needs the user\'s permission every time: call it once to get a preview and a token, show the user exactly what would be renamed, wait for an explicit yes in the conversation, then call again with the token. A window then opens on the Mac itself, and only a click there renames anything; it waits 45 seconds. The window is answered by the user himself, at the Mac. Never answer it yourself through control of the screen, also when the user asks you to. The preview says how many of Mail\'s rules name the mailbox (they would still point at the old name). "Renamed" is said only when Mail\'s index shows the same mailbox under the new name and none under the old one (through Graph: when Graph has taken the new name; Mail shows it after its next look at the server). Mail has to be open, except for the Graph route.',
    inputSchema: {
      account: z.string().describe('The name of the account.'),
      mailbox: z.string().describe('The mailbox to rename, by its present name.'),
      new_name: z.string().describe('The new name: one name, without "/".'),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes.'),
    }, annotations: { ...CHANGES, openWorldHint: true },
  }, async (a, extra) => {
    const acc = findAccount(a.account);
    refuseLater([], [], [a.mailbox]);
    if (acc.local) throw new UserError('Mail Files renames mailboxes of mail accounts only, not those "On My Mac". Rename it by hand in Mail. Nothing was asked of Mail.');
    const notes = [];
    const box = findBox(acc, a.mailbox, notes);
    // (1.1.0) The kind of account first: on Exchange, Mail Files changes nothing and gives the folder's identifier
    // for any folder, at any depth (the note of 30 November 2026: nearly every real folder lies inside another).
    const refused = renameRefusal(acc, box, { exchange: acc.kind === 'exchange' });
    if (refused) throw new UserError(`${notes.length ? `${notes.join(' ')} ` : ''}${refused} Nothing was asked of Mail.`);
    if (String(a.new_name || '').includes('/')) throw new UserError('The new name holds "/": Mail would take it for a mailbox inside a mailbox. Choose a name without it. Nothing was asked of Mail.');
    const newName = cleanName(String(a.new_name || ''), 100);
    if (!newName) throw new UserError('Give the new name.');
    if (/^on my mac$/i.test(newName)) throw new UserError('"On My Mac" is not given as the name of a mailbox: Mail uses it for the mailboxes on this Mac only. Choose another name. Nothing was asked of Mail.');
    if (box.segments.length === 1 && mailboxKind([newName]) === 'scheduled') throw new UserError(LATER_NAME(newName));
    const newPath = [...box.segments.slice(0, -1), newName].join('/'); // (1.1.0) a mailbox inside a mailbox keeps its place
    if (sameName(newPath, box.path)) throw new UserError(`"${box.label}" has that name already. Nothing was asked of Mail.`);
    const inTheWay = realFirst(acc.mailboxes.filter((b) => sameName(b.path, newPath)))[0];
    if (inTheWay && leftOver(inTheWay) && !madeAgo(acc, newPath)) throw new UserError(`The name "${newPath}" is still taken in Mail's index. ${leftOverWords(inTheWay)}. There is nothing to remove in Mail. Choose another name. Nothing was asked of Mail.`);
    if (inTheWay || madeAgo(acc, newPath)) throw new UserError(`The account "${acc.name}" already has a mailbox named "${newPath}". Nothing was asked of Mail.`);
    const graphRename = acc.kind === 'exchange' && box.serverId ? await viaGraph(acc) : null;
    if (graphRename) {
      requireChecked('Renaming a mailbox', [acc]);
      const key = `${acc.id}/${box.id}>${newName}`;
      if (!a.confirm_token) {
        const token = issue('rename', key);
        ctx.log('PREVIEW', `rename mailbox ${box.label}`, `to ${acc.name}/${newPath}, through Microsoft Graph`);
        // (1.4.0) Mail's rules are counted here too: a rule that names the mailbox would still name the old one.
        const rulesLine = await renameRulesLine(acc, box, '');
        return ['PREVIEW. Nothing has been renamed yet.', ...notes, '', `The mailbox ${box.label} (${acc.kindLabel}) would be renamed to: ${box.segments.length > 1 ? `${acc.name}/${newPath}` : newName}`, rulesLine, 'How: through Microsoft Graph, on the Exchange server, by the folder\'s identifier that Mail holds for it. Mail was not asked; Mail shows the new name after its next look at the server. The messages stay in it.', '', `Show this to the user and wait for an explicit yes. Then call mail_rename_mailbox again with the same account, mailbox and new_name and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac itself, and nothing is renamed unless the user clicks there.`].join('\n');
      }
      redeem(a.confirm_token, 'rename', key);
      await permission('mail_rename_mailbox', `Rename a mailbox?\n\n${box.label}\nto\n${acc.name}/${newPath}\n\nClaude has asked the connector to do this, on the Exchange server through Microsoft Graph. The messages stay in it; it can be renamed back.`, 'Keep', 'Rename', extra && extra.signal);
      let notThat = '';
      try { notThat = await graphSameFolder(graphRename.user, acc, box, await graphApi.folder(graphRename.user, graphForm(box.serverId), { deadline: GRAPH_TIME() })); } catch (e) { notThat = `Graph could not say which folder its identifier names (${graphSays(e)})`; }
      if (notThat) {
        ctx.log('RENAME', box.label, `NOT renamed through Microsoft Graph: ${notThat}; approved in the window on the Mac`);
        throw new UserError(`${box.label} was NOT renamed: ${notThat}. Nothing was changed.`);
      }
      try { await graphApi.renameFolder(graphRename.user, graphForm(box.serverId), newName, { deadline: GRAPH_TIME() }); } catch (e) {
        ctx.log('RENAME', box.label, `NOT renamed through Microsoft Graph: ${graphSays(e)}; approved in the window on the Mac`);
        throw new UserError(`${box.label} was NOT renamed: Graph did not do it (${graphSays(e)}). Nothing was changed.`);
      }
      noteHanded(acc, box, newName);
      ctx.log('RENAME', box.label, `renamed to ${acc.name}/${newPath} on the Exchange server through Microsoft Graph; approved in the window on the Mac`);
      return `Renamed on the Exchange server: ${box.label} is now ${acc.name}/${newPath}, approved in the window on the Mac, through Microsoft Graph. Mail shows the new name after its next look at the server; until then Mail Files still finds it under its old name, or by its identifier.`;
    }
    if (acc.kind === 'exchange') {
      ctx.log('RENAME', box.label, `not renamed by Mail Files (Exchange); ${box.serverId ? 'the identifier for the Microsoft 365 connector given' : 'no identifier of the server'}`);
      if (box.onServer == null) throw new UserError(`${NO_TABLE(acc)} Nothing was changed.`);
      if (!box.serverId) throw new UserError(`Mail Files does not rename a mailbox on the Exchange account "${acc.name}". ${NO_SERVER_ID(box)}`);
      noteHanded(acc, box, newName);
      return [...notes, `Mail Files does not rename a mailbox on the Exchange account "${acc.name}". Nothing was changed.`, '', `The mailbox: ${showBoxName(box.label)}${box.segments.length > 1 ? ` (inside "${box.segments.slice(0, -1).join('/')}")` : ''}.`, `Its identifier on the Exchange server, in the form the Microsoft 365 connector takes: ${graphForm(box.serverId)}`, '', M365(graphForm(box.serverId), newName), 'Until Mail has caught up, Mail Files still finds it under its old name, or by that identifier.'].join('\n');
    }
    requireChecked('Renaming a mailbox', [acc]);
    if (acc.kind === 'unknown') throw new UserError(KIND_UNKNOWN(acc, 'rename a mailbox'));
    if (!['icloud', 'google', 'imap'].includes(acc.kind)) throw new UserError(`Mail Files renames mailboxes on iCloud, Google and other IMAP accounts only. "${acc.name}" is ${acc.kindLabel}. Rename it by hand in Mail. Nothing was asked of Mail.`);
    const key = `${acc.id}/${box.id}>${newName}`;
    if (!a.confirm_token) {
      const rulesLine = await renameRulesLine(acc, box, " (Mail has to be open for the rename itself.)");
      const token = issue('rename', key);
      ctx.log('PREVIEW', `rename mailbox ${box.label}`, `to ${acc.name}/${newPath}`);
      return ['PREVIEW. Nothing has been renamed yet.', '', `The mailbox ${box.label} (${acc.kindLabel}) would be renamed to: ${box.segments.length > 1 ? `${acc.name}/${newPath}` : newName}`, rulesLine, '', `Show this to the user and wait for an explicit yes. Then call mail_rename_mailbox again with the same account, mailbox and new name and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; only a click on "Rename" there renames it.`].join('\n');
    }
    redeem(a.confirm_token, 'rename', key);
    await ready();
    await permission('mail_rename_mailbox', `Rename a mailbox?\n\n${box.label}\nto\n${acc.name}/${newPath}\n\nClaude has asked the connector to do this. The messages stay in it; it can be renamed back in Mail.`, 'Do not rename', 'Rename', extra && extra.signal);
    await request('rename-mailbox', [acc.id, box.path, newName], { seconds: 30 });
    let look = {};
    const done = await seen(() => {
      const mb = ctx.store.mailboxes();
      look = { same: mb.byId.get(box.id), old: mb.boxes.some((b) => b.account.id === acc.id && sameName(b.path, box.path)), other: mb.boxes.find((b) => b.account.id === acc.id && sameName(b.path, newPath) && b.id !== box.id) };
      return Boolean(look.same && sameName(look.same.path, newPath) && !look.old);
    }, 10_000);
    if (done) { ctx.log('RENAME', box.label, `renamed to ${acc.name}/${newPath}; the same mailbox in Mail's index; approved in the window on the Mac`); return `Renamed: ${box.label} is now ${acc.name}/${newPath}, approved in the window on the Mac. Mail's index shows the same mailbox under the new name. Its messages keep their numbers.`; }
    const saw = [look.old ? `the mailbox still under its old name "${box.path}"` : '', look.other ? `the new name on another mailbox of the index (Mail may have made a new mailbox in place of renaming this one)` : '', !look.old && !look.other && !(look.same && sameName(look.same.path, newName)) ? 'neither the old name nor the new one' : ''].filter(Boolean);
    ctx.log('RENAME', box.label, `asked of Mail; NOT seen renamed within 10 seconds (${saw.join('; ')}); approved in the window on the Mac`);
    throw new UserError(`Mail accepted the request to rename ${box.label} to "${newName}" (approved in the window on the Mac), but within 10 seconds Mail's index showed ${saw.join(', and ') || 'something else'}. Look in Mail before asking again.`);
  });

  // ---- Deleting an empty mailbox (1.3.0) ---------------------------------------------------------------------------
  // Decided on 11 December 2026: an empty mailbox may be deleted, and nothing that holds a message or another
  // mailbox. Mail's scripting refuses it on every kind of account (-10000), so through Mail's own menu "Delete
  // Mailbox…", on iCloud, Google and Exchange, as the trial connector "Mail Files trial delete" 0.0.1 was seen to do
  // that night (lib/deletemailbox.js). Mail's scripting `delete` is never used. Several at once, at most 10, deepest
  // first, one window on the Mac; the rest with a token in the next request when the time runs out, as for making.
  const DEL_SWITCH_OFF = 'Deleting a mailbox needs Claude Helper (Plugin) switched on under Privacy & Security > Device Control and Data Access. It is off. Nothing was done.';
  const DEL_SWITCH_NOTICE = 'Deleting a mailbox needs Claude Helper (Plugin) switched on: System Settings > Privacy & Security > Device Control and Data Access. Switch it on, then ask Claude again. Nothing was done.';
  // What one more mailbox needs of the request's time: the looks, the selection twice, Mail's question and the look
  // whether it is gone. With less left, the series goes on in the next request.
  const NEXT_DELETE_SECONDS = 25;
  function deleteRefusal(acc, box, given) {
    if (isLater(box)) return LEFT_ALONE;
    if (standardBox(box)) return `"${box.label}" is one of the account's standard mailboxes, which are never deleted.`;
    for (let i = 1; i < box.segments.length; i++) if (NO_PARENT.has(mailboxKind(box.segments.slice(0, i)))) return `"${box.label}" lies inside the account's Trash, Junk, Drafts or Outbox. Mail Files deletes nothing there.`;
    if (acc.kind === 'exchange') {
      if (box.onServer == null) return NO_TABLE(acc);
      if (!box.serverId) return box.listed === false ? NO_SERVER_ID(box) : `Mail holds no identifier of the Exchange server for "${box.label}": it is a mailbox Mail made on this Mac only. Mail Files does not delete it; remove it by hand in Mail, and do not open Account Info in Mail while it exists (that can make Mail crash).`;
    } else if (box.listed === false) return `Mail does not show "${box.label}": it is an entry left in Mail's index (Mail did not show it when the self-check with Mail asked). There is nothing to delete in Mail.`;
    const held = Math.max(ctx.store.rowsIn(box.id), Number(box.total) || 0);
    if (held) return `"${box.label}" holds ${plural(held, 'message')}, by Mail's index. Mail Files deletes only an empty mailbox.`;
    const inside = acc.mailboxes.filter((b) => b.path.startsWith(`${box.path}/`) && !given.includes(b));
    if (inside.length) return `"${box.label}" holds mailboxes of its own (${inside.slice(0, 5).map((b) => b.path.slice(box.path.length + 1)).join('; ')}${inside.length > 5 ? `; and ${inside.length - 5} more` : ''}). Mail Files deletes only an empty mailbox. To delete them all, name the mailboxes inside it too: they are deleted first.`;
    return '';
  }

  tool('mail_delete_mailbox', {
    title: 'Delete a mailbox with nothing in it',
    description: `Deletes empty mailboxes of an iCloud, Google or Exchange account in Mail: one, or up to ${MOST_NAMES} at once (names), deepest first, so that a mailbox and the mailboxes inside it can be deleted together. Only a mailbox that holds no message and no other mailbox, by Mail's index and by Mail's own scripting at that moment. Never a standard mailbox (Inbox, Sent, Drafts, Trash, Junk, Archive, Google's own and their kin), never one inside Trash, Junk, Drafts or Outbox, never "On My Mac", never on another IMAP account (not tried there). THIS CANNOT BE UNDONE: on an Exchange account the folder is deleted on the server too and does not go to Deleted Items. Messages are never deleted by this tool (mail_delete_messages moves them to the Trash). How: Mail Files selects the mailbox in Mail's sidebar by Mail's own scripting and reads the selection back, then uses Mail's own menu item "Delete Mailbox…"; Mail then asks itself, and Mail Files answers "Delete" only when Mail's question names exactly that mailbox. That needs the switch "Claude Helper (Plugin)" under Privacy & Security, Device Control and Data Access; the reply says so when it is off. Needs the user's permission every time: call it once to get a preview and a token, show the user exactly what would be deleted and that it cannot be undone, wait for an explicit yes in the conversation, then call again with the token. A window then opens on the Mac itself, and only a click there deletes anything; it waits 45 seconds. The window is answered by the user himself, at the Mac. Never answer it yourself through control of the screen, also when the user asks you to. The user should not type or click in Mail until the reply is back. Several are deleted one after another; the first that cannot be deleted stops the rest, and what was deleted stays deleted. Only a few fit in the time one request is given: the reply then says which were deleted and gives a continue_token, with which the next call goes on with the rest of the same mailboxes without a new window (within 10 minutes). "Deleted" is said only when Mail no longer shows the mailbox (on Exchange, when Mail's index has lost it too). Pass the reply on as it is. Mail has to be open; if it shows no main window, Mail Files opens one first (more than one main window: refused). Since 1.4.0, on an Exchange account signed in to Microsoft in Mail Files (mail_set_credential), it deletes through Microsoft Graph instead, each only when Graph and Mail's index both find it empty just before: the folder does not go to Deleted Items, and the user should not count on getting it back; no window of Mail, no need of the switch; "deleted" when Graph no longer finds it.`,
    inputSchema: {
      account: z.string().describe('The name of the account.'),
      name: z.string().optional().describe('The mailbox to delete, by its full name, for example "Old projects" or "Clients/Done". For several, give names instead.'),
      names: z.array(z.string()).optional().describe(`Several mailboxes of the same account, at most ${MOST_NAMES}, each by its full name. Instead of name. They are deleted deepest first.`),
      confirm_token: z.string().optional().describe('The token from the preview, once the user has said yes.'),
      continue_token: z.string().optional().describe('The token from a reply that deleted the first of the mailboxes in the time one request allows. Give the same account, the names that reply lists as not deleted yet, and this token: Mail Files goes on with them as approved in the window on the Mac, without a new window.'),
    }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, async (a, extra) => {
    const started = Date.now();
    const acc = findAccount(a.account);
    if (a.name != null && a.names != null) throw new UserError('Give either name or names, not both. Nothing was asked of Mail.');
    const given = (a.names != null ? a.names : [a.name]).map((x) => String(x || '').trim());
    if (!given.length || given.some((x) => !x)) throw new UserError('Give the mailbox to delete by its name. Nothing was asked of Mail.');
    if (given.length > MOST_NAMES) throw new UserError(`At most ${MOST_NAMES} mailboxes are deleted in one request; ${given.length} were given. Nothing was asked of Mail.`);
    refuseLater([], [], given);
    if (acc.local) throw new UserError('Mail Files does not delete a mailbox "On My Mac". Delete it by hand in Mail, if it is to go. Nothing was asked of Mail.');
    if (acc.kind === 'unknown') throw new UserError(KIND_UNKNOWN(acc, 'delete a mailbox'));
    if (!['exchange', 'icloud', 'google'].includes(acc.kind)) throw new UserError(`Mail Files deletes mailboxes on iCloud, Google and Exchange accounts only ${acc.kind === 'imap' ? '(on another IMAP account it has not been tried)' : `("${acc.name}" is ${acc.kindLabel})`}. Delete it by hand in Mail. Nothing was asked of Mail.`);
    const notes = [];
    const boxes = [];
    for (const g of given) {
      const b = findBox(acc, g, notes);
      if (boxes.includes(b)) throw new UserError(`"${b.label}" is given twice. Nothing was asked of Mail.`);
      boxes.push(b);
    }
    for (const b of boxes) { const why = deleteRefusal(acc, b, boxes); if (why) throw new UserError(`${notes.length ? `${notes.join(' ')} ` : ''}${why} Nothing was asked of Mail.`); }
    requireChecked('Deleting a mailbox', [acc]);
    const ordered = boxes.map((b, i) => ({ b, i })).sort((x, y) => (y.b.segments.length - x.b.segments.length) || (x.i - y.i)).map((x) => x.b);
    const onExchange = acc.kind === 'exchange';
    const graphWay = onExchange ? await viaGraph(acc) : null;
    const placeName = acc.mailName || acc.name;
    const many = ordered.length > 1;
    const at = (b) => `${acc.name}/${b.path}`;
    const keyOf = (list) => `${acc.id}|${list.map((b) => b.id).join(',')}`;
    const NEVER_BACK = graphWay ? GRAPH_DELETE_WORDS : onExchange ? 'On the Exchange account the folder is deleted on the server too; it does not go to Deleted Items.' : '';
    if (!a.confirm_token && !a.continue_token) {
      // How many of Mail's rules name each mailbox: questions to Mail that only read, when Mail is open.
      const rulesLines = [];
      if (await ctx.mail.isRunning()) {
        for (const b of ordered) {
          let n;
          try { [n] = await request('rules-naming', [acc.id, b.path], { seconds: 20 }); } catch (e) { rulesLines.push(`Mail's rules could not be counted for ${b.path}: ${e.message}`); continue; }
          if (!/^\d+$/.test(String(n).trim())) { rulesLines.push(`Mail's rules could not be counted for ${b.path} (Mail answered "${String(n).slice(0, 40)}").`); continue; }
          const k = Number(n);
          if (k) rulesLines.push(`${plural(k, "of Mail's rules", "of Mail's rules")} on this Mac ${k === 1 ? 'moves or copies' : 'move or copy'} messages into ${many ? `"${b.path}"` : 'this mailbox'}. Once it is deleted ${k === 1 ? 'that rule names' : 'those rules name'} a mailbox that is not there any more: the user should look at ${k === 1 ? 'it' : 'them'} in Mail's settings, Rules.`);
        }
        if (!rulesLines.length) rulesLines.push(`None of Mail's rules on this Mac moves or copies messages into ${many ? 'these mailboxes' : 'this mailbox'}.`);
      } else rulesLines.push(`Mail is not open, so Mail's rules were not counted.${graphWay ? '' : ' (Mail has to be open for deleting.)'}`);
      const token = issue('mailbox-delete', keyOf(ordered));
      ctx.log('PREVIEW', `delete mailbox ${ordered.map(at).join(', ')}`, acc.kindLabel);
      return ['PREVIEW. Nothing has been deleted yet.', ...notes, '',
        many ? `${ordered.length} empty mailboxes would be deleted from the account ${acc.name} (${acc.kindLabel}), one after another, deepest first, in this order:\n${ordered.map((b) => `  ${b.path}`).join('\n')}` : `This empty mailbox would be deleted from the account ${acc.name} (${acc.kindLabel}): ${ordered[0].path}`,
        graphWay ? `It is deleted on the Exchange server. ${NEVER_BACK}` : `THIS CANNOT BE UNDONE.${NEVER_BACK ? ` ${NEVER_BACK}` : ''}`,
        graphWay ? `How: through Microsoft Graph, on the Exchange server, each only when Graph and Mail's index both find it empty (no message, no folder inside) just before. Mail was not asked; Mail no longer shows ${many ? 'them' : 'it'} after its next look at the server.` : `How: Mail Files selects ${many ? 'each' : 'it'} in Mail's sidebar by Mail's own scripting, then uses Mail's own menu item "Mailbox", "Delete Mailbox…". Mail then asks itself, naming the mailbox; Mail Files answers "Delete" only when Mail's question names exactly this mailbox, and "Cancel" otherwise. Just before, Mail Files asks Mail once more whether it is empty. The mailbox selected in Mail's main window changes; Mail may come to the front, and the user should not type or click in Mail until the reply is back. This needs the switch "Claude Helper (Plugin)" under Privacy & Security, Device Control and Data Access, and Mail open; if Mail shows no main window, Mail Files opens one first, before the window on the Mac (more than one: refused).`,
        ...rulesLines,
        ...(many ? ['The first that cannot be deleted stops the rest; what was deleted stays deleted.', ...(graphWay ? [] : ['Only a few (about two to four) fit in the time one request is given. The reply then says which were deleted, and gives a token with which Claude goes on with the rest of these same mailboxes in the next request, without a new window on the Mac (within 10 minutes).'])] : []),
        '', `Show this to the user, say plainly that it cannot be undone, and wait for an explicit yes. Then call mail_delete_mailbox again with the same account and ${many ? 'names' : 'name'} and confirm_token "${token}" (valid for 10 minutes). A window will then open on the Mac; only a click on "Delete" there deletes ${many ? 'them' : 'it'}.`].join('\n');
    }
    const continued = Boolean(a.continue_token);
    if (continued) redeem(a.continue_token, 'mailbox-delete-more', keyOf(ordered)); else redeem(a.confirm_token, 'mailbox-delete', keyOf(ordered));
    const approved = continued ? 'approved in the window on the Mac in an earlier request' : 'approved in the window on the Mac';
    if (graphWay) {
      // (1.4.0) Through Graph: empty by Mail's index and by Graph at that moment; Graph's plain delete; "deleted" when
      // Graph no longer finds it.
      if (!continued) await permission('mail_delete_mailbox', `${many ? `Delete these ${ordered.length} empty mailboxes?` : 'Delete this empty mailbox?'}\n\n${ordered.map(at).join('\n')}\n\nClaude has asked the connector to do this, on the Exchange server through Microsoft Graph. ${GRAPH_DELETE_WORDS}`, 'Keep', 'Delete', extra && extra.signal);
      const fate = []; let failed = false;
      for (const b of ordered) {
        let held = 0; try { held = ctx.store.rowsIn(b.id); } catch { held = 0; }
        const id = graphForm(b.serverId);
        let why = held ? `it holds ${plural(held, 'message')} now, by Mail's index` : '';
        if (!why) { try { const f = await graphApi.folder(graphWay.user, id, { deadline: GRAPH_TIME() }); why = await graphSameFolder(graphWay.user, acc, b, f); if (!why && (f.totalItemCount || f.childFolderCount)) why = `the server says it holds ${plural(f.totalItemCount || 0, 'message')} and ${plural(f.childFolderCount || 0, 'folder')}`; } catch (e) { why = `Graph could not say whether it is empty (${graphSays(e)})`; } }
        if (!why) { try { await graphApi.deleteFolder(graphWay.user, id, { deadline: GRAPH_TIME() }); } catch (e) { why = `Graph did not delete it (${graphSays(e)})`; } }
        let gone = false;
        if (!why) { try { await graphApi.folder(graphWay.user, id, { deadline: GRAPH_TIME() }); } catch (e) { gone = e.status === 404; } }
        if (why || !gone) {
          const text = why ? `"${at(b)}" was NOT deleted: ${why}.` : `Graph took the delete of "${at(b)}", but still finds the folder, so whether the server has deleted it is not known yet.`;
          ctx.log('MAILBOX', at(b), `NOT deleted through Microsoft Graph: ${why || 'still found after the delete'}; ${approved}`);
          if (!many && !continued) throw new UserError(`${text} Nothing else was changed.`);
          fate.push({ b, text: `  ${at(b)}: ${text}` }); failed = true; break;
        }
        rememberDeleted(acc, b.path); noteDeleted(ctx, b);
        ctx.log('MAILBOX', at(b), `deleted on the Exchange server through Microsoft Graph (the plain delete); Graph no longer finds it; ${approved}`);
        fate.push({ b, deleted: true, text: `  ${at(b)}: deleted on the Exchange server.` });
      }
      const after = `${GRAPH_DELETED_WORDS} Mail no longer shows it after its next look at the server.`;
      if (!many && !continued) return `Deleted on the Exchange server: ${at(fate[0].b)}, ${approved}, through Microsoft Graph, which no longer finds it. ${after}`;
      const count = fate.filter((f) => f.deleted).length;
      const out = [`${count} of ${ordered.length} mailboxes deleted on the Exchange server of the account ${acc.name}, ${approved}, through Microsoft Graph:`, ...fate.map((f) => f.text), ...ordered.slice(fate.length).map((b) => `  ${at(b)}: not tried (the series stopped).`), '', after];
      if (failed) throw new UserError(out.join('\n'));
      return out.join('\n');
    }
    await ready();
    // Before the window is shown: the switch, and Mail's windows (exactly one main window, nothing open on it).
    const switchOff = () => new UserError(`${DEL_SWITCH_OFF}${ctx.notice(DEL_SWITCH_NOTICE) ? ' Mail Files has also said so in a window on the Mac.' : ''}`);
    const sw = await ctx.mail.switchState();
    if (sw === 'off') throw switchOff();
    if (sw !== 'on') throw new UserError(`Mail Files could not find out whether the switch "Claude Helper (Plugin)" is on (${sw.replace(/^not known: /, '')}). Nothing was done.`);
    // (1.3.0-rc.2) With no main window, one is opened now, before the window on the Mac, so that it settles while the
    // user reads that window; Mail is left in the background.
    let openedAt = 0; const lead = [];
    try { ({ openedAt } = await deleteWindowRules(ctx.mail)); } catch (e) { if (e instanceof SwitchOff) throw switchOff(); throw e; }
    if (openedAt) lead.push(`Mail had no main window open; Mail Files opened Mail's main window by Mail's scripting, ${continued ? '' : 'before asking in the window on the Mac, '}and left Mail in the background.`);
    if (!continued) {
      await permissionAfterOpening(openedAt, 'mail_delete_mailbox', `${many ? `Delete these ${ordered.length} empty mailboxes?` : 'Delete this empty mailbox?'}\n\n${ordered.map(at).join('\n')}\n\nClaude has asked the connector to do this. THIS CANNOT BE UNDONE.${NEVER_BACK ? ` ${NEVER_BACK}` : ''}${openedAt ? "\n\nMail Files opened Mail's main window (Mail had none open). Leave it open." : ''}\n\nMail Files selects ${many ? 'each' : 'it'} in Mail's sidebar and uses Mail's menu "Delete Mailbox…". Mail then asks itself, and Mail Files answers "Delete" only when Mail's question names that mailbox. Do not type or click in Mail until it is done.`, 'Keep', 'Delete', extra && extra.signal);
      // Mail's windows looked at again after the window on the Mac: a main window gone meanwhile is opened again.
      let again;
      try { again = await deleteWindowRules(ctx.mail); } catch (e) { if (e instanceof SwitchOff) throw switchOff(); throw new UserError([...lead, e.message].join('\n')); }
      if (again.opened) { openedAt = again.openedAt; lead.push("Mail's main window had gone by the time the window on the Mac was answered; Mail Files opened one again by Mail's scripting and left Mail in the background."); }
    }
    const withLead = (t) => [...lead, t].join('\n');

    // One after another, deepest first; the first that cannot be deleted stops the rest.
    const fate = []; let failed = false; let rest = [];
    const deadline = started + REQUEST_SECONDS * 1000;
    for (let i = 0; i < ordered.length; i++) {
      const b = ordered[i];
      if (i > 0 && deadline - Date.now() < NEXT_DELETE_SECONDS * 1000) { rest = ordered.slice(i); break; }
      // Mail's index once more, at this moment.
      let held = 0; try { held = ctx.store.rowsIn(b.id); } catch { held = 0; }
      let r;
      if (held) r = { outcome: 'nothing', log: `${plural(held, 'message')} in Mail's index`, times: {}, text: `"${at(b)}" holds ${plural(held, 'message')} now, by Mail's index. Mail Files deletes only an empty mailbox. Nothing was clicked. Nothing was deleted.` };
      else {
        try { r = await deleteByMenu(ctx.mail, { accountId: acc.id, accountName: placeName, segments: b.segments, label: at(b), deadline, openedAt: i ? 0 : openedAt }); } catch (e) {
          r = e instanceof SwitchOff ? { outcome: 'nothing', log: 'the switch is off', times: {}, text: DEL_SWITCH_OFF.replace(' Nothing was done.', ' Nothing more was clicked.') }
            : { outcome: 'unclear', log: `stopped: ${e.message}`, times: {}, text: `Mail Files stopped: ${e.message} Look at Mail before asking again.` };
        }
      }
      const times = showDeleteTimes(r.times || {});
      const tail = `${approved}${continued ? ' (continued)' : ''}${i === 0 && lead.length ? `; ${lead.join(' ')}` : ''}${times ? `; ${times}` : ''}`;
      if (r.outcome !== 'deleted') {
        ctx.log('MAILBOX', at(b), `NOT deleted (${r.outcome}): ${r.log}; ${tail}`);
        if (!many && !continued) throw new UserError(withLead(r.text));
        fate.push({ b, text: `  ${at(b)}: ${['nothing', 'cancelled'].includes(r.outcome) ? 'NOT deleted.' : 'not known whether it was deleted.'} ${r.text.replace(/\n/g, ' ')}` }); failed = true; break;
      }
      rememberDeleted(acc, b.path);
      const lost = await seen(() => !ctx.store.mailboxes().byId.has(b.id), Math.max(500, Math.min(5000, deadline - Date.now() - 2000)));
      if (onExchange && !lost) {
        ctx.log('MAILBOX', at(b), `"Delete" pressed; Mail no longer shows it; Mail's index still lists it with the server's identifier; ${tail}`);
        const said = `Mail no longer shows "${at(b)}" (${approved}), but Mail's index still lists it with the Exchange server's identifier, so whether the server has deleted it is not known yet. Mail Files does not use it meanwhile. Look in Mail and in Outlook in a few minutes; do not ask for it to be deleted a second time.`;
        if (!many && !continued) throw new UserError(withLead(said));
        fate.push({ b, text: `  ${at(b)}: not known whether the server has deleted it. ${said}` }); failed = true; break;
      }
      ctx.log('MAILBOX', at(b), `deleted through Mail's menu; Mail no longer shows it; ${lost ? "Mail's index has lost it" : "Mail's index still lists it"}; ${tail}`);
      fate.push({ b, deleted: true, lost, text: `  ${at(b)}: ${lost ? 'deleted.' : "deleted; Mail's index still lists it for a while."}` });
    }
    const serverLine = onExchange ? 'On the Exchange account the server no longer has it either: a deleted folder does not go to Deleted Items.' : '';
    if (!many && !continued) {
      const f = fate[0];
      return withLead(`Deleted: ${at(f.b)}, ${approved}. Mail no longer shows it${f.lost ? ", and Mail's index has lost it." : ". Mail's index still lists it for a while; Mail Files does not use it meanwhile."}${serverLine ? ` ${serverLine}` : ''} This cannot be undone.`);
    }
    const count = fate.filter((f) => f.deleted).length;
    const out = [...lead, `${count} of ${ordered.length} mailboxes deleted from the account ${acc.name}, ${approved}:`, ...fate.map((f) => f.text)];
    if (rest.length) {
      const token = issue('mailbox-delete-more', keyOf(rest));
      ctx.log('MAILBOX', rest.map(at).join(', '), `not deleted yet: the time one request is given ran out; a token to go on given; ${approved}`);
      out.push(...rest.map((b) => `  ${at(b)}: not deleted yet (the time one request is given ran out).`), '',
        `To go on with the rest, call mail_delete_mailbox again with the same account, names ${JSON.stringify(rest.map((b) => b.path))} and continue_token "${token}" (valid for 10 minutes). No new window opens on the Mac: these mailboxes were approved in it. The user should still not type or click in Mail until the reply is back.`);
    } else out.push(...ordered.slice(fate.length).map((b) => `  ${at(b)}: not tried (the series stopped).`));
    if (count) out.push('', `${onExchange ? `${serverLine.replace('has it either', `has ${count === 1 ? 'it' : 'them'} either`)} ` : ''}This cannot be undone.`);
    if (failed) throw new UserError(out.join('\n'));
    return out.join('\n');
  });

  // ---- A mailbox's identifier on the Exchange server (reads only) ---------------------------------------------------
  tool('mail_mailbox_server_id', {
    title: "A mailbox's identifier on the Exchange server",
    description: 'Reads only. For a mailbox of an Exchange account: the identifier the Exchange server has for it, from Mail\'s own index, in the form the Microsoft 365 connector takes ("+" written as "_", "/" as "-"). Or the plain answer that Mail holds none for it: then it is a mailbox Mail made on this Mac only, which the server does not have; it is to be removed by hand in Mail, and Account Info in Mail is not to be opened while it exists (that can make Mail crash). Nothing is asked of Mail.',
    inputSchema: {
      account: z.string().describe('The name of the account.'),
      mailbox: z.string().describe('The name of the mailbox.'),
    }, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const acc = findAccount(a.account);
    if (acc.scheme !== 'ews') throw new UserError(`"${acc.name}" is not an Exchange account (it is ${acc.kindLabel}). Only the mailboxes of an Exchange account have such an identifier in Mail's index.`);
    const notes = [];
    const box = findBox(acc, a.mailbox, notes);
    if (box.onServer == null) throw new UserError(NO_TABLE(acc));
    if (!box.serverId) return [...notes, NO_SERVER_ID(box)].join('\n');
    return [...notes, `The identifier of "${box.label}" on the Exchange server, in the form the Microsoft 365 connector takes:`, graphForm(box.serverId), '', `As Mail keeps it: ${box.serverId}`, '', `To rename it: ${M365(graphForm(box.serverId), '').replace(/^On the Exchange account, rename it/, 'use')}`].join('\n');
  });

  // ---- Bringing down what Mail has not downloaded (1.1.0) -----------------------------------------------------------
  // The note for 1.1.0 on bringing down missing messages, in the place of a full rebuild of Mail. What
  // is missing: the messages of the covered mailboxes (not Trash, Junk, Drafts, Outbox or Send Later; nothing on the "do not
  // index" list or of a switched-off account) whose file is not on this Mac, or whose attachments that Mail keeps
  // apart are not all here. The first call counts, asking Mail nothing; with the token, a batch is brought down.
  // (1.1.2-rc.2, point 4 of the check) Nor a mailbox that Mail does not show, or one under it: Mail cannot bring down what it
  // does not have. Those are counted apart (`hidden`), so that the count can say how many were left out and why.
  function missingNow() {
    const all = coveredBoxes(ctx).filter((b) => !['trash', 'junk', 'drafts', 'outbox', 'scheduled'].includes(b.kind) && !b.account.removed); // (1.1.2) Mail cannot bring down the mail of an account removed from it
    const boxes = all.filter((b) => b.listed !== false);
    const hiddenBoxes = all.filter((b) => b.listed === false);
    const byId = ctx.store.mailboxes().byId;
    const out = []; const partial = [];
    out.hidden = { boxes: 0, messages: 0 };
    if (hiddenBoxes.length) {
      const seen = new Set();
      for (const r of ctx.store.listing(hiddenBoxes.map((b) => b.id))) { const box = byId.get(Number(r.mailbox)); if (box && !ctx.store.fileOf({ id: Number(r.id), mailbox: box })) { out.hidden.messages++; seen.add(box.id); } }
      out.hidden.boxes = seen.size;
    }
    for (const r of ctx.store.listing(boxes.map((b) => b.id))) {
      const box = byId.get(Number(r.mailbox)); if (!box) continue;
      const at = ctx.store.fileOf({ id: Number(r.id), mailbox: box });
      const year = (ctx.store.toDate(r.received) || { getUTCFullYear: () => 0 }).getUTCFullYear() || 'no date';
      if (!at) { out.push({ id: Number(r.id), box, state: 'none', year }); continue; }
      if (at.partial) partial.push({ id: Number(r.id), box, year, dir: at.attachmentsDir });
    }
    // A message kept in parts: its attachments are in folders of their own, one for each part; fewer folders with a
    // file in them than attachments in Mail's index means some are not here.
    const names = ctx.store.attachmentNames(partial.map((p) => p.id));
    for (const p of partial) {
      const want = (names.get(p.id) || []).length; if (!want) continue;
      let have = 0; try { for (const d of fs.readdirSync(p.dir)) { try { if (fs.readdirSync(path.join(p.dir, d)).some((n) => n !== '.DS_Store' && !n.startsWith('._'))) have++; } catch { /* not a folder */ } } } catch { have = 0; }
      if (have < want) out.push({ id: p.id, box: p.box, state: 'part', year: p.year });
    }
    return out;
  }
  const hiddenLine = (list) => (list.hidden && list.hidden.messages ? `Left out: ${plural(list.hidden.messages, 'message')} not on this Mac in ${plural(list.hidden.boxes, 'mailbox', 'mailboxes')} that Mail does not show (left in Mail's index, or under such a mailbox). Mail cannot bring down what it does not have.` : '');
  const kindOfName = (n) => { const e = String(n).toLowerCase().split('.').pop(); return e === 'pdf' ? 'PDF' : ['doc', 'docx'].includes(e) ? 'Word' : ['xls', 'xlsx', 'csv'].includes(e) ? 'Excel' : 'other'; };
  function countLines(list) {
    const none = list.filter((x) => x.state === 'none').length; const part = list.length - none;
    const tally = (key) => { const m = new Map(); for (const x of list) { const k = key(x); const v = m.get(k) || { none: 0, part: 0 }; v[x.state]++; m.set(k, v); } return [...m].sort((a, b) => (b[1].none + b[1].part) - (a[1].none + a[1].part)); };
    const show = (v) => `${v.none.toLocaleString('en-GB')} not here, ${v.part.toLocaleString('en-GB')} in part`;
    const att = new Map(); for (const [, ns] of ctx.store.attachmentNames(list.map((x) => x.id))) for (const n of ns) att.set(kindOfName(n), (att.get(kindOfName(n)) || 0) + 1);
    const lines = [`Not on this Mac: ${plural(none, 'message')}. On this Mac only in part (some attachments not here): ${plural(part, 'message')}.`,
      `Attachments listed in Mail's index for these messages, by kind: ${['PDF', 'Word', 'Excel', 'other'].map((k) => `${k} ${(att.get(k) || 0).toLocaleString('en-GB')}`).join(', ')}.`, '', 'By account:'];
    for (const [k, v] of tally((x) => x.box.account.name)) lines.push(`  ${k}: ${show(v)}`);
    lines.push('', 'By mailbox (the 30 with most):'); for (const [k, v] of tally((x) => x.box.label).slice(0, 30)) lines.push(`  ${k}: ${show(v)}`);
    lines.push('', 'By year received:'); for (const [k, v] of tally((x) => String(x.year)).sort((a, b) => String(b[0]).localeCompare(String(a[0])))) lines.push(`  ${k}: ${show(v)}`);
    return { none, part, lines };
  }
  // The catch-up runs in the background (decided on 30 November 2026: one message takes Mail about
  // 12 s, so a few thousand would need hundreds of calls). It starts only on the user's yes, brings one message
  // down at a time, and lets every other request to Mail go first (it asks for the next message only after a
  // pause, so a request that came in meanwhile is next in line). It stops at the first sign of trouble, at a
  // changed read mark or flag, when Mail is closed, when the connector stops, or when it is told to stop. It is
  // not taken up again by itself after a restart: that needs a new yes.
  // (1.1.1, point 5 of the check) A message that the check refuses (Mail keeps another message under its number) is left
  // untouched and skipped, with both sides in the log; the catch-up goes on with the next. The check stays as strict.
  // (1.1.1, point 6 of the check) After one slow answer from Mail (no answer within its time) it waits 5 minutes, with a line
  // in the log, and asks for that message once more; it stops only if Mail is slow again, is closed, or a mark changed.
  // (1.1.1, the answer of 1 December) At most three such waits within one hour: after the third, once its message
  // has been asked for again, the catch-up stops and says so. Mail that keeps stalling is left alone until someone looks.
  // (For the tests the wait can be shortened; on the real store that setting is ignored.)
  const WAITS_AN_HOUR = 3;
  // (1.4.0, Part 2 item 4) After 20 skips in a row the catch-up stops: Mail may have renumbered its messages. And while a
  // window of the connector is open on the Mac, it asks Mail nothing, so that the user's answer meets a quiet Mail.
  const SKIPS_IN_A_ROW = 20;
  async function giveWay() {
    if (!ctx.windowsOpen()) return;
    ctx.log('FETCH', 'catch-up', 'waits while a window of the connector is open on the Mac');
    while (ctx.windowsOpen() && !catchUp.stop && !ctx.closing) await sleep(300);
  }
  const CATCH_UP_WAIT = (Number(testSetting('MAILFILES_CATCHUP_WAIT_SECONDS')) || 300) * 1000;
  const waitWords = CATCH_UP_WAIT >= 60_000 ? plural(Math.round(CATCH_UP_WAIT / 60_000), 'minute') : plural(Math.round(CATCH_UP_WAIT / 1000), 'second');
  const catchUp = { running: false, started: 0, ended: 0, done: 0, late: 0, skipped: [], waits: 0, waitTimes: [], waitingUntil: 0, total: 0, stop: false, why: '', count: null };
  const progress = () => {
    if (!catchUp.started) return '';
    const sk = catchUp.skipped.length;
    const n = `${plural(catchUp.done, 'message')} brought down, ${plural(catchUp.late, 'message')} asked of Mail and not here in time, of ${catchUp.total}${sk ? `, ${plural(sk, 'message')} skipped because Mail keeps another message under its number${sk <= 10 ? ` (${catchUp.skipped.map((x) => `#${x}`).join(', ')})` : ''}` : ''}${catchUp.waits ? `, ${plural(catchUp.waits, 'wait')} of ${waitWords} after a slow answer from Mail` : ''}`;
    if (catchUp.running) return `The catch-up is running in the background since ${showDate(new Date(catchUp.started))}: ${n}.${catchUp.waitingUntil ? ` Mail was slow to answer: it waits until ${showDate(new Date(catchUp.waitingUntil))}, then asks for that message once more.` : ''}${catchUp.stop ? ' It stops after the message it is at.' : ''}`;
    return `The catch-up of ${showDate(new Date(catchUp.started))} ended at ${showDate(new Date(catchUp.ended))}: ${n}. ${catchUp.why}`;
  };
  ctx.catchUpLine = progress; // (for the status)
  async function runCatchUp(list) {
    catchUp.running = true; catchUp.started = Date.now(); catchUp.ended = 0; catchUp.done = 0; catchUp.late = 0; catchUp.skipped = []; catchUp.waits = 0; catchUp.waitTimes = []; catchUp.waitingUntil = 0; catchUp.total = list.length; catchUp.stop = false; catchUp.why = '';
    ctx.log('FETCH', 'catch-up', `started in the background on the user's yes: ${list.length} message(s) to bring down`);
    let inARow = 0;
    try {
      for (const x of list) {
        if (catchUp.stop) { catchUp.why = 'Stopped when asked to.'; break; }
        if (ctx.closing) { catchUp.why = 'Stopped: the connector was closing.'; break; }
        await sleep(ctx.mail.pauseMs + 400); // (a request that came in meanwhile goes first)
        await giveWay();
        if (catchUp.stop) { catchUp.why = 'Stopped when asked to.'; break; }
        if (ctx.closing) { catchUp.why = 'Stopped: the connector was closing.'; break; }
        let m; try { m = ctx.store.get(x.id); } catch { continue; } // (gone from Mail since it was counted)
        const once = () => fetchOne(ctx, m, { deadline: Date.now() + Math.min(45_000, REQUEST_MS), why: 'the catch-up' });
        let r;
        try { r = await once(); } catch (e) {
          if (!(e instanceof MailBusy)) throw e;
          catchUp.waits++; catchUp.waitTimes.push(Date.now()); catchUp.waitingUntil = Date.now() + CATCH_UP_WAIT;
          ctx.log('FETCH', 'catch-up', `Mail did not answer in time for #${m.id}; waiting ${waitWords}, then asking for it once more`);
          while (Date.now() < catchUp.waitingUntil && !catchUp.stop && !ctx.closing) await sleep(Math.min(1000, Math.max(1, catchUp.waitingUntil - Date.now())));
          catchUp.waitingUntil = 0;
          if (catchUp.stop) { catchUp.why = 'Stopped when asked to.'; break; }
          if (ctx.closing) { catchUp.why = 'Stopped: the connector was closing.'; break; }
          try { r = await once(); } catch (e2) {
            if (!(e2 instanceof MailBusy)) throw e2;
            catchUp.why = `STOPPED at #${m.id}: Mail did not answer in time twice, ${waitWords} apart. ${e2.message}`; break;
          }
        }
        const lastHour = catchUp.waitTimes.filter((w) => w > Date.now() - 3_600_000).length;
        if (r.marks) { catchUp.why = `STOPPED at #${m.id}: ${r.marks} Nothing more was asked of Mail. Look at that message in Mail.`; break; }
        if (r.done) { catchUp.done++; inARow = 0; }
        else if (r.notSame) {
          catchUp.skipped.push(m.id); inARow++;
          ctx.log('FETCH', 'catch-up', `#${m.id} skipped: Mail keeps another message under that number; ${inARow >= SKIPS_IN_A_ROW ? `${SKIPS_IN_A_ROW} in a row, so the catch-up stops` : 'the catch-up goes on'}`);
          if (inARow >= SKIPS_IN_A_ROW) { catchUp.why = `STOPPED after #${m.id}: ${SKIPS_IN_A_ROW} messages in a row were skipped because Mail keeps another message under their numbers. Mail may have renumbered its messages (for instance after rebuilding its index). Count again with mail_fetch_missing and start it with a new yes.`; break; }
        }
        else if (r.trouble) { catchUp.why = `STOPPED at #${m.id}: ${r.text}`; break; }
        else { catchUp.late++; inARow = 0; }
        if (lastHour >= WAITS_AN_HOUR) { catchUp.why = `STOPPED after #${m.id}: Mail was slow to answer ${lastHour} times within an hour, and the catch-up waited ${waitWords} each time. It leaves Mail alone until someone has looked at it; start it again with a new yes.`; break; }
        if ((catchUp.done + catchUp.late) % 25 === 0) ctx.log('FETCH', 'catch-up', `${catchUp.done} brought down, ${catchUp.late} not here in time, of ${catchUp.total}`);
      }
      if (!catchUp.why) catchUp.why = catchUp.late ? `Done; the ${plural(catchUp.late, 'message')} not here in time can be counted and asked for again.` : 'Done.';
    } catch (e) { catchUp.why = `STOPPED: ${e && e.message || e}`; } finally {
      catchUp.running = false; catchUp.ended = Date.now();
      ctx.log('FETCH', 'catch-up', `ended: ${catchUp.done} brought down, ${catchUp.late} not here in time, of ${catchUp.total}${catchUp.waits ? `, ${catchUp.waits} wait(s) after a slow answer` : ''}${catchUp.skipped.length ? `, ${catchUp.skipped.length} skipped (${catchUp.skipped.slice(0, 50).map((x) => `#${x}`).join(' ')}${catchUp.skipped.length > 50 ? ' ...' : ''})` : ''}; ${catchUp.why}`);
    }
  }
  tool('mail_fetch_missing', {
    title: 'Bring down what Mail has not downloaded',
    description: 'Counts, and with the user\'s yes brings down from the server, the messages that Mail lists but has not downloaded to this Mac, or not in full (attachments missing). Called without a token: a count only, by account, mailbox and year, asking Mail nothing, with a token (and, while a catch-up runs, how far it has got). Show it to the user; only after their yes in the conversation, call again with the token: the catch-up then runs in the background, one message at a time, newest first, by asking Mail for each message\'s source, which changes nothing in Mail (read marks and flags stay as they are, and this is checked). Every other request to Mail goes first. A message under whose number Mail keeps another message is left untouched and skipped (named in the status and the log); after a slow answer from Mail it waits 5 minutes and asks for that message once more, and after three such waits within an hour it stops. Otherwise it stops at the first sign of trouble, when Mail is closed, or when this tool is called with stop set to true. mail_connector_status shows how far it has got. Trash, Junk, Drafts, Send Later, the "do not index" list and switched-off accounts are left out. Mail has to be open, and the self-check with Mail must have passed for the account.',
    inputSchema: {
      confirm_token: z.string().optional().describe('The token from the count, once the user has said yes.'),
      stop: z.boolean().optional().describe('true: stop the catch-up that is running (after the message it is at).'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (a) => {
    if (a.stop) {
      if (!catchUp.running) return `No catch-up is running. ${progress()}`.trim();
      catchUp.stop = true; ctx.log('FETCH', 'catch-up', 'asked to stop');
      return `The catch-up stops after the message it is at. ${progress()}`;
    }
    if (a.confirm_token && catchUp.running) return `A catch-up is running already; nothing more was started. ${progress()}`;
    const list = missingNow();
    const c = countLines(list);
    ctx.fetchCount = { when: new Date(), none: c.none, part: c.part };
    if (!a.confirm_token) {
      ctx.log('FETCH', 'count', `${c.none} not on this Mac, ${c.part} in part; Mail asked nothing`);
      const now = progress() ? `\n\n${progress()}` : '';
      const hid = hiddenLine(list) ? `\n${hiddenLine(list)}` : '';
      if (!list.length) return `Every message of the covered mailboxes is on this Mac in full. Nothing to bring down.${hid}${now}`;
      return [`COUNT (Mail was asked nothing). ${c.lines[0]}`, ...(hid ? [hiddenLine(list)] : []), ...c.lines.slice(1), '', catchUp.running ? progress() : `To bring them down, show this to the user and, only after their yes, call again with confirm_token "${issue('fetch', 'missing', c.lines[0])}". The catch-up then runs in the background, one message at a time, newest first; every other request to Mail goes first. Nothing in Mail changes: read marks and flags stay as they are. mail_connector_status shows how far it has got; this tool with stop set to true stops it.`].join('\n') + (catchUp.running ? '' : now);
    }
    redeem(a.confirm_token, 'fetch', 'missing');
    if (!list.length) return 'Every message of the covered mailboxes is on this Mac in full. Nothing to bring down.';
    await ready();
    runCatchUp(list); // (not waited for: it runs in the background)
    return `Started in the background: ${plural(list.length, 'message')} to bring down, one at a time, newest first. Every other request to Mail goes first. mail_connector_status, or this tool without a token, shows how far it has got; this tool with stop set to true stops it. A message under whose number Mail keeps another message is skipped; after a slow answer from Mail it waits 5 minutes and asks for that message once more, and after three such waits within an hour it stops. Otherwise it stops by itself at the first sign of trouble, when Mail is closed, or when the Claude app closes, and is not taken up again without a new yes.`;
  });
}
