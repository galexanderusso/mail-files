// Suite 3: safety. Mail's store is never created in, written to or locked; the connector works while "Mail" is
// writing; the settings that keep things out are respected; a store that cannot be read or is laid out in an
// unknown way is refused with the reason; several copies of the connector get along.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freshStore, start, judge, numbers, fingerprintTree, sleep, IS_MAC } from './lib/env.mjs';

const { ok, done } = judge('test3');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const diff = (a, b) => b.filter((l) => !a.includes(l)).concat(a.filter((l) => !b.includes(l)));
const total = async (s, args = {}) => Number((/^(\d[\d,]*) messages? found/.exec(await s.call('mail_search', { limit: 1, ...args })) || [0, '0'])[1].replace(/,/g, ''));
async function untilIndexed(s) { let st = ''; for (let i = 0; i < 150; i++) { st = await s.call('mail_connector_status'); if (/\(complete\)/.test(st)) return st; await sleep(100); } return st; }

console.log('A. A whole session leaves the store exactly as it was');
for (const wal of [true, false]) {
  const made = freshStore(`t3a-${wal ? 'wal' : 'plain'}`, { wal });
  const before = fingerprintTree(path.join(made.base, 'Library'));
  const s = await start(made, { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  await untilIndexed(s);
  await s.call('mail_list_accounts'); await s.call('mail_search', { text: 'heron*', from: 'marta' }); await s.call('mail_recent', { days: 4000 });
  await s.call('mail_read_thread', { id: 101 }); await s.call('mail_correspondence', { with: 'lindqvist-law.example' }); await s.call('mail_list_attachments', { with: 'elsewhere.example' });
  await s.call('mail_save_attachments', { ids: [1204, 15021, 203, 501, 402], include_inline: true }); await s.call('mail_export_messages', { ids: [101, 15021, 203, 402, 401], attachments: true, new_folder: 'x' });
  await s.call('mail_export_messages', { ids: [101, 102], format: 'pdf', combine_pdf: true, new_folder: 'y' });
  const check = await s.call('mail_preflight');
  for (const to of [made.mailFolder, path.join(made.vdir, 'MailData'), path.join(made.base, 'Library', 'Accounts')]) { await s.call('mail_save_attachments', { ids: [1204], to }); await s.call('mail_export_messages', { ids: [101], to, overwrite: true }); }
  // Drafts and changes are off here (no self-check with Mail): asked for all the same, they must leave everything as it is.
  for (const [n, a] of [['mail_create_draft', { kind: 'reply', message: 101, body: 'x' }], ['mail_set_status', { ids: [101, 1204], read: true, flagged: true }], ['mail_move_messages', { ids: [101], archive: true }], ['mail_delete_messages', { ids: [101, 301] }], ['mail_create_mailbox', { account: 'Alder Works', name: 'New' }]]) await s.call(n, a);
  const askedOfMail = made.standIns.calls().length;
  await s.call('mail_connector_status'); await s.call('mail_access_log');
  const during = fingerprintTree(path.join(made.base, 'Library')); // while the connector is still running and holds its copy open
  await s.stop();
  const after = fingerprintTree(path.join(made.base, 'Library'));
  const kind = wal ? 'index with a journal of changes' : 'index without a journal';
  ok(/^RESULT: PASSED/m.test(check), `${kind}: the session ran and the self-check passed`, check.split('\n')[1]);
  ok(askedOfMail === 0, `${kind}: the whole session, self-check included, asked nothing of the Mail application`, String(askedOfMail));
  ok(!diff(before, during).length, `${kind}: while the connector is running, too, nothing has appeared beside Mail's index and nothing has changed (no lock file, no helper file)`, diff(before, during).slice(0, 4).join(' | '));
  ok(!diff(before, after).length, `${kind}: no file under Library was created, changed, renamed or removed (${before.length} entries compared by size, time and content)`, diff(before, after).slice(0, 4).join(' | '));
  ok(fs.readdirSync(made.base).filter((n) => !/^(mail-state\.json(\.ui)?|mail-calls\.jsonl(\.switch)?|window-answer\.txt|window-shown\.jsonl|mark-answer\.txt|mark-calls\.jsonl|keychain(-calls\.jsonl|\.json)|browser-(answer\.txt|shown\.jsonl))$/.test(n)).sort().join() === 'Library,data,home', `${kind}: the connector wrote only into its data folder and the folders it was asked to save in`, fs.readdirSync(made.base).join());
  ok(!fs.existsSync(`${made.indexFile}-shm`) && !fs.existsSync(`${made.indexFile}-wal`) && fs.readdirSync(path.join(made.vdir, 'MailData')).join() === 'Envelope Index', `${kind}: no helper file appeared beside Mail's index`);
}

console.log('B. While "Mail" is open and writing');
{
  const made = freshStore('t3b');
  const s = await start(made);
  const n0 = await total(s);
  const w = spawn(process.execPath, [path.join(HERE, 'lib', 'writer.mjs'), made.indexFile, '150', '10', 'stay'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = ''; w.stdout.on('data', (c) => { out += c; });
  while (!out.includes('ready')) await sleep(20);
  const seen = []; const problems = []; let reads = 0;
  while (!out.includes('done')) {
    const t = await s.call('mail_search', { limit: 3 }); const m = /^(\d+) messages found/.exec(t);
    if (!m) problems.push(String(t).slice(0, 160)); else seen.push(Number(m[1]));
    const r = await s.call('mail_read_message', { id: 101 }); if (!/HERON-ALPHA/.test(r)) problems.push(String(r).slice(0, 160));
    reads++; await sleep(15);
  }
  ok(!problems.length && reads > 20, `${reads} searches and reads while the index was being written to: every one answered`, problems.slice(0, 2).join(' | '));
  ok(seen.every((x, i) => i === 0 || x >= seen[i - 1]) && seen[seen.length - 1] > n0, `the count only ever grew (${n0} before, ${seen[seen.length - 1]} at the last look): no half-written state was seen`, seen.join(' '));
  await sleep(1700);
  ok(await total(s) === n0 + 150, 'once the writer rests, all 150 new messages are there, although they are still only in the journal beside the index', `${await total(s)} against ${n0 + 150}`);
  ok(fs.existsSync(`${made.indexFile}-wal`) && fs.statSync(`${made.indexFile}-wal`).size > 0, '(the journal file really is in use at this moment)');
  const quiet = fingerprintTree(path.join(made.vdir, 'MailData'));
  for (let i = 0; i < 10; i++) { await s.call('mail_search', { subject: 'arrived' }); await s.call('mail_connector_status'); await sleep(160); }
  await s.call('mail_preflight');
  ok(!diff(quiet, fingerprintTree(path.join(made.vdir, 'MailData'))).length, "with the writer at rest but the index still open, reading leaves the index and its two helper files untouched, to the byte and to the time stamp");
  const st = await s.call('mail_connector_status'); const copies = Number((/taken (\d+) time/.exec(st) || [0, 0])[1]);
  ok(copies >= 3 && copies < reads + 30, `the private copy was taken again only when the index had changed (${copies} times)`);
  const gone = await s.call('mail_read_message', { id: 900003 });
  ok(/NOT ON THIS MAC/.test(gone) && /Arrived while the connector was reading/.test(gone), 'a message that is in the index before its file has arrived is shown as "not on this Mac"');
  w.stdin.end(); await new Promise((r) => w.on('exit', r));
  await sleep(1700);
  ok(await total(s) === n0 + 150 && /HERON-ALPHA/.test(await s.call('mail_read_message', { id: 101 })), 'after "Mail" has closed (its journal folded back into the index) the connector reads on without a break');
  await s.stop();
}

console.log('C. Settings that keep things out');
{
  const made = freshStore('t3c');
  const s = await start(made, { MAILFILES_NO_INDEX: 'Personal; Alder Works/Clients; alder works/ARCHIVE', MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  const st = await untilIndexed(s);
  const acc = await s.call('mail_list_accounts');
  ok(/^Personal .*on the "do not index" list\)$/m.test(acc) && /Archive .*\[do not index\]/.test(acc) && /Clients\/Açaí Projekt .*\[do not index\]/.test(acc), 'the accounts list marks the account and the mailboxes that are on the "do not index" list (also the mailbox inside a listed one, whatever the capitals)', acc);
  ok(await total(s) === 91 && numbers(await s.call('mail_search', { from: 'harbour-legal.example' })).length === 0 && numbers(await s.call('mail_search', { from: 'marta', limit: 50 })).join() === '1204,101', 'nothing on the list is found by a search', String(await total(s)));
  ok(/left out/.test(await s.call('mail_search', { from: 'harbour-legal.example' })) && /"do not index" list were left out/.test(await s.call('mail_correspondence', { with: 'lindqvist-law.example' })), 'the reply says that mailboxes on the list were left out');
  ok(/94 of 94 messages read/.test(st) && numbers(await s.call('mail_search', { text: 'osprey*', include_trash_junk: true })).length === 0 && numbers(await s.call('mail_search', { text: 'STORCH' })).length === 0, 'their text is not in the search index', st.split('\n').find((l) => /messages read/.test(l)));
  ok(numbers(await s.call('mail_search', { mailbox: 'Alder Works/Archive' })).join() === '159566' && /HERON-ECHO/.test(await s.call('mail_read_message', { id: 159566 })), 'a listed mailbox can still be looked into when it is named, and a message read by its number');
  ok(/"do not index" list: Personal; Alder Works\/Clients; alder works\/ARCHIVE/.test(st), 'the status shows the list');
  await s.stop();
  const t = await start(made, { MAILFILES_NO_INDEX: 'none', MAILFILES_INCLUDE_OFF: 'true', MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  await untilIndexed(t);
  ok(await total(t) === 140 && numbers(await t.call('mail_search', { text: 'ERPWORD' })).join() === '701' && /Nightly report/.test(await t.call('mail_read_message', { id: 701 })), 'with "also cover accounts that are switched off" the old account is covered');
  ok(/Old ERP .*switched off in Mail, covered because the settings say so/.test(await t.call('mail_list_accounts')), '... and the list says why');
  ok(numbers(await t.call('mail_search', { text: 'osprey*' })).length === 3, 'the index catches up when the list gets shorter');
  await t.stop();
  const u = await start(made, { MAILFILES_NO_INDEX: 'Old ERP; Alder Works', MAILFILES_INCLUDE_OFF: 'true', MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  const st3 = await untilIndexed(u);
  ok(/45 of 45 messages read/.test(st3) && numbers(await u.call('mail_search', { text: 'heron*', include_trash_junk: true })).length === 0 && numbers(await u.call('mail_search', { text: 'ERPWORD' })).length === 0, 'and drops what the list now covers', st3.split('\n').find((l) => /messages read/.test(l)));
  await u.stop();
  const v = await start(made, { MAILFILES_BACKGROUND_INDEX: 'false', MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50', MAILFILES_DATA_DIR: path.join(made.base, 'data2') });
  await sleep(600);
  ok(/0 of 141 messages read/.test(await v.call('mail_connector_status')) && /switched off in the settings/.test(await v.call('mail_connector_status')), 'with background reading switched off nothing is read into the index');
  await v.stop();
}

console.log('D. A store that cannot be read, or is not what the connector knows');
{
  const made = freshStore('t3d');
  let s = await start(made, { MAILFILES_MAIL_ROOT: path.join(made.base, 'nowhere') });
  let t = await s.call('mail_search', {}); let st = await s.call('mail_connector_status');
  ok(t.isError && /Mail's folder was not found at .*nowhere\. Has Mail been set up on this Mac\?/.test(t) && /readable: NO/.test(st), 'no Mail folder: every tool says so in plain words, and the status too', t);
  const check = await s.call('mail_preflight');
  ok(/^RESULT: NOT PASSED/m.test(check) && /FAIL {2}Mail's folder can be read \(Full Disk Access\)/.test(check) && !fs.existsSync(path.join(made.data, 'preflight-passed.json')) && /ok {4}tools: the list/.test(check), 'the self-check then does not pass, names the reason, and still tries the tools on made-up messages', check.split('\n')[1]);
  await s.stop();
  if (process.getuid && process.getuid() !== 0) {
    const locked = path.join(made.base, 'locked'); fs.mkdirSync(locked); fs.chmodSync(locked, 0o000);
    s = await start(made, { MAILFILES_MAIL_ROOT: locked });
    t = await s.call('mail_list_accounts');
    ok(t.isError && /macOS refuses/.test(t) && /Full Disk Access/.test(t) && /quit and reopen Claude/.test(t), 'a folder the system will not let it read: says that Claude needs Full Disk Access, and how to give it', t);
    await s.stop(); fs.chmodSync(locked, 0o755);
  } else ok(true, '(run as the system administrator: the "access refused" case cannot be made here)');
  const empty = path.join(made.base, 'empty-mail'); fs.mkdirSync(path.join(empty, 'V10', 'MailData'), { recursive: true });
  s = await start(made, { MAILFILES_MAIL_ROOT: empty });
  t = await s.call('mail_recent', {}); ok(t.isError && /has no message index \(looked in V10\)/.test(t), 'a Mail folder without an index', t); await s.stop();
  const odd = freshStore('t3d-unknown', { layout: 'unknown' });
  s = await start(odd);
  t = await s.call('mail_search', {});
  ok(t.isError && /laid out in a way this version of the connector does not know \(missing: table subjects\)\. Nothing was read\./.test(t) && /macOS update/.test(t), 'an index laid out in an unknown way: refused, naming what is missing', t);
  ok(/^RESULT: NOT PASSED/m.test(await s.call('mail_preflight')), '... and the self-check does not pass, so nothing later builds on it');
  await s.stop();
  const old = freshStore('t3d-older', { layout: 'older' });
  s = await start(old, { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  await untilIndexed(s);
  ok(await total(s) === 138 && numbers(await s.call('mail_search', { flagged: true })).join() === '1204' && /Tuesday, 3 March 2026, 08:05 UTC/.test(await s.call('mail_read_message', { id: 1204 })) && (await s.call('mail_search', { unread: true, account: 'Alder Works', limit: 1 })).startsWith('31 messages') && numbers(await s.call('mail_search', { to: 'jonas' })).join() === '1204,102' && numbers(await s.call('mail_search', { text: 'heron*', has_attachment: true })).join() === '15021,1204', 'an index in an older layout (flags as bits, dates counted from 2001, other column names) gives the same answers');
  ok(/dates counted from 2001; read and flagged as bits of "flags"/.test(await s.call('mail_connector_status')), 'the status shows which layout was found');
  await s.stop();
  const bare = freshStore('t3d-noacc', { accounts: false });
  s = await start(bare);
  const acc = await s.call('mail_list_accounts');
  ok(/^g\.tester@alderworks\.example$/m.test(acc) && /^g\.tester@personal\.example$/m.test(acc) && /list of accounts was not found, so accounts are shown by their main address/.test(acc) && await total(s) === 140, "without the Mac's list of accounts: accounts are shown by the address they send from, and everything on disk is covered", acc);
  ok(numbers(await s.call('mail_search', { account: 'g.tester@personal.example', from: 'priya' })).join() === '201', 'an account can then be named by that address');
  await s.stop();
  fs.writeFileSync(path.join(made.vdir, 'MailData', 'Envelope Index'), 'not a database at all, forty bytes long..');
  s = await start(made); t = await s.call('mail_search', {});
  ok(t.isError && /could not be opened|not a database/.test(t), 'an index that is damaged: an explanation, not a crash', t);
  ok(/^Mail Files connector/.test(await s.call('mail_connector_status')), '... and the connector goes on answering'); await s.stop();
}

console.log('E. Several copies at once (several Claude windows)');
{
  const made = freshStore('t3e');
  const env = { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '100', MAILFILES_INDEX_INTERVAL_MS: '400' };
  const [a, b, c] = await Promise.all([start(made, env), start(made, env), start(made, env)]);
  const sts = await Promise.all([untilIndexed(a), untilIndexed(b), untilIndexed(c)]);
  ok(sts.every((x) => /141 of 141 messages read \(complete\)/.test(x)), 'three copies on one data folder: all three see the finished search index');
  const log = String(await a.call('mail_access_log', { lines: 500 }));
  const passes = log.split('\n').filter((l) => /\| INDEX .*message\(s\) read into/.test(l)); const docs = log.split('\n').filter((l) => /\| INDEX +\| attachments \| /.test(l));
  ok(passes.length === 1 && /140 message\(s\) read/.test(passes[0]) && docs.length === 1 && /5 read for their words/.test(docs[0]), 'the messages, and the attachments for their words, were read into it once, by one copy', [...passes, ...docs].join(' || '));
  const answers = await Promise.all([a, b, c].flatMap((s) => [s.call('mail_search', { text: 'heron*' }), s.call('mail_export_messages', { ids: [101, 1204], new_folder: 'shared' }), s.call('mail_read_thread', { id: 101 })]));
  ok(answers.every((x) => !x.isError), 'searching, exporting and reading from all three at the same moment');
  const everything = fs.readdirSync(path.join(made.home, 'Downloads', 'shared')).filter((n) => !n.endsWith('.tmp'));
  const files = everything.filter((n) => !/^Export list /.test(n)); const lists = everything.filter((n) => /^Export list /.test(n));
  ok(lists.length === 3 && new Set(lists).size === 3, 'each of the three exports left a list of its own in the folder, under a name of its own', lists.join(' | '));
  ok(files.length === 4 && [0, 1, 2].reduce((n, i) => n + Number((/(\d+) files? NOT written/.exec(answers[i * 3 + 1]) || [0, 0])[1]), 0) === 8, 'three copies exporting the same messages to the same folder: each file written once, the other attempts refused as "already there"', files.join(' | '));
  ok(fs.readdirSync(path.join(made.data, 'index-copy')).sort().join() === [a.pid, b.pid, c.pid].map(String).sort().join(), "each copy works from its own private copy of Mail's index");
  await a.stop(); await b.stop();
  ok(numbers(await c.call('mail_search', { text: 'heron*' })).length === 5 && fs.readdirSync(path.join(made.data, 'index-copy')).join() === String(c.pid), 'when two stop, the third goes on, and their copies are gone');
  process.kill(c.pid, 'SIGKILL'); await sleep(300);
  const d = await start(made, env); await sleep(300);
  ok(fs.readdirSync(path.join(made.data, 'index-copy')).join() === String(d.pid), 'what a copy that was stopped without warning left behind is cleared away by the next one');
  await d.stop();
}
console.log("F. The connector's own data can be read by this user only (finding 3)");
{
  const made = freshStore('t3f');
  const mask = process.umask(); // what this user's files normally get
  // A data folder left by an earlier version, open to everyone, with a log, a search index and a stray folder in it.
  fs.mkdirSync(path.join(made.data, 'logs'), { recursive: true }); fs.mkdirSync(path.join(made.data, 'index'), { recursive: true }); fs.mkdirSync(path.join(made.data, 'outgoing', 'old'), { recursive: true });
  for (const f of ['logs/access-2026-10.log', 'index/leftover.txt', 'outgoing/old/text.txt']) { fs.writeFileSync(path.join(made.data, f), 'x'); fs.chmodSync(path.join(made.data, f), 0o644); }
  for (const d of ['', 'logs', 'index', 'outgoing', 'outgoing/old']) fs.chmodSync(path.join(made.data, d), 0o755);
  fs.chmodSync(made.indexFile, 0o644); // Mail's own index can be read by others inside its protected folder: the connector's copy must not take that over
  const s = await start(made, { MAILFILES_INDEX_DELAY_MS: '50' });
  const check = await s.call('mail_preflight', { with_mail: true });
  await untilIndexed(s);
  await s.call('mail_search', { text: 'heron*' }); await s.call('mail_create_draft', { kind: 'forward', message: 15021, to: 'a@b.example', body: 'x' });
  await s.call('mail_export_messages', { ids: [101, 1204], attachments: true, new_folder: 'out' }); await s.call('mail_save_attachments', { ids: [15021], to: 'Desktop' });
  const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); out.push([p, fs.lstatSync(p).mode & 0o777, e.isDirectory()]); if (e.isDirectory()) walk(p, out); } return out; };
  const inData = [[made.data, fs.statSync(made.data).mode & 0o777, true], ...walk(made.data)];
  const open = inData.filter(([, mode, dir]) => mode !== (dir ? 0o700 : 0o600)).map(([p, mode]) => `${p.replace(made.data, 'data')} ${mode.toString(8)}`);
  ok(inData.length > 12 && !open.length, `while the connector runs, each of the ${inData.length} folders and files in its data folder (the log, the search index, the private copy of Mail's index, the texts and files handed to Mail) can be read and written by this user only`, open.slice(0, 6).join(' | '));
  ok(inData.some(([p]) => /index-copy\/\d+\/Envelope Index$/.test(p)) && inData.some(([p]) => /search\.sqlite$/.test(p)) && inData.some(([p]) => /access-2026-10\.log$/.test(p)) && inData.some(([p]) => /outgoing\/old\/text\.txt$/.test(p)), '(among them the copy of the index, the search index, and the files an earlier version left open to everyone)');
  ok(/ok {4}the connector's data folder and everything in it can be read by this user only/.test(check), 'the self-check has a line that confirms it', String(check).split('\n').filter((l) => /data folder/.test(l)).join(' | '));
  const out = walk(path.join(made.home, 'Downloads', 'out')).concat(walk(path.join(made.home, 'Desktop')));
  const odd = out.filter(([, mode, dir]) => mode !== ((dir ? 0o777 : 0o666) & ~mask)).map(([p, mode]) => `${path.basename(p)} ${mode.toString(8)}`);
  ok(out.length >= 6 && !odd.length, 'what the user asks to have saved or exported gets the rights his files normally get, not the closed ones of the data folder', odd.slice(0, 5).join(' | '));
  ok(/data folder: .*\(this user only\)/.test(await s.call('mail_connector_status')), 'the status says so');
  await s.stop();
  const after = walk(made.data).filter(([, mode, dir]) => mode !== (dir ? 0o700 : 0o600));
  ok(!after.length, 'and after the connector has stopped', after.slice(0, 4).map(([p, m]) => `${path.basename(p)} ${m.toString(8)}`).join(' | '));
}
console.log('G. The switches that exist for the tests do nothing on the real store (finding 4)');
{
  // How the connector is made to believe it is on the real store without going near it: the home folder of the
  // connector under test is set to the scratch folder, where the made-up store lies at Library/Mail, exactly where
  // the real one lies in a real home folder. No place is named to it. Drafts and changes are never switched on in
  // this part, so nothing here can reach the Mail application.
  const made = freshStore('t3g');
  const realLike = { HOME: made.base, MAILFILES_MAIL_ROOT: undefined, MAILFILES_ACCOUNTS_DB: undefined, MAILFILES_HOME_DIR: undefined, MAILFILES_DATA_DIR: undefined, MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' };
  const s = await start(made, realLike);
  await sleep(1500);
  const st = String(await s.call('mail_connector_status'));
  ok(new RegExp(`Mail's store: ${made.vdir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(st) && /144 messages in the index/.test(st) && fs.existsSync(path.join(made.base, 'MailFilesConnector', 'logs')), '(the connector under test found the store by itself, at Library/Mail of its home folder, and keeps its data in MailFilesConnector there)', st.split('\n').slice(3, 5).join(' / '));
  ok(/0 of 141 messages read/.test(st) && /Not being built yet: it starts once the self-check/.test(st), 'the switch that opens the gate is ignored: the search index is not built before the self-check has passed', st.split('\n').filter((l) => /messages read|built/.test(l)).join(' / '));
  ok(/permission window: the connector's own window on this Mac/.test(st) && /door to Mail: the Mail application itself/.test(st) && !/stand-in/.test(st.replace(/^WARNING.*$/m, '')), 'the stand-ins for the window and for Mail are ignored: the status names the real window and the real Mail', st.split('\n').filter((l) => /permission window|door to Mail/.test(l)).join(' / '));
  const warn = (st.split('\n').find((l) => l.startsWith('WARNING')) || '');
  ok(/^WARNING: settings that exist only for the tests are set on this Mac and are IGNORED: /.test(warn) && ['MAILFILES_CONFIRM_CMD', 'MAILFILES_MAIL_CMD', 'MAILFILES_PREFLIGHT_GATE', 'MAILFILES_MAIL_PAUSE_MS'].every((n) => warn.includes(n)), 'the status carries a WARNING line that names each of them', warn || st.slice(0, 300));
  const tries = [await s.call('mail_set_status', { ids: [101], read: true }), await s.call('mail_delete_messages', { ids: [101] }), await s.call('mail_create_draft', { kind: 'reply', message: 101, body: 'x' })];
  ok(tries.every((t) => t.isError && /switched off: the self-check with Mail has not passed/.test(t)) && made.standIns.calls().length === 0 && made.standIns.windows().length === 0, 'drafts and changes stay off, and neither stand-in was called once');
  await s.stop();
  const named = await start(made, { MAILFILES_MAIL_ROOT: path.join(made.base, 'Library', 'Mail', 'V10', '..'), HOME: made.base, MAILFILES_ACCOUNTS_DB: undefined, MAILFILES_HOME_DIR: undefined, MAILFILES_DATA_DIR: undefined, MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  await sleep(800);
  ok(/^WARNING: settings that exist only for the tests/m.test(await named.call('mail_connector_status')) && /0 of 141 messages read/.test(await named.call('mail_connector_status')), 'the same when the real place is named outright, in a roundabout spelling');
  await named.stop();
  const scratch = await start(made, { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50' });
  const st2 = await untilIndexed(scratch);
  ok(/141 of 141 messages read/.test(st2) && !/^WARNING/m.test(st2) && /permission window: a stand-in \(tests only\)/.test(st2) && /door to Mail: a stand-in \(tests only\)/.test(st2), 'on a made-up store in another place the same switches work as before, and the status says that stand-ins are in use');
  await scratch.stop();
}
console.log("H. A computer without a font for every script (finding 7)");
{
  // The PDF is given one font only, one that has Latin letters and no Japanese, as on a computer where no font with
  // Japanese is installed.
  const latinOnly = ['/System/Library/Fonts/Supplemental/Tahoma.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].find((f) => fs.existsSync(f));
  if (latinOnly) {
    const made = freshStore('t3h');
    const s = await start(made, { MAILFILES_PDF_FONTS: latinOnly });
    const check = String(await s.call('mail_preflight'));
    ok(/^RESULT: PASSED\. (\d+) of \1 checks passed/m.test(check), 'the self-check passes all the same: a missing font for one script does not keep the connector from being used', check.split('\n').filter((l) => /^RESULT|^FAIL/.test(l)).join(' / '));
    ok(/PDF: no font on this computer has the letters of every script in the made-up messages \(Japanese among them\)/.test(check), 'its report notes it, among the things found on this computer', check.split('\n').filter((l) => /PDF/.test(l)).join(' / '));
    const t = String(await s.call('mail_export_messages', { ids: [302], format: 'pdf' }));
    ok(/could not be drawn in the PDF and show as a small square; the \.eml holds the message unchanged/.test(t), 'and an export says which letters could not be drawn');
    await s.stop();
  } else { ok(true, '(no font with Latin letters only was found on this computer to try this with)'); ok(true, '(not applicable)'); ok(true, '(not applicable)'); }
}
void IS_MAC;
done();
