// Suite 8: the hand-over to Rust Data Search (1.1.0). Two tables and three entries in the connector's own search
// index, which Rust Data Search reads: one row for each message read, and every mailbox with its state. The real
// connector runs on a made-up store; its index is then opened, reading only, and judged row by row. Mail's made-up
// index is changed in the ways Mail changes its own: a message gone, a mailbox renamed, a number given to another
// message, the whole index built again with new numbers.
//   A  one row for every message read, with what Rust Data Search needs of it; every mailbox with its state
//   B  the "do not index" list, and a message that carries a label on it (privacy first)
//   C  the list of mailboxes: written at the start, at every pass, and only by the copy that holds the lock
//   D  Mail changes its index: a message gone, a mailbox renamed, a number given to another message, a rebuild
//   E  an index made by an earlier version: the rows are added, no message is read again, "handover" set last
//   F  an index that counts its dates from 2001: the hand-over gives seconds since 1970
//   G  a mailbox of an Exchange account without the server's identifier: 'not-on-server'
import fs from 'node:fs';
import path from 'node:path';
import { freshStore, start, sleep, judge, addPlain } from './lib/env.mjs';

const { ok, done } = judge('test8');
const { DatabaseSync } = await import('node:sqlite');
const indexOf = (made) => path.join(made.data, 'index', 'search.sqlite');
const look = (made, sql, ...p) => { const db = new DatabaseSync(indexOf(made), { readOnly: true }); try { db.exec('PRAGMA busy_timeout = 5000'); return db.prepare(sql).all(...p); } finally { db.close(); } };
const info = (made, key) => (look(made, 'SELECT value FROM info WHERE key = ?', key)[0] || {}).value;
const mailDb = (made) => { const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 5000'); return db; };
const FAST = { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '50', MAILFILES_INDEX_INTERVAL_MS: '400' };
const NO_PASS = { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '999999', MAILFILES_INDEX_INTERVAL_MS: '999999' };
const handLine = (st) => (String(st).match(/^Hand-over to Rust Data Search: .*$/m) || [''])[0];
async function until(test, ms = 20_000) { const end = Date.now() + ms; for (;;) { let r = false; try { r = await test(); } catch { r = false; } if (r) return true; if (Date.now() > end) return false; await sleep(150); } }
const ready = (s) => until(async () => { const st = String(await s.call('mail_connector_status')); return /\(complete\)/.test(st) && /^Hand-over to Rust Data Search: ready/m.test(st); });
const ids = (made, table) => look(made, `SELECT id FROM ${table} ORDER BY id`).map((r) => Number(r.id));
const words = async (s, text, extra = {}) => [...String(await s.call('mail_search', { text, limit: 200, ...extra })).matchAll(/^\s*#(\d+) {2}/gm)].map((m) => Number(m[1])).sort((a, b) => a - b).join(',');
// The access log as the tool gives it; a check about what is NOT in it counts only when the log was really read.
const logText = async (call) => String(await call('mail_access_log', { lines: 1000 }));
const readLog = (t) => /^Access log \(/.test(t);
const box = (db, made, acc, p) => Number(db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url LIKE ?').get(`%${made.facts.accounts[acc]}/${p}`).id);

console.log('A. One row for every message read, with what Rust Data Search needs of it; every mailbox with its state');
const made = freshStore('t8a');
let s = await start(made, FAST);
ok(await ready(s), 'the index is built and the status says the hand-over is ready', handLine(await s.call('mail_connector_status')));
{
  const docs = look(made, 'SELECT id, stamp FROM docs ORDER BY id'); const hand = look(made, 'SELECT * FROM handover_messages ORDER BY id');
  ok(docs.length > 100 && docs.length === hand.length && docs.every((d, i) => Number(hand[i].id) === Number(d.id)), `one row in handover_messages for every row of docs, under the same number (${docs.length} and ${hand.length})`);
  ok(hand.every((h, i) => String(h.mailbox) === String(docs[i].stamp).split('|')[1]), "the mailbox of each row is Mail's own number of the mailbox, the one in the row of docs");
  const db = mailDb(made);
  const m = db.prepare('SELECT m.date_received AS r, m.date_sent AS s, CAST(m.conversation_id AS TEXT) AS c, g.message_id_header AS mid FROM messages m LEFT JOIN message_global_data g ON g.ROWID = m.global_message_id WHERE m.ROWID = 15021').get();
  const h = hand.find((x) => Number(x.id) === 15021);
  ok(h && Number(h.received) === Number(m.r) && Number(h.sent) === Number(m.s) && Number(h.received) > 1_700_000_000, 'the dates: received and sent, in seconds since 1970', JSON.stringify(h));
  ok(h && h.sender_name === 'Jonas Åberg' && h.sender_address === 'jonas.aberg@lindqvist-law.example', 'the sender, name and address', JSON.stringify(h));
  ok(h && h.recipients === JSON.stringify([{ kind: 'to', name: 'G Tester', address: made.facts.me.A }, { kind: 'cc', name: 'Marta Lindqvist', address: 'marta@lindqvist-law.example' }]), 'the recipients as a list with their kind (to, cc, bcc), name and address', h && h.recipients);
  ok(h && h.message_id === m.mid && h.message_id === '<m15021@lindqvist-law.example>' && h.thread === m.c && h.thread !== '', "the Message-ID as Mail's index holds it, and the thread", JSON.stringify(h));
  const absent = hand.find((x) => Number(x.id) === 401);
  ok(absent && absent.sender_address === 'remote@elsewhere.example' && look(made, 'SELECT state FROM docs WHERE id = 401')[0].state === 'absent', 'a message that is not on this Mac has its row too, from Mail\'s index');
  ok(!hand.some((x) => [701, 702].includes(Number(x.id))), 'no row for a message of the switched-off account');
  const boxes = look(made, 'SELECT * FROM handover_mailboxes ORDER BY number');
  const all = db.prepare('SELECT ROWID AS id FROM mailboxes ORDER BY ROWID').all().map((r) => Number(r.id));
  ok(boxes.length === all.length && boxes.every((b, i) => Number(b.number) === all[i]), `every mailbox of Mail's index, by Mail's own number (${boxes.length} of ${all.length})`);
  const of = (acc, p) => boxes.find((b) => b.account_id === made.facts.accounts[acc] && b.mailbox === p);
  ok(of('A', 'INBOX') && of('A', 'INBOX').account === 'Alder Works' && of('A', 'INBOX').kind === 'inbox' && of('A', 'INBOX').state === 'covered', 'a mailbox: the account\'s identifier and name, its path, its kind, covered', JSON.stringify(of('A', 'INBOX')));
  ok(of('A', 'Clients/Açaí Projekt') && of('A', 'Clients/Açaí Projekt').kind === 'other' && of('B', 'Sent Items').kind === 'sent' && of('B', 'Deleted Items').kind === 'trash' && of('A', 'Junk').kind === 'junk' && of('A', 'Drafts').kind === 'drafts', 'a mailbox inside a mailbox by its path; the kinds of the special ones');
  ok(of('C', 'INBOX') && of('C', 'INBOX').state === 'off' && of('C', 'INBOX').account === 'Old ERP', "the switched-off account's mailbox: 'off'", JSON.stringify(of('C', 'INBOX')));
  ok(info(made, 'handover') === '1' && info(made, 'handover-list') === '' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(info(made, 'handover-applied') || ''), 'in info: handover 1, the list (empty), and when the list of mailboxes was last written', `${info(made, 'handover')} | ${info(made, 'handover-list')} | ${info(made, 'handover-applied')}`);
  ok(info(made, 'format') === '2', "the index keeps its format '2'");
  { const t = await logText(s.call); ok(readLog(t) && !/\| INDEX +\| hand-over +\|/.test(t), 'a fresh index: every row came with its message, none had to be added afterwards (rule 1)', t.slice(0, 200)); }
  db.close();
}

console.log('B. The "do not index" list');
{
  await s.stop();
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Alder Works/Clients' });
  ok(await until(() => !ids(made, 'docs').includes(504) && info(made, 'handover') === '1'), 'the messages of a mailbox on the list leave the index');
  ok(!ids(made, 'handover_messages').includes(504), '... and their rows of the hand-over leave with them');
  const boxes = look(made, 'SELECT mailbox, state FROM handover_mailboxes WHERE account_id = ?', made.facts.accounts.A);
  ok(boxes.filter((b) => b.state === 'not-indexed').map((b) => b.mailbox).sort().join(';') === 'Clients;Clients/Açaí Projekt' && info(made, 'handover-list') === 'Alder Works/Clients', "the mailboxes on the list: 'not-indexed'; the list itself in info", JSON.stringify(boxes));
  await s.stop();
}

console.log('B2. A message that carries a label on the "do not index" list (privacy first)');
{
  const db = mailDb(made);
  const clients = box(db, made, 'A', 'Clients');
  db.prepare('INSERT INTO labels (message_id, mailbox_id) VALUES (?, ?)').run(101, clients); // 101 lies in the inbox and carries the label "Clients", as Google keeps it
  db.close(); await sleep(1700);
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Alder Works/Clients' });
  ok(await until(async () => !ids(made, 'docs').includes(101) && info(made, 'handover') === '1'), 'a message that carries a label on the list leaves the index, although it lies in the inbox');
  ok(!ids(made, 'handover_messages').includes(101), '... and its row of the hand-over leaves with it');
  ok(await words(s, 'HERON-ALPHA') === '' && !(await words(s, 'settlement')).split(',').includes('101'), 'Mail Files\' own search no longer finds the labelled message, by its words or its subject');
  ok(!String(await s.call('mail_search', { from: 'marta', limit: 100 })).includes('#101 ') && !String(await s.call('mail_search', { mailbox: 'INBOX', account: 'Alder Works', limit: 200 })).includes('#101 '), '... nor by its sender, nor in the inbox where it lies');
  ok(String(await s.call('mail_search', { mailbox: 'Alder Works/Clients', limit: 50 })).includes('#101 '), 'naming the mailbox on the list still finds it, as before');
  await s.stop();
  const db2 = mailDb(made); db2.prepare('DELETE FROM labels WHERE message_id = 101').run(); db2.close(); await sleep(1700);
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Alder Works/Clients' });
  ok(await until(() => ids(made, 'handover_messages').includes(101) && ids(made, 'docs').includes(101)), 'the label taken off: the message comes back, with its row');
  ok(await words(s, 'HERON-ALPHA') === '101', '... and is found again');
  await s.stop();
}

console.log('C. The list of mailboxes: written at the start, at every pass, and only by the copy that holds the lock');
{
  s = await start(made, { ...NO_PASS, MAILFILES_NO_INDEX: 'Personal' });
  ok(await until(() => look(made, "SELECT COUNT(*) AS n FROM handover_mailboxes WHERE account_id = ? AND state = 'not-indexed'", made.facts.accounts.B)[0].n === 4, 5000), 'a change of the list is in the table within moments of the start, before any message is read');
  ok(info(made, 'handover-list') === 'Personal' && ids(made, 'docs').includes(201), '... while the messages of those mailboxes are still in the index (they leave at the next pass)');
  await s.stop();
  const lock = path.join(made.data, 'index', 'reader.lock');
  fs.writeFileSync(lock, `${process.pid} another copy`); // a copy that is reading at this moment
  const before = info(made, 'handover-applied');
  await sleep(1100);
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Alder Works' });
  await sleep(2500);
  ok(info(made, 'handover-applied') === before && info(made, 'handover-list') === 'Personal', 'a copy that does not hold the lock writes nothing, at its start and at its passes');
  fs.rmSync(lock, { force: true });
  ok(await until(() => info(made, 'handover-list') === 'Alder Works' && info(made, 'handover-applied') !== before), '... and writes the list once the lock is free');
  const a1 = info(made, 'handover-applied'); await sleep(1200);
  ok(await until(() => info(made, 'handover-applied') !== a1, 5000), 'the list is written again at every pass');
  await s.stop();
}

console.log('D. Mail changes its index: a message gone, a mailbox renamed, a number given to another message, a rebuild');
{
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'none' }); // (1.5.3: an empty setting goes on with the list as it was noted)
  ok(await ready(s), 'back to the whole store');
  // A message gone from Mail's index.
  { const db = mailDb(made); db.prepare('UPDATE messages SET deleted = 1 WHERE ROWID = 2000').run(); db.close(); }
  ok(await until(() => !ids(made, 'docs').includes(2000) && !ids(made, 'handover_messages').includes(2000)), 'a message gone from Mail: its row of docs and its row of the hand-over go together');
  // A mailbox renamed: Mail keeps its row and number.
  const db = mailDb(made);
  const clients = box(db, made, 'A', 'Clients'); const inner = box(db, made, 'A', 'Clients/A%C3%A7a%C3%AD%20Projekt');
  const row504 = JSON.stringify(look(made, 'SELECT * FROM handover_messages WHERE id = 504')[0]);
  const read504 = look(made, 'SELECT stamp, state FROM docs WHERE id = 504')[0];
  db.prepare("UPDATE mailboxes SET url = replace(url, '/Clients', '/Customers') WHERE ROWID IN (?, ?)").run(clients, inner); db.close();
  ok(await until(() => look(made, 'SELECT mailbox FROM handover_mailboxes WHERE number = ?', clients)[0]?.mailbox === 'Customers' && look(made, 'SELECT mailbox FROM handover_mailboxes WHERE number = ?', inner)[0]?.mailbox === 'Customers/Açaí Projekt'), 'a renamed mailbox: the same number, the new name');
  ok(JSON.stringify(look(made, 'SELECT * FROM handover_messages WHERE id = 504')[0]) === row504 && JSON.stringify(look(made, 'SELECT stamp, state FROM docs WHERE id = 504')[0]) === JSON.stringify(read504), '... its messages keep their rows, and nothing is read again');
  // A number given to another message of the same mailbox, received in the same second (found on Rust Data Search 0.1.18).
  await addPlain(made, { id: 7001, subject: 'The agreement', text: 'The signed agreement. Keyword: AGREEMENTWORD.', date: '2026-09-01T10:00:00Z' });
  await addPlain(made, { id: 7002, subject: 'Lunch on Friday', text: 'Lunch on Friday? Keyword: LUNCHWORD.', date: '2026-09-01T10:00:00Z' });
  ok(await until(async () => await words(s, 'AGREEMENTWORD') === '7001' && await words(s, 'LUNCHWORD') === '7002'), 'two messages of one mailbox, received in the same second, both read');
  { const d = mailDb(made);
    const lunch = d.prepare('SELECT sender, subject, global_message_id AS g FROM messages WHERE ROWID = 7002').get();
    d.prepare('UPDATE messages SET sender = ?, subject = ?, global_message_id = ? WHERE ROWID = 7001').run(lunch.sender, lunch.subject, lunch.g);
    d.prepare('DELETE FROM messages WHERE ROWID = 7002').run(); d.close();
    const dir = path.dirname(fs.readdirSync(path.join(made.vdir, made.facts.accounts.A, 'INBOX.mbox'), { recursive: true }).map((n) => path.join(made.vdir, made.facts.accounts.A, 'INBOX.mbox', n)).find((f) => f.endsWith(`${path.sep}7002.emlx`)));
    fs.copyFileSync(path.join(dir, '7002.emlx'), path.join(dir, '7001.emlx')); fs.rmSync(path.join(dir, '7002.emlx')); }
  ok(await until(async () => await words(s, 'LUNCHWORD') === '7001' && await words(s, 'AGREEMENTWORD') === ''), 'after Mail gives the number to the other message: it is read again, and the old text is gone');
  ok(look(made, 'SELECT message_id FROM handover_messages WHERE id = 7001')[0]?.message_id === '<m7002@elsewhere.example>', '... and its row of the hand-over is written again with it');
  // A message without a Message-ID is not read again at every pass.
  await addPlain(made, { id: 7003, subject: 'No identifier', text: 'Keyword: NOIDWORD.', date: '2026-09-02T10:00:00Z' });
  { const d = mailDb(made); d.prepare('UPDATE messages SET global_message_id = 0 WHERE ROWID = 7003').run(); d.close(); }
  ok(await until(async () => await words(s, 'NOIDWORD') === '7003' && look(made, 'SELECT message_id FROM handover_messages WHERE id = 7003')[0]?.message_id === ''), "a message without a Message-ID: read, with '' in its row");
  const reads = async () => { const t = await logText(s.call); return readLog(t) ? t : ''; };
  const count = async () => (await reads()).split('\n').filter((l) => /\| INDEX +\| +\| [1-9]\d* message\(s\) read/.test(l)).length;
  // (1.4.0-rc.2, round-up item 21) The line of the very pass that read 7003 is written when that pass ends, which under
  // load can come after the first count: the count is taken only once it has stayed the same over a pass, and the
  // stamp and state of 7003 in docs must also stay the same, so that a real reading again is still caught.
  const docOf = () => JSON.stringify(look(made, 'SELECT stamp, state FROM docs WHERE id = 7003')[0]);
  let r0 = await count(); for (let k = 0; k < 20; k++) { await sleep(1000); const r1 = await count(); if (r1 === r0) break; r0 = r1; }
  const d0 = docOf(); await sleep(3000);
  ok(r0 > 0 && await count() === r0 && docOf() === d0 && d0 !== undefined, '... and it is not read again at every pass (no line of reading, and its stamp and state in docs the same, over several passes)');
  // Mail builds its index again: new numbers for every message and every mailbox.
  const oldIds = ids(made, 'docs');
  { const d = mailDb(made);
    d.exec(`BEGIN; UPDATE mailboxes SET ROWID = ROWID + 1000; UPDATE messages SET mailbox = mailbox + 1000; UPDATE ews_folders SET mailbox_id = mailbox_id + 1000; UPDATE labels SET mailbox_id = mailbox_id + 1000, message_id = message_id + 500000;
      UPDATE messages SET ROWID = ROWID + 500000; UPDATE recipients SET message = message + 500000; UPDATE attachments SET message = message + 500000; COMMIT;`);
    d.close(); }
  ok(await until(() => { const h = ids(made, 'handover_messages'); return h.length === oldIds.length && h.every((id) => id > 500000) && info(made, 'handover') === '1'; }, 40_000), 'Mail\'s index built again: every row of docs written again under its new number, with its row of the hand-over');
  const nums = new Set(look(made, 'SELECT number FROM handover_mailboxes').map((r) => Number(r.number)));
  ok([...nums].every((n) => n > 1000) && look(made, 'SELECT DISTINCT mailbox FROM handover_messages').every((r) => nums.has(Number(r.mailbox))) && ids(made, 'docs').every((id) => id > 500000), '... the list of mailboxes written in full, and no row left pointing at an old number');
  await s.stop();
}

console.log('E. An index made by an earlier version: the rows are added, no message is read again, "handover" set last');
{
  const e = freshStore('t8e');
  let t = await start(e, FAST); ok(await ready(t), 'an index built'); await t.stop();
  { const db = new DatabaseSync(indexOf(e)); db.exec("DROP TABLE handover_messages; DROP TABLE handover_mailboxes; DELETE FROM info WHERE key LIKE 'handover%';"); db.close(); }
  const n = ids(e, 'docs').length;
  t = await start(e, NO_PASS);
  ok(await until(() => look(e, 'SELECT COUNT(*) AS n FROM handover_mailboxes')[0].n > 10, 5000), 'at the start: the list of mailboxes is written at once');
  const st = String(await t.call('mail_connector_status'));
  ok(info(e, 'handover') === undefined && look(e, 'SELECT COUNT(*) AS n FROM handover_messages')[0].n === 0 && /^Hand-over to Rust Data Search: not ready yet/m.test(st), '... "handover" stays absent while the rows of the messages are missing, and the status says so', handLine(st));
  await t.stop();
  t = await start(e, FAST);
  ok(await until(() => info(e, 'handover') === '1'), 'at the first pass the rows are added and "handover" is set');
  ok(ids(e, 'handover_messages').join() === ids(e, 'docs').join() && ids(e, 'docs').length === n, `one row for every message already in the index (${n})`);
  ok(new RegExp(`\\| INDEX +\\| hand-over +\\| rows of the hand-over written for ${n} message\\(s\\) already in the search index, from Mail's index; no message was read again for it`).test(await logText(t.call)), 'the access log says so, with the count');
  { const t2 = await logText(t.call); ok(readLog(t2) && !/\| INDEX +\| +\| [1-9]\d* message\(s\) read/.test(t2.split('| START').pop() || ''), 'no message was read again for it'); }
  await t.stop();
}

console.log('F. An index that counts its dates from 2001: the hand-over gives seconds since 1970');
{
  const f = freshStore('t8f', { layout: 'older' });
  const t = await start(f, FAST); ok(await ready(t), 'an index built on the older layout');
  const db = mailDb(f); const r = db.prepare('SELECT date_received AS r FROM messages WHERE ROWID = 101').get(); db.close();
  const h = look(f, 'SELECT received FROM handover_messages WHERE id = 101')[0];
  ok(h && Number(h.received) === Number(r.r) + 978307200, 'received: the index\'s own number plus the seconds from 1970 to 2001', JSON.stringify(h));
  await t.stop();
}
console.log('G. A mailbox of an Exchange account for which Mail holds no identifier of the server (finding 23)');
{
  const g = freshStore('t8g');
  const db = mailDb(g); db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`ews://${g.facts.accounts.B}/Made%20on%20this%20Mac`); db.close();
  const t = await start(g, FAST); ok(await ready(t), 'an index built');
  const r = look(g, "SELECT state FROM handover_mailboxes WHERE mailbox = 'Made on this Mac'")[0];
  ok(r && r.state === 'not-on-server' && look(g, "SELECT COUNT(*) AS n FROM handover_mailboxes WHERE account_id = ? AND state = 'covered'", g.facts.accounts.B)[0].n === 4, "'not-on-server', so that Rust Data Search does not take it for a mailbox; the account's other mailboxes stay covered", JSON.stringify(r));
  await t.stop();
}
done();
