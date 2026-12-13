// Suite 5: a large mailbox. 120,000 made-up messages are added to the made-up index (6,000 of them with their
// files), and the connector is timed: starting, taking its private copy, searching, gathering a correspondence,
// reading, and building its search index. The limits are generous; the times themselves are printed.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { freshStore, start, judge, numbers, sleep } from './lib/env.mjs';

const { ok, done } = judge('test5');
const N = 120_000; const WITH_FILES = 6_000;
const made = freshStore('t5');
{
  const t0 = Date.now();
  const db = new DatabaseSync(made.indexFile);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF; BEGIN');
  const boxes = db.prepare('SELECT ROWID AS id, url FROM mailboxes').all();
  const inboxA = boxes.find((b) => /0001\/INBOX$/.test(b.url)); const sentA = boxes.find((b) => /Sent%20Messages$/.test(b.url)); const inboxB = boxes.find((b) => /0002\/INBOX$/.test(b.url));
  const insAddr = db.prepare('INSERT INTO addresses (address, comment) VALUES (?, ?)'); const insSubj = db.prepare('INSERT INTO subjects (subject) VALUES (?)');
  const addr = []; for (let i = 0; i < 4000; i++) addr.push(Number(insAddr.run(`person${i}@company${i % 400}.example`, `Person Número ${i}`).lastInsertRowid));
  const subj = []; for (let i = 0; i < 30000; i++) subj.push(Number(insSubj.run(`Relatório ${i} sobre a operação ${i % 97}`).lastInsertRowid));
  const me = db.prepare("SELECT ROWID AS id FROM addresses WHERE address = 'g.tester@alderworks.example'").get().id;
  const insMsg = db.prepare('INSERT INTO messages (ROWID, sender, subject_prefix, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 2000, ?, 0)');
  const insRec = db.prepare('INSERT INTO recipients (message, address, type, position) VALUES (?, ?, ?, ?)');
  const start0 = Math.floor(Date.parse('2019-01-01T00:00:00Z') / 1000);
  for (let i = 0; i < N; i++) {
    const id = 1_000_000 + i; const sent = i % 5 === 0; const box = sent ? sentA : i % 3 === 0 ? inboxB : inboxA;
    const when = start0 + i * 1900;
    insMsg.run(id, sent ? me : addr[(i * 7) % addr.length], i % 2 ? 'Re: ' : '', subj[(i * 13) % subj.length], when, when, box.id, i % 9 ? 1 : 0, 9_000_000 + Math.floor(i / 3));
    insRec.run(id, sent ? addr[(i * 7) % addr.length] : me, 0, 0);
    if (i % 4 === 0) insRec.run(id, addr[(i * 11) % addr.length], 1, 0);
    if (i >= N - WITH_FILES) {
      const acc = box === inboxB ? made.facts.accounts.B : made.facts.accounts.A; const m = /\/\/[^/]+\/(.*)$/.exec(box.url);
      const dir = path.join(made.vdir, acc, `${decodeURIComponent(m[1])}.mbox`, `5E0D1A7A-0000-4000-8000-${String(box.id).padStart(12, '0')}`, 'Data', ...String(Math.floor(id / 1000)).split('').reverse(), 'Messages');
      fs.mkdirSync(dir, { recursive: true });
      const text = `From: person@company.example\nTo: g.tester@alderworks.example\nSubject: Relatorio ${i}\nMessage-ID: <big${i}@company.example>\nContent-Type: text/plain; charset=utf-8\n\nMensagem número ${i} sobre a operação. Palavra rara: zimbro${i % 50}. ${'Texto de enchimento para dar corpo à mensagem. '.repeat(20)}\n`;
      fs.writeFileSync(path.join(dir, `${id}.emlx`), `${Buffer.byteLength(text)}\n${text}<?xml version="1.0"?><plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n`);
    }
  }
  db.exec('COMMIT'); db.close();
  console.log(`  (made ${N.toLocaleString('en-GB')} messages, ${WITH_FILES.toLocaleString('en-GB')} with files, in ${((Date.now() - t0) / 1000).toFixed(1)} s; the index is ${(fs.statSync(made.indexFile).size / 1e6).toFixed(0)} MB)`);
}
const timed = async (fn) => { const t0 = Date.now(); const r = await fn(); return [r, Date.now() - t0]; };
const t0 = Date.now();
const s = await start(made, { MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_INDEX_DELAY_MS: '300' });
const [first, tFirst] = await timed(() => s.call('mail_recent', { days: 3000, limit: 20 }));
ok(numbers(first).length === 20 && Date.now() - t0 < 6000, `started and gave its first answer, private copy of the index included, in ${((Date.now() - t0) / 1000).toFixed(1)} s (the answer itself ${tFirst} ms)`, String(first).slice(0, 200));
const limit = 2500;
for (const [name, tool, args, rx] of [
  ['the newest 50 messages', 'mail_search', { limit: 50 }, /^120,138 messages found/],
  ['by sender address', 'mail_search', { from: 'person77@company77.example' }, /^\d+ messages found/],
  ['by sender name without its accent', 'mail_search', { from: 'numero 1234' }, /^\d+ messages? found/],
  ['by domain', 'mail_search', { with: 'company77.example', limit: 100 }, /^\d[\d,]* messages found/],
  ['by words of the subject', 'mail_search', { subject: 'relatorio 2999 operacao' }, /^\d+ messages found/],
  ['by dates, unread, one account', 'mail_search', { after: '2021-03-01', before: '2021-03-31', unread: true, account: 'Alder Works' }, /^\d+ messages found/],
  ['page 400 of a long list', 'mail_search', { limit: 50, offset: 20000 }, /showing 20,?001 to 20,?050/],
  ['a correspondence of thousands of messages', 'mail_correspondence', { with: ['company77.example', 'company78.example'], limit: 200 }, /^Correspondence with .*: [\d,]+ messages in [\d,]+ threads/],
  ['the list of accounts with counts', 'mail_list_accounts', {}, /INBOX {3}[\d,]+ messages/],
  ['a thread', 'mail_read_thread', { id: 1_119_990 }, /^Thread of 3 messages/],
  ['the status', 'mail_connector_status', {}, /120,144 messages in the index/],
]) { const [r, ms] = await timed(() => s.call(tool, args)); ok(rx.test(r) && ms < limit, `${name}: ${ms} ms`, `${ms} ms; ${String(r).slice(0, 160)}`); }
let st = ''; const ti = Date.now();
for (let i = 0; i < 600; i++) { st = await s.call('mail_connector_status'); if (/\(complete\)/.test(st)) break; await sleep(500); }
const took = (Date.now() - ti) / 1000;
ok(/120,141 of 120,141 messages read \(complete\)/.test(st), `the search index was built for all 120,141 covered messages in ${took.toFixed(0)} s, while the connector went on answering`, st.split('\n').find((l) => /messages read/.test(l)));
const size = Number((/Size on disk: ([\d.]+) MB/.exec(st) || [0, 0])[1]);
ok(size > 0 && size < 400, `it takes ${size} MB on disk`);
for (const [name, args, rx] of [['a rare word inside messages', { text: 'zimbro7' }, /^120 messages found/], ['a word that is in every message, with a rare sender', { text: 'operação', from: 'company77.example' }, /^300 messages found/], ['a word that is in every message, alone', { text: 'enchimento', limit: 5 }, /^6,000 messages found; showing 1 to 5/], ['words of a subject known only from the index', { text: 'relatório 2999' }, /^\d+ messages found/]]) { const [r, ms] = await timed(() => s.call('mail_search', args)); ok(rx.test(r) && ms < limit, `search by words, ${name}: ${ms} ms`, `${ms} ms; ${String(r).slice(0, 200)}`); }
const rss = Number(String((await import('node:child_process')).execFileSync('ps', ['-o', 'rss=', '-p', String(s.pid)])).trim()) / 1024;
ok(rss < 900, `the connector uses ${Math.round(rss)} MB of memory after all this`);
await s.stop();
done();
