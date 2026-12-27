// Reading messages into the connector's own search index, a little at a time, so that a search inside messages is
// quick. Only one running copy of the connector does this; the others use what it has read.
// The words inside attached documents are read too (unless switched off in the settings): each document in a
// thread of its own that is stopped from outside when it takes too long or too much (lib/reader.js).
import fs from 'node:fs';
import path from 'node:path';
import { readContent, showPeople, oneLine } from '../lib/content.js';
import { partBytes } from '../lib/mime.js';
import { mayBeDocument, documentKind, LIMITS } from '../lib/docs/read.js';
import { stampOf } from '../lib/store.js';
import { lookAt, fits, changedSince, writeLooks } from './ownfiles.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function takeWorkerLock(ctx) {
  const file = path.join(ctx.dataDir, 'index', 'reader.lock');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = `${process.pid} ${ctx.store.copyDir}`;
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, mine, { flag: 'wx' });
      return fs.readFileSync(file, 'utf8') === mine ? file : null; // (looked at again: another copy may have cleared and retaken it)
    } catch (e) { if (e.code !== 'EEXIST' && e.code !== 'ENOENT') return null; if (e.code === 'ENOENT') continue; }
    let held = ''; let age = 0;
    try { held = fs.readFileSync(file, 'utf8'); age = Date.now() - fs.statSync(file).mtimeMs; } catch { continue; }
    if (held === mine) return file;
    const pid = Number(held.split(' ')[0]);
    // A lock with nothing in it yet is one that another copy is creating at this very moment.
    if (!pid && age < 5000) return null;
    if (pid && alive(pid) && pid !== process.pid && age < 10 * 60_000) return null; // another copy is reading
    try { fs.rmSync(file, { force: true }); } catch { return null; }
  }
  return null;
}

// The mailboxes whose messages are read into the index: every account that is switched on, without the
// "do not index" list. (Trash and Junk are read too, and left out of a search unless it asks for them.)
export function coveredBoxes(ctx) { return ctx.store.mailboxes().boxes.filter((b) => !b.account.off && !b.noIndex); }

// Are the words inside attachments being read? (Yes unless switched off in the settings, or unless the part that
// reads documents cannot be started on this computer.)
export const readingAttachments = (ctx) => Boolean(ctx.attachments) && !ctx.bg.readerProblem;

// ---- The hand-over that Rust Data Search reads (1.1.0) -------------------------------------------------------------
// The row of one message: dates in seconds since 1970 (0 when not known), sender, recipients with their kind,
// Mail's number of its mailbox, its Message-ID and its thread as Mail's index holds them ('' when none).
const seconds = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? Math.floor(d.getTime() / 1000) : 0);
export function handoverOf(m, recipients) {
  return { received: seconds(m.received), sent: seconds(m.sent), senderName: m.fromName || '', senderAddress: m.fromAddress || '',
    recipients: JSON.stringify((recipients || []).map((r) => ({ kind: r.type, name: r.name || '', address: r.address || '' }))),
    mailbox: m.mailboxNumber, messageId: m.messageId || '', thread: m.conversation || '' };
}
// Every mailbox Mail Files knows, with its state: 'off' (the account is switched off), 'not-indexed' (on the "do not
// index" list), 'not-on-server' (a mailbox of an Exchange account for which Mail holds no identifier of the server:
// made on this Mac only, or left in Mail's index after the folder was deleted on the server; finding 23), or
// 'covered'. Rust Data Search takes a message in only from a mailbox that is 'covered'.
export function mailboxStates(ctx) {
  return ctx.store.mailboxes().boxes.map((b) => ({ number: b.id, accountId: b.account.id, account: b.account.name, mailbox: b.path, kind: b.kind,
    state: b.account.off ? 'off' : b.noIndex ? 'not-indexed' : b.account.scheme === 'ews' && b.onServer === false ? 'not-on-server' : 'covered' }));
}
const writeMailboxList = (ctx) => ctx.index.writeMailboxes(mailboxStates(ctx), ctx.noIndex.join('; '));
// At the start of the connector: the list of mailboxes is written at once by the copy that can take the lock, so that a
// change of the settings (which takes effect at a restart) is in the table before the first pass. A copy that cannot
// take the lock writes nothing: the copy that holds it writes the list at its own passes.
export function handoverAtStart(ctx) {
  if (ctx.bg.running || ctx.bg.blocked) return false; // (1.5.3: which mailboxes are closed is not known)
  const lock = takeWorkerLock(ctx);
  if (!lock) return false;
  try { ctx.store.refresh(); writeMailboxList(ctx); return true; } catch (e) { ctx.bg.lastError = `the list of mailboxes for the hand-over: ${e.message}`; return false; } finally {
    try { if (fs.readFileSync(lock, 'utf8').startsWith(`${process.pid} `)) fs.rmSync(lock, { force: true }); } catch { /* ignore */ }
  }
}

export function indexProgress(ctx) {
  try {
    const rows = ctx.store.listing(coveredBoxes(ctx).map((b) => b.id));
    const st = ctx.index.stats();
    const done = st.read + st.absent + st.failed;
    const files = ctx.index.fileStats();
    const own = ctx.index.ownStats();
    return { own: { ...own, looked: Math.min(own.looked, rows.length) }, total: rows.length, done: Math.min(done, rows.length), ...st, complete: done >= rows.length, files, filesWaiting: readingAttachments(ctx) ? files.waiting : 0 };
  } catch { return null; }
}

const MOST_ATTACHMENTS = 40; // of one message

// The attachments of one message that are documents of a kind that is read, each with what became of it. Returns
// null when they could not be looked at now (the connector is stopping, or the part that reads documents cannot
// be started): the message is then taken up again at a later pass.
async function readAttachments(ctx, m, loaded, c, { tries = 0, touch }) {
  let candidates = c.attachments.filter((a) => mayBeDocument(a.name, a.type));
  if (!candidates.length) return [];
  let raw = loaded.raw; let whole = !loaded.partial;
  if (loaded.partial) { // Mail keeps the attachments of this message apart: now they are fetched
    const full = ctx.store.load(m);
    if (full) { raw = full.raw; whole = !full.partial; candidates = readContent(raw, { maxMs: 3000 }).attachments.filter((a) => mayBeDocument(a.name, a.type)); }
  }
  const out = [];
  for (const a of candidates.slice(0, MOST_ATTACHMENTS)) {
    if (ctx.closing) return null;
    const rec = { part: a.part, name: oneLine(a.name), state: 'absent', why: '', text: '', whole, tries };
    if (a.onThisMac) {
      let bytes = null;
      try { bytes = a.size > LIMITS.bytes ? null : partBytes(raw, a.node); } catch { bytes = null; }
      if (a.size > LIMITS.bytes) { rec.state = 'large'; rec.why = `it is larger than ${Math.round(LIMITS.bytes / 1e6)} MB`; } else if (!bytes) { rec.state = 'failed'; rec.why = 'it could not be taken out of its message'; } else {
        const kind = documentKind(a.name, a.type, bytes.subarray(0, 4096));
        if (!kind) continue; // not a document of a kind that is read, whatever its name says
        const r = await ctx.reader.read(kind, bytes);
        if (r.state === 'unavailable') { ctx.bg.readerProblem = r.why; return null; }
        rec.state = r.state; rec.why = r.why || r.note || ''; rec.text = r.text || '';
      }
    }
    out.push(rec);
    touch();
  }
  return out;
}

// ---- Mail Files' own list of files (1.5.3, point 1) -----------------------------------------------------------------------
// Every message that is not in it yet, newest first, at the pace of the rest of the reading; a message that is read for its words is put into it at the
// same time, above. What is done is written down after every hundred, so it goes on where it stopped. The documents are not opened for it. A pass
// gives it a few minutes at most, so that new mail does not wait for it, and the next pass follows at once.
const OWN_MS = 4 * 60_000;
const PART_MOST = 1000; // messages not wholly here that are looked for again in one pass
async function ownPass(ctx, rows, touch) {
  const bg = ctx.bg; const byId = ctx.store.mailboxes().byId; const have = ctx.index.looked(); const seen = new Set(); const todo = []; const part = []; const older = [];
  for (const [k, r] of rows.entries()) {
    if (k % 2000 === 1999) await new Promise((res) => { setImmediate(res); }); // (leaves room for requests)
    const m = { id: Number(r.id), stamp: stampOf(r), mid: r.messageId ? String(r.messageId) : '', box: byId.get(Number(r.mailbox)), when: ctx.store.toDate(r.received) };
    seen.add(m.id); const rec = have.get(m.id);
    if (!fits(rec, m)) todo.push(m); else if (rec.older) older.push(m); else if (rec.state !== 'whole') part.push({ m, rec }); else if (changedSince(ctx, m, rec, () => null)) todo.push(m);
  }
  // Those not wholly here: a number of them at each pass, going round.
  const from = part.length > PART_MOST ? (bg.partAt || 0) % part.length : 0; bg.partAt = from + PART_MOST;
  for (const x of [...part.slice(from), ...part.slice(0, from)].slice(0, PART_MOST)) if (changedSince(ctx, x.m, x.rec, () => ctx.index.ownFiles([x.m.id]).get(x.m.id))) todo.push(x.m);
  todo.push(...older); // (1.5.3-rc.2) once more for each message an earlier reading looked at, after those not in the list yet: the documents are not opened
  // Lines of messages that are gone, moved, or on the "do not index" list now.
  const gone = [...have.keys()].filter((id) => !seen.has(id));
  if (gone.length) { ctx.index.begin(); try { for (const id of gone) ctx.index.removeOwn(id); ctx.index.commit(); } catch (e) { ctx.index.rollback(); throw e; } }
  const until = Date.now() + (ctx.scratch ? Infinity : OWN_MS); let done = 0;
  for (let i = 0; i < todo.length; i += 100) {
    if (ctx.closing || Date.now() > until) break;
    const looks = [];
    for (const [k, m] of todo.slice(i, i + 100).entries()) { if (ctx.closing) break; if (k % 10 === 9) await new Promise((r) => { setImmediate(r); }); looks.push([m.id, lookAt(ctx, m)]); }
    writeLooks(ctx, looks); done += looks.length; touch();
    bg.ownPending = Math.max(0, todo.length - done);
    await sleep(ctx.scratch ? 0 : 15);
  }
  bg.ownPending = Math.max(0, todo.length - done);
  if (done) { const st = ctx.index.ownStats(); ctx.log('INDEX', 'list of files', `${done} message(s) looked at for Mail Files' own list of files${bg.ownPending ? `, ${bg.ownPending} to go` : ''}; ${st.looked} in it, with ${st.files} file(s) and ${st.pictures} picture(s) inside the text`); }
}

export async function indexPass(ctx, { maxMs = Infinity } = {}) {
  const bg = ctx.bg;
  if (bg.running || !bg.allowed || bg.blocked) return null;
  bg.running = true; bg.startedAt = Date.now();
  const lock = takeWorkerLock(ctx);
  if (!lock) { bg.running = false; bg.worker = false; return null; }
  bg.worker = true;
  const counts = { read: 0, absent: 0, failed: 0, removed: 0, total: 0 };
  const files = { read: 0, absent: 0, protected: 0, empty: 0, large: 0, failed: 0 }; const notRead = [];
  const touch = () => { try { fs.utimesSync(lock, new Date(), new Date()); } catch { /* ignore */ } };
  let stopped = false;
  try {
    ctx.store.refresh();
    writeMailboxList(ctx); // (rule 2 of the hand-over: in full, in a transaction of its own, before any message is read)
    const boxes = coveredBoxes(ctx); const byId = ctx.store.mailboxes().byId;
    const rows = ctx.store.listing(boxes.map((b) => b.id));
    counts.total = rows.length;
    // With the reading of attachments switched off, their words leave the index.
    if (!ctx.attachments && ctx.index.dropFiles()) ctx.log('INDEX', '', 'the words of attachments were taken out of the search index: reading attachments is switched off in the settings');
    const withFiles = readingAttachments(ctx);
    const have = ctx.index.stamps();
    const todo = []; const queued = new Map();
    const seen = new Set(); const stamps = new Map();
    for (const r of rows) {
      const id = Number(r.id); seen.add(id);
      const stamp = stampOf(r); stamps.set(id, stamp);
      const cur = have.get(id);
      // (1.1.0) The same number, date and mailbox, but another Message-ID than that of the message whose text was
      // read (it stands in the row of the hand-over, written with the text): Mail has given the number to another
      // message, as it can after building its index again. It is read again. Where either has none: as before.
      const mid = r.messageId ? String(r.messageId) : '';
      const other = Boolean(cur && cur.mid && mid && cur.mid !== mid);
      if (cur && cur.stamp === stamp && !other) {
        if (cur.state === 'failed') continue;
        if (cur.state === 'ok' && (cur.files || !withFiles)) continue; // read, and its attachments looked at (or not asked for)
        if (cur.state === 'absent' && !ctx.store.fileOf({ id, mailbox: byId.get(Number(r.mailbox)) })) continue; // still not on this Mac
      }
      const t = { id, stamp, tries: 0 }; todo.push(t); queued.set(id, t);
    }
    // Attachments noted as not on this Mac: a number of them are looked for again, in case Mail has fetched them.
    if (withFiles) {
      const waiting = ctx.index.absentFiles(300).filter((f) => seen.has(f.msg) && !queued.has(f.msg));
      const msgs = new Map(ctx.store.byIds([...new Set(waiting.map((f) => f.msg))]).map((m) => [m.id, m]));
      for (const f of waiting) {
        const m = msgs.get(f.msg);
        if (!m || queued.has(f.msg) || !ctx.store.attachmentHere(m, f.part, f.name, f.whole)) continue;
        const t = { id: f.msg, stamp: stamps.get(f.msg), tries: f.tries + 1 }; todo.push(t); queued.set(f.msg, t);
      }
    }
    // PDFs that a version before rc.8 noted as holding no text, without saying whether their pages are pictures or
    // their text cannot be read as letters: their messages are looked at once more, so that the status can count
    // the two kinds apart. (What is noted then is in the new words, so each is looked at again only once.)
    if (withFiles) for (const id of ctx.index.olderEmptyPdfs(2000)) { if (!seen.has(id) || queued.has(id)) continue; const t = { id, stamp: stamps.get(id), tries: 0 }; todo.push(t); queued.set(id, t); }
    const gone = [...have.keys()].filter((id) => !seen.has(id));
    if (gone.length) { ctx.index.begin(); try { for (const id of gone) ctx.index.remove(id); ctx.index.commit(); counts.removed = gone.length; } catch (e) { ctx.index.rollback(); throw e; } }
    // An index made by a version before 1.1.0: the rows of the hand-over for the messages already read, written once
    // from the copy of Mail's index. No message is read again for it.
    let added = 0;
    for (let guard = 0; guard < 10_000 && !ctx.closing; guard++) {
      const lack = ctx.index.withoutHand(500).filter((id) => seen.has(id));
      if (!lack.length) break;
      const msgs = ctx.store.byIds(lack); const rec = ctx.store.recipients(lack);
      ctx.index.begin(); try { for (const m of msgs) ctx.index.putHand(m.id, handoverOf(m, rec.get(m.id))); ctx.index.commit(); } catch (e) { ctx.index.rollback(); throw e; }
      added += msgs.length; touch();
      if (msgs.length < lack.length) break; // (gone from Mail since the list was made: its row of docs goes at the next pass)
    }
    // (A message read by this version gets its row together with its text, so this line shows only for an index made by
    // an earlier version, or when a row went missing.)
    if (added) ctx.log('INDEX', 'hand-over', `rows of the hand-over written for ${added} message(s) already in the search index, from Mail's index; no message was read again for it`);
    bg.pending = todo.length;
    for (let i = 0; i < todo.length && !stopped; i += 100) {
      if (ctx.closing || Date.now() - bg.startedAt > maxMs) { stopped = true; break; }
      const batch = todo.slice(i, i + 100);
      ctx.store.refresh();
      const msgs = new Map(ctx.store.byIds(batch.map((t) => t.id)).map((m) => [m.id, m]));
      const recipients = ctx.store.recipients(batch.map((t) => t.id));
      let docs = []; let since = Date.now(); let left = batch.length;
      // What has been read is written down after every hundred messages, and sooner when documents take their time.
      const write = () => {
        if (!docs.length) return;
        ctx.index.begin();
        try { for (const d of docs) { ctx.index.put(d.id, d.stamp, d.state, d.doc, d.attachments, d.hand); ctx.index.putOwn(d.id, d.look); } ctx.index.commit(); } catch (e) { ctx.index.rollback(); throw e; }
        docs = []; since = Date.now(); touch();
      };
      for (const t of batch) {
        left--;
        if (ctx.closing) { stopped = true; break; }
        const m = msgs.get(t.id);
        if (!m) continue; // gone from Mail since the list was made
        const people = [m.fromName, m.fromAddress, ...(recipients.get(t.id) || []).flatMap((r) => [r.name, r.address])].filter(Boolean).join(' ');
        let state = 'ok'; let body = ''; let names = ''; let attachments = null; const at = ctx.store.fileOf(m); const own = { id: t.id, stamp: t.stamp, mid: m.messageId, box: m.mailbox }; let look = null;
        try {
          const loaded = ctx.store.load(m, { whole: false });
          if (!loaded) state = 'absent';
          else {
            const c = readContent(loaded.raw, { maxMs: 3000 }); body = c.text; if (at) look = lookAt(ctx, own, { at, attachments: c.attachments }); names = c.attachments.map((a) => a.name).join(' '); if (!m.subject && c.subject) m.subject = c.subject; if (c.bcc.length) body += `\n${showPeople(c.bcc)}`;
            if (readingAttachments(ctx)) {
              try { attachments = await readAttachments(ctx, m, loaded, c, { tries: t.tries, touch }); } catch (e) { attachments = []; bg.lastError = `attachments of message ${t.id}: ${e.message}`; }
              for (const a of attachments || []) { files[a.state]++; if (a.state === 'failed') notRead.push(`#${t.id} "${a.name}": ${a.why}`); }
            }
          }
        } catch (e) { state = 'failed'; bg.lastError = `message ${t.id}: ${e.message}`; }
        docs.push({ id: t.id, stamp: t.stamp, state, doc: { subject: m.subject, people, body, files: names }, attachments, hand: handoverOf(m, recipients.get(t.id)), look: look || lookAt(ctx, own) });
        counts[state === 'ok' ? 'read' : state]++;
        bg.pending = Math.max(0, todo.length - i - batch.length + left);
        if (Date.now() - since > 5000) write();
      }
      write();
      bg.pending = Math.max(0, todo.length - i - batch.length);
      await sleep(ctx.scratch ? 0 : 15); // leaves room for requests, and for the rest of the Mac
    }
    ctx.index.handover({ settle: true }); // 'handover' set to 1 last, once both tables are complete (rule 5)
    const looked = Object.values(files).reduce((a, b) => a + b, 0);
    bg.last = { when: new Date(), ...counts, files, ms: Date.now() - bg.startedAt, complete: !stopped };
    if (counts.read || counts.absent || counts.failed || counts.removed) ctx.log('INDEX', '', `${counts.read} message(s) read into the search index, ${counts.absent} not on this Mac, ${counts.failed} could not be read, ${counts.removed} removed; ${counts.total} covered`);
    // The attachments: one line with the numbers, and one line for each document that could not be read. A document
    // is noted once: its message is not taken up again, so it is neither tried nor reported a second time.
    if (looked) ctx.log('INDEX', 'attachments', `${files.read} read for their words, ${files.absent} not on this Mac, ${files.protected} protected by a password, ${files.empty} with no text in them, ${files.large} too large, ${files.failed} could not be read`);
    for (const line of notRead.slice(0, 50)) ctx.log('INDEX', 'attachment not read', line);
    if (notRead.length > 50) ctx.log('INDEX', 'attachment not read', `and ${notRead.length - 50} more`);
    if (!stopped && maxMs === Infinity) {
      await ownPass(ctx, rows, touch);
      if (bg.ownPending && !ctx.closing && !ctx.scratch) { const next = setTimeout(() => { indexPass(ctx); }, 1000); next.unref?.(); }
    }
    if (bg.readerProblem && !bg.readerProblemLogged) { bg.readerProblemLogged = true; ctx.log('ERROR', 'attachments', `not being read: ${bg.readerProblem}`); }
    return bg.last;
  } catch (e) {
    bg.lastError = String(e && e.message || e);
    ctx.log('ERROR', 'search index', bg.lastError);
    return null;
  } finally {
    bg.running = false; bg.pending = stopped ? bg.pending : 0;
    try { if (fs.readFileSync(lock, 'utf8').startsWith(`${process.pid} `)) fs.rmSync(lock, { force: true }); } catch { /* ignore */ }
  }
}
