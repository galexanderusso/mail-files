// The connector's own search index: the text of each message and of the documents attached to it, kept in the
// connector's data folder so that a search inside messages is quick. It is built from Mail's message files and never written anywhere near them.
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './store.js';
import { PDF_PICTURES, PDF_LETTERS, PDF_OLDER } from './docs/why.js';

const FORMAT = '2'; // raised when the index has to be built again from scratch
// By which reading of names and pictures a message was looked at for the own list of files. A message looked at by an earlier one is looked at once more.
// 1: 1.5.3-rc.1. 2: since 1.5.3-rc.2 (names in encoded words written with percent signs; pictures the text gives as <name>).
const LOOK = 2;

export class TextIndex {
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'search.sqlite'); this.db = null; this.problem = ''; }

  open() {
    if (this.db) return this.db;
    fs.mkdirSync(this.dir, { recursive: true });
    const start = () => {
      const db = openDatabase(this.file);
      db.exec('PRAGMA busy_timeout = 8000'); // another copy of the connector may be at work on the index: wait for it
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL');
      db.exec('CREATE TABLE IF NOT EXISTS info (key TEXT PRIMARY KEY, value TEXT)');
      const have = db.prepare("SELECT value FROM info WHERE key = 'format'").get();
      if (have && have.value !== FORMAT) { db.close(); return null; }
      // docs.files: '1' once the attachments of the message have been looked at for their words, '' before.
      // files: one line per attachment of a kind that is read, with what became of it (state: read, absent,
      // protected, empty, large, failed). filetexts: the words of those that were read.
      db.exec(`CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY, stamp TEXT NOT NULL, state TEXT NOT NULL, files TEXT NOT NULL DEFAULT '');
        CREATE VIRTUAL TABLE IF NOT EXISTS texts USING fts5(subject, people, body, files, tokenize = "unicode61 remove_diacritics 2");
        CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, msg INTEGER NOT NULL, part TEXT NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', chars INTEGER NOT NULL DEFAULT 0, whole INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS files_msg ON files (msg);
        CREATE INDEX IF NOT EXISTS files_state ON files (state);
        CREATE VIRTUAL TABLE IF NOT EXISTS filetexts USING fts5(body, tokenize = "unicode61 remove_diacritics 2");`);
      // The hand-over that Rust Data Search reads (1.1.0): one row for every row of docs, under the same number,
      // written, rewritten and removed in the same transaction as it; and every mailbox Mail Files knows on this Mac,
      // by Mail's own number, with what became of it under the settings as they are now ('covered', 'not-indexed',
      // 'off', 'not-on-server'). Dates in seconds since 1970, 0 when not known. In info: 'handover' (1, set last,
      // once both tables are complete), 'handover-list' and 'handover-applied'. The format of the index stays '2'.
      db.exec(`CREATE TABLE IF NOT EXISTS handover_messages (id INTEGER PRIMARY KEY, received INTEGER NOT NULL, sent INTEGER NOT NULL, sender_name TEXT NOT NULL, sender_address TEXT NOT NULL, recipients TEXT NOT NULL, mailbox INTEGER NOT NULL, message_id TEXT NOT NULL, thread TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS handover_mailboxes (number INTEGER PRIMARY KEY, account_id TEXT NOT NULL, account TEXT NOT NULL, mailbox TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL);`);
      // Mail Files' own list of files (1.5.3): own_looked, one row for each message looked at, with what it was then (stamp: date and mailbox;
      // mid: its Message-ID; disk: size and date of its file), state ('whole'; 'part' when a file of it is not on this Mac; 'absent'; 'failed') and how
      // many files, pictures inside the text and other parts it holds; own_files, one row for each of those (place: see lib/content.js). A version
      // before 1.5.3 does not look at them, and they do not raise the format: raised, going back would build the whole index again. look: see LOOK above;
      // 1.5.3-rc.1 made the table without it, and writes its rows without it, so that they count as looked at by the first reading.
      db.exec(`CREATE TABLE IF NOT EXISTS own_looked (msg INTEGER PRIMARY KEY, stamp TEXT NOT NULL, mid TEXT NOT NULL, disk TEXT NOT NULL, state TEXT NOT NULL, files INTEGER NOT NULL, pictures INTEGER NOT NULL, others INTEGER NOT NULL, look INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS own_files (id INTEGER PRIMARY KEY, msg INTEGER NOT NULL, part TEXT NOT NULL, name TEXT NOT NULL, folded TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER, place TEXT NOT NULL, here INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS own_files_msg ON own_files (msg);`);
      const hasLook = () => db.prepare("SELECT 1 AS x FROM pragma_table_info('own_looked') WHERE name = 'look'").get();
      if (!hasLook()) try { db.exec('ALTER TABLE own_looked ADD COLUMN look INTEGER NOT NULL DEFAULT 1'); } catch (e) { if (!hasLook()) throw e; } // (another copy may have done it in the same moment)
      db.prepare("INSERT OR IGNORE INTO info (key, value) VALUES ('format', ?)").run(FORMAT);
      return db;
    };
    let db;
    try { db = start(); } catch (e) {
      // Only a file that is truly not a usable database counts as damaged. An index that is merely busy (another
      // copy of the connector is writing to it) must never be set aside: the other copy would go on writing to it.
      const damaged = e && (e.errcode === 26 || e.errcode === 11 || /not a database|malformed/i.test(String(e.message)));
      if (!damaged) { this.problem = `the search index is busy or cannot be opened: ${e.message}`; throw e; }
      // A damaged index is set aside and built again; it holds nothing that Mail does not hold.
      try { for (const f of [this.file, `${this.file}-wal`, `${this.file}-shm`]) if (fs.existsSync(f)) fs.renameSync(f, `${f}.damaged`); db = start(); this.problem = `the search index was damaged and is being built again (${e.message})`; } catch (e2) { this.problem = `the search index cannot be opened: ${e2.message}`; throw e2; }
    }
    if (!db) { for (const f of [this.file, `${this.file}-wal`, `${this.file}-shm`]) fs.rmSync(f, { force: true }); db = start(); }
    this.db = db;
    return db;
  }
  close() { if (this.db) { try { this.db.close(); } catch { /* ignore */ } this.db = null; } }

  // (mid: the Message-ID in the message's row of the hand-over, which was written together with its text; null when
  // the message has no such row yet.)
  stamps() { const m = new Map(); for (const r of this.open().prepare('SELECT d.id AS id, d.stamp AS stamp, d.state AS state, d.files AS files, h.message_id AS mid FROM docs d LEFT JOIN handover_messages h ON h.id = d.id').iterate()) m.set(Number(r.id), { state: r.state, stamp: r.stamp, files: r.files === '1', mid: r.mid == null ? null : String(r.mid) }); return m; }
  begin() { this.open().exec('BEGIN IMMEDIATE'); }
  commit() { this.open().exec('COMMIT'); }
  rollback() { try { this.open().exec('ROLLBACK'); } catch { /* nothing open */ } }

  // attachments: null when the attachments of the message were not looked at; else the list of those of a kind
  // that is read: [{ part, name, state, why, text, whole, tries }].
  // hand: the message's row of the hand-over (handoverOf in core/background.js), written in the same transaction.
  put(id, stamp, state, doc, attachments = null, hand = null) {
    const db = this.open();
    this.putHand(id, hand);
    db.prepare('DELETE FROM texts WHERE rowid = ?').run(id);
    if (doc) db.prepare('INSERT INTO texts (rowid, subject, people, body, files) VALUES (?, ?, ?, ?, ?)').run(id, doc.subject || '', doc.people || '', doc.body || '', doc.files || '');
    db.prepare('INSERT INTO docs (id, stamp, state, files) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET stamp = excluded.stamp, state = excluded.state, files = excluded.files').run(id, stamp, state, attachments ? '1' : '');
    this.removeFiles(id);
    for (const a of attachments || []) {
      const text = a.state === 'read' ? String(a.text || '') : '';
      const r = db.prepare('INSERT INTO files (msg, part, name, state, why, chars, whole, tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, String(a.part || ''), String(a.name || '').slice(0, 300), a.state, String(a.why || '').slice(0, 200), text.length, a.whole ? 1 : 0, Number(a.tries) || 0);
      if (text) db.prepare('INSERT INTO filetexts (rowid, body) VALUES (?, ?)').run(r.lastInsertRowid, text);
    }
  }
  // The row of the hand-over for one message. Without one, the message has none, and the hand-over is not complete.
  putHand(id, hand) {
    const db = this.open();
    if (!hand) { db.prepare('DELETE FROM handover_messages WHERE id = ?').run(id); db.prepare("DELETE FROM info WHERE key = 'handover'").run(); return; }
    db.prepare('INSERT INTO handover_messages (id, received, sent, sender_name, sender_address, recipients, mailbox, message_id, thread) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET received = excluded.received, sent = excluded.sent, sender_name = excluded.sender_name, sender_address = excluded.sender_address, recipients = excluded.recipients, mailbox = excluded.mailbox, message_id = excluded.message_id, thread = excluded.thread')
      .run(id, Math.max(0, Math.floor(Number(hand.received) || 0)), Math.max(0, Math.floor(Number(hand.sent) || 0)), String(hand.senderName || ''), String(hand.senderAddress || ''), String(hand.recipients || '[]'), Number(hand.mailbox), String(hand.messageId || ''), String(hand.thread || ''));
  }
  // Every mailbox, written in full in a transaction of its own (rule 2 of the hand-over), with the list as it stands.
  writeMailboxes(rows, list) {
    const db = this.open();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM handover_mailboxes');
      const ins = db.prepare('INSERT INTO handover_mailboxes (number, account_id, account, mailbox, kind, state) VALUES (?, ?, ?, ?, ?, ?)');
      for (const r of rows) ins.run(Number(r.number), String(r.accountId), String(r.account), String(r.mailbox), String(r.kind), String(r.state));
      const set = db.prepare('INSERT INTO info (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      set.run('handover-list', String(list || ''));
      set.run('handover-applied', new Date().toISOString().slice(0, 19).replace('T', ' '));
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } throw e; }
  }
  // The messages of the index that have no row of the hand-over yet (an index made by a version before 1.1.0).
  withoutHand(most) { return this.open().prepare('SELECT id FROM docs WHERE id NOT IN (SELECT id FROM handover_messages) ORDER BY id LIMIT ?').all(most).map((r) => Number(r.id)); }
  // 'handover' is set to 1 last, and only once both tables are complete for every message in docs (rule 5).
  // Returns where the hand-over stands: { ready, rows, docs, applied }.
  handover({ settle = false } = {}) {
    const db = this.open();
    const n = db.prepare("SELECT (SELECT COUNT(*) FROM docs) AS docs, (SELECT COUNT(*) FROM handover_messages) AS rows, (SELECT COUNT(*) FROM docs WHERE id NOT IN (SELECT id FROM handover_messages)) AS missing, (SELECT COUNT(*) FROM handover_messages WHERE id NOT IN (SELECT id FROM docs)) AS extra, (SELECT COUNT(*) FROM handover_mailboxes) AS boxes").get();
    const val = (k) => (db.prepare('SELECT value FROM info WHERE key = ?').get(k) || {}).value;
    const complete = Number(n.missing) === 0 && Number(n.extra) === 0 && Number(n.boxes) > 0 && Boolean(val('handover-applied'));
    if (settle && complete && val('handover') !== '1') db.prepare("INSERT INTO info (key, value) VALUES ('handover', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
    return { ready: val('handover') === '1', rows: Number(n.rows) - Number(n.extra), docs: Number(n.docs), applied: val('handover-applied') || '' };
  }
  removeFiles(id) { const db = this.open(); db.prepare('DELETE FROM filetexts WHERE rowid IN (SELECT id FROM files WHERE msg = ?)').run(id); db.prepare('DELETE FROM files WHERE msg = ?').run(id); }
  remove(id) { const db = this.open(); this.removeFiles(id); db.prepare('DELETE FROM texts WHERE rowid = ?').run(id); db.prepare('DELETE FROM docs WHERE id = ?').run(id); db.prepare('DELETE FROM handover_messages WHERE id = ?').run(id); this.removeOwn(id); }
  clear() { const db = this.open(); db.exec("DELETE FROM texts; DELETE FROM docs; DELETE FROM filetexts; DELETE FROM files; DELETE FROM handover_messages; DELETE FROM own_files; DELETE FROM own_looked; DELETE FROM info WHERE key = 'handover';"); }
  // ---- The own list of files (1.5.3) ----
  // look: { stamp, mid, disk, state, list: [{ part, name, folded, kind, size, place, here }] } (core/ownfiles.js).
  putOwn(id, look) {
    const db = this.open(); const n = (p) => look.list.filter((x) => x.place === p).length; const files = n('file'); const pictures = n('picture');
    db.prepare('DELETE FROM own_files WHERE msg = ?').run(id);
    db.prepare('INSERT OR REPLACE INTO own_looked (msg, stamp, mid, disk, state, files, pictures, others, look) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, look.stamp, look.mid, look.disk, look.state, files, pictures, look.list.length - files - pictures, LOOK);
    const ins = db.prepare('INSERT INTO own_files (msg, part, name, folded, kind, size, place, here) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const f of look.list) ins.run(id, String(f.part), f.name, f.folded, f.kind, f.size == null ? null : Number(f.size), f.place, f.here ? 1 : 0);
    // Names a version before 1.5.3 kept as it could not read them ("=?utf-8?B?...?="): put right, without a document being read again.
    if (!look.list.length) return;
    const was = db.prepare('SELECT files FROM texts WHERE rowid = ?').get(id);
    if (was && String(was.files).includes('=?')) db.prepare('UPDATE texts SET files = ? WHERE rowid = ?').run(look.list.map((f) => f.name).join(' '), id);
    for (const r of db.prepare("SELECT id, part FROM files WHERE msg = ? AND instr(name, '=?') > 0").all(id)) { const f = look.list.find((x) => String(x.part) === r.part); if (f) db.prepare('UPDATE files SET name = ? WHERE id = ?').run(f.name.slice(0, 300), r.id); }
  }
  removeOwn(id) { const db = this.open(); db.prepare('DELETE FROM own_files WHERE msg = ?').run(id); db.prepare('DELETE FROM own_looked WHERE msg = ?').run(id); }
  // What the list says of the messages given (null: of all). Map: number -> { stamp, mid, disk, state, files, pictures, others, older (looked at by an
  // earlier reading: see LOOK) }.
  looked(ids = null) {
    const list = ids && ids.map(Number).filter(Number.isSafeInteger); const m = new Map();
    for (const r of this.open().prepare(`SELECT msg, stamp, mid, disk, state, files, pictures, others, look FROM own_looked${list ? ` WHERE msg IN (${list.join(',')})` : ''}`).iterate()) m.set(Number(r.msg), { stamp: r.stamp, mid: r.mid, disk: r.disk, state: r.state, files: Number(r.files), pictures: Number(r.pictures), others: Number(r.others), older: Number(r.look) < LOOK });
    return m;
  }
  // The files of the messages given. Map: number -> [{ part, name, folded, place, here }], in the order of the message.
  ownFiles(ids) {
    const m = new Map(); const list = ids.map(Number).filter(Number.isSafeInteger);
    for (const r of this.open().prepare(`SELECT msg, part, name, folded, place, here FROM own_files WHERE msg IN (${list.join(',')}) ORDER BY id`).iterate()) { const k = Number(r.msg); if (!m.has(k)) m.set(k, []); m.get(k).push({ part: r.part, name: r.name, folded: r.folded, place: r.place, here: Boolean(r.here) }); }
    return m;
  }
  // The messages with a file whose name holds these letters (as lib/store.js folds them).
  ownNamed(folded) { return new Set(this.open().prepare('SELECT DISTINCT msg FROM own_files WHERE instr(folded, ?) > 0').all(folded).map((r) => Number(r.msg))); }
  ownStats() {
    const db = this.open(); const by = {}; let looked = 0; let files = 0; let pictures = 0;
    for (const r of db.prepare('SELECT state, COUNT(*) AS n, SUM(files) AS f, SUM(pictures) AS p FROM own_looked GROUP BY state').all()) { by[r.state] = Number(r.n); looked += Number(r.n); files += Number(r.f); pictures += Number(r.p); }
    const older = Number(db.prepare('SELECT COUNT(*) AS n FROM own_looked WHERE look < ?').get(LOOK).n);
    // (Of the messages in part: those that lack a file, not only a picture inside the text or the proof of a signature.)
    const lack = Number(db.prepare("SELECT COUNT(*) AS n FROM own_looked l WHERE l.state = 'part' AND EXISTS (SELECT 1 FROM own_files f WHERE f.msg = l.msg AND f.place = 'file' AND f.here = 0)").get().n);
    return { looked, older, whole: by.whole || 0, part: by.part || 0, absent: by.absent || 0, failed: by.failed || 0, files, pictures, lack };
  }
  // When the reading of attachments is switched off: their words leave the index. Returns true when there were any.
  dropFiles() {
    const db = this.open();
    if (!db.prepare("SELECT 1 AS x FROM files LIMIT 1").get() && !db.prepare("SELECT 1 AS x FROM docs WHERE files = '1' LIMIT 1").get()) return false;
    db.exec("BEGIN IMMEDIATE"); try { db.exec("DELETE FROM filetexts; DELETE FROM files; UPDATE docs SET files = '' WHERE files = '1';"); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } throw e; }
    return true;
  }
  // Attachments noted as not on this Mac, a number of them at each call, going round: [{ msg, part, name, whole, tries }].
  // (Looked at again at each pass, in case Mail has fetched them since. One that has been tried three times is left.)
  absentFiles(most) {
    const db = this.open();
    const cursor = Number((db.prepare("SELECT value FROM info WHERE key = 'absent-cursor'").get() || {}).value) || 0;
    const rows = db.prepare("SELECT id, msg, part, name, whole, tries FROM files WHERE state = 'absent' AND tries < 3 AND id > ? ORDER BY id LIMIT ?").all(cursor, most);
    const next = rows.length < most ? 0 : Number(rows[rows.length - 1].id);
    db.prepare("INSERT INTO info (key, value) VALUES ('absent-cursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(next));
    return rows.map((r) => ({ msg: Number(r.msg), part: r.part, name: r.name, whole: Boolean(r.whole), tries: Number(r.tries) }));
  }

  stats() {
    const db = this.open();
    const by = {}; for (const r of db.prepare('SELECT state, COUNT(*) AS n FROM docs GROUP BY state').all()) by[r.state] = Number(r.n);
    let bytes = 0; for (const f of [this.file, `${this.file}-wal`]) { try { bytes += fs.statSync(f).size; } catch { /* none */ } }
    return { read: by.ok || 0, absent: by.absent || 0, failed: by.failed || 0, bytes };
  }
  // The attachments: how many were read, and how many were not, by reason; and how many messages still wait for
  // their attachments to be looked at.
  fileStats() {
    const db = this.open();
    const by = {}; for (const r of db.prepare('SELECT state, COUNT(*) AS n FROM files GROUP BY state').all()) by[r.state] = Number(r.n);
    const waiting = Number(db.prepare("SELECT COUNT(*) AS n FROM docs WHERE state = 'ok' AND files = ''").get().n);
    // Those without text, by their kind: PDFs whose pages are pictures, PDFs whose text cannot be read as letters,
    // and PDFs that a version before rc.8 noted without telling the two apart (they are looked at once more).
    const k = db.prepare("SELECT SUM(CASE WHEN why = ? THEN 1 ELSE 0 END) AS pictures, SUM(CASE WHEN why = ? THEN 1 ELSE 0 END) AS letters, SUM(CASE WHEN substr(why, 1, ?) = ? THEN 1 ELSE 0 END) AS older FROM files WHERE state = 'empty'").get(PDF_PICTURES, PDF_LETTERS, PDF_OLDER.length, PDF_OLDER) || {};
    return { read: by.read || 0, absent: by.absent || 0, protected: by.protected || 0, empty: by.empty || 0, large: by.large || 0, failed: by.failed || 0, waiting,
      emptyPictures: Number(k.pictures) || 0, emptyLetters: Number(k.letters) || 0, emptyOlder: Number(k.older) || 0 };
  }
  // The messages with a PDF that a version before rc.8 noted as holding no text, a number of them at each call.
  olderEmptyPdfs(most) {
    return this.open().prepare("SELECT DISTINCT msg FROM files WHERE state = 'empty' AND substr(why, 1, ?) = ? LIMIT ?").all(PDF_OLDER.length, PDF_OLDER, most).map((r) => Number(r.msg));
  }

  // The words asked for, as the index wants them: every word must occur; "words in quotes" must occur together;
  // a word ending in * finds every word that begins so. Capitals and accents make no difference.
  static query(text) {
    const terms = [];
    const rx = /"([^"]+)"|(\S+)/g; let m;
    while ((m = rx.exec(String(text || '')))) {
      if (m[1] !== undefined) { const p = m[1].replace(/"/g, ' ').trim(); if (p) terms.push(`"${p}"`); continue; }
      const prefix = m[2].length > 1 && m[2].endsWith('*');
      const w = m[2].replace(/["*]/g, ' ').trim();
      if (!w || !/[\p{L}\p{N}]/u.test(w)) continue;
      terms.push(`"${w}"${prefix ? '*' : ''}`);
    }
    return terms.join(' ');
  }

  // The numbers of all messages whose text holds the words. (All of them, however many: the other conditions of a
  // search are applied to this whole set, so that a common word together with a rare sender still finds everything.)
  search(text) {
    const q = TextIndex.query(text);
    if (!q) return { ids: [], usable: false };
    const ids = [];
    for (const r of this.open().prepare('SELECT rowid AS id FROM texts WHERE texts MATCH ?').iterate(q)) ids.push(Number(r.id));
    return { ids, usable: true };
  }
  // The numbers of all messages with an attachment whose text holds the words (all of them in the one attachment).
  searchFiles(text) {
    const q = TextIndex.query(text);
    if (!q) return [];
    const ids = new Set();
    for (const r of this.open().prepare('SELECT f.msg AS id FROM filetexts JOIN files f ON f.id = filetexts.rowid WHERE filetexts MATCH ?').iterate(q)) ids.add(Number(r.id));
    return [...ids];
  }
  // For the messages shown: the attachments in which the words occur, each with a short passage. At most three for
  // one message. Map: number of the message -> [{ name, passage }].
  filePassages(text, ids) {
    const q = TextIndex.query(text); const out = new Map();
    const list = ids.map(Number).filter(Number.isSafeInteger);
    if (!q || !list.length) return out;
    for (const r of this.open().prepare(`SELECT f.msg AS id, f.name AS name, snippet(filetexts, 0, '', '', ' ... ', 14) AS passage FROM filetexts JOIN files f ON f.id = filetexts.rowid WHERE filetexts MATCH ? AND f.msg IN (${list.join(',')}) ORDER BY f.id`).all(q)) {
      const k = Number(r.id); if (!out.has(k)) out.set(k, []);
      if (out.get(k).length < 3) out.get(k).push({ name: String(r.name || ''), passage: String(r.passage || '').replace(/\s+/g, ' ').trim() });
    }
    return out;
  }
  // For the messages shown: a short passage of each around the place where the words occur.
  passages(text, ids) {
    const q = TextIndex.query(text); const out = new Map();
    const list = ids.map(Number).filter(Number.isSafeInteger);
    if (!q || !list.length) return out;
    for (const r of this.open().prepare(`SELECT rowid AS id, snippet(texts, 2, '', '', ' ... ', 14) AS passage FROM texts WHERE texts MATCH ? AND rowid IN (${list.join(',')})`).all(q)) out.set(Number(r.id), String(r.passage || '').replace(/\s+/g, ' ').trim());
    return out;
  }
}
