// One place that says where the tests work and which connector they test, so that the same test files run in
// a Linux environment and on a Mac.
//   TEST_BASE  a scratch folder for the made-up stores (for example <project>/work/base)
//   SERVER     server/index.js of the connector under test
// The MCP client and the made-up store come from the connector under test, not from a second copy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const IS_MAC = process.platform === 'darwin';
export const BASE = (process.env.TEST_BASE || '').replace(/\/+$/, '');
export const SERVER = process.env.SERVER || '';
// Never the real thing: a run without a scratch folder, or with one that touches the real store or the real data
// folder, stops before anything is started.
{
  const real = [path.join(os.homedir(), 'Library'), path.join(os.homedir(), 'MailFilesConnector'), path.join(os.homedir(), 'Tresors')];
  const inside = (p, dir) => (p + path.sep).startsWith(dir + path.sep);
  if (!BASE) throw new Error('Set TEST_BASE to a scratch folder (for example <project>/work/base).');
  if (BASE === os.homedir() || real.some((r) => inside(BASE, r) || inside(r, BASE))) throw new Error(`TEST_BASE must be a scratch folder, not ${BASE}`);
  if (!SERVER || !fs.existsSync(SERVER)) throw new Error(`SERVER not found: ${SERVER}`);
}
export const BUNDLE = path.dirname(path.dirname(SERVER));
const sdk = (file) => import(pathToFileURL(path.join(BUNDLE, 'node_modules/@modelcontextprotocol/sdk/dist/esm', file)).href);
export const { Client } = await sdk('client/index.js');
export const { StdioClientTransport } = await sdk('client/stdio.js');
// A part of the connector under test, for example part('lib/mime.js').
export const part = (name) => import(pathToFileURL(path.join(BUNDLE, 'server', name)).href);
export const { makeStore, fingerprintTree } = await part('preflight/make-store.js');
export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fresh made-up store with a home folder beside it, in a folder of its own under TEST_BASE.
export function freshStore(name, options = {}) {
  const base = path.join(BASE, name);
  fs.rmSync(base, { recursive: true, force: true });
  for (const d of ['home/Downloads', 'home/Desktop', 'home/Documents', 'home/Tresors/Vault', 'home/Tresors/Vault/Closed to Mail Files', 'home/Tresors/Second Tresor/Keys', 'home/Library/Preferences', 'home/Library/CloudStorage/Tresorit-made-up/Vault']) fs.mkdirSync(path.join(base, d), { recursive: true });
  const made = makeStore(base, options);
  return { ...made, home: path.join(base, 'home'), data: path.join(base, 'data') };
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
// The stand-in for the Mail application and the stand-in for the permission window, with the files that steer them
// and the files in which they note what they were asked.
export function standIns(made) {
  const f = (n) => path.join(made.base, n);
  const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const A = made.facts.accounts;
  const base = { running: true, mode: 'ok', failAfter: null, index: made.indexFile, vdir: made.vdir, accounts: [[A.A, 'Alder Works', true, made.facts.me.A], [A.B, 'Personal', true, made.facts.me.B], [A.C, 'Old ERP', false, 'g.tester@old-erp.example']] };
  const api = {
    env: { MAILFILES_MAIL_CMD: JSON.stringify([process.execPath, path.join(HERE, 'fake-mail.mjs')]), MAILFILES_CONFIRM_CMD: JSON.stringify([process.execPath, path.join(HERE, 'confirm-as-told.mjs')]), MAILFILES_MAIL_PAUSE_MS: '120',
      MAILFILES_MARK_CMD: JSON.stringify([process.execPath, path.join(HERE, 'mark-as-told.mjs')]), MARK_ANSWER_FILE: f('mark-answer.txt'), MARK_RECORD_FILE: f('mark-calls.jsonl'),
      FAKE_MAIL_STATE: f('mail-state.json'), FAKE_MAIL_CALLS: f('mail-calls.jsonl'), CONFIRM_ANSWER_FILE: f('window-answer.txt'), CONFIRM_RECORD_FILE: f('window-shown.jsonl'),
      // (1.4.0) The Keychain, the browser for the Microsoft sign-in and the four hosts: stand-ins in every run. With no
      // stand-in server named (MAILFILES_TEST_HOSTS "{}"), every connection is refused before anything is opened.
      MAILFILES_KEYCHAIN_CMD: JSON.stringify([process.execPath, path.join(HERE, 'keychain-as-told.mjs')]), KEYCHAIN_FILE: f('keychain.json'), KEYCHAIN_CALLS: f('keychain-calls.jsonl'), KEYCHAIN_FAIL: f('keychain-fail.txt'), CONFIRM_SECRET_FILE: f('window-secrets.txt'),
      MAILFILES_OPEN_CMD: JSON.stringify([process.execPath, path.join(HERE, 'browser-as-told.mjs')]), OPEN_ANSWER_FILE: f('browser-answer.txt'), OPEN_RECORD_FILE: f('browser-shown.jsonl'),
      MAILFILES_TEST_HOSTS: '{}', MAILFILES_TEST_CA: path.join(path.dirname(HERE), 'fixtures', 'tls', 'servers.crt') },
    mail: (changes = {}) => { api.state = { ...api.state, ...changes }; fs.writeFileSync(f('mail-state.json'), JSON.stringify(api.state)); },
    answer: (a) => fs.writeFileSync(f('window-answer.txt'), a),
    calls: () => lines(f('mail-calls.jsonl')),
    windows: () => lines(f('window-shown.jsonl')),
    marks: () => lines(f('mark-calls.jsonl')), markAnswer: (a) => fs.writeFileSync(f('mark-answer.txt'), a), forgetMarks: () => fs.rmSync(f('mark-calls.jsonl'), { force: true }),
    forget: () => { fs.rmSync(f('mail-calls.jsonl'), { force: true }); fs.rmSync(f('mail-calls.jsonl.switch'), { force: true }); fs.rmSync(f('window-shown.jsonl'), { force: true }); },
    // (rc.11) The harmless questions about the switch for Claude Helper (Plugin), put to System Events; and Mail's
    // windows as the stand-in plays them, set afresh (what was done in the window "New Mailbox" is forgotten).
    switchReads: () => lines(f('mail-calls.jsonl.switch')),
    windowsOfMail: (ui = {}) => { fs.rmSync(f('mail-state.json.ui'), { force: true }); api.mail({ ui }); },
    state: base,
  };
  api.mail(); api.answer('');
  return api;
}

// Adds one message to a made-up store whose attachment Mail keeps apart, and whose sender wrapped the lines of that
// attachment at another length than the connector's encoder does. Returns what the tests need to know of it.
export async function addOddlyWrapped(made, { id = 505, wrap = 64 } = {}) {
  const { buildMessage } = await part('preflight/make-store.js');
  const { DatabaseSync } = await import('node:sqlite');
  const bytes = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 131 + 7) % 251));
  const spec = { from: ['Wrapped Otherwise', 'wrap@elsewhere.example'], to: [['G Tester', made.facts.me.A]], subject: 'Lines of another length', date: '2026-06-20T10:00:00Z', messageId: `m${id}@elsewhere.example`, text: 'The attachment was sent in lines of 64 characters. Keyword: KESTREL.', attachments: [{ name: 'wrapped.pdf', type: 'application/pdf', bytes, wrap }] };
  const original = buildMessage(spec); const stored = buildMessage(spec, new Set([0]));
  const db = new DatabaseSync(made.indexFile);
  const box = db.prepare("SELECT ROWID AS id FROM mailboxes WHERE url LIKE '%0001/INBOX'").get().id;
  const sender = Number(db.prepare('INSERT INTO addresses (address, comment) VALUES (?, ?)').run('wrap@elsewhere.example', 'Wrapped Otherwise').lastInsertRowid);
  const subject = Number(db.prepare('INSERT INTO subjects (subject) VALUES (?)').run(spec.subject).lastInsertRowid);
  const global = Number(db.prepare('INSERT INTO message_global_data (message_id, message_id_header) VALUES (?, ?)').run(id, `<${spec.messageId}>`).lastInsertRowid);
  const when = Math.floor(Date.parse(spec.date) / 1000);
  db.prepare('INSERT INTO messages (ROWID, sender, subject_prefix, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?, ?)').run(id, sender, '', subject, when, when, box, original.length, 7700000 + id, global);
  db.prepare('INSERT INTO attachments (message, attachment_id, name) VALUES (?, ?, ?)').run(id, '2', 'wrapped.pdf');
  db.close();
  const data = path.join(made.vdir, made.facts.accounts.A, 'INBOX.mbox', `5E0D1A7A-0000-4000-8000-${String(box).padStart(12, '0')}`, 'Data');
  fs.mkdirSync(path.join(data, 'Messages'), { recursive: true }); fs.mkdirSync(path.join(data, 'Attachments', String(id), '2'), { recursive: true });
  fs.writeFileSync(path.join(data, 'Messages', `${id}.partial.emlx`), Buffer.concat([Buffer.from(`${stored.length}\n`), stored, Buffer.from('<?xml version="1.0"?><plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n')]));
  fs.writeFileSync(path.join(data, 'Attachments', String(id), '2', 'wrapped.pdf'), bytes);
  return { id, original, bytes, sha: sha(original), attachmentSha: sha(bytes) };
}

// Adds one ordinary message (text only, in one file) to a made-up store, in the inbox of the first account.
// `subjectInIndex` lets the index hold another subject than the message file (the index is what the lists show).
export async function addPlain(made, { id, subject, text, from = ['Somebody Else', 'somebody@elsewhere.example'], date = '2026-06-25T10:00:00Z', conversation = null, subjectInIndex = null, attachmentName = null, attachmentBytes = null, account = made.facts.accounts.A, mailbox = 'INBOX', to = null, cc = null }) {
  const { buildMessage } = await part('preflight/make-store.js');
  const { DatabaseSync } = await import('node:sqlite');
  const spec = { from, to: to || [['G Tester', made.facts.me.A]], subject, date, messageId: `m${id}@elsewhere.example`, text, ...(cc ? { cc } : {}) };
  if (attachmentName) spec.attachments = [{ name: 'x', type: 'application/octet-stream', bytes: attachmentBytes || Buffer.from('%PDF-1.4 made up') }];
  let message = buildMessage(spec);
  if (attachmentName) message = Buffer.from(message.toString('latin1').replace(/name="x"/g, `name="${attachmentName}"`), 'latin1'); // a name the generator itself would not write
  const db = new DatabaseSync(made.indexFile);
  const box = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url LIKE ?').get(`%${account}/${mailbox.split('/').map(encodeURIComponent).join('/')}`).id;
  const sender = Number(db.prepare('INSERT OR IGNORE INTO addresses (address, comment) VALUES (?, ?)').run(from[1], from[0]).lastInsertRowid) || db.prepare('SELECT ROWID AS id FROM addresses WHERE address = ? AND comment = ?').get(from[1], from[0]).id;
  const subj = Number(db.prepare('INSERT INTO subjects (subject) VALUES (?)').run(subjectInIndex ?? subject).lastInsertRowid);
  const global = Number(db.prepare('INSERT INTO message_global_data (message_id, message_id_header) VALUES (?, ?)').run(id, `<${spec.messageId}>`).lastInsertRowid);
  const when = Math.floor(Date.parse(date) / 1000);
  db.prepare('INSERT INTO messages (ROWID, sender, subject_prefix, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?, ?)').run(id, sender, '', subj, when, when, box, message.length, conversation ?? 8800000 + id, global);
  if (attachmentName) db.prepare('INSERT INTO attachments (message, attachment_id, name) VALUES (?, ?, ?)').run(id, '2', attachmentName);
  db.close();
  const dir = path.join(made.vdir, account, ...mailbox.split('/').map((x) => `${x}.mbox`), `5E0D1A7A-0000-4000-8000-${String(box).padStart(12, '0')}`, 'Data', ...(Math.floor(id / 1000) > 0 ? String(Math.floor(id / 1000)).split('').reverse() : []), 'Messages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.emlx`), Buffer.concat([Buffer.from(`${message.length}\n`), message, Buffer.from('<?xml version="1.0"?><plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n')]));
  return { id, message };
}

// Starts the connector under test on a made-up store. Every place it could look for the real thing is set: the
// store, the list of accounts, the data folder, the home folder, the Mail application and the permission window.
// `server`: another version than the one under test (suite 13: going back to 1.5.2).
export async function start(made, env = {}, server = SERVER) {
  const si = made.standIns || (made.standIns = standIns(made));
  // (A tester may name the fonts for the PDF, for a computer whose own fonts lack a script: MAILFILES_PDF_FONTS.)
  const all = { PATH: process.env.PATH || '', TZ: 'UTC', MAILFILES_TRESORIT_CLOSED: 'Vault/Closed to Mail Files; Second Tresor/Keys', MAILFILES_PDF_FONTS: process.env.MAILFILES_PDF_FONTS, MAILFILES_MAIL_ROOT: made.mailFolder, MAILFILES_ACCOUNTS_DB: made.accountsFile, MAILFILES_DATA_DIR: made.data, MAILFILES_HOME_DIR: made.home, MAILFILES_INDEX_DELAY_MS: '999999', ...si.env, ...env };
  for (const k of Object.keys(all)) if (all[k] === undefined || all[k] === null) delete all[k]; // a test can take a setting away by giving it no value
  const transport = new StdioClientTransport({ command: process.execPath, args: [server], stderr: 'pipe', env: all });
  const client = new Client({ name: 'tests', version: '1' }, { capabilities: {} });
  let err = '';
  await client.connect(transport);
  transport.stderr?.on('data', (c) => { err += c.toString(); });
  const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); return Object.assign(String(r.content.map((c) => c.text || '').join('\n')), { isError: Boolean(r.isError) }); };
  return { client, call, pid: transport.pid, stderr: () => err, stop: async () => { await client.close(); await sleep(150); } };
}

// A CSV file as rows of cells, read the way a spreadsheet reads it: quoted cells, doubled quotes, line breaks inside
// quotes. Returns { bom, crlf, rows }.
export function readCsv(buf) {
  const bom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const t = buf.toString('utf8').replace(/^\ufeff/, '');
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) { if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { bom, crlf: /\r\n/.test(t) && !/[^\r]\n/.test(t.replace(/"[^"]*"/g, '')), rows };
}

export const numbers = (text) => [...String(text).matchAll(/^\s*#(\d+) {2}/gm)].map((m) => Number(m[1]));

// The judge: one line per check, a count at the end, exit code 1 when anything failed.
export function judge(suite) {
  let pass = 0; let fail = 0;
  const ok = (cond, name, detail = '') => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}${detail ? `\n         ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}` : ''}`); } return Boolean(cond); };
  const done = () => { console.log(`${suite}: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };
  return { ok, done };
}
