// Mail Files' own list of files (1.5.3, point 1): which message holds which files, read from the messages themselves. Mail's index leaves some files
// out, and counts the pictures of a signature as attachments. The list lies in the search index (lib/textindex.js) and is filled by the background
// reading (core/background.js); a search by attachment first looks at a number of messages that are not in it yet.
// For has_attachment: a message the list has looked at is decided by the list alone, also when a file of it is not on this Mac: the message on this
// Mac still names each of its parts (1.5.3-rc.2, point 5; rc.1 asked Mail's index for those, which counts pictures inside the text). Mail's index
// decides only for a message that is not on this Mac at all, that could not be read, or that was not looked at yet, and the reply says so. For attachment_name either of the two is enough. A line of the list counts only for the message it was written for: the date, the mailbox
// and the Message-ID must still be the same (Mail can give a number to another message). A line an earlier version wrote by a reading that has been
// mended since (LOOK in lib/textindex.js) stands until the message has been looked at once more.
import fs from 'node:fs';
import { attachmentsOf, oneLine } from '../lib/content.js';
import { findAttachmentFile } from '../lib/emlx.js';
import { fold, stampOf } from '../lib/store.js';
import { coveredBoxes } from './background.js';
import { plural } from './show.js';

const RECENT_MS = 2 * 86_400_000; // Mail may take a message first and its file a little later, under the same number: messages this new are looked at again
const NOW_MOST = 200; const NOW_MS = 3000; // looked at during a search: at most so many messages, for so long
const PART_MOST = 500; // messages not wholly here that a search looks for again; with more, the background reading does it
const MOST_FILES = 500; // of one message

// Why the list is not kept, in words, or ''.
export function notKept(ctx) {
  if (!ctx.backgroundIndex) return 'reading in the background is switched off in the settings';
  if (ctx.bg.blocked) return ctx.bg.blocked;
  if (!ctx.bg.allowed) return 'the self-check (mail_preflight) has not passed yet on this Mac for this version';
  return '';
}
const diskOf = (at) => (at ? `${at.size}|${Math.round(at.mtimeMs)}|${at.partial ? 'part' : 'whole'}` : '');
const fits = (rec, m) => Boolean(rec) && rec.stamp === m.stamp && rec.mid === (m.mid ?? m.messageId ?? '');

// Looks at one message: { id, stamp, mid, box }. `read`: its attachments, when it has been read already (with where it lay: `at`).
export function lookAt(ctx, m, read = null) {
  const at = read ? read.at : ctx.store.fileOf({ id: m.id, mailbox: m.box });
  const look = { stamp: m.stamp, mid: m.mid, disk: diskOf(at), state: 'absent', list: [] };
  if (!at) return look;
  try {
    let atts = read && read.attachments;
    if (!atts) { const loaded = ctx.store.load({ id: m.id, mailbox: m.box }, { whole: false }); if (!loaded) return { ...look, disk: '' }; atts = attachmentsOf(loaded.raw); }
    look.state = 'whole';
    for (const a of atts.slice(0, MOST_FILES)) {
      const name = oneLine(a.name).slice(0, 1000); let size = a.size; let here = a.onThisMac;
      if (!here) { const file = findAttachmentFile(at.attachmentsDir, a.node); if (file) { here = true; try { size = fs.statSync(file).size; } catch { size = null; } } } // (Mail keeps it apart from the message)
      if (!here) look.state = 'part';
      look.list.push({ part: a.part, name, folded: fold(name), kind: a.type, size, place: a.place, here });
    }
  } catch { look.state = 'failed'; look.list = []; }
  return look;
}

// Does the list decide for this message? Whole on this Mac, or in part: its parts are all named in it.
const decides = (rec) => Boolean(rec) && (rec.state === 'whole' || rec.state === 'part');

// Must a message that is in the list be looked at again? One of the last days, or one that was not wholly here: when its file has changed since, or a
// file of it that was missing has come.
export function changedSince(ctx, m, rec, files) {
  const recent = m.when && Date.now() - m.when.getTime() < RECENT_MS;
  if (!recent && rec.state === 'whole') return false;
  const at = ctx.store.fileOf({ id: m.id, mailbox: m.box });
  if (diskOf(at) !== rec.disk) return true;
  return rec.state === 'part' && (files() || []).some((f) => !f.here && findAttachmentFile(at.attachmentsDir, { number: f.part, filename: f.name }));
}

export function writeLooks(ctx, looks) {
  if (!looks.length) return;
  ctx.index.begin();
  try { for (const [id, look] of looks) ctx.index.putOwn(id, look); ctx.index.commit(); } catch (e) { ctx.index.rollback(); throw e; }
}

// ---- During a request ---------------------------------------------------------------------------------------------------
// What the list says of these messages ({ id, stamp, mid, mailbox, received }), after a look at the newest of those that are not in it yet.
// Map: number -> the row, with its files (`list`) when it was looked at just now. A message without a row has not been looked at.
function rowsFor(ctx, all) {
  const have = ctx.index.looked(all.length > 2000 ? null : all.map((m) => m.id)); const out = new Map(); const todo = []; const older = [];
  const byId = ctx.store.mailboxes().byId; let part = 0;
  for (const c of all) {
    const m = { ...c, box: byId.get(c.mailbox), when: ctx.store.toDate(c.received) }; const rec = have.get(m.id);
    if (!fits(rec, m)) { todo.push(m); continue; }
    if (rec.older) { out.set(m.id, rec); older.push(m); continue; } // (what is not in the list yet goes first)
    if (rec.state !== 'whole' && ++part > PART_MOST) { out.set(m.id, rec); continue; }
    if (changedSince(ctx, m, rec, () => ctx.index.ownFiles([m.id]).get(m.id))) todo.push(m); else out.set(m.id, rec);
  }
  // Only what the background reading would read as well: nothing on the "do not index" list, no account that is switched off.
  const newest = (a, b) => (b.when ? b.when.getTime() : 0) - (a.when ? a.when.getTime() : 0);
  const first = [...todo.sort(newest), ...older.sort(newest)].slice(0, NOW_MOST); const may = new Set(first.length ? ctx.store.listing(coveredBoxes(ctx).map((b) => b.id), first.map((m) => m.id)).map((r) => Number(r.id)) : []);
  const until = Date.now() + NOW_MS; const looks = [];
  for (const m of first) {
    if (!may.has(m.id)) continue;
    if (Date.now() > until) break;
    const look = lookAt(ctx, m); looks.push([m.id, look]); const n = (p) => look.list.filter((f) => f.place === p).length;
    out.set(m.id, { ...look, files: n('file'), pictures: n('picture'), others: look.list.length - n('file') - n('picture') });
  }
  // (Kept, so that it is not looked at twice. Another copy of the connector may be writing: then the background reading does it.)
  try { writeLooks(ctx, looks); } catch { /* the answer does not depend on it */ }
  return out;
}

// The rule of one search by attachment. has: true, false or null; name: part of a name; any: every message that holds anything at all (for
// mail_list_attachments). `pick` goes to the store's find(); `said` then holds what the reply has to say.
export function fileRule(ctx, { has = null, name = '', any = false }) {
  const said = { why: notKept(ctx), notYet: new Set(), absent: new Set(), failed: new Set(), older: 0, closed: 0, onlyPictures: 0, has, any, name };
  const letters = name ? fold(name) : '';
  const pick = (all) => {
    let rows = new Map(); let named = new Set();
    if (!said.why) { try { rows = rowsFor(ctx, all); if (letters) named = ctx.index.ownNamed(letters); } catch (e) { rows = new Map(); said.why = `the search index cannot be read just now (${e.message})`; } }
    const byId = ctx.store.mailboxes().byId; const kept = [];
    for (const c of all) {
      const rec = rows.get(c.id); const own = decides(rec) ? rec : null;
      if (!said.why && !own) { const box = byId.get(c.mailbox); if (rec) (rec.state === 'failed' ? said.failed : said.absent).add(c.id); else if (box && box.noIndex) said.closed++; else said.notYet.add(c.id); }
      if (rec && rec.older) said.older++;
      const byName = !letters || c.named || Boolean(rec && (rec.list ? rec.list.some((f) => f.folded.includes(letters)) : named.has(c.id)));
      if (!byName) continue;
      const holds = own ? own.files > 0 : c.has;
      if (has === true && own && !holds && own.pictures > 0) said.onlyPictures++;
      if (has === true ? holds : has === false ? !holds : any ? c.has || Boolean(rec && rec.files + rec.pictures + rec.others > 0) : true) kept.push(c.id);
    }
    return kept;
  };
  return { pick, said };
}

// What the reply to a search by attachment says of where its answer comes from. `shown`: the numbers of the messages shown.
const BY_MAIL = 'which leaves some files out and counts pictures inside the text as attachments';
export function fileNotes(ctx, said, shown = []) {
  const out = [];
  if (said.why) return [`NOTE: Mail Files keeps no list of files of its own at present, because ${said.why}. Whether a message has an attachment comes from Mail's index only, ${BY_MAIL}. To be sure, look at the message by its number (mail_list_attachments).`];
  if (said.notYet.size) {
    const st = ctx.index.ownStats(); const total = ctx.store.listing(coveredBoxes(ctx).map((b) => b.id)).length; const n = said.notYet.size; const here = shown.filter((id) => said.notYet.has(id));
    out.push(`NOTE: Mail Files' own list of files covers ${Math.min(st.looked, total).toLocaleString('en-GB')} of ${plural(total, 'message')} so far. ${plural(n, 'message')} that ${n === 1 ? 'fits' : 'fit'} the other conditions ${n === 1 ? 'is' : 'are'} not in it yet: for ${n === 1 ? 'it' : 'these'} Mail's index decides, ${BY_MAIL}. A message with a file may be missing from this result${said.has === false ? `, and a message shown may hold one${here.length ? ` (${here.length.toLocaleString('en-GB')} of those shown ${here.length === 1 ? 'was' : 'were'} not looked at yet)` : ''}` : ''}. To be sure, look at the message by its number (mail_list_attachments).`);
  }
  if (said.older) { const n = said.older; out.push(`NOTE: ${plural(n, 'message')} that ${n === 1 ? 'fits' : 'fit'} the other conditions ${n === 1 ? 'was' : 'were'} looked at by an earlier version of Mail Files and ${n === 1 ? 'is' : 'are'} being looked at once more: until then a picture inside the text may count there as an attachment, and a name may be shown undecoded.`); }
  for (const [set, one, many] of [[said.absent, 'is not on this Mac', 'are not on this Mac'], [said.failed, 'could not be read', 'could not be read']]) if (set.size) { const n = set.size; out.push(`NOTE: ${plural(n, 'message')} that ${n === 1 ? 'fits' : 'fit'} the other conditions ${n === 1 ? one : many}: for ${n === 1 ? 'it' : 'these'} Mail's index decides, ${BY_MAIL}.`); }
  if (said.closed) out.push(`NOTE: this mailbox is on the "do not index" list, so Mail Files keeps no list of its files: Mail's index decides, ${BY_MAIL}.`);
  if (said.onlyPictures) { const n = said.onlyPictures; out.push(`${said.notYet.size ? 'At least ' : ''}${n.toLocaleString('en-GB')} more ${n === 1 ? 'message holds' : 'messages hold'} only pictures inside the text.`); }
  return out;
}

// The files shown for the messages of a list, from the same source as the condition. Map: number -> { files: [names], pictures, matched: [names] }
// (matched: names the search asked for that are not among the files, such as that of a picture inside the text).
export function shownFiles(ctx, rows, { name = '' } = {}) {
  const out = new Map(); const mails = ctx.store.attachmentNames(rows.map((m) => m.id)); let own = new Map(); let lists = new Map();
  if (rows.length && !notKept(ctx)) {
    try { own = rowsFor(ctx, rows.map((m) => ({ id: m.id, stamp: m.stamp, mid: m.messageId, mailbox: m.mailboxNumber, received: m.received ? ctx.store.fromDate(m.received) : null }))); lists = ctx.index.ownFiles([...own.keys()]); } catch { own = new Map(); }
  }
  const letters = name ? fold(name) : ''; const asked = (n) => Boolean(letters) && fold(n).includes(letters);
  for (const m of rows) {
    const rec = own.get(m.id); const list = rec ? rec.list || lists.get(m.id) || [] : []; const byMail = mails.get(m.id) || [];
    const sure = decides(rec);
    const files = sure ? list.filter((f) => f.place === 'file').map((f) => f.name) : byMail.slice();
    files.sort((a, b) => Number(asked(b)) - Number(asked(a))); // (only the first five are named: those asked for come first)
    out.set(m.id, { files, pictures: sure ? rec.pictures : 0, own: sure, matched: [...new Set([...list.map((f) => f.name), ...byMail])].filter((n) => asked(n) && !files.includes(n)) });
  }
  return out;
}
export { stampOf, fits };
