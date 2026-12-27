// Self-check that runs ON THE USER'S COMPUTER.
// It builds a small made-up Mail store in a scratch folder inside the connector's own data folder, drives the same
// tools Claude uses over it, and checks the results. Then it looks at the real store: that it can be read, that
// its layout is understood, and that recent messages are found where the connector expects them. Nothing in Mail
// is changed, and no real message leaves the Mac or appears in the report.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { makeStore, fingerprintTree } from './preflight/make-store.js';
import { makeContext } from './core/context.js';
import { registerTools } from './core/server.js';
import { indexPass, coveredBoxes } from './core/background.js';
import { sqliteAvailable, openDatabase, MailStore, fold, twinOf, removedWords, leftTree } from './lib/store.js';
import { runSeries, MailBusy, NotSame, NOT_OPEN, SCRIPT_FOLDER, messageTarget } from './lib/mailapp.js';
import { readContent } from './lib/content.js';
import { showInUse } from './core/show.js';
import { makeReader } from './lib/reader.js';
import { LIMITS, documentKind } from './lib/docs/read.js';
import { makeDocx } from './preflight/make-docs.js';
import { levelsOf, visualLine, shapeArabic } from './lib/bidi.js';
import { Pdf } from './lib/pdf.js';
import { markerFile, preflightMark, writeMark, clearMark } from './lib/mark.js';
import { closeAll, openToOthers } from './lib/private.js';
import { UserError } from './lib/errors.js';
import { draftRoute } from './core/serverdraft.js';
import { settingsBack } from './core/settingsback.js';
import { imapSession } from './lib/imap.js';
import * as graph from './lib/graph.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const stampNow = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
export { markerFile };
export const preflightPassed = preflightMark;

// The text of a PDF made by this connector, read back out of the file (to check that what was exported can be read).
export function pdfTextOf(buf) {
  const streams = []; let at = 0;
  for (;;) {
    const s = buf.indexOf('stream\n', at); if (s < 0) break;
    const e = buf.indexOf('\nendstream', s); if (e < 0) break;
    try { streams.push(zlib.inflateSync(buf.subarray(s + 7, e)).toString('latin1')); } catch { /* not a compressed stream */ }
    at = e + 10;
  }
  const maps = streams.filter((t) => t.includes('beginbfchar')).map((t) => { const m = new Map(); for (const x of t.matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/g)) m.set(x[1], Buffer.from(x[2], 'hex').swap16().toString('utf16le')); return m; });
  let out = '';
  for (const t of streams) {
    if (!/\bTj\b/.test(t)) continue;
    let map = null;
    for (const x of t.matchAll(/\/F(\d+) [\d.]+ Tf|<([0-9A-F]+)> Tj|\(((?:\\.|[^\\)])*)\) Tj|\bET\b/g)) {
      if (x[1]) map = x[1];
      else if (x[2]) { for (let i = 0; i < x[2].length; i += 4) { const g = x[2].slice(i, i + 4); let ch = ''; for (const m of maps) if (m.has(g)) { ch = m.get(g); break; } out += ch; } } else if (x[3] !== undefined) out += x[3].replace(/\\([0-7]{3})/g, (a, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1');
      else out += '\n';
    }
    void map;
  }
  return out;
}

// The scripts this version has: for Mail, and (beginning with "ui-") for System Events about Mail's windows.
const SCRIPTS_MEANT = ['accounts', 'check-message', 'draft-new', 'draft-reply', 'draft-windows', 'empty-state', 'fetch-message', 'inside-listed', 'mailbox-listed', 'make-inside', 'make-mailbox', 'move', 'open-viewer', 'probe', 'rename-mailbox', 'rules-naming', 'select-mailbox', 'set-status', 'ui-click-delete', 'ui-click-new', 'ui-click-popup', 'ui-click-popup-number', 'ui-close-popup', 'ui-delete-windows', 'ui-find-question', 'ui-find-window', 'ui-location', 'ui-location-items', 'ui-popup-state', 'ui-press', 'ui-press-delete', 'ui-question-texts', 'ui-set-name', 'ui-switch', 'ui-window-texts', 'ui-windows', 'visible-windows'];

// A stand-in for the Mail application, for the made-up store: it notes what Mail would be asked and changes nothing.
function makeRecorder() {
  const calls = []; const state = { running: true, failAt: 0 };
  return {
    calls, state, standIn: true, pauseMs: 0, count: () => calls.length,
    isRunning: async () => state.running,
    ready: async () => { if (!state.running) throw new UserError(NOT_OPEN); return { accounts: 2, background: 0 }; },
    request: async (script, args = []) => { calls.push({ script, args: args.map(String) }); if (state.failAt && calls.length === state.failAt) throw new UserError('Mail refused the request: a failure made up for the check'); return [script.startsWith('draft') ? 'draft\t1\t' : 'done']; },
    series: (items, each) => runSeries(items, each, null),
    // (Nothing is read of the switch for Claude Helper (Plugin), and nothing is ever pressed in a window of Mail.)
    switchState: async () => 'off',
    beside: (script, args = []) => { calls.push({ script, args: args.map(String) }); return { ended: true, done: Promise.resolve({ ok: false, out: '', killed: false, error: new UserError('the self-check presses nothing'), ms: 0 }) }; },
  };
}

export async function runPreflight(ctx, parts, { expectedTools, withMail = false }) {
  const started = Date.now();
  const results = []; const info = [];
  const shut = (ctx.places && ctx.places.closed) || [];
  const given = ctx.settings; info.push(given && given.unsure.closed ? 'Folders of Tresorit closed to Mail Files: NOT KNOWN (see the first lines of this report).' : shut.length ? `Folders of Tresorit closed to Mail Files (${given && given.back.closed ? 'as noted before; the setting has come back empty' : 'from the settings'}): ${shut.join('; ')}.` : 'Folders of Tresorit closed to Mail Files: NONE. The setting "Folders in Tresorit closed to Mail Files" ' + (given && given.says.closed === 'none' ? 'says "none"' : 'is empty') + ', so no folder of Tresorit is closed.');
  const add = (critical, label, pass, detail = '') => results.push({ critical, label, pass: Boolean(pass), detail: String(detail || '').replace(/\s+/g, ' ').slice(0, 300) });
  const attempt = async (critical, label, fn) => { try { const r = await fn(); if (Array.isArray(r)) add(critical, label, r[0], r[1]); else add(critical, label, r); } catch (e) { add(critical, label, false, `stopped with: ${e.message}`); } };
  const sandbox = path.join(ctx.dataDir, 'preflight', `${stampNow()}-${process.pid}`);

  // ---- A. This computer ----------------------------------------------------------------------------------------
  await attempt(true, "Claude's runtime has a database reader", () => [sqliteAvailable(), sqliteAvailable() ? '' : 'node:sqlite is missing']);
  await attempt(true, 'the database reader can build a full-text index', () => { const d = openDatabase(':memory:'); try { d.exec('CREATE VIRTUAL TABLE t USING fts5(a, tokenize = "unicode61 remove_diacritics 2")'); d.prepare('INSERT INTO t (a) VALUES (?)').run('Orçamento'); return d.prepare("SELECT COUNT(*) AS n FROM t WHERE t MATCH '\"orcamento\"'").get().n === 1; } finally { d.close(); } });
  await attempt(true, "the connector's data folder can be written and is on this Mac's own disk", () => {
    fs.mkdirSync(sandbox, { recursive: true });
    const real = fs.realpathSync.native(ctx.dataDir); const home = os.homedir();
    const cloud = [path.join(home, 'Library', 'Mobile Documents'), path.join(home, 'Library', 'CloudStorage'), path.join(home, 'Tresors')].find((c) => (real + path.sep).startsWith(c + path.sep));
    return [!cloud, cloud ? `the data folder ${real} is inside ${cloud}, which is synced to a cloud service` : ''];
  });
  await attempt(true, "the connector's data folder and everything in it can be read by this user only", () => { closeAll(ctx.dataDir); const open = openToOthers(ctx.dataDir); return [!open.length, `open to others: ${open.slice(0, 5).join(', ')}`]; });

  await attempt(false, 'a saved file can be given the mark of having come from outside, with the system\'s own tool', async () => {
    if (!ctx.marker.available) { info.push('The mark of having come from outside: not available on this computer (it is not a Mac). Saved files are not marked here, and the replies say so.'); return true; }
    const file = path.join(sandbox, 'mark-me.txt'); fs.writeFileSync(file, 'a made-up file');
    const r = await ctx.marker.mark([file]); const got = r.problem ? '' : await ctx.marker.read(file);
    info.push(r.problem ? `The mark of having come from outside could NOT be set on a made-up file (${r.problem}). Saved files will not be marked, and the replies will say so.` : `The mark of having come from outside: set on a made-up file and read back (${got}).`);
    return [!r.problem && /^0081;[0-9a-f]{8};Mail Files;$/.test(got), r.problem || got];
  });

  // ---- B. The tools, on a made-up store --------------------------------------------------------------------------
  let made = null; let s = null;
  try {
    made = makeStore(sandbox);
    const before = fingerprintTree(path.join(sandbox, 'Library'));
    const home = path.join(sandbox, 'home');
    for (const d of ['Downloads', 'Desktop', 'Documents', 'Tresors/Vault', 'Tresors/Vault/Closed to Mail Files', 'Library/Preferences', 'Library/CloudStorage/Tresorit-made-up']) fs.mkdirSync(path.join(home, d), { recursive: true });
    let windowAnswer = 'yes'; const windowShown = []; const handedOver = []; // (what the tools hand over to be marked as having come from outside)
    s = makeContext({ mailFolder: made.mailFolder, accountsFile: made.accountsFile, dataDir: path.join(sandbox, 'data'), home, tresorit: [path.join(home, 'Library', 'CloudStorage', 'Tresorit-made-up')], tresoritClosed: ['Vault/Closed to Mail Files'], fonts: ctx.fonts, tag: 'check', scratch: true,
      mail: makeRecorder(), ask: async (message, keep, action) => { windowShown.push({ message, keep, action }); return windowAnswer; },
      marker: { mark: async (files) => { handedOver.push(...files); return { marked: files.length, problem: '' }; }, read: async () => '', available: true, standIn: true, tool: '' } });
    registerTools(s, parts);
    const F = new Map(made.facts.messages.map((m) => [m.id, m]));
    const call = async (name, args) => (await s.call(name, args)).text;
    const numbers = (text) => [...text.matchAll(/^\s*#(\d+) {2}/gm)].map((m) => Number(m[1]));

    await attempt(true, 'tools: the list is the one this version should have, and none of them sends', () => { const names = [...s.tools.keys()]; const bad = names.filter((n) => /send|deliver|outgoing/i.test(n)); return [names.length === expectedTools && !bad.length, `${names.length} tools${bad.length ? `; unexpected: ${bad.join(', ')}` : ''}`]; });
    const accounts = await call('mail_list_accounts');
    await attempt(true, 'accounts: both accounts and their mailboxes are listed by name', () => /^Alder Works/m.test(accounts) && /^Personal/m.test(accounts) && /Clients\/Açaí Projekt {3}1 message/.test(accounts) && /INBOX {3}\d+ messages?, \d+ unread/.test(accounts));
    await attempt(true, 'accounts: an account switched off in Mail is shown as not covered', () => /Old ERP.*SWITCHED OFF/.test(accounts));
    await attempt(true, 'counts: the number of messages in a mailbox is the number in the store', () => { const want = made.facts.messages.filter((m) => m.box === 'B/INBOX').length; const m = /^Personal[\s\S]*?INBOX {3}(\d+) message/m.exec(accounts); return [m && Number(m[1]) === want, `${m ? m[1] : '?'} shown, ${want} in the store`]; });
    await attempt(true, 'search: by sender, by recipient and by domain', async () => {
      const a = numbers(await call('mail_search', { from: 'marta', limit: 200 })); const b = numbers(await call('mail_search', { to: 'jonas.aberg@lindqvist-law.example' })); const c = numbers(await call('mail_search', { with: 'harbour-legal.example' }));
      return [a.join() === '15021,1204,101,159566'.split(',').sort((x, y) => F.get(Number(y)).date.localeCompare(F.get(Number(x)).date)).filter((x) => x !== '15021').join() && b.join() === '1204,102' && c.join() === '203,202,201', `${a.join(' ')} | ${b.join(' ')} | ${c.join(' ')}`];
    });
    await attempt(true, 'search: a subject is found without its accents and capitals', async () => numbers(await call('mail_search', { subject: 'ORCAMENTO reuniao' })).join() === '301');
    await attempt(true, 'search: by dates, by attachment, unread and flagged', async () => {
      const a = numbers(await call('mail_search', { after: '2026-03-02', before: '2026-03-03', account: 'Alder Works' })); const b = numbers(await call('mail_search', { attachment_name: '.xlsx' })); const c = numbers(await call('mail_search', { flagged: true })); const d = numbers(await call('mail_search', { has_attachment: true, limit: 200 }));
      return [a.join() === '1204,102,101' && b.join() === '302' && c.join() === '1204' && d.length === 9, `${a.join(' ')} | ${b.join(' ')} | ${c.join(' ')} | ${d.length}`];
    });
    await attempt(true, 'search: Trash, Junk and Drafts are left out unless named, and a switched-off account always', async () => {
      const a = numbers(await call('mail_search', { from: 'marta', subject: 'mistake' })); const b = numbers(await call('mail_search', { mailbox: 'Deleted Messages' })); const c = numbers(await call('mail_search', { subject: 'switched-off' }));
      return [a.length === 0 && b.join() === '601' && c.length === 0, `${a.length} | ${b.join(' ')} | ${c.length}`];
    });
    const pass = await indexPass(s);
    await attempt(true, 'search index: every message that is on the Mac is read into it', () => { const want = made.facts.messages.filter((m) => !m.box.startsWith('C/') && !m.noFile && m.id !== 604).length; return [pass && pass.read === want && pass.absent === 1 && pass.failed === 0, pass ? `${pass.read} read, ${pass.absent} not on this Mac, ${pass.failed} failed; expected ${want}` : 'the pass did not run']; });
    await attempt(true, "Mail Files' own list of files: every message is in it, and a search by attachment goes by it", async () => { const o = s.index.ownStats(); const t = await call('mail_search', { has_attachment: true, limit: 200 }); const n = numbers(t).length; return [pass && o.looked === pass.total && o.failed === 0 && n === 9 && !/NOTE: Mail Files' own list/.test(t) && !/keeps no list/.test(t), `${o.looked} of ${pass ? pass.total : '?'} looked at, ${o.failed} failed, ${n} found with an attachment`]; });
    await attempt(true, 'search index: words inside messages are found, in several languages', async () => {
      const r = []; for (const [text, id] of [['HERON-DELTA', 15021], ['cláusula rescisão', 301], ['clausula RESCISAO', 301], ['見積書を添付いたします', 302], ['договор', 303], ['"second look"', 102], ['osprey*', 203]]) r.push(numbers(await call('mail_search', { text })).includes(id));
      return [r.every(Boolean), r.map((x) => (x ? 'y' : 'n')).join('')];
    });
    await attempt(true, 'search index: words and other conditions work together', async () => numbers(await call('mail_search', { text: 'heron*', from: 'jonas' })).join() === '15021' && numbers(await call('mail_search', { text: 'SPAMWORD' })).length === 0 && numbers(await call('mail_search', { text: 'SPAMWORD', include_trash_junk: true })).join() === '602');
    // The words inside attachments. Every document is read in a thread beside the connector, which the connector
    // stops from outside when a document takes too long.
    await attempt(true, 'attachments: words that stand only inside an attached document are found, and the reply names the attachment (PDF, Word, Excel, and a PDF that Mail keeps apart from its message)', async () => {
      const r = [];
      for (const [text, id, name] of [['GOSHAWK-PDF', 1204, 'Settlement draft v2.pdf'], ['goshawk-word honorarios', 0, 'Engagement letter.docx'], ['GOSHAWK-SHEET', 302, ''], ['"amount due" GOSHAWK-APART', 203, 'Invoice 2026-044.pdf']]) {
        const t = await call('mail_search', { text }); const n = numbers(t);
        r.push(n.length === 1 && (!id || n[0] === id) && t.includes('in the attachment "') && (!name || t.includes(`in the attachment "${name}": "`)));
      }
      return [r.every(Boolean), r.map((x) => (x ? 'y' : 'n')).join('')];
    });
    await attempt(true, 'attachments: a damaged document, a page without text and an attachment that is not on this Mac are counted, and none of them stops the reading', () => { const f = pass && pass.files; return [Boolean(f) && f.read === 5 && f.failed === 2 && f.empty === 1 && f.absent === 1 && f.protected === 0, f ? `${f.read} read, ${f.failed} could not be read, ${f.empty} without text, ${f.absent} not on this Mac` : 'the pass did not run']; });
    await attempt(true, 'attachments: a search by words says in one line which kinds of attachment are not covered, also when nothing is found', async () => { const t = await call('mail_search', { text: 'NOWHERE-TO-BE-FOUND-77' }); return /^No message found\./.test(t) && /\nAttachments: the words inside attached documents were searched too \(.*\)\. NOT covered: scanned PDFs and pictures .*the older Office formats.*archives/.test(t); });
    await attempt(true, 'attachments: a document that never comes to an end is stopped from outside after its time, and the next document is read', async () => {
      const t0 = Date.now();
      const stuck = makeReader({ thread: new URL('./preflight/never-thread.js', import.meta.url), limits: { ...LIMITS, seconds: 1 } });
      let a; try { a = await stuck.read('text', Buffer.from('never read')); } finally { stuck.close(); }
      const ms = Date.now() - t0;
      const docx = makeDocx(['Read after the stop: AFTERSTOP']);
      const b = await s.reader.read(documentKind('after.docx', '', docx.subarray(0, 4096)), docx);
      info.push(`Documents are read in a thread of their own: a document that never ends was stopped from outside after ${(ms / 1000).toFixed(1)} s (limit in this trial: 1 s; in use: ${LIMITS.seconds} s), and the next document was read.`);
      return [a.state === 'failed' && /longer than 1 seconds/.test(a.why) && ms < 5000 && b.state === 'read' && b.text.includes('AFTERSTOP'), `${a.state} (${a.why}) after ${ms} ms; then ${b.state}`];
    });
    await attempt(true, 'reading: text in Portuguese, Japanese and Russian arrives intact', async () => {
      const a = await call('mail_read_message', { id: 301 }); const b = await call('mail_read_message', { id: 302 }); const c = await call('mail_read_message', { id: 303 }); const d = await call('mail_read_message', { id: 304 });
      return a.includes('Atenção à cláusula de rescisão') && a.includes('João Conceição') && b.includes('お世話になっております') && b.includes('見積書 2026.xlsx') && c.includes('Направляю договор') && c.includes('Ευχαριστώ') && d.includes('Año nuevo sin codificar') && d.includes('José Peña');
    });
    await attempt(true, 'reading: a formatted (HTML) message is turned into plain text', async () => { const t = await call('mail_read_message', { id: 201 }); return t.includes('on our portal <https://harbour-legal.example/letters/77> & attached') && t.includes('> Earlier you wrote: “please send it”') && !/<p>|margin:0/.test(t); });
    await attempt(true, 'reading: a whole thread, sent and received, oldest first', async () => { const t = await call('mail_read_thread', { id: 1204 }); return [/Thread of 4 messages/.test(t) && [...t.matchAll(/^#(\d+) {2}/gm)].map((m) => m[1]).join() === '101,102,1204,15021', [...t.matchAll(/^#(\d+) {2}/gm)].map((m) => m[1]).join(' ')]; });
    await attempt(true, 'reading: a message that is not on this Mac is reported, not passed over', async () => { const t = await call('mail_read_message', { id: 401 }); const u = await call('mail_read_message', { id: 402 }); return /NOT ON THIS MAC/.test(t) && /INCOMPLETE: 1 attachment/.test(u) && /absent\.pdf\s+\(NOT ON THIS MAC/.test(u); });
    await attempt(true, 'reading: a message of a switched-off account is refused', async () => /switched off in Mail/.test(await call('mail_read_message', { id: 702 })));
    await attempt(true, 'correspondence: everything with two firms, across accounts, threads kept together', async () => {
      const t = await call('mail_correspondence', { with: ['lindqvist-law.example', '@harbour-legal.example'] });
      const order = /Message numbers shown, in this order: ([\d, ]+)/.exec(t);
      return [/8 messages in 4 threads/.test(t) && order && order[1].replace(/ /g, '') === '159566,101,102,1204,15021,201,202,203' && /3 sent, 5 received|2 sent, 6 received/.test(t), order ? order[1] : t.slice(0, 120)];
    });
    await attempt(true, 'messages stored in parts are put together again exactly', () => {
      const bad = [];
      for (const f of made.facts.messages.filter((m) => m.partial && m.attachments.every((x) => x.onDisk))) { const l = s.store.load(s.store.get(f.id)); if (!l || sha(l.raw) !== f.sha) bad.push(f.id); }
      return [!bad.length, bad.length ? `differ: ${bad.join(', ')}` : ''];
    });
    await attempt(true, 'attachments: listed with name, size and whether they are on this Mac', async () => { const t = await call('mail_list_attachments', { ids: [15021, 402, 401] }); return /part 2: Relatório ação\.pdf {2}\(9\.1 KB/.test(t) && /part 3: logo\.png.*shown inside the message/.test(t) && /absent\.pdf {2}\(NOT ON THIS MAC/.test(t) && /#401[^\n]*\n {4}NOT ON THIS MAC/.test(t); });
    await attempt(true, 'attachments: listed across a search result', async () => { const t = await call('mail_list_attachments', { with: 'lindqvist-law.example' }); return /3 attachments in 2 messages/.test(t); });
    const down = path.join(home, 'Downloads');
    await attempt(true, 'attachments: a saved file is byte for byte the file that was sent', async () => {
      const t = await call('mail_save_attachments', { ids: [1204, 15021, 302, 501, 203], include_inline: true });
      const bad = [];
      for (const id of [1204, 15021, 302, 501, 203]) for (const x of F.get(id).attachments) { const file = path.join(down, x.name.normalize('NFC')); if (!fs.existsSync(file) || sha(fs.readFileSync(file)) !== x.sha) bad.push(x.name); }
      return [!bad.length && /6 attachments saved/.test(t), bad.length ? `wrong or missing: ${bad.join(', ')}` : t.split('\n')[0]];
    });
    await attempt(true, 'attachments: every saved file is handed over to be marked as having come from outside', () => [handedOver.length === 6 && handedOver.every((f) => f.startsWith(down) && fs.existsSync(f)), `${handedOver.length} handed over`]);
    await attempt(true, 'attachments: names with accents and non-Latin letters survive', () => { const names = fs.readdirSync(down).map((n) => n.normalize('NFC')); return names.includes('Relatório ação.pdf') && names.includes('見積書 2026.xlsx'); });
    await attempt(true, 'attachments: a name that tries to leave its folder is kept inside it', async () => { await call('mail_save_attachments', { ids: [502], to: 'Desktop', new_folder: 'From 502' }); const inside = fs.readdirSync(path.join(home, 'Desktop', 'From 502')).sort(); return [inside.join() === 'evil.txt,part 3.png' && !fs.existsSync(path.join(home, 'outside')) && !fs.existsSync(path.join(sandbox, 'outside')), inside.join(', ')]; });
    await attempt(true, 'attachments: an existing file is not replaced unless overwrite is set', async () => {
      const file = path.join(down, 'Settlement draft v2.pdf'); fs.writeFileSync(file, 'MINE');
      const t = await call('mail_save_attachments', { ids: [1204] }); const kept = fs.readFileSync(file, 'utf8') === 'MINE';
      const u = await call('mail_save_attachments', { ids: [1204], overwrite: true });
      return [kept && /NOT saved because a file of that name is already there/.test(t) && /replaced/.test(u) && sha(fs.readFileSync(file)) === F.get(1204).attachments[0].sha, kept ? '' : 'the file was replaced without overwrite'];
    });
    await attempt(true, 'attachments: one that is not on this Mac is reported and nothing is made up', async () => { const t = await call('mail_save_attachments', { ids: [402, 401], to: 'Desktop', new_folder: 'Partly' }); const inside = fs.readdirSync(path.join(home, 'Desktop', 'Partly')); return [inside.join() === 'present.pdf' && /NOT ON THIS MAC: absent\.pdf/.test(t) && /2 NOT saved because Mail has not downloaded/.test(t), inside.join(', ')]; });
    const exp = path.join(home, 'Documents', 'Export A');
    let exported = '';
    await attempt(true, 'export: the .eml is the message exactly as stored, attachments inside, and the reply says which were put together from parts', async () => {
      exported = await call('mail_export_messages', { ids: [101, 102, 1204, 15021, 301, 302, 304], to: 'Documents', new_folder: 'Export A', attachments: true });
      const bad = []; const files = fs.readdirSync(exp).map((n) => n.normalize('NFC'));
      for (const id of [101, 102, 1204, 15021, 301, 302, 304]) { const f = F.get(id); const hit = files.filter((n) => n.endsWith('.eml')).find((n) => sha(fs.readFileSync(path.join(exp, n))) === f.sha); if (!hit) bad.push(id); }
      return [!bad.length && /7 \.eml \(6 as Mail stored them, 1 put together from the parts Mail keeps apart\), 7 PDF, 3 attachments/.test(exported), bad.length ? `no exact copy of: ${bad.join(', ')}` : exported.split('\n')[0]];
    });
    await attempt(true, 'export: the .eml files and the attachments beside them are handed over to be marked; of the PDFs, which the connector writes itself, only the one that holds a picture is', () => { const mine = handedOver.filter((f) => f.startsWith(exp)); const pdfs = mine.filter((f) => f.endsWith('.pdf') && !f.includes(' attachments')).map((f) => path.basename(f).normalize('NFC')); return [mine.filter((f) => f.endsWith('.eml')).length === 7 && mine.length === 11 && pdfs.length === 1 && /Jonas Åberg - RE Draft settlement terms\.pdf$/.test(pdfs[0]), `${mine.length} handed over, ${mine.filter((f) => f.endsWith('.eml')).length} of them .eml`]; });
    await attempt(true, 'export: a picture that is inside a message comes into the PDF of that message, and the reply says so', () => {
      const name = fs.readdirSync(exp).find((n) => /Jonas .berg - RE Draft settlement terms\.pdf$/.test(n.normalize('NFC'))); const other = fs.readdirSync(exp).find((n) => /Marta Lindqvist - Draft settlement terms\.pdf$/.test(n.normalize('NFC')));
      const withPicture = name ? fs.readFileSync(path.join(exp, name)).toString('latin1') : ''; const textOnly = other ? fs.readFileSync(path.join(exp, other)).toString('latin1') : '/Subtype /Image';
      return [/\/Subtype \/Image \/Width 48 \/Height 32/.test(withPicture) && !/\/Subtype \/Image/.test(textOnly) && /pictures in the PDF: 1 shown/.test(exported) && /Pictures inside the messages: 1 shown in the PDF\./.test(exported), `${name ? 'made' : 'no PDF'}; ${(exported.match(/Pictures inside the messages[^\n]*/) || ['the reply does not speak of pictures'])[0].slice(0, 120)}`];
    });
    await attempt(true, 'export: text that runs from right to left is put into the order of the page, and an amount and a date inside it keep their own order', () => {
      const he = '\u05d4\u05de\u05d7\u05d9\u05e8 1,250.50 \u05e2\u05d3 15/03/2026'; const ar = '\u0627\u0644\u0633\u0644\u0627\u0645 (2026)';
      const page = (line) => { const cps = shapeArabic([...line].map((c) => c.codePointAt(0))); return visualLine(cps, levelsOf(cps)); };
      const face = new Pdf({ regular: ctx.fonts.regular, bold: ctx.fonts.bold }).faces.regular;
      const drawn = (cp) => Boolean(face.has && face.has(cp));
      info.push(`Fonts for the PDF: Hebrew letters ${drawn(0x5e9) ? 'can' : 'CANNOT'} be drawn on this computer, Arabic letters ${drawn(0x633) && drawn(0xfeb4) ? 'can, in their joined shapes' : drawn(0x633) ? 'can, but not in their joined shapes' : 'CANNOT'}.`);
      return [page(he) === '15/03/2026 \u05d3\u05e2 1,250.50 \u05e8\u05d9\u05d7\u05de\u05d4' && page(ar) === '(2026) \ufee1\ufefc\ufeb4\ufedf\ufe8d', `${[...page(he)].length} and ${[...page(ar)].length} signs`];
    });
    await attempt(true, 'export: files are named by date, sender and subject, accents and non-Latin letters kept', () => {
      const files = fs.readdirSync(exp).map((n) => n.normalize('NFC'));
      const want = [/^2026-03-0[34] \d{4} Jonas Åberg - RE Draft settlement terms\.eml$/, /^2026-02-1[12] \d{4} João Conceição - Orçamento para a reunião de março\.pdf$/, /^2026-02-1[12] \d{4} 田中 太郎 - 見積書の送付について\.eml$/, /^2026-03-0[23] \d{4} Marta Lindqvist - Re Draft settlement terms attachments$/];
      const miss = want.filter((rx) => !files.some((n) => rx.test(n)));
      return [!miss.length, miss.length ? `no file like ${miss[0]} among: ${files.slice(0, 6).join(' | ')}` : ''];
    });
    await attempt(true, 'export: the PDF holds the header block, the text and the list of attachments', () => {
      const files = fs.readdirSync(exp).map((n) => n.normalize('NFC'));
      const one = pdfTextOf(fs.readFileSync(path.join(exp, files.find((n) => /Jonas Åberg.*\.pdf$/.test(n)))));
      const two = pdfTextOf(fs.readFileSync(path.join(exp, files.find((n) => /田中 太郎.*\.pdf$/.test(n)))));
      const ok = one.includes('RE: Draft settlement terms') && one.includes('Jonas Åberg <jonas.aberg@lindqvist-law.example>') && one.includes('HERON-DELTA') && one.includes('Attachments (2)') && one.includes('Relatório ação.pdf') && /Page 1 of 1/.test(one);
      // A computer may have no font for some script (Japanese, in the made-up messages). That is a limit of the PDF
      // on that computer, noted in the report; it is not a fault of the connector and does not fail the check.
      const plainFont = /No font of this computer/.test(exported); const squares = /could not be drawn in the PDF/.test(exported);
      if (plainFont) info.push('PDF: no font of this computer can be put into a PDF, so exported PDFs use a plain typewriter font and show letters outside Western European as "?". The .eml always holds the message unchanged.');
      else if (squares) info.push('PDF: no font on this computer has the letters of every script in the made-up messages (Japanese among them). In an exported PDF such letters show as a small square, and the export says so. The .eml always holds the message unchanged.');
      return [ok && (plainFont || squares || two.includes('見積書を添付いたします')), ''];
    });
    await attempt(true, 'export: every export leaves a list of its contents in the folder, one row per message', () => { const lists = fs.readdirSync(exp).filter((n) => /^Export list .*\.csv$/.test(n)); const t = lists.length ? fs.readFileSync(path.join(exp, lists[0]), 'utf8') : ''; return [lists.length === 1 && t.split('\r\n').filter(Boolean).length === 8 && t.includes('"Jonas Åberg <jonas.aberg@lindqvist-law.example>"') && t.includes('"put together from the parts Mail keeps apart"'), `${lists.length} list(s), ${t.split('\r\n').filter(Boolean).length} rows`]; });
    await attempt(true, 'export: a whole correspondence as one PDF in date order', async () => {
      const t = await call('mail_export_messages', { ids: [15021, 101, 1204, 102], format: 'pdf', combine_pdf: true, title: 'Lindqvist: settlement', to: 'Documents', new_folder: 'Export B' });
      const dir = path.join(home, 'Documents', 'Export B'); const files = fs.readdirSync(dir).filter((n) => !/^Export list /.test(n)); // (beside the list every export leaves)
      const text = files.length === 1 ? pdfTextOf(fs.readFileSync(path.join(dir, files[0]))) : '';
      const order = ['HERON-ALPHA', 'HERON-BRAVO', 'HERON-CHARLIE', 'HERON-DELTA'].map((k) => text.indexOf(k));
      return [files.join() === 'Lindqvist settlement.pdf' && order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])) && /Message 4 of 4/.test(text) && /Combined PDF/.test(t), `${files.join(', ')}; order ${order.join(' ')}`];
    });
    await attempt(true, 'export: nothing is replaced unless overwrite is set', async () => {
      const without = () => fingerprintTree(exp).filter((l) => !/^Export list /.test(l)).join('\n'); // every export leaves a list of its own
      const before2 = without();
      const t = await call('mail_export_messages', { ids: [101], to: 'Documents', new_folder: 'Export A' });
      return [without() === before2 && /2 files NOT written because a file of that name is already there/.test(t), t.split('\n')[0]];
    });
    await attempt(true, 'export: a message that is not on this Mac is reported, and an incomplete one is marked', async () => { const t = await call('mail_export_messages', { ids: [401, 402], format: 'eml', to: 'Desktop', new_folder: 'Gaps' }); const inside = fs.readdirSync(path.join(home, 'Desktop', 'Gaps')).filter((n) => !/^Export list /.test(n)); return [inside.length === 1 && /1 message NOT exported/.test(t) && /1 message exported INCOMPLETE/.test(t), `${inside.length} file(s)`]; });
    await attempt(true, "export: Mail's folder, the Library, hidden folders and the data folder are refused; so are the top level of Tresorit, a folder of Tresorit that is closed to Mail Files, and the other view of Tresorit", async () => {
      const tries = [made.mailFolder, path.join(made.vdir, 'MailData'), 'Library/Preferences', 'Tresors', 'Tresors/Vault/Closed to Mail Files', 'Tresors/Vault/../../Documents', 'Library/CloudStorage/Tresorit-made-up', '.hidden', s.dataDir, '/etc', '~'];
      const got = []; for (const to of tries) got.push(/^Error: /.test(await call('mail_export_messages', { ids: [101], to })));
      return [got.every(Boolean), got.map((x) => (x ? 'refused' : 'ALLOWED')).join(' ')];
    });
    await attempt(true, 'log: every action is in the access log, with message numbers and subjects and never the text', async () => {
      const log = await call('mail_access_log', { lines: 400 });
      return [/SEARCH/.test(log) && /READ {4} \| #301 Orçamento/.test(log) && /EXPORT {2} \| #101 Draft settlement terms/.test(log) && /SAVE {4} \| #1204/.test(log) && /REFUSED/.test(log) && !/HERON-ALPHA|TUCANO|Atenção à cláusula/.test(log), ''];
    });

    // ---- B2. Drafts and changes, on the made-up store, with a stand-in that only notes what Mail would be asked ----
    const rec = s.mail; const A = made.facts.accounts.A; const Bacc = made.facts.accounts.B;
    const scripts = () => rec.calls.map((c) => c.script).join(',');
    const reset = () => { rec.calls.length = 0; rec.state.failAt = 0; rec.state.running = true; windowAnswer = 'yes'; windowShown.length = 0; };
    await attempt(true, 'Mail: the scripts are the thirty-seven this version should have, none of them holds a request to send, and none types', () => {
      const names = fs.readdirSync(SCRIPT_FOLDER).sort(); const bad = names.filter((n) => /\bsend\b|\bkeystroke\b|\bkey code\b/i.test(fs.readFileSync(path.join(SCRIPT_FOLDER, n), 'utf8')));
      return [names.join() === SCRIPTS_MEANT.map((n) => `${n}.applescript`).sort().join() && !bad.length, bad.length ? `holds "send" or types: ${bad.join(', ')}` : names.join(', ')];
    });
    await attempt(true, 'Mail: every script that touches a message first makes sure it is the message the connector means', () => {
      const need = ['check-message', 'draft-reply', 'fetch-message', 'move', 'set-status']; const bad = [];
      for (const n of fs.readdirSync(SCRIPT_FOLDER)) { const t = fs.readFileSync(path.join(SCRIPT_FOLDER, n), 'utf8'); const takes = /\b(message id|first message|class mssg)\b/.test(t.replace(/^\s*--.*$/gm, '')); const sure = /error "MAILFILES-NOT-SAME"/.test(t) && /my sameMessage\(gotId, gotSubject, gotAge, wantId, wantSubject, secondsAgo\)/.test(t); if (takes !== need.includes(n.replace('.applescript', '')) || (takes && !sure)) bad.push(n); }
      return [!bad.length, bad.join(', ')];
    });
    await attempt(true, 'gate: before the self-check with Mail has passed, drafts and changes are refused and Mail is asked nothing', async () => {
      s.actingOverride = false; reset();
      const r = [await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 'x', body: 'y' }), await call('mail_set_status', { ids: [101], read: true }), await call('mail_move_messages', { ids: [101], archive: true }), await call('mail_delete_messages', { ids: [101] }), await call('mail_create_mailbox', { account: 'Alder Works', name: 'New' })];
      return [r.every((t) => /^Error: .*switched off: the self-check with Mail has not passed/.test(t)) && rec.calls.length === 0, `${r.filter((t) => /switched off/.test(t)).length} of 5 refused, ${rec.calls.length} request(s) to Mail`];
    });
    s.actingOverride = { accounts: [A, Bacc] };
    await attempt(true, 'draft: a new draft is one request to Mail, on the account named, in Tahoma 15, with its recipients and files', async () => {
      reset(); fs.writeFileSync(path.join(home, 'Downloads', 'to attach.pdf'), 'PDF-ATTACH');
      const t = await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: ['Marta Lindqvist <marta@lindqvist-law.example>'], cc: 'jonas.aberg@lindqvist-law.example', subject: 'Orçamento: próxima reunião', body: 'Dear Marta,\n\nPlease see attached.\n', attachments: ['to attach.pdf'] });
      const c = rec.calls[0] || { args: [] };
      return [rec.calls.length === 1 && c.script === 'draft-new' && c.args[0] === A && c.args[2] === 'Orçamento: próxima reunião' && c.args[4] === 'Tahoma' && c.args[5] === '15' && c.args.includes('to:marta@lindqvist-law.example\tMarta Lindqvist') && c.args.includes('cc:jonas.aberg@lindqvist-law.example') && c.args.some((x) => /^file:.*\/Downloads\/to attach\.pdf$/.test(x)) && fs.readFileSync(c.args[3], 'utf8') === 'Dear Marta,\n\nPlease see attached.\n\n' && /left in Drafts\. It has NOT been sent/.test(t) && /Signature: none added/.test(t), t.split('\n')[0]];
    });
    await attempt(true, 'draft: a reply is made by Mail from the original, and carries the original quoted below the text', async () => {
      reset(); const t = await call('mail_create_draft', { kind: 'reply_all', message: 1204, body: 'Thank you, Marta.' });
      const c = rec.calls[0] || { args: [] }; const body = c.args[7] ? fs.readFileSync(c.args[7], 'utf8') : '';
      return [rec.calls.length === 1 && c.script === 'draft-reply' && [c.args[0], c.args[1], c.args[2], c.args[6]].join('|') === `${A}|INBOX|1204|all` && c.args[3] === '<m1204@lindqvist-law.example>' && c.args[4] === 'Re: Draft settlement terms' && Number(c.args[5]) > 0 && body.startsWith('Thank you, Marta.\n\nOn Tuesday, 3 March 2026') && /Marta Lindqvist wrote:\n\n> Revised draft attached\. HERON-CHARLIE\./.test(body) && /NOT been sent/.test(t), body.slice(0, 120)];
    });
    await attempt(true, 'draft: a forward carries the original text and its attachments, byte for byte', async () => {
      reset(); const t = await call('mail_create_draft', { kind: 'forward', message: 15021, to: 'p.raman@harbour-legal.example', body: 'For your file.' });
      const c = rec.calls[0] || { args: [] }; const body = c.args[3] ? fs.readFileSync(c.args[3], 'utf8') : ''; const files = c.args.filter((x) => x.startsWith('file:')).map((x) => x.slice(5));
      const want = F.get(15021).attachments[0];
      return [c.script === 'draft-new' && c.args[2] === 'Fwd: RE: Draft settlement terms' && /^For your file\.\n\nBegin forwarded message:\n\nFrom: Jonas Åberg <jonas\.aberg@lindqvist-law\.example>\nSubject: RE: Draft settlement terms\nDate: /.test(body) && body.includes('HERON-DELTA') && files.length === 1 && sha(fs.readFileSync(files[0])) === want.sha && path.basename(files[0]).normalize('NFC') === 'Relatório ação.pdf' && /from the original/.test(t), `${files.length} file(s); ${t.split('\n')[0]}`];
    });
    await attempt(true, 'draft: a file in a folder of Tresorit that is closed, in the Library or hidden is not attached; a missing recipient or account is refused', async () => {
      reset(); fs.writeFileSync(path.join(home, 'Tresors', 'Vault', 'Closed to Mail Files', 'secret.pdf'), 'x');
      const r = [await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['Tresors/Vault/Closed to Mail Files/secret.pdf'] }), await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['Library/Preferences/x.plist'] }), await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['no such file.pdf'] }), await call('mail_create_draft', { kind: 'new', account: 'Alder Works', subject: 's', body: 'b' }), await call('mail_create_draft', { kind: 'new', to: 'a@b.example', subject: 's', body: 'b' }), await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'not an address', subject: 's', body: 'b' }), await call('mail_create_draft', { kind: 'reply', message: 401, body: 'b' })];
      return [r.every((t) => t.startsWith('Error: ')) && /closed to Mail Files/.test(r[0]) && /NOT ON THIS MAC/.test(r[6]) && rec.calls.length === 0, `${r.filter((t) => t.startsWith('Error: ')).length} of 7 refused, ${rec.calls.length} request(s)`];
    });
    await attempt(true, 'marks: read and flag are one small request per message and change, in order, without a window', async () => {
      reset(); const t = await call('mail_set_status', { ids: [101, 1204], read: true, flagged: false });
      return [rec.calls.map((c) => `${c.script}:${c.args[1]}/${c.args[2]}/${c.args[6]}`).join(' ') === 'set-status:INBOX/101/read set-status:INBOX/101/unflag set-status:INBOX/1204/read set-status:INBOX/1204/unflag' && rec.calls.every((c) => c.args[3] === `<m${c.args[2]}@lindqvist-law.example>` && /Draft settlement terms$/.test(c.args[4]) && Number(c.args[5]) > 0) && windowShown.length === 0 && /^2 messages marked as read and flag cleared/.test(t), t.split('\n')[0]];
    });
    let token = '';
    await attempt(true, 'move: the first call only shows a preview (how many, from where, to where, senders and subjects) and asks Mail nothing', async () => {
      reset(); const t = await call('mail_move_messages', { ids: [101, 1204], archive: true }); token = (/confirm_token "([0-9a-f]+)"/.exec(t) || [])[1] || '';
      return [/^PREVIEW\. Nothing has been moved yet\./.test(t) && /2 messages would be moved\./.test(t) && /From: Alder Works\/INBOX\nTo: {3}Alder Works\/Archive/.test(t) && /#101 .*Marta Lindqvist: Draft settlement terms/.test(t) && Boolean(token) && rec.calls.length === 0 && windowShown.length === 0, t.split('\n').slice(0, 4).join(' / ')];
    });
    await attempt(true, 'move: a "no" in the window on the Mac changes nothing, and is in the log', async () => {
      windowAnswer = 'no'; const t = await call('mail_move_messages', { ids: [101, 1204], archive: true, confirm_token: token }); const log = await call('mail_access_log', { lines: 5 });
      const w = windowShown[0] || { message: '' };
      return [/chose "Do not move" in the window on the Mac\. Nothing was changed/.test(t) && rec.calls.length === 0 && /^Move 2 messages\?\n\nFrom: Alder Works\/INBOX\nTo: {3}Alder Works\/Archive\n\n- 2026-03-02 {2}Marta Lindqvist: Draft settlement terms\n/.test(w.message) && w.keep === 'Do not move' && w.action === 'Move' && /REFUSED +\| mail_move_messages \| The user chose "Do not move" in the window on the Mac\. Nothing was changed\./.test(log), w.message.slice(0, 100)];
    });
    await attempt(true, 'move: a token is good once, and only for the messages and the place it was given for', async () => {
      reset(); const used = await call('mail_move_messages', { ids: [101, 1204], archive: true, confirm_token: token });
      const fresh = (/confirm_token "([0-9a-f]+)"/.exec(await call('mail_move_messages', { ids: [101, 1204], archive: true })) || [])[1];
      const other = await call('mail_move_messages', { ids: [101, 1204, 301], archive: true, confirm_token: fresh }); const elsewhere = await call('mail_move_messages', { ids: [101, 1204], to_mailbox: 'Clients/Açaí Projekt', confirm_token: fresh }); const kind = await call('mail_delete_messages', { ids: [101, 1204], confirm_token: fresh });
      return [[used, other, elsewhere, kind].every((t) => /^Error: This confirmation token/.test(t)) && rec.calls.length === 0 && windowShown.length === 0, `${rec.calls.length} request(s), ${windowShown.length} window(s)`];
    });
    await attempt(true, 'move: after a "yes" in the window, one request per message, each to the mailbox shown', async () => {
      reset(); const tk = (/confirm_token "([0-9a-f]+)"/.exec(await call('mail_move_messages', { ids: [101, 1204], archive: true })) || [])[1];
      const t = await call('mail_move_messages', { ids: [101, 1204], archive: true, confirm_token: tk });
      return [rec.calls.map((c) => `${c.script}:${c.args.slice(0, 3).join('/')}/${c.args.slice(6).join('/')}`).join(' ') === `move:${A}/INBOX/101/${A}/Archive move:${A}/INBOX/1204/${A}/Archive` && rec.calls.every((c) => c.args[3] === `<m${c.args[2]}@lindqvist-law.example>`) && windowShown.length === 1 && /^2 messages moved, approved in the window on the Mac\./.test(t), t.split('\n')[0]];
    });
    await attempt(true, 'delete: it is a move to the Trash mailbox of the account, after the same preview and window; nothing else is ever asked of Mail', async () => {
      reset(); const p = await call('mail_delete_messages', { ids: [201, 301] }); const tk = (/confirm_token "([0-9a-f]+)"/.exec(p) || [])[1];
      const asked = rec.calls.length; const t = await call('mail_delete_messages', { ids: [201, 301], confirm_token: tk }); const w = windowShown[0] || { message: '' };
      return [asked === 0 && /would be moved to the Trash/.test(p) && rec.calls.map((c) => `${c.script}:${c.args.slice(0, 3).join('/')}/${c.args.slice(6).join('/')}`).join(' ') === `move:${Bacc}/INBOX/201/${Bacc}/Deleted Items move:${A}/INBOX/301/${A}/Deleted Messages` && /^Move 2 messages to the Trash\?/.test(w.message) && /Nothing is erased/.test(w.message) && w.keep === 'Keep' && w.action === 'Move to Trash' && /Nothing was erased/.test(t), t.split('\n')[0]];
    });
    await attempt(true, 'delete: a message that is already in the Trash is refused, so that nothing can be erased for good', async () => { reset(); const t = await call('mail_delete_messages', { ids: [601] }); return [/already in the Trash/.test(t) && /never removes anything from the Trash/.test(t) && rec.calls.length === 0, t]; });
    await attempt(true, 'limits: more than 50 messages in one request are refused', async () => { reset(); const ids = made.facts.messages.filter((m) => m.box === 'A/INBOX').slice(0, 51).map((m) => m.id); const r = [await call('mail_set_status', { ids, read: true }), await call('mail_move_messages', { ids, archive: true }), await call('mail_delete_messages', { ids })]; return [r.every((t) => /the most is 50/.test(t)) && rec.calls.length === 0, r[0]]; });
    await attempt(true, 'a failure stops the series at once: what was done stays done, the rest is not attempted, and the reply says so', async () => {
      reset(); rec.state.failAt = 3; const t = await call('mail_set_status', { ids: [101, 102, 301, 302, 303], read: true });
      return [rec.calls.length === 3 && /^2 messages marked as read \(of 5 asked for\)/.test(t) && /STOPPED at #301/.test(t) && /2 further changes not attempted/.test(t) && (t.match(/\(NOT changed\)/g) || []).length === 3, t.split('\n').slice(0, 3).join(' / ')];
    });
    await attempt(true, 'when Mail is not open, drafts and changes are refused and Mail is not started', async () => {
      reset(); rec.state.running = false; const tk = (/confirm_token "([0-9a-f]+)"/.exec(await call('mail_delete_messages', { ids: [302] })) || [])[1];
      const r = [await call('mail_create_draft', { kind: 'reply', message: 101, body: 'x' }), await call('mail_set_status', { ids: [101], flagged: true }), await call('mail_delete_messages', { ids: [302], confirm_token: tk })];
      return [r.every((t) => /^Error: Mail is not open, and this goes through Mail/.test(t)) && rec.calls.length === 0 && windowShown.length === 0, `${rec.calls.length} request(s), ${windowShown.length} window(s)`];
    });
    await attempt(true, 'drafts and changes are offered only for accounts in which Mail was seen to know the messages', async () => { reset(); s.actingOverride = { accounts: [A] }; const t = await call('mail_set_status', { ids: [201], read: true }); const u = await call('mail_set_status', { ids: [702], read: true }); s.actingOverride = { accounts: [A, Bacc] }; return [/not available for the account "Personal"/.test(t) && /switched off in Mail/.test(u) && rec.calls.length === 0, t]; });
    await attempt(true, 'log: drafts, marks, moves, deletes, previews and refusals are all in the access log', async () => { const log = await call('mail_access_log', { lines: 200 }); return [/DRAFT {3} \| Orçamento: próxima reunião \| new draft on Alder Works, to marta@lindqvist-law\.example.*left in Drafts, not sent/.test(log) && /MARK {4} \| #101 Draft settlement terms \| marked as read/.test(log) && /PREVIEW {1} \| move #101 #1204 \| to Alder Works\/Archive/.test(log) && /MOVE {4} \| #1204 Re: Draft settlement terms \| Alder Works\/INBOX -> Alder Works\/Archive; approved in the window on the Mac/.test(log) && /DELETE {2} \| #201 Engagement letter \| Personal\/INBOX -> Personal\/Deleted Items \(the Trash\)/.test(log) && /REFUSED +\| mail_delete_messages \| 1 message is already in the Trash \(#601\)/.test(log) && !/Please see attached|Thank you, Marta/.test(log), '']; });
    await attempt(true, 'the made-up store is exactly as it was: nothing in it was created or changed', () => { const after = fingerprintTree(path.join(sandbox, 'Library')); const diff = after.filter((l) => !before.includes(l)).concat(before.filter((l) => !after.includes(l))); return [!diff.length, diff.slice(0, 3).join(' | ')]; });
    s.close(); s = null;
    await attempt(true, 'an index in an older layout is understood (other column names, dates counted from 2001)', () => {
      const old = makeStore(path.join(sandbox, 'older'), { layout: 'older' });
      const st = new MailStore({ mailFolder: old.mailFolder, accountsFile: old.accountsFile, dataDir: path.join(sandbox, 'older-data'), tag: 'check' });
      try { const r = st.find({ flagged: true }); const u = st.find({ account: 'Alder Works', unread: true }); return [r.rows.length === 1 && r.rows[0].id === 1204 && r.rows[0].received.getUTCFullYear() === 2026 && u.total === 31, `${r.rows.length} flagged, ${u.total} unread`]; } finally { st.dispose(); }
    });
    await attempt(true, 'an index in an unknown layout is refused with the reason, and nothing is read', () => {
      const odd = makeStore(path.join(sandbox, 'unknown'), { layout: 'unknown' });
      const st = new MailStore({ mailFolder: odd.mailFolder, accountsFile: odd.accountsFile, dataDir: path.join(sandbox, 'unknown-data'), tag: 'check' });
      try { st.mailboxes(); return [false, 'it was accepted']; } catch (e) { return [/laid out in a way this version of the connector does not know \(missing: table subjects\)/.test(e.message), e.message]; } finally { st.dispose(); }
    });
  } catch (e) { add(true, 'the made-up store could be built and used', false, e.message); } finally { try { if (s) s.close(); } catch { /* ignore */ } }

  // ---- C. The real store ---------------------------------------------------------------------------------------
  let realOk = false;
  await attempt(true, "Mail's folder can be read (Full Disk Access)", () => { ctx.store.vdir = null; const v = ctx.store.locate(); if (v) info.push(`Mail's store: ${v}`); return [Boolean(v), ctx.store.problem]; });
  if (ctx.store.vdir) {
    await attempt(true, "a private copy of Mail's index can be taken without touching the original", () => { ctx.store.refresh({ force: true }); realOk = true; const size = fs.statSync(path.join(ctx.store.copyDir, 'Envelope Index')).size; info.push(`Mail's index: ${(size / 1e6).toFixed(1)} MB; the copy took ${Date.now() - ctx.store.copiedAt} ms`); return true; });
    if (realOk) {
      await attempt(true, "the layout of Mail's index is the one this version knows", () => { info.push(`Layout of the index: ${ctx.store.layoutSummary()}`); return Boolean(ctx.store.layout); });
      await attempt(true, 'accounts and mailboxes are found', () => {
        const mb = ctx.store.mailboxes(); const on = mb.accounts.filter((a) => !a.off);
        info.push(`Accounts: ${mb.accounts.length} with mail on this Mac, ${on.length} covered${mb.accounts.length - on.length ? `, ${mb.accounts.length - on.length} switched off in Mail` : ''}; ${mb.boxes.length} mailboxes; ${ctx.store.counts().messages.toLocaleString('en-GB')} messages in the index`);
        if (mb.note) info.push(mb.note);
        if (mb.accounts.some((a) => !a.inList && !a.local)) info.push('Some accounts are not in the Mac\'s list of accounts and are shown by their main address.');
        return [mb.accounts.length > 0 && mb.boxes.length > 0, `${mb.accounts.length} accounts, ${mb.boxes.length} mailboxes`];
      });
      await attempt(true, 'recent messages are found on disk where the connector expects them', () => {
        const byId = ctx.store.mailboxes().byId;
        const rows = ctx.store.listing(coveredBoxes(ctx).map((b) => b.id)).slice(0, 300);
        if (!rows.length) return [true, 'no messages in the covered mailboxes'];
        let found = 0; let parsed = 0; let agree = 0; let partial = 0; let rebuilt = 0;
        const sample = ctx.store.byIds(rows.slice(0, 300).map((r) => Number(r.id)));
        for (const m of sample) {
          if (!m.mailbox || !byId.has(m.mailbox.id)) continue;
          const at = ctx.store.fileOf(m); if (!at) continue;
          found++;
          if (found > 60) continue; // files are opened for the first sixty only
          try { const l = ctx.store.load(m); const c = readContent(l.raw); parsed++; if (!m.subject || c.subject.replace(/\s+/g, ' ').trim() === m.subject.replace(/\s+/g, ' ').trim() || c.subject.includes(m.subject.replace(/^((re|fw|fwd)\s*:\s*)+/i, '').trim())) agree++; if (l.partial) { partial++; if (!l.missing.length) rebuilt++; } } catch { /* counted as not parsed */ }
        }
        const opened = Math.min(found, 60);
        info.push(`Of the ${sample.length} most recent messages, ${found} are on this Mac; ${opened} were opened, ${parsed} could be read and ${agree} have the subject the index gives${partial ? `; ${partial} stored in parts, ${rebuilt} of them put together completely` : ''}`);
        return [found > 0 && parsed >= opened * 0.9 && agree >= parsed * 0.9, `${found} of ${sample.length} found, ${parsed} of ${opened} read, ${agree} agree with the index`];
      });
    }
  }


  // ---- D. The Mail application itself (only when asked for, and only questions: nothing is changed) --------------
  let acting = null; let mailPart = false; const mailFrom = results.length;
  let said = null; // what Mail said about which accounts are switched on, where the Mac's own list does not say
  let listedNow = null; // (1.1.0) whether Mail shows the mailboxes of Exchange accounts without the server's identifier
  if (withMail) {
    mailPart = true; const good = []; const notes = [];
    let reachable = false;
    await attempt(true, 'Mail is open, and answers a small question within a few seconds', async () => { const r = await ctx.mail.ready(); reachable = true; info.push(`Mail: open and answering; it knows ${r.accounts} account(s)${r.background === null ? '; it does not say how much background work it has under way (Mail on this version of macOS does not answer that question)' : r.background ? `; ${r.background} background task(s) under way at the moment` : ''}`); return true; });
    if (reachable && realOk) {
      await attempt(true, 'Mail and the connector agree on which accounts are switched on', async () => {
        const lines = await ctx.mail.request('accounts', [], { seconds: 15 });
        const theirs = new Map(lines.filter(Boolean).map((l) => { const [id, name, enabled, addrs, type, given, ...full] = l.split('\t'); return [String(id).toUpperCase(), { name, enabled: enabled === 'true', type: String(type || '').trim(), fullName: full.join(' ').trim(), nameGiven: given === 'given', addrs: String(addrs || '').split(',').map((x) => fold(x).trim()).filter(Boolean) }]; }));
        // Mail's answer is kept with the mark in every case: which accounts are switched on (used only where the
        // Mac's list does not say), Mail's own account type of each, from which the connector tells the kind of each
        // account (rc.11), and (1.1.2) the addresses of each, by which an account removed from Mail is told from one
        // that Mail keeps under another identifier; (1.4.0) and the full name set in Mail for each, the sender's name on a draft,
        // (1.5.0) with the accounts for which Mail did not give it.
        said = { when: new Date().toISOString(), accounts: Object.fromEntries([...theirs].map(([id, t]) => [id, t.enabled])), types: Object.fromEntries([...theirs].map(([id, t]) => [id, t.type])), names: Object.fromEntries([...theirs].map(([id, t]) => [id, String(t.name || '')])), addresses: Object.fromEntries([...theirs].map(([id, t]) => [id, t.addrs])), fullNames: Object.fromEntries([...theirs].filter(([, t]) => t.nameGiven).map(([id, t]) => [id, t.fullName])), namesNotGiven: [...theirs].filter(([, t]) => !t.nameGiven).map(([id]) => id) };
        const wrong = []; const taken = [];
        const inStore = new Set(ctx.store.mailboxes().accounts.map((x) => String(x.id).toUpperCase()));
        for (const a of ctx.store.mailboxes().accounts.filter((x) => !x.local)) {
          const t = theirs.get(a.id.toUpperCase());
          if (!t) {
            if (a.off) continue;
            // (1.1.2) Not listed by Mail and not in the Mac's list of accounts either: removed from Mail, its mail left
            // on disk. That does not count against the check, unless Mail lists an account of the same name or
            // address under another identifier: then the two are named.
            const twin = twinOf(a, said, inStore);
            if (twin) wrong.push(`${a.name} (${a.id}): Mail has no account under this identifier, but it lists the account "${twin.name}" (${twin.id}) with the same ${twin.by}`);
            else if (a.inList) wrong.push(`${a.name}: Mail has no account under its identifier`);
            continue;
          }
          // Where the Mac's list of accounts does not say (macOS 27), there is nothing to disagree about: Mail's own
          // answer is taken, and kept with the mark of this self-check.
          if (a.enabled === null || a.fromMail) { taken.push({ name: a.name, enabled: t.enabled }); continue; }
          if (!a.off && !t.enabled && !ctx.store.includeOff) wrong.push(`${a.name}: Mail says it is switched off, the connector covers it`);
          if (a.off && t.enabled) wrong.push(`${a.name}: Mail says it is switched on, the connector leaves it out`);
        }
        ctx.store.saidNow = said; ctx.store.forget();
        for (const a of ctx.store.mailboxes().accounts.filter((x) => x.removed)) info.push(removedWords(a));
        const kinds = ctx.store.mailboxes().accounts.filter((x) => !x.local && !x.off && !x.removed).map((x) => `${x.name}: ${x.kindLabel}${x.mailType ? ` (Mail's type "${x.mailType}"${x.kind === 'google' ? ', with the [Gmail] mailboxes' : ''})` : ''}`).sort((x, y) => x.localeCompare(y));
        if (kinds.length) info.push(`Kinds of account, from Mail's own account types and Mail's index: ${kinds.join('; ')}`);
        if (taken.length) {
          const off = taken.filter((x) => !x.enabled).map((x) => x.name);
          info.push(`Which accounts are switched on was taken from Mail itself, because the Mac's list of accounts does not say: switched on: ${taken.filter((x) => x.enabled).map((x) => x.name).join(', ') || 'none'}; switched off in Mail and not covered: ${off.join(', ') || 'none'}${off.length && ctx.store.includeOff ? ' (covered all the same: set in the settings)' : ''}`);
        }
        return [!wrong.length, wrong.join('; ')];
      });
      const covered = ctx.store.mailboxes().accounts.filter((a) => !a.off && !a.local && !a.removed);
      // The candidates for the samples of each account: the newest message of the inbox, of sent mail, of the archive
      // and of a mailbox of the user's own, up to three mailboxes of each kind with a message in them.
      const candidates = new Map();
      for (const acc of covered) {
        const c = {};
        for (const kind of ['inbox', 'sent', 'archive', 'other']) {
          c[kind] = [];
          for (const box of acc.mailboxes.filter((b) => b.kind === kind)) {
            const m = ctx.store.find({ account: acc.name, mailbox: box.label, limit: 1 }).rows[0];
            if (m) c[kind].push({ box, m });
            if (c[kind].length >= 3) break;
          }
        }
        candidates.set(acc.id, c);
      }
      // Which of them Mail shows: one question that only reads, by name, for each account (1.1.2, the note of
      // 7 December 2026: a mailbox left in Mail's index that Mail no longer shows is not a place to take a sample
      // from). With it, as in 1.1.0 (finding 23), for each mailbox of an Exchange account for which Mail's index holds
      // no identifier of the server: a mailbox made on this Mac only is shown; an entry left in Mail's index after
      // the folder was deleted on the server is not. At most 20 of those for one account; an answer only informs.
      // (1.1.2, finding 23 for iCloud, Google and other IMAP accounts) There, the mailboxes of the samples and then the
      // others in the order of their names, at most 20 for one account: one that Mail does not show is an entry left
      // in Mail's index, and nothing is moved into it.
      // (1.1.2-rc.2, point 3 of the check) After the mailboxes of the samples, the shorter paths first, so that the 20 reach
      // the top of a tree left in Mail's index; what lies under a mailbox Mail does not show counts as left too.
      const shows = new Map(); const askFailed = new Map(); const imapAsked = new Map();
      for (const acc of covered) {
        const f23 = acc.scheme === 'ews' ? acc.mailboxes.filter((b) => b.onServer === false).slice(0, 20) : [];
        const forSamples = Object.values(candidates.get(acc.id)).flat().map((x) => x.box);
        const ask = acc.scheme === 'ews' ? [...new Set([...f23, ...forSamples])] : [...new Set([...forSamples, ...acc.mailboxes.slice().sort((x, y) => x.segments.length - y.segments.length)])].slice(0, 20);
        if (acc.scheme !== 'ews') imapAsked.set(acc.id, ask);
        if (!ask.length) continue;
        try {
          const lines = await ctx.mail.request('mailbox-listed', [acc.id, ...ask.map((b) => b.path)], { seconds: 20 });
          for (const l of lines.filter(Boolean)) { const [n, v] = l.split('\t'); const b = ask.find((x) => x.path === n); if (b && !shows.has(b.url)) shows.set(b.url, /^true$/i.test(String(v || '').trim())); }
        } catch (e) { if (e instanceof MailBusy) throw e; askFailed.set(acc.id, e.message); }
      }
      {
        const boxes = {}; let shown = 0; let notShown = 0; const failedAsk = [];
        for (const acc of covered.filter((x) => x.scheme === 'ews')) {
          const none = acc.mailboxes.filter((b) => b.onServer === false).slice(0, 20);
          if (none.length && askFailed.has(acc.id)) failedAsk.push(askFailed.get(acc.id));
          for (const b of none) if (shows.has(b.url)) { boxes[b.url] = shows.get(b.url); if (shows.get(b.url)) shown++; else notShown++; }
        }
        if (shown + notShown) info.push(`Mailboxes of Exchange accounts for which Mail's index holds no identifier of the server: ${shown} shown by Mail (made on this Mac only), ${notShown} not shown by Mail (left in its index after the folder was deleted on the server)`);
        if (failedAsk.length) info.push(`Whether Mail shows the mailboxes of Exchange accounts without the server's identifier could not be asked: ${failedAsk[0]}`);
        let asked = 0; let left = 0; let under = 0;
        for (const list of imapAsked.values()) for (const b of list) if (shows.has(b.url)) { boxes[b.url] = shows.get(b.url); asked++; if (!shows.get(b.url)) left++; }
        for (const acc of covered.filter((x) => x.scheme !== 'ews')) for (const [, t] of leftTree(acc.mailboxes, (b) => shows.get(b.url))) if (!t.asked) under++;
        if (asked) info.push(`Mailboxes of iCloud, Google and other IMAP accounts: ${asked} asked, ${left} not shown by Mail (left in its index: nothing to do)${under ? `; ${under} more under ${left === 1 ? 'it' : 'them'}, not asked, ${under === 1 ? 'counts' : 'count'} as left too` : ''}`);
        if (Object.keys(boxes).length) listedNow = { when: new Date().toISOString(), boxes };
      }
      await attempt(true, 'Mail knows recent messages under the numbers and mailbox names the connector has for them', async () => {
        let tried = 0; const hidden = [];
        for (const acc of covered) {
          // Mail is asked for each sample by its number and mailbox name, and the script itself compares Mail's
          // identifier of the message with the one the connector has. Every one of them must be the same message: one
          // that is not keeps drafts and changes off for the whole account. Samples come only from mailboxes that
          // Mail said it shows (1.1.2); a mailbox it does not show is reported, and the next one of that kind taken.
          if (askFailed.has(acc.id)) { notes.push(`${acc.name}: Mail could not be asked which of its mailboxes it shows (${askFailed.get(acc.id)})`); continue; }
          const c = candidates.get(acc.id); const samples = [];
          for (const kind of ['inbox', 'sent', 'archive', 'other']) {
            for (const { box, m } of c[kind]) {
              if (shows.get(box.url) === true) { samples.push(m); break; }
              hidden.push(box.label);
            }
          }
          if (!samples.length) { notes.push(`${acc.name}: ${Object.values(c).flat().length ? 'no message in a mailbox that Mail shows to try with' : 'no message to try with'}`); continue; }
          const wrong = [];
          for (const m of samples) {
            tried++;
            try { await ctx.mail.request('check-message', messageTarget(m), { seconds: 20 }); } catch (e) {
              if (e instanceof MailBusy) throw e;
              wrong.push(e instanceof NotSame ? `in ${m.mailbox.path}, Mail keeps another message under the number the connector has` : `in ${m.mailbox.path}: ${e.message}`);
            }
          }
          if (!wrong.length) good.push(acc); else notes.push(`${acc.name}: ${wrong.join('; ')}`);
        }
        if (hidden.length) info.push(`Mailboxes that Mail does not show, so no sample was taken from them (this is not a failure): ${hidden.join('; ')}`);
        info.push(`Mail was asked about ${tried} message(s) in ${covered.length} account(s); each had to be the very message the connector means`);
        info.push(`Drafts and changes: available for ${good.length ? good.map((a) => a.name).join(', ') : 'no account'}${notes.length ? `. NOT available for ${notes.join('; ')}` : ''}`);
        return [good.length > 0, notes.join('; ')];
      });
      if (good.length) acting = { when: new Date().toISOString(), accounts: good.map((a) => a.id) };
    }
  }

  const mailTo = results.length; // (the checks from here on ask no question of Mail and decide nothing about it)

  // ---- E. The servers (1.4.0): for each iCloud, Google or Exchange account with its credential, one sign-in and the
  // name of its Drafts folder, reading only. Nothing is written there. An account without a credential is not contacted.
  // These checks decide nothing: a failure is named, and drafts of that account go on by Mail's scripting until it is put right.
  // (1.5.0, point 1 of the list) After Mail has been asked, since it is Mail that tells which account is iCloud and which is
  // Google. Right after an install or an update of macOS those two were passed over without a word; now every account
  // that is left out has its line, with the reason.
  {
    let accs = []; // (no store that can be read: nothing to sign in for; the checks above say why)
    try { accs = ctx.store.mailboxes().accounts.filter((a) => !a.local && !a.removed && !a.off); } catch { accs = []; }
    for (const acc of accs) {
      if (!['icloud', 'google', 'exchange'].includes(acc.kind)) {
        info.push(`${acc.name}: no sign-in tried, because ${acc.kind === 'unknown' ? `its kind is not known yet${withMail ? ': Mail did not tell it' : '. The self-check with Mail (with_mail set to true, while Mail is open) asks Mail for it and then signs in'}` : `Mail Files signs in to iCloud, Google and Exchange accounts only; this one is ${acc.kindLabel}`}`);
        continue;
      }
      let route; try { route = await draftRoute(ctx, acc); } catch { route = { way: 'mail', why: 'the Keychain could not be read' }; }
      const deadline = Date.now() + 20_000;
      if (route.way === 'imap') {
        await attempt(false, `${acc.name}: the app password kept for it signs in at ${route.host}, and its Drafts folder is found`, async () => {
          const ofTrash = acc.mailboxes.filter((b) => b.kind === 'trash' && b.listed !== false).map((b) => b.path);
          // (1.5.0) And what changing a draft needs: the Trash folder, and whether the server moves a message in one step.
          const [name, said, trash, moves] = await imapSession(route.host, { user: route.login, pass: route.pass, deadline, what: 'self-check' }, async (s) => [await s.drafts(route.ofMail), s.draftsSaid, await s.trash(ofTrash).then((t) => t.said || `"${t.name}"`, () => ''), await s.offers('MOVE')]);
          info.push(`${acc.name}: signed in at ${route.host} by IMAP as ${route.login}; its Drafts folder is ${said || `"${name}"`} (nothing written)`);
          info.push(`${acc.name}: for changing a draft: ${trash ? `its Trash is ${trash}` : 'NO Trash folder could be told, so drafts of this account cannot be changed'}; the server ${moves ? 'moves the old version there in one step' : 'does not offer to move a message in one step, so the old version goes there through Mail, which has to be open'}`);
          return true;
        });
      } else if (route.way === 'graph') {
        await attempt(false, `${acc.name}: the Microsoft sign-in kept for it works, and Graph finds its Drafts folder`, async () => {
          const who = await graph.me(route.user, { deadline });
          const same = [who.mail, who.upn].map((x) => x.toLowerCase()).includes(route.user);
          const d = await graph.folder(route.user, 'drafts', { deadline });
          info.push(`${acc.name}: signed in to Microsoft as ${who.mail || who.upn}; Graph finds its Drafts folder "${d && d.displayName}" (nothing written)`);
          return [same, same ? '' : `the sign-in is for ${who.mail || who.upn}, not ${route.user}`];
        });
      } else info.push(`${acc.name}: no sign-in tried, because ${route.why}; its drafts go by Mail's scripting`);
    }
  }

  info.push(showInUse(ctx));

  // ---- The verdict -----------------------------------------------------------------------------------------------
  try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch { /* left for the next start */ }
  const failed = results.filter((r) => !r.pass);
  const mailFailed = results.slice(mailFrom, mailTo).filter((r) => !r.pass);
  const critical = results.slice(0, mailFrom).filter((r) => !r.pass && r.critical);
  const passed = !critical.length; // the reading half; the part that asks Mail decides only on drafts and changes
  if (mailFailed.length) acting = null;
  // A check without the Mail part keeps what an earlier check with Mail established, as long as that one still counts.
  const earlier = preflightMark(ctx.dataDir, ctx.version, ctx.store.mailFolder);
  const kept = passed && !mailPart && earlier && earlier.acting ? earlier.acting : null;
  if (!passed) acting = null;
  const lines = [
    ...settingsBack(ctx), // (1.5.3, point 5) said first: settings that came back empty
    `Mail Files connector ${ctx.version}: check on this computer (${os.hostname()}, ${process.platform} ${process.arch}, system ${os.release()}, Node ${process.versions.node})`,
    `RESULT: ${!passed ? 'NOT PASSED' : mailPart && !acting ? 'PASSED FOR READING, NOT PASSED FOR MAIL' : 'PASSED'}. ${results.length - failed.length} of ${results.length} checks passed${failed.length ? `, ${failed.length} failed` : ''}. Took ${Math.round((Date.now() - started) / 1000)} s.`,
    passed && ctx.bg.blocked ? `NOTHING NEW IS READ INTO THE SEARCH INDEX: ${ctx.bg.blocked}.` : passed ? 'The search index is built in the background from now on.' : 'Until every check passes, the search index is not built and drafts and changes stay off. Reading and searching by sender, subject and date go on as far as the store can be read.',
    !passed ? '' : acting ? `Drafts and changes are now switched ON for: ${ctx.store.mailboxes().accounts.filter((a) => acting.accounts.includes(a.id)).map((a) => a.name).join(', ')}.` : mailPart ? 'Drafts and changes stay switched OFF: the part of the check that asks Mail did not pass (see below).' : kept ? 'Drafts and changes stay switched on, as the earlier self-check with Mail left them.' : 'Drafts and changes are still switched OFF. To switch them on, run this self-check again with with_mail set to true while Mail is open: it then also asks Mail a few questions (and changes nothing).',
    '', ...results.map((r) => `${r.pass ? 'ok  ' : 'FAIL'}  ${r.label}${r.detail && !r.pass ? `\n        ${r.detail}` : ''}`),
    '', 'What was found on this Mac:', ...(info.length ? info.map((i) => `  ${i}`) : ['  (nothing could be read)']),
    '', `Nothing in Mail was changed${mailPart ? ' (Mail was only asked questions)' : ' and the Mail application was not contacted'}. The made-up messages used for the check have been removed again.`,
  ].filter((l, i, all) => !(l === '' && all[i - 1] === ''));
  const report = lines.join('\n');
  try { fs.mkdirSync(path.join(ctx.dataDir, 'preflight'), { recursive: true }); fs.writeFileSync(path.join(ctx.dataDir, 'preflight', `report-${stampNow()}.txt`), `${report}\n`); } catch { /* the report is still returned */ }
  try {
    if (passed) writeMark(ctx.dataDir, { version: ctx.version, mailFolder: ctx.store.mailFolder, when: new Date().toISOString(), checks: results.length, passed: results.length - failed.length, critical_failed: 0, layout: ctx.store.layoutSummary(), acting: acting || kept || null, mailAccounts: said || (earlier && earlier.mailAccounts) || null, mailboxesListed: listedNow || (earlier && earlier.mailboxesListed) || null });
    else clearMark(ctx.dataDir);
  } catch { /* ignore */ }
  ctx.store.saidNow = null; ctx.store.forget(); // from here on the store reads what was kept with the mark
  return { passed, report, checks: results.length, failed: failed.length, acting: Boolean(acting || kept), mailFailed: passed && mailPart && !acting };
}
