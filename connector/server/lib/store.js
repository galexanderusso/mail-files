// Mail's store on this Mac: where it is, the private copy of its index that the connector works from, and the
// questions the tools ask of it. Mail's own files are only ever read. The index is never opened where it lies:
// a copy is taken into the connector's data folder and the copy is opened, so no lock and no write can reach Mail.
import fs from 'node:fs';
import path from 'node:path';
import './private.js';
import { UserError } from './errors.js';
import { splitEmlx, rebuild, findAttachmentFile } from './emlx.js';
import { oneLine } from './content.js';

let sqlite = null; let sqliteProblem = '';
try { sqlite = await import('node:sqlite'); } catch (e) { sqliteProblem = String(e && e.message || e); }
export const sqliteAvailable = () => Boolean(sqlite);
export function openDatabase(file, options = {}) {
  if (!sqlite) throw new UserError(`This version of Claude's runtime has no built-in database reader (${sqliteProblem}). The connector cannot work without it.`);
  return new sqlite.DatabaseSync(file, options);
}

// Text without capitals and accents, for matching names and subjects ("Orcamento" finds "Orçamento").
// (1.4.0-rc.4, finding j) "RE:", "FW:", "Fwd:" and the like at the beginning of a subject looked for. Mail's index keeps them
// apart from the subject, so a subject is looked for without them. Given nothing else, the words stay as they are.
const SUBJECT_BEGINNING = /^\s*(?:(?:re|fwd?|aw|wg|enc|res|rv|tr|sv|vs|antw)(?:\[\d+\])?\s*:\s*)+(?=\S)/i;
export const bareSubject = (s) => { const t = String(s ?? ''); const q = /^\s*"/.test(t) ? t.indexOf('"') + 1 : 0; const rest = t.slice(q).replace(SUBJECT_BEGINNING, ''); return /^"?\s*$/.test(rest) ? t : t.slice(0, q) + rest; };
// (1.5.3) What a message was when it was looked at, in one place: its date and its mailbox, as Mail's index has them.
export const stampOf = (r) => `${r.received}|${r.mailbox}`;
export const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// (1.1.2, the note of 7 December 2026) An account of the store that Mail does not list, and that the Mac's list of
// accounts does not hold either, is "removed from Mail": its mail stayed on disk after the account was removed from
// Mail on that Mac. That holds only if Mail lists no account with the same name or the same address under another
// identifier. twinOf gives that other account of Mail's answer, or null. `said` is Mail's answer as the self-check
// with Mail keeps it: names and addresses by identifier.
// (1.1.2-rc.2, remark 2 of the check) An account of Mail that has an account of its own in the store is no twin: when an
// account is removed from Mail and added again, Mail gives it a new identifier with the same address, the new one's
// mail is in the store under that identifier, and the old one's may stay. Then the old one is "removed from Mail".
// `inStore`: the identifiers (in capitals) of the store's accounts.
export function twinOf(acc, said, inStore) {
  if (!said || !said.names) return null;
  const own = String(acc.id || '').toUpperCase();
  for (const [id, name] of Object.entries(said.names)) {
    if (id === own || (inStore && inStore.has(String(id).toUpperCase()))) continue;
    if (fold(name) && fold(name) === fold(acc.name)) return { id, name, by: 'name' };
    const addrs = (said.addresses && said.addresses[id]) || [];
    for (const x of [acc.user, acc.name]) if (x && addrs.includes(fold(x).trim())) return { id, name, by: 'address' };
  }
  return null;
}
// (1.1.2-rc.2, point 3 of the check) A mailbox under a mailbox that Mail does not show is left in Mail's index too: Mail
// shows nothing under a mailbox it does not show. `boxes`: the mailboxes of one account; `own(box)`: Mail's own answer
// for it (true, false, or undefined when it was not asked). The nearest mailbox above with an answer decides, and its
// own answer comes first: a mailbox Mail shows never counts as left. Told by the path, part by part, so a name that
// merely begins like another counts for nothing. Gives, for each mailbox that is left, the path of the uppermost
// mailbox Mail did not show above it (or its own path), and whether it was asked itself.
export function leftTree(boxes, own) {
  const byPath = new Map(boxes.map((b) => [b.path, b]));
  const out = new Map();
  for (const b of boxes) {
    const mine = own(b);
    if (mine === true) continue;
    let root = mine === false ? b.path : '';
    let decided = mine === false;
    for (let i = b.segments.length - 1; i >= 1; i--) {
      const up = byPath.get(b.segments.slice(0, i).join('/'));
      const v = up ? own(up) : undefined;
      if (v === true) break;
      if (v === false) { root = up.path; decided = true; }
    }
    if (decided && root) out.set(b, { root, asked: mine === false });
  }
  return out;
}

// The one line said of such an account, in the status and in the report of the self-check.
export function removedWords(acc) {
  const example = [...acc.mailboxes].sort((x, y) => (Number(y.total) || 0) - (Number(x.total) || 0))[0];
  return `${acc.name}${fold(acc.name) === fold(acc.id) ? '' : ` (${acc.id})`}: ${acc.mailboxes.length.toLocaleString('en-GB')} ${acc.mailboxes.length === 1 ? 'mailbox' : 'mailboxes'}${example ? `, for example ${example.path}` : ''}; in Mail's store only: removed from Mail; read only, never changed; put it on the "do not index" list to hide it`;
}

const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;
const APPLE_EPOCH = 978307200; // seconds between 1970 and 2001
const LATEST = 4102444800; // 1 January 2100, in seconds since 1970: a date beyond it is no date

const KINDS = [
  ['inbox', /^(inbox|caixa de entrada|entrada)$/],
  ['sent', /^(sent|sent messages|sent items|sent mail|enviados|enviadas|itens enviados|mensagens enviadas|gesendet|gesendete elemente)$/],
  ['drafts', /^(drafts?|rascunhos|entw[uü]rfe)$/],
  ['trash', /^(trash|deleted messages|deleted items|bin|lixo|lixeira|itens exclu[ií]dos|papierkorb|gel[oö]schte elemente)$/],
  ['junk', /^(junk|junk e-?mail|spam|bulk mail|bulk|lixo eletr[oô]nico|lixo electr[oó]nico)$/],
  ['archive', /^(archive|archives|all mail|arquivo|arquivar|archiv)$/],
  ['outbox', /^(outbox|caixa de sa[ií]da)$/],
];
// (1.4.0-rc.3, point 3) The messages scheduled with Send Later: Mail keeps them in a mailbox of its own at the top level
// of an account (seen: "SendLater" under "On My Mac"). It is left alone, as the Outbox is; what Mail does when a script
// moves a message out of it or into it is not known. It can be read.
export const SCHEDULED_SAYS = 'Send Later (scheduled; left alone)';
export function mailboxKind(segments) {
  const last = String(segments[segments.length - 1] || '').toLowerCase().normalize('NFC');
  if (segments.length === 1 && last.replace(/\s+/g, '') === 'sendlater') return 'scheduled';
  for (const [kind, rx] of KINDS) if (rx.test(last)) return kind;
  return 'other';
}

function statOf(file) { try { const s = fs.statSync(file, { bigint: true }); return `${s.size}:${s.mtimeNs}:${s.ino}`; } catch (e) { return e.code === 'ENOENT' ? 'none' : `error:${e.code}`; } }
function walHead(file) { try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(32); const n = fs.readSync(fd, b, 0, 32, 0); return b.subarray(0, n).toString('hex'); } finally { fs.closeSync(fd); } } catch { return 'none'; } }
function copyFile(from, target) {
  try { fs.copyFileSync(from, target, fs.constants.COPYFILE_FICLONE); } catch (e) { if (e.code === 'ENOENT' || e.code === 'EPERM' || e.code === 'EACCES') throw e; fs.copyFileSync(from, target); }
  fs.chmodSync(target, 0o600); // a copy takes over the rights of the original: the connector's copy is for this user only
}

// A private copy of a database that another program is using: the main file and its journal of recent changes,
// taken while checking that neither was rewritten in the meantime. The original is only read.
export function takeCopy(source, target) {
  const wal = `${source}-wal`;
  for (let attempt = 1; attempt <= 6; attempt++) {
    const before = [statOf(source), walHead(wal)];
    if (before[0] === 'none') { const e = new Error(`not found: ${source}`); e.code = 'ENOENT'; throw e; }
    for (const f of [target, `${target}-wal`, `${target}-shm`]) fs.rmSync(f, { force: true });
    copyFile(source, target);
    let hasWal = true;
    try { copyFile(wal, `${target}-wal`); } catch (e) { if (e.code !== 'ENOENT') throw e; hasWal = false; }
    const after = [statOf(source), walHead(wal)];
    // The main file unchanged and the journal not started afresh: the two copies belong together.
    if (before[0] === after[0] && before[1] === after[1] && (hasWal || after[1] === 'none')) return { attempts: attempt, state: `${after[0]}|${statOf(wal)}` };
    const wait = 40 * attempt; const until = Date.now() + wait; while (Date.now() < until) { /* a short pause; Mail was writing */ }
  }
  throw new UserError('Mail was writing to its index the whole time, so a clean copy could not be taken. Try again in a moment.');
}

// (1.1.0) A mailbox name as Mail Files shows it in a list: in quotes, with a word, when a part of it begins or ends
// with a blank (Mail keeps such a name as it was given; seen on an Exchange account on 30 November 2026).
export function blankNote(p) {
  const parts = String(p).split('/'); const ends = parts.some((x) => /\s$/.test(x)); const starts = parts.some((x) => /^\s/.test(x));
  return ends && starts ? 'a part of the name begins or ends with a space' : ends ? 'the name ends with a space' : starts ? 'the name begins with a space' : '';
}
export const showBoxName = (p) => (blankNote(p) ? `"${p}" (${blankNote(p)})` : p);
// The same identifier of an Exchange folder in either form: as Mail keeps it, or as the Microsoft 365 connector takes it.
export const ewsForm = (id) => String(id || '').trim().replace(/_/g, '+').replace(/-/g, '/');
const looksLikeFolderId = (s) => /^AAMk[A-Za-z0-9+/_=-]{10,}$/.test(String(s || '').trim());
// How far apart two names are (letters to change), for the closest names when none fits.
function distance(a, b) {
  const m = a.length; const n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
// One way of finding a mailbox by its name, for every tool (1.1.0, the note of 30 November 2026): the name as
// given, as a whole path or as its last part (capitals and accents make no difference); for an Exchange account
// also the folder's identifier, in either form; and only when nothing fits so, the name with the blanks at the start
// and end of each of its parts set aside, when exactly one mailbox fits that way. Returns { hit, note }: note says
// which name was taken when it was not the one given.
export function matchBoxes(list, name) {
  const raw = String(name ?? '').replace(/^\/+|\/+$/g, '');
  if (looksLikeFolderId(raw)) {
    const id = ewsForm(raw); const hit = list.filter((b) => b.serverId && b.serverId === id);
    if (hit.length) return { hit, note: `found by its identifier on the Exchange server: "${hit[0].label}"` };
  }
  const f = fold(raw);
  let hit = list.filter((b) => fold(b.label) === f || fold(b.path) === f);
  if (!hit.length) hit = list.filter((b) => fold(b.segments[b.segments.length - 1]) === f);
  if (hit.length) return { hit, note: '' };
  const t = (s) => fold(s).split('/').map((x) => x.trim()).filter((x, i, all) => x || i === all.length - 1).join('/');
  const ft = t(raw);
  if (!ft) return { hit: [], note: '' };
  hit = list.filter((b) => t(b.label) === ft || t(b.path) === ft);
  if (!hit.length) hit = list.filter((b) => t(b.segments[b.segments.length - 1]) === ft);
  if (hit.length === 1) return { hit, note: `found as "${hit[0].label}" (${blankNote(hit[0].path) || 'blanks at the start or end of the name given were set aside'})` };
  return { hit: hit.length > 1 ? hit : [], note: '', loose: hit.length > 1 };
}
// Up to five names of the list closest to the name given, for a reply that says that none fits.
export function closestNames(list, name, most = 5) {
  const f = fold(name).trim();
  // (Only names that are truly close: a few letters apart, or holding the name given, or held in it.)
  const near = Math.max(2, Math.floor(f.length / 3));
  return list.map((b) => { const p = fold(b.path).trim(); const last = fold(b.segments[b.segments.length - 1] || '').trim(); const d = Math.min(distance(f, p), distance(f, last)); return { b, d: d <= near ? d : f.length > 2 && (p.includes(f) || (last.length > 2 && f.includes(last))) ? near + 0.5 : d }; })
    .filter((x) => x.d <= near + 0.5).sort((x, y) => x.d - y.d || x.b.path.localeCompare(y.b.path)).slice(0, most).map((x) => showBoxName(x.b.path));
}

export class MailStore {
  constructor({ mailFolder, accountsFile, dataDir, noIndex = [], includeOff = false, tag = String(process.pid) }) {
    this.mailFolder = mailFolder; this.accountsFile = accountsFile; this.dataDir = dataDir;
    this.noIndex = noIndex; this.includeOff = includeOff;
    this.copyDir = path.join(dataDir, 'index-copy', tag);
    this.db = null; this.copyState = ''; this.lastLook = 0; this.layout = null; this.problem = ''; this.vdir = null;
    this._boxes = null; this._accounts = null; this._storeDirs = new Map(); this.copies = 0; this.copiedAt = 0;
    // What Mail itself said about which accounts are switched on, when the self-check with Mail asked it: used only
    // where the Mac's list of accounts does not say. `mailSays` reads what the last such self-check left;
    // `saidNow` is the answer of a self-check that is still running. Both: { when, accounts: { IDENTIFIER: true or false } }.
    this.mailSays = null; this.saidNow = null;
    // (1.1.0, finding 23) What Mail said at the last self-check with Mail about the mailboxes of Exchange accounts for
    // which its index holds no identifier of the server: { when, boxes: { url: true (Mail shows it) or false } }.
    this.listedSays = null;
    // (1.1.0) Renames of Exchange folders handed over to the Microsoft 365 connector: (name asked for, the list of
    // mailboxes) -> a sentence when Mail has not caught up with such a rename yet, or ''.
    this.renamedSays = null;
  }
  forget() { this._boxes = null; } // the list of accounts and mailboxes is put together afresh at the next question

  // ---- Where the store is -----------------------------------------------------------------------------------------
  locate() {
    let names;
    try { names = fs.readdirSync(this.mailFolder); } catch (e) {
      this.vdir = null;
      if (e.code === 'EPERM' || e.code === 'EACCES') this.problem = `Mail's folder (${this.mailFolder}) cannot be read: macOS refuses. Claude needs "Full Disk Access": System Settings, Privacy & Security, Full Disk Access, switch Claude on, then quit and reopen Claude.`;
      else if (e.code === 'ENOENT') this.problem = `Mail's folder was not found at ${this.mailFolder}. Has Mail been set up on this Mac?`;
      else this.problem = `Mail's folder (${this.mailFolder}) cannot be read: ${e.code || e.message}`;
      return null;
    }
    const versions = names.map((n) => ({ n, v: /^V(\d+)$/.exec(n) })).filter((x) => x.v).sort((a, b) => Number(b.v[1]) - Number(a.v[1]));
    for (const { n } of versions) {
      const index = path.join(this.mailFolder, n, 'MailData', 'Envelope Index');
      if (fs.existsSync(index)) { this.vdir = path.join(this.mailFolder, n); this.indexFile = index; this.problem = ''; return this.vdir; }
    }
    this.vdir = null;
    this.problem = versions.length ? `Mail's folder has no message index (looked in ${versions.map((x) => x.n).join(', ')}).` : `Mail's folder at ${this.mailFolder} holds no store (no folder named V10 or similar).`;
    return null;
  }

  // ---- The private copy of the index ------------------------------------------------------------------------------
  // Looks whether Mail has changed its index since the copy was taken, and takes a new copy when it has.
  refresh({ force = false } = {}) {
    const now = Date.now();
    if (this.db && !force && now - this.lastLook < 1500) return this.db;
    if (!this.vdir && !this.locate()) throw new UserError(this.problem);
    const state = `${statOf(this.indexFile)}|${statOf(`${this.indexFile}-wal`)}`;
    this.lastLook = now;
    if (this.db && state === this.copyState && !force) return this.db;
    if (state.startsWith('none')) { this.vdir = null; if (!this.locate()) throw new UserError(this.problem); }
    this.close();
    fs.mkdirSync(this.copyDir, { recursive: true });
    const target = path.join(this.copyDir, 'Envelope Index');
    let taken;
    try { taken = takeCopy(this.indexFile, target); } catch (e) {
      if (e instanceof UserError) throw e;
      if (e.code === 'EPERM' || e.code === 'EACCES') { this.vdir = null; this.locate(); throw new UserError(this.problem || `Mail's index cannot be read: ${e.code}`); }
      throw new UserError(`Mail's index could not be copied: ${e.code || ''} ${e.message}`);
    }
    this.copyState = taken.state; this.copies++; this.copiedAt = now;
    const db = openDatabase(target);
    try {
      db.exec('PRAGMA query_only = 1');
      db.function('fold', { deterministic: true }, (s) => (s == null ? '' : fold(s)));
      db.function('foldline', { deterministic: true }, (s) => (s == null ? '' : fold(s).replace(/\s+/g, ' '))); // the same, with every run of blanks as one blank
      this.db = db;
      this.layout = this.readLayout();
    } catch (e) { try { db.close(); } catch { /* ignore */ } this.db = null; throw e instanceof UserError ? e : new UserError(`The copy of Mail's index could not be opened: ${e.message}`); }
    this._boxes = null; this._accounts = null;
    return this.db;
  }
  close() { if (this.db) { try { this.db.close(); } catch { /* ignore */ } this.db = null; } }
  dispose() { this.close(); try { fs.rmSync(this.copyDir, { recursive: true, force: true }); } catch { /* ignore */ } }

  // ---- The layout of the index, read each time a copy is opened ---------------------------------------------------
  readLayout() {
    const db = this.db;
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all().map((r) => r.name));
    const cols = (t) => (tables.has(t) ? new Set(db.prepare(`PRAGMA table_info("${t}")`).all().map((r) => r.name)) : new Set());
    const m = cols('messages'); const r = cols('recipients'); const a = cols('attachments'); const g = cols('message_global_data'); const l = cols('labels');
    const missing = [];
    const need = (table, set, names) => { if (!tables.has(table)) missing.push(`table ${table}`); else for (const n of names) if (!set.has(n)) missing.push(`${table}.${n}`); };
    need('messages', m, ['sender', 'subject', 'mailbox', 'date_received']);
    need('subjects', cols('subjects'), ['subject']);
    need('addresses', cols('addresses'), ['address', 'comment']);
    need('mailboxes', cols('mailboxes'), ['url']);
    need('recipients', r, ['address', 'type', 'position']);
    const recMsg = r.has('message') ? 'message' : r.has('message_id') ? 'message_id' : null;
    if (tables.has('recipients') && !recMsg) missing.push('recipients.message');
    if (!m.has('read') && !m.has('flags')) missing.push('messages.read');
    if (missing.length) throw new UserError(`Mail's index on this Mac is laid out in a way this version of the connector does not know (missing: ${missing.join(', ')}). Nothing was read. This usually follows a macOS update: the connector needs an update too.`);
    const attMsg = a.has('message') ? 'message' : a.has('message_id') ? 'message_id' : null;
    // From which year the index counts its dates: told from what most of its dates look like. (A single date decides
    // nothing: an index can hold a text, a zero or a number far too large where a date should be.)
    const kinds = db.prepare("SELECT SUM(CASE WHEN date_received >= 1000000000 AND date_received < 4102444800 THEN 1 ELSE 0 END) AS from1970, SUM(CASE WHEN date_received > 0 AND date_received < 1000000000 THEN 1 ELSE 0 END) AS from2001 FROM messages WHERE typeof(date_received) IN ('integer', 'real')").get();
    const epoch = Number(kinds.from2001 || 0) > Number(kinds.from1970 || 0) ? APPLE_EPOCH : 0;
    // A date of the index that is a real date: a number, after 1970 and before 2100. Anything else is "no date".
    const isDate = (col) => `(typeof(${col}) IN ('integer', 'real') AND ${col} > ${-epoch} AND ${col} < ${LATEST - epoch})`;
    const layout = {
      tables: [...tables].sort(), messageColumns: [...m].sort(),
      recMsg, attMsg: tables.has('attachments') && a.has('name') ? attMsg : null,
      epoch,
      dated: isDate('m.date_received'),
      // In date order, messages with no date come after the dated ones, whichever way the order runs.
      // (Among themselves the undated ones go by their number.)
      order: (dir) => `${isDate('m.date_received')} DESC, CASE WHEN ${isDate('m.date_received')} THEN m.date_received END ${dir}, m.ROWID ${dir}`,
      read: m.has('read') ? 'm.read' : '(m.flags & 1)',
      flagged: m.has('flagged') ? 'm.flagged' : '((m.flags >> 4) & 1)',
      deleted: m.has('deleted') ? 'm.deleted' : m.has('flags') ? '((m.flags >> 1) & 1)' : '0',
      prefix: m.has('subject_prefix') ? "COALESCE(m.subject_prefix, '')" : "''",
      dateSent: m.has('date_sent') ? 'm.date_sent' : 'm.date_received',
      size: m.has('size') ? 'm.size' : 'NULL',
      conversation: m.has('conversation_id') ? 'CAST(m.conversation_id AS TEXT)' : 'NULL',
      hasConversation: m.has('conversation_id'),
      globalJoin: tables.has('message_global_data') && g.has('message_id_header')
        ? (m.has('global_message_id') ? 'LEFT JOIN message_global_data g ON g.ROWID = m.global_message_id' : m.has('message_id') && g.has('message_id') ? 'LEFT JOIN message_global_data g ON g.message_id = m.message_id' : '')
        : '',
      labels: tables.has('labels') && l.has('message_id') && l.has('mailbox_id'),
      mailboxCounts: cols('mailboxes').has('total_count') && cols('mailboxes').has('unread_count'),
      // For every folder of an Exchange account Mail keeps the server's own identifier of that folder in a table of its own.
      ewsFolders: tables.has('ews_folders') && cols('ews_folders').has('folder_id') && cols('ews_folders').has('mailbox_id'),
    };
    layout.messageId = layout.globalJoin ? 'g.message_id_header' : 'NULL';
    return layout;
  }
  // The same as a short text, to see at a glance whether two Macs (or two macOS versions) differ.
  layoutSummary() {
    const L = this.layout; if (!L) return '';
    return [`${L.tables.length} tables`, `${L.messageColumns.length} columns in "messages"`, `dates counted from ${L.epoch ? '2001' : '1970'}`,
      `read and flagged ${L.read === 'm.read' ? 'in columns of their own' : 'as bits of "flags"'}`, `attachments table ${L.attMsg ? 'present' : 'absent'}`,
      `Message-ID ${L.globalJoin ? 'available' : 'not available'}`, `Gmail labels ${L.labels ? 'present' : 'absent'}`].join('; ');
  }

  // ---- Accounts and mailboxes ------------------------------------------------------------------------------------
  // What the Mac's list of accounts says: name and address of each account, and whether Mail is switched on for it.
  readAccounts() {
    const out = new Map(); let note = '';
    const target = path.join(this.copyDir, 'Accounts4.sqlite');
    try {
      fs.mkdirSync(this.copyDir, { recursive: true });
      takeCopy(this.accountsFile, target);
      const db = openDatabase(target);
      try {
        db.exec('PRAGMA query_only = 1');
        const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
        const cols = (t) => new Set(db.prepare(`PRAGMA table_info("${t}")`).all().map((r) => r.name));
        if (!tables.has('ZACCOUNT')) throw new Error('no table ZACCOUNT');
        const c = cols('ZACCOUNT');
        const pick = (n) => (c.has(n) ? n : 'NULL');
        const rows = db.prepare(`SELECT Z_PK AS pk, ${pick('ZIDENTIFIER')} AS id, ${pick('ZACCOUNTDESCRIPTION')} AS name, ${pick('ZUSERNAME')} AS user, ${pick('ZPARENTACCOUNT')} AS parent, ${pick('ZACTIVE')} AS active FROM ZACCOUNT`).all();
        const byPk = new Map(rows.map((r) => [r.pk, r]));
        // Which accounts have "Mail" switched on (the table that links accounts to what is switched on for them).
        let mailOn = null;
        const link = [...tables].find((t) => /^Z_\d+ENABLEDDATACLASSES$/.test(t));
        if (link && tables.has('ZDATACLASS')) {
          const lc = [...cols(link)]; const accCol = lc.find((n) => /ENABLEDACCOUNTS/.test(n)); const dcCol = lc.find((n) => /ENABLEDDATACLASSES/.test(n));
          const mailClass = db.prepare("SELECT Z_PK AS pk FROM ZDATACLASS WHERE ZNAME = 'com.apple.Dataclass.Mail'").get();
          if (accCol && dcCol && mailClass) mailOn = new Set(db.prepare(`SELECT "${accCol}" AS a FROM "${link}" WHERE "${dcCol}" = ?`).all(mailClass.pk).map((r) => r.a));
        }
        for (const r of rows) {
          if (!r.id) continue;
          const parent = r.parent != null ? byPk.get(r.parent) : null;
          const name = r.name || (parent && parent.name) || r.user || (parent && parent.user) || '';
          const user = r.user || (parent && parent.user) || '';
          let enabled = null;
          if (mailOn) enabled = mailOn.has(r.pk) || Boolean(parent && mailOn.has(parent.pk));
          if (r.active != null && Number(r.active) === 0) enabled = false;
          out.set(String(r.id).toUpperCase(), { name: String(name), user: String(user), enabled });
        }
        if (!mailOn) note = 'The list of accounts does not say which accounts have Mail switched on (its layout is not the one this version knows), so every account with mail on disk is covered.';
      } finally { try { db.close(); } catch { /* ignore */ } }
    } catch (e) {
      note = e.code === 'ENOENT' ? 'The Mac\'s list of accounts was not found, so accounts are shown by their main address instead of their name.'
        : e.code === 'EPERM' || e.code === 'EACCES' ? 'The Mac\'s list of accounts cannot be read (Full Disk Access), so accounts are shown by their main address instead of their name.'
          : `The Mac's list of accounts could not be read (${e.message}), so accounts are shown by their main address instead of their name.`;
    } finally { for (const f of [target, `${target}-wal`, `${target}-shm`]) fs.rmSync(f, { force: true }); }
    return { known: out, note };
  }

  mailboxes() {
    this.refresh();
    if (this._boxes) return this._boxes;
    const L = this.layout;
    const rows = this.db.prepare(`SELECT ROWID AS id, url${L.mailboxCounts ? ', total_count AS total, unread_count AS unread' : ', NULL AS total, NULL AS unread'} FROM mailboxes`).all();
    const { known, note } = this.readAccounts();
    const accounts = new Map();
    // Which mailboxes of an Exchange account the server has: those for which Mail holds the server's identifier.
    // (On the Mac of the tests the mailbox made by hand had one; the three made by a script had none and were not on the
    // server: findings 18 and 19 of the tests on real mail.) null: this index has no such table, so it cannot be told.
    // (An identifier made of blanks only is none: blanks are taken off first. From the check of rc.9.)
    const withServerId = L.ewsFolders ? new Map(this.db.prepare('SELECT mailbox_id AS id, folder_id AS f FROM ews_folders WHERE folder_id IS NOT NULL').all().filter((r) => String(r.f).trim() !== '').map((r) => [Number(r.id), String(r.f).trim()])) : null;
    let listed = null; try { listed = this.listedSays ? this.listedSays() : null; } catch { listed = null; }
    const boxes = [];
    for (const r of rows) {
      const url = String(r.url || '');
      const m = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(?:\/(.*))?$/i.exec(url);
      if (!m) continue;
      const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
      const accountId = dec(m[2]);
      const segments = (m[3] || '').split('/').filter((s) => s !== '').map(dec);
      const key = accountId.toUpperCase();
      if (!accounts.has(key)) {
        const k = known.get(key);
        accounts.set(key, { id: accountId, scheme: m[1].toLowerCase(), name: k ? k.name : '', user: k ? k.user : '', enabled: k ? k.enabled : null, inList: Boolean(k), local: m[1].toLowerCase() === 'local', mailboxes: [] });
      }
      const account = accounts.get(key);
      const box = { id: Number(r.id), url, account, segments, path: segments.join('/'), kind: mailboxKind(segments), total: r.total == null ? null : Number(r.total), unread: r.unread == null ? null : Number(r.unread) };
      if (account.scheme === 'ews') { box.onServer = withServerId ? withServerId.has(box.id) : null; box.serverId = withServerId ? withServerId.get(box.id) || '' : ''; }
      // Without the server's identifier: shown by Mail (made on this Mac only), not shown (left in the index after the
      // folder was deleted on the server), or null (Mail has not been asked since it appeared).
      // (1.1.2, finding 23 for iCloud, Google and other IMAP accounts) Shown by Mail, not shown (an entry left in Mail's
      // index), or null (not asked at the last self-check with Mail).
      if (box.onServer === false || (account.scheme !== 'ews' && !account.local)) { const v = listed && listed.boxes ? listed.boxes[url] : undefined; box.listed = typeof v === 'boolean' ? v : null; box.listedWhen = box.listed === null ? '' : String(listed.when || ''); }
      account.mailboxes.push(box); boxes.push(box);
    }
    // (1.1.2-rc.2, point 3 of the check) On iCloud, Google and other IMAP accounts a mailbox under one that Mail did not show
    // is left in Mail's index too, without asking. `leftRoot`: the uppermost mailbox Mail did not show above it.
    for (const account of accounts.values()) {
      if (account.scheme === 'ews' || account.local) continue;
      const answer = new Map(account.mailboxes.map((b) => [b, b.listed]));
      const own = (b) => (answer.get(b) === true ? true : answer.get(b) === false ? false : undefined);
      for (const [b, t] of leftTree(account.mailboxes, own)) {
        const top = account.mailboxes.find((x) => x.path === t.root);
        b.listed = false; b.leftRoot = t.root; b.leftAsked = t.asked;
        if (!b.listedWhen) b.listedWhen = top ? top.listedWhen : '';
      }
    }
    // An account the Mac's list does not name: shown by the address most of its sent mail comes from.
    for (const acc of accounts.values()) {
      if (acc.local && !acc.name) acc.name = 'On My Mac';
      if (!acc.name || !acc.user) {
        const sent = acc.mailboxes.filter((b) => b.kind === 'sent').map((b) => b.id);
        if (sent.length) {
          const top = this.db.prepare(`SELECT a.address AS address, COUNT(*) AS n FROM messages m JOIN addresses a ON a.ROWID = m.sender WHERE m.mailbox IN (${sent.join(',')}) GROUP BY m.sender ORDER BY n DESC LIMIT 1`).get();
          if (top && top.address) { if (!acc.user) acc.user = String(top.address); if (!acc.name) acc.name = String(top.address); }
        }
      }
      if (!acc.name) acc.name = acc.id;
    }
    // Where the Mac's list does not say whether Mail is switched on for an account (on macOS 27 it gives the names
    // and not that), Mail's own answer is taken, if the self-check with Mail has asked for it.
    let said = null; try { said = this.saidNow || (this.mailSays ? this.mailSays() : null); } catch { said = null; }
    let fromMail = 0;
    if (said && said.accounts) for (const [key, acc] of accounts) if (!acc.local && acc.enabled === null && typeof said.accounts[key] === 'boolean') { acc.enabled = said.accounts[key]; acc.fromMail = true; fromMail++; }
    // (1.1.2) Removed from Mail: judged only once the self-check with Mail has kept Mail's answer with the addresses.
    const inStore = new Set(accounts.keys());
    for (const [key, acc] of accounts) acc.removed = Boolean(!acc.local && !acc.inList && said && said.accounts && said.addresses && !(key in said.accounts) && !twinOf(acc, said, inStore));
    // (1.5.0-rc.2, small finding a of trial 1) Not in the Mac's list, and Mail not asked yet: it may have been removed from Mail.
    for (const acc of accounts.values()) acc.removedUnknown = Boolean(!acc.local && !acc.inList && !(said && said.accounts && said.addresses));
    let shownNote = note;
    if (fromMail) shownNote = `The Mac's list of accounts does not say which accounts have Mail switched on (its layout is not the one this version knows). Which are switched on was taken from Mail itself, at the self-check with Mail of ${String(said.when || '').slice(0, 10) || 'an earlier day'}.`;
    else if (/does not say which accounts have Mail switched on/.test(note)) shownNote = `${note} The self-check with Mail (mail_preflight with with_mail set to true, while Mail is open) takes it from Mail itself.`;
    // Two accounts under one name are told apart by their address.
    const byName = new Map();
    for (const acc of accounts.values()) (byName.get(fold(acc.name)) || byName.set(fold(acc.name), []).get(fold(acc.name))).push(acc);
    for (const list of byName.values()) if (list.length > 1) list.forEach((acc, i) => { acc.name = acc.user && fold(acc.user) !== fold(acc.name) ? `${acc.name} (${acc.user})` : `${acc.name} (${i + 1})`; });
    // The kind of each account (rc.11): from Mail's own account type, kept with the mark of the self-check with Mail,
    // and from the index. Exchange: its mailboxes are Exchange mailboxes. iCloud: Mail's type "iCloud". Google: Mail's
    // type "imap" and the "[Gmail]" mailboxes. Other IMAP: type "imap" without them. Anything else, or no type
    // known yet: not one of these, so a mailbox there is made by hand.
    for (const [key, acc] of accounts) {
      const t = said && said.types && typeof said.types[key] === 'string' ? said.types[key] : '';
      acc.mailType = t;
      // (1.4.0) The full name set in Mail for the account: '' when Mail has none, null when it is not known: Mail has not
      // been asked, or (1.5.0, `nameNotGiven`) was asked and did not give it.
      acc.fullName = said && said.fullNames && typeof said.fullNames[key] === 'string' ? oneLine(said.fullNames[key]).trim() : null;
      acc.nameNotGiven = Boolean(said && Array.isArray(said.namesNotGiven) && said.namesNotGiven.includes(key));
      acc.mailName = said && said.names && typeof said.names[key] === 'string' ? said.names[key] : ''; // the account's name as Mail itself gives it
      const gmail = acc.mailboxes.some((b) => /^\[(gmail|google mail)\]$/i.test(b.segments[0] || ''));
      if (acc.local) acc.kind = 'local';
      else if (acc.scheme === 'ews') acc.kind = 'exchange';
      else if (!t) acc.kind = 'unknown';
      else if (/^icloud$/i.test(t)) acc.kind = 'icloud';
      else if (/^imap$/i.test(t)) acc.kind = gmail ? 'google' : 'imap';
      else acc.kind = 'other';
      acc.kindLabel = { local: 'On My Mac', exchange: 'Exchange', icloud: 'iCloud', google: 'Google', imap: 'other IMAP', unknown: 'not known yet (the self-check with Mail tells)' }[acc.kind] || `other (Mail's type "${t}")`;
    }
    for (const acc of accounts.values()) {
      acc.off = acc.enabled === false && !this.includeOff;
      acc.noIndex = this.noIndex.some((e) => fold(e) === fold(acc.name) || fold(e) === fold(acc.id) || (acc.user && fold(e) === fold(acc.user)));
      for (const b of acc.mailboxes) {
        b.label = `${acc.name}/${b.path}`;
        b.noIndex = acc.noIndex || this.noIndex.some((e) => { const f = fold(e); const full = fold(b.label); return f === full || full.startsWith(f + '/'); });
      }
      acc.mailboxes.sort((x, y) => x.path.localeCompare(y.path));
    }
    this._boxes = { boxes, accounts: [...accounts.values()].sort((x, y) => x.name.localeCompare(y.name)), byId: new Map(boxes.map((b) => [b.id, b])), note: shownNote };
    return this._boxes;
  }

  // The mailboxes a request covers. Without a named mailbox: every account that is switched on, without Trash,
  // Junk, Drafts and Send Later, and without whatever is on the "do not index" list.
  scope({ account = '', mailbox = '', includeTrashJunk = false, includeDrafts = false, direction = '' } = {}) {
    const { boxes, accounts } = this.mailboxes();
    let list = boxes;
    let named = false;
    if (account) {
      const f = fold(account);
      const hit = accounts.filter((a) => fold(a.name) === f || fold(a.id) === f || fold(a.user) === f);
      const loose = hit.length ? hit : accounts.filter((a) => fold(a.name).includes(f) || fold(a.user).includes(f));
      if (!loose.length) throw new UserError(`No account named "${account}". The accounts are: ${accounts.map((a) => a.name).join('; ') || '(none)'}. mail_list_accounts shows them with their mailboxes.`);
      if (loose.length > 1) throw new UserError(`"${account}" fits more than one account: ${loose.map((a) => a.name).join('; ')}. Give the full name.`);
      list = list.filter((b) => b.account === loose[0]);
    }
    let note = '';
    if (mailbox) {
      const f = fold(mailbox).replace(/^\/+|\/+$/g, '');
      let hit = list.filter((b) => fold(b.label) === f || fold(b.path) === f);
      // Trash, Junk and Drafts are looked into by naming them. What such a name means is the kind of mailbox, not
      // the path one account happens to give it: "Drafts" is also Google's "[Gmail]/Drafts".
      const asKind = mailboxKind([f]);
      if (asKind === 'drafts' || asKind === 'trash' || asKind === 'junk' || asKind === 'scheduled') hit = [...new Set([...hit, ...list.filter((b) => b.kind === asKind)])];
      if (!hit.length) hit = list.filter((b) => fold(b.segments[b.segments.length - 1] || '') === f);
      if (!hit.length) hit = list.filter((b) => b.kind === f);
      // (1.1.0) The one way of finding a mailbox that every tool shares: also by the identifier of an Exchange folder,
      // and with blanks at the start or end set aside when only one mailbox fits.
      if (!hit.length) { const m = matchBoxes(list, mailbox); hit = m.hit; note = m.note; }
      if (!hit.length) {
        const later = this.renamedSays ? this.renamedSays(mailbox, list) : '';
        if (later) throw new UserError(later);
        const close = closestNames(list, mailbox);
        throw new UserError(`No mailbox named "${mailbox}"${account ? ` in the account "${account}"` : ''}.${close.length ? ` The closest names: ${close.join('; ')}.` : ''} mail_list_accounts shows the mailboxes of each account.`);
      }
      list = hit; named = true;
    }
    const left = { off: 0, noIndex: 0 };
    list = list.filter((b) => {
      if (b.account.off) { left.off++; return false; }
      if (b.noIndex && !(named && list.length === 1)) { left.noIndex++; return false; }
      if (named) return true;
      if (!includeTrashJunk && (b.kind === 'trash' || b.kind === 'junk')) return false;
      if (!includeDrafts && (b.kind === 'drafts' || b.kind === 'outbox' || b.kind === 'scheduled')) return false;
      return true;
    });
    if (direction === 'sent') list = list.filter((b) => b.kind === 'sent' || b.kind === 'outbox');
    if (direction === 'received') list = list.filter((b) => b.kind !== 'sent' && b.kind !== 'outbox' && b.kind !== 'drafts' && b.kind !== 'scheduled');
    return { boxes: list, ids: list.map((b) => b.id), left, note };
  }

  // ---- Messages ------------------------------------------------------------------------------------------------
  // A date of the index as a date, or null when it is none: empty, a text, zero or below, before 1970 or after 2100.
  toDate(v) {
    if (v == null || (typeof v !== 'number' && typeof v !== 'bigint')) return null;
    const seconds = Number(v) + this.layout.epoch;
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds >= LATEST) return null;
    return new Date(seconds * 1000);
  }
  fromDate(d) { return Math.floor(d.getTime() / 1000) - this.layout.epoch; }

  selectSql() {
    const L = this.layout;
    return `SELECT m.ROWID AS id, m.date_received AS received, ${L.dateSent} AS sent, ${L.prefix} || COALESCE(s.subject, '') AS subject,
      a.address AS fromAddress, a.comment AS fromName, m.mailbox AS mailbox, ${L.read} AS isRead, ${L.flagged} AS isFlagged, ${L.deleted} AS isDeleted,
      ${L.size} AS size, ${L.conversation} AS conversation, ${L.messageId} AS messageId,
      ${L.attMsg ? `(SELECT COUNT(*) FROM attachments t WHERE t.${L.attMsg} = m.ROWID)` : 'NULL'} AS attachments
      FROM messages m LEFT JOIN subjects s ON s.ROWID = m.subject LEFT JOIN addresses a ON a.ROWID = m.sender ${L.globalJoin}`;
  }

  // SQL that picks the addresses a person or a domain stands for. "@example.com" or "example.com" is a domain
  // (with the domains under it), "ana@example.com" an address, anything else part of a name or an address.
  addressSql(term) {
    const t = String(term || '').trim();
    const f = fold(t);
    if (!f) throw new UserError('An empty name or address was given.');
    if (/^@?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(f) && !/\s/.test(f)) {
      const d = f.replace(/^@/, '');
      return { sql: "SELECT ROWID FROM addresses WHERE lower(address) LIKE ? ESCAPE '\\' OR lower(address) LIKE ? ESCAPE '\\'", params: [`%@${like(d)}`, `%.${like(d)}`] };
    }
    if (/^[^\s@]+@[^\s@]+$/.test(f)) return { sql: 'SELECT ROWID FROM addresses WHERE lower(address) = ?', params: [f] };
    return { sql: 'SELECT ROWID FROM addresses WHERE instr(fold(address), ?) > 0 OR instr(fold(comment), ?) > 0', params: [f, f] };
  }

  // Finds messages. Every condition is optional; all those given must hold.
  find(q = {}) {
    this.refresh();
    const L = this.layout; const where = []; const params = [];
    const sc = this.scope(q);
    if (!sc.ids.length) return { rows: [], total: 0, scope: sc };
    const inBoxes = `m.mailbox IN (${sc.ids.join(',')})`;
    where.push(L.labels && q.mailbox ? `(${inBoxes} OR m.ROWID IN (SELECT message_id FROM labels WHERE mailbox_id IN (${sc.ids.join(',')})))` : inBoxes);
    const hidden = this.hiddenByLabel(sc.ids); if (hidden) where.push(hidden.replace(/^ AND /, ''));
    if (!q.includeDeleted) where.push(`${L.deleted} = 0`);
    const people = (list, build) => { for (const term of [].concat(list || []).filter((x) => String(x).trim())) { const a = this.addressSql(term); const b = build(a.sql); where.push(b.sql); for (let i = 0; i < b.times; i++) params.push(...a.params); } };
    const rec = (sql) => `m.ROWID IN (SELECT ${L.recMsg} FROM recipients WHERE address IN (${sql}))`;
    people(q.from, (sql) => ({ sql: `m.sender IN (${sql})`, times: 1 }));
    people(q.to, (sql) => ({ sql: rec(sql), times: 1 }));
    if (q.withAny && q.withAny.length) { // any of several people or domains, as sender or as recipient
      const parts = [];
      for (const term of q.withAny) { const a = this.addressSql(term); parts.push(`m.sender IN (${a.sql})`, rec(a.sql)); params.push(...a.params, ...a.params); }
      where.push(`(${parts.join(' OR ')})`);
    }
    // Every word must occur; "words in quotes" must occur together, as in a search by words (the round on rc.9:
    // an assistant put the subject in quotation marks and found nothing). A quotation mark alone is no word.
    for (const t of bareSubject(q.subject).matchAll(/"([^"]*)"|(\S+)/g)) {
      const together = t[1] !== undefined;
      const said = fold(together ? t[1] : t[2].replace(/"/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!said) continue;
      if (together) { where.push('m.subject IN (SELECT ROWID FROM subjects WHERE instr(foldline(subject), ?) > 0)'); params.push(said); }
      else for (const w of said.split(' ')) { where.push('m.subject IN (SELECT ROWID FROM subjects WHERE instr(fold(subject), ?) > 0)'); params.push(w); }
    }
    // (A message with no date is neither after nor before a day: a condition on dates leaves it out.)
    if (q.after || q.before) where.push(L.dated);
    if (q.after) { where.push('m.date_received >= ?'); params.push(this.fromDate(q.after)); }
    if (q.before) { where.push('m.date_received < ?'); params.push(this.fromDate(q.before)); }
    if (q.unread === true) where.push(`${L.read} = 0`); else if (q.unread === false) where.push(`${L.read} <> 0`);
    if (q.flagged === true) where.push(`${L.flagged} <> 0`); else if (q.flagged === false) where.push(`${L.flagged} = 0`);
    if (q.hasAttachment != null || q.attachmentName) {
      if (!L.attMsg) throw new UserError("Mail's index on this Mac does not list attachments, so messages cannot be picked by attachment.");
      if (q.pick) { /* decided message by message, below */ } else if (q.attachmentName) { where.push(`m.ROWID IN (SELECT ${L.attMsg} FROM attachments WHERE instr(fold(name), ?) > 0)`); params.push(fold(q.attachmentName)); }
      else where.push(`m.ROWID ${q.hasAttachment ? '' : 'NOT '}IN (SELECT ${L.attMsg} FROM attachments)`);
    }
    if (q.conversation != null) { if (!L.hasConversation) return { rows: [], total: 0, scope: sc }; where.push('m.conversation_id = CAST(? AS INTEGER)'); params.push(String(q.conversation)); }
    if (q.ids) { const ids = q.ids.map(Number).filter(Number.isSafeInteger); if (!ids.length) return { rows: [], total: 0, scope: sc }; where.push(`m.ROWID IN (${ids.join(',')})`); }
    const w = where.join(' AND ');
    const limit = Math.max(1, Math.min(Number(q.limit) || 50, 5000)); const offset = Math.max(0, Number(q.offset) || 0);
    const order = q.order === 'oldest' ? 'ASC' : 'DESC';
    if (q.pick) {
      // (1.5.3, point 1) By attachment: the messages that fit the other conditions are gone through in the order of their dates, each with what Mail's
      // index says of its attachments; q.pick (core/ownfiles.js) says which are kept.
      const list = `m.ROWID IN (SELECT ${L.attMsg} FROM attachments`; const named = q.attachmentName ? `${list} WHERE instr(fold(name), ?) > 0)` : '0';
      const all = []; const first = q.attachmentName ? [fold(q.attachmentName)] : [];
      for (const r of this.db.prepare(`SELECT m.ROWID AS id, m.date_received AS received, m.mailbox AS mailbox, ${L.messageId} AS messageId, ${list}) AS has, ${named} AS named FROM messages m ${L.globalJoin} WHERE ${w} ORDER BY ${L.order(order)}`).iterate(...first, ...params)) {
        const id = Number(r.id); if (!q.among || q.among.has(id)) all.push({ id, received: r.received, mailbox: Number(r.mailbox), stamp: stampOf(r), mid: r.messageId ? String(r.messageId) : '', has: Boolean(r.has), named: Boolean(r.named) });
      }
      const hits = q.pick(all); const page = hits.slice(offset, offset + limit); const byId = new Map(this.byIds(page).map((m) => [m.id, m]));
      return { rows: page.map((id) => byId.get(id)).filter(Boolean), total: hits.length, scope: sc };
    }
    if (q.among) {
      // Together with a set of message numbers from the search index (which can be very large): the messages that
      // fit the other conditions are walked through in date order and only those in the set are kept.
      const hits = [];
      for (const r of this.db.prepare(`SELECT m.ROWID AS id FROM messages m WHERE ${w} ORDER BY ${L.order(order)}`).iterate(...params)) if (q.among.has(Number(r.id))) hits.push(Number(r.id));
      const page = hits.slice(offset, offset + limit);
      const byId = new Map(this.byIds(page).map((m) => [m.id, m]));
      return { rows: page.map((id) => byId.get(id)).filter(Boolean), total: hits.length, scope: sc };
    }
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS n FROM messages m WHERE ${w}`).get(...params).n);
    const rows = this.db.prepare(`${this.selectSql()} WHERE ${w} ORDER BY ${L.order(order)} LIMIT ${limit} OFFSET ${offset}`).all(...params).map((r) => this.shape(r));
    return { rows, total, scope: sc };
  }

  shape(r) {
    const box = this.mailboxes().byId.get(Number(r.mailbox));
    return {
      // (Subject and names are the sender's words: shown on one line, whatever they hold.)
      id: Number(r.id), stamp: stampOf(r), received: this.toDate(r.received), sent: this.toDate(r.sent), subject: oneLine(r.subject),
      subjectAsStored: r.subject == null ? '' : String(r.subject), // letter for letter as the index holds it: for the script that compares it with Mail's own
      fromAddress: oneLine(r.fromAddress), fromName: oneLine(r.fromName), mailbox: box || null, mailboxLabel: box ? box.label : '(unknown mailbox)', mailboxNumber: Number(r.mailbox),
      read: Boolean(r.isRead), flagged: Boolean(r.isFlagged), deleted: Boolean(r.isDeleted), size: r.size == null ? null : Number(r.size),
      conversation: r.conversation == null ? null : String(r.conversation), messageId: r.messageId ? String(r.messageId) : '',
      attachments: r.attachments == null ? null : Number(r.attachments), isSent: Boolean(box && (box.kind === 'sent' || box.kind === 'outbox')),
      isDraft: Boolean(box && box.kind === 'drafts'), // (a draft is neither sent nor received)
      isScheduled: Boolean(box && box.kind === 'scheduled'), // (nor is one scheduled with Send Later)
    };
  }

  // One message by its number, wherever it is (also in Trash or Junk). Refused for a switched-off account.
  get(id) {
    this.refresh();
    const n = Number(id);
    if (!Number.isSafeInteger(n) || n <= 0) throw new UserError(`"${id}" is not a message number. Message numbers come from mail_search and the other lists.`);
    const r = this.db.prepare(`${this.selectSql()} WHERE m.ROWID = ?`).get(n);
    if (!r) throw new UserError(`There is no message number ${n} in Mail on this Mac. (A message that is moved gets a new number: search for it again.)`);
    const msg = this.shape(r);
    if (msg.mailbox && msg.mailbox.account.off) throw new UserError(`Message ${n} belongs to the account "${msg.mailbox.account.name}", which is switched off in Mail on this Mac and is not covered here.`);
    return msg;
  }

  // Messages by their numbers, whatever mailbox they are in (for the search index, which reads every covered mailbox).
  byIds(ids) {
    const list = ids.map(Number).filter(Number.isSafeInteger);
    if (!list.length) return [];
    return this.db.prepare(`${this.selectSql()} WHERE m.ROWID IN (${list.join(',')})`).all().map((r) => this.shape(r));
  }
  // Number, date, mailbox and Message-ID of every message in the mailboxes given, newest first. Without the messages
  // that carry a label on the "do not index" list.
  // `only`: of these numbers, those that are in it.
  listing(boxIds, only = null) {
    if (!boxIds.length) return [];
    return this.db.prepare(`SELECT m.ROWID AS id, m.date_received AS received, m.mailbox AS mailbox, ${this.layout.messageId} AS messageId FROM messages m ${this.layout.globalJoin} WHERE m.mailbox IN (${boxIds.join(',')}) AND ${this.layout.deleted} = 0${this.hiddenByLabel()}${only ? ` AND m.ROWID IN (${only.map(Number).filter(Number.isSafeInteger).join(',')})` : ''} ORDER BY m.date_received DESC`).all();
  }
  // (1.1.0) A Google account keeps a message in "All Mail" and links it to its labels, each a mailbox of its own. A
  // message that carries ANY label on the "do not index" list is left out with that label, wherever the message
  // itself lies: privacy first (decided on 29 November 2026). `except`: mailboxes that a request names itself.
  hiddenByLabel(except = []) {
    if (!this.layout.labels) return '';
    const keep = new Set(except.map(Number));
    const ids = this.mailboxes().boxes.filter((b) => b.noIndex && !keep.has(b.id)).map((b) => b.id);
    return ids.length ? ` AND m.ROWID NOT IN (SELECT message_id FROM labels WHERE mailbox_id IN (${ids.join(',')}))` : '';
  }

  recipients(ids) {
    const out = new Map();
    const list = ids.map(Number).filter(Number.isSafeInteger);
    for (let i = 0; i < list.length; i += 500) {
      const rows = this.db.prepare(`SELECT r.${this.layout.recMsg} AS message, r.type AS type, a.address AS address, a.comment AS name FROM recipients r JOIN addresses a ON a.ROWID = r.address WHERE r.${this.layout.recMsg} IN (${list.slice(i, i + 500).join(',')}) ORDER BY r.${this.layout.recMsg}, r.type, r.position`).all();
      for (const r of rows) { const k = Number(r.message); if (!out.has(k)) out.set(k, []); out.get(k).push({ type: Number(r.type) === 1 ? 'cc' : Number(r.type) === 2 ? 'bcc' : 'to', address: oneLine(r.address), name: oneLine(r.name) }); }
    }
    return out;
  }

  attachmentNames(ids) {
    const out = new Map();
    if (!this.layout.attMsg) return out;
    const list = ids.map(Number).filter(Number.isSafeInteger);
    for (let i = 0; i < list.length; i += 500) {
      const rows = this.db.prepare(`SELECT ${this.layout.attMsg} AS message, name FROM attachments WHERE ${this.layout.attMsg} IN (${list.slice(i, i + 500).join(',')}) ORDER BY ROWID`).all();
      for (const r of rows) { const k = Number(r.message); if (!out.has(k)) out.set(k, []); out.get(k).push(oneLine(r.name)); }
    }
    return out;
  }

  counts() {
    this.refresh();
    return { messages: Number(this.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n), newest: this.toDate(this.db.prepare(`SELECT MAX(m.date_received) AS d FROM messages m WHERE ${this.layout.dated}`).get().d) };
  }
  // (1.3.0) Every row of a mailbox in Mail's index, also those marked as deleted: a mailbox is deleted only when it
  // has none.
  rowsIn(boxId) {
    this.refresh();
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE mailbox = ?').get(boxId).n);
  }
  countIn(boxId, { unread = false } = {}) {
    return Number(this.db.prepare(`SELECT COUNT(*) AS n FROM messages m WHERE m.mailbox = ? AND ${this.layout.deleted} = 0${unread ? ` AND ${this.layout.read} = 0` : ''}`).get(boxId).n);
  }

  // ---- The message files -----------------------------------------------------------------------------------------
  // The folder that holds a mailbox's messages: <store>/<account>/<Mailbox>.mbox/.../<one folder with an identifier for a name>/Data
  dataDirs(box) {
    if (this._storeDirs.has(box.id)) return this._storeDirs.get(box.id);
    const dir = path.join(this.vdir, box.account.id, ...box.segments.map((s) => `${s}.mbox`));
    let inner = [];
    try { inner = fs.readdirSync(dir).filter((n) => UUID.test(n)).map((n) => path.join(dir, n, 'Data')).filter((d) => fs.existsSync(d)); } catch { inner = []; }
    if (inner.length) this._storeDirs.set(box.id, inner); // (an empty answer is asked again: the folder may appear later)
    return inner;
  }
  static shard(id) { const k = Math.floor(Number(id) / 1000); return k > 0 ? String(k).split('').reverse() : []; }

  // Where the file of a message is, or null when the message is not on this Mac.
  fileOf(msg) {
    if (!msg.mailbox) return null;
    const sub = MailStore.shard(msg.id);
    for (const data of this.dataDirs(msg.mailbox)) {
      const dir = path.join(data, ...sub);
      for (const [name, partial] of [[`${msg.id}.emlx`, false], [`${msg.id}.partial.emlx`, true]]) {
        const file = path.join(dir, 'Messages', name);
        let st; try { st = fs.statSync(file); } catch { continue; }
        if (st.isFile()) return { file, partial, attachmentsDir: path.join(dir, 'Attachments', String(msg.id)), size: st.size, mtimeMs: st.mtimeMs };
      }
    }
    return null;
  }

  // Has an attachment that was noted as not on this Mac arrived since? (Mail has fetched its file, or has fetched
  // the whole message, which was stored in parts when it was last looked at.) `part`: its number in the message.
  attachmentHere(msg, part, name, wasWhole) {
    const at = this.fileOf(msg);
    if (!at) return false;
    return Boolean(findAttachmentFile(at.attachmentsDir, { number: part, filename: name || '' })) || (!at.partial && !wasWhole);
  }

  // The message itself, complete: read from its file and, when Mail stores it in parts, put together again.
  // Returns null when the message is not on this Mac.
  load(msg, { whole = true } = {}) {
    const at = this.fileOf(msg);
    if (!at) return null;
    let buf;
    try { buf = fs.readFileSync(at.file); } catch (e) { if (e.code === 'ENOENT') return null; throw new UserError(`The file of message ${msg.id} could not be read: ${e.code || e.message}`); }
    const { message, notes } = splitEmlx(buf);
    if (!whole) return { raw: message, notes, partial: at.partial, restored: [], missing: [], file: at.file, mtimeMs: at.mtimeMs, fileSize: at.size }; // the text only: attachments kept apart are not fetched
    const built = rebuild(message, at.attachmentsDir);
    return { raw: built.message, notes, partial: at.partial || built.wasPartial, restored: built.restored, missing: built.missing, file: at.file, mtimeMs: at.mtimeMs, fileSize: at.size };
  }
}

function like(s) { return s.replace(/[\\%_]/g, (c) => `\\${c}`); }
