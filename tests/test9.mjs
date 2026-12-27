// Suite 9: bringing down what Mail has not downloaded (1.1.0).
// The real connector on a made-up store, with the stand-in for Mail, which brings a message down when it is asked
// for its source: at once, late, never, with a refusal, or (a fault Mail must not have) marking it read.
//   A  the reading tools ask Mail to bring a message down, only where they may, and say so
//   B  what can go wrong: Mail closed, a refusal, a file that never comes, a read mark that changed
//   C  the original of a forward
//   D  the catch-up: a count that asks Mail nothing, then in the background on the user's yes; stopping; the status
//   E  the catch-up with nobody watching (1.1.1): a message the check does not accept is skipped; one slow answer
//      is waited out and the message asked for once more; after three waits within an hour it stops
//   F  a message whose Message-ID Mail answers wrongly (1.1.1, finding 26): an Outlook forward is taken when its own
//      header holds the expected Message-ID, and said so in the log; otherwise it is still refused
import fs from 'node:fs';
import path from 'node:path';
import { freshStore, start, sleep, judge, addPlain } from './lib/env.mjs';

const { ok, done } = judge('test9');
const made = freshStore('t9');
const A = made.facts.accounts.A;
// A message Mail lists but has not downloaded: in Mail's index, with no file on this Mac.
const missing = async (id, extra = {}) => {
  await addPlain(made, { id, subject: `Not here ${id}`, text: `the stand-in writes its own text`, date: '2026-09-10T10:00:00Z', ...extra });
  const dir = path.join(made.vdir, A, 'INBOX.mbox'); const f = fs.readdirSync(dir, { recursive: true }).map((n) => path.join(dir, n)).find((x) => x.endsWith(`${path.sep}${id}.emlx`)); fs.rmSync(f);
};
const unread = async (id) => { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000'); db.prepare('UPDATE messages SET read = 0 WHERE ROWID = ?').run(id); db.close(); };
const readOf = async (id) => { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(made.indexFile, { readOnly: true }); try { return db.prepare('SELECT read, flagged FROM messages WHERE ROWID = ?').get(id); } finally { db.close(); } };
for (const id of [8101, 8102, 8103, 8104, 8105, 8106]) await missing(id);
await unread(8104); await unread(8106);
let s = await start(made, { MAILFILES_REQUEST_SECONDS: '12' });
const si = made.standIns; const call = s.call;
const fetches = () => si.calls().filter((c) => c.script === 'fetch-message');
const logText = async () => String(await call('mail_access_log', { lines: 200 }));

console.log('A. The reading tools ask Mail to bring a message down, only where they may, and say so');
{
  si.forget();
  const r0 = await call('mail_read_message', { id: 8101 });
  ok(/NOT ON THIS MAC/.test(r0) && /Mail Files did not ask Mail to download it: the self-check with Mail has not passed for the account "Alder Works"/.test(r0) && !fetches().length, 'before the self-check with Mail: not asked, and the reply says why', r0);
  const pf = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED\./m.test(pf), 'the self-check with Mail passes', pf.split('\n').filter((l) => l.startsWith('FAIL')).join(' | ') || pf.slice(0, 200));
  si.mail({ fetch: 'ok' }); si.forget();
  const before = await readOf(8101);
  const r1 = await call('mail_read_message', { id: 8101 });
  const f = fetches();
  ok(/^It was not on this Mac: Mail Files asked Mail to download it \(by asking Mail for the message's source, which changes nothing\), and read it once it was here \(\d+\.\d s\)\./.test(r1) && /FETCHEDWORD8101/.test(r1) && !/NOT ON THIS MAC/.test(r1),
    'a message that is not on this Mac: Mail is asked for it, and it is read from disk once here; the reply says so', r1.slice(0, 300));
  ok(f.length === 1 && f[0].args[0] === A && f[0].args[1] === 'INBOX' && f[0].args[2] === '8101' && f[0].args[3] === '<m8101@elsewhere.example>' && f[0].args[4] === 'Not here 8101', 'one request, naming the very message (account, mailbox, number, Message-ID, subject)', JSON.stringify(f));
  ok(JSON.stringify(await readOf(8101)) === JSON.stringify(before), 'its read mark and flag are as they were');
  ok(/\| FETCH +\| #8101 Not here 8101 \| Alder Works\/INBOX; fetched; \d+\.\d s; for mail_read_message/.test(await logText()), 'a FETCH line in the access log: the message, its mailbox, how long, for which tool');
  si.forget();
  const r2 = await call('mail_read_message', { id: 8101 });
  ok(!fetches().length && !/It was not on this Mac/.test(r2) && /FETCHEDWORD8101/.test(r2), 'once it is here, Mail is not asked again');
  si.mail({ fetch: 'late', fetchMs: 2500 }); si.forget();
  const r3 = await call('mail_list_attachments', { ids: [8102] }); const r4 = await call('mail_save_attachments', { ids: [8102], to: 'Downloads' });
  ok(/NOT ON THIS MAC/.test(r3) && fetches().length === 1 && /It was not on this Mac: Mail Files asked Mail to download it[^\n]*\((2|3|4)\.\d s\)/.test(r4) && /saved/i.test(r4),
    'the list of attachments does not fetch; saving does, and waits for a file that comes late', `${r3.slice(0, 120)} / ${r4.slice(0, 300)}`);
  si.mail({ fetch: 'ok' }); si.forget();
  const t = await call('mail_read_thread', { id: 8103 });
  ok(/^#8103: It was not on this Mac/m.test(t) && /FETCHEDWORD8103/.test(t), 'a thread: the message brought down, and the reply says which', t.slice(0, 300));
}

console.log('B. What can go wrong: Mail closed, a refusal, a file that never comes, a read mark that changed');
{
  si.mail({ running: false }); si.forget();
  const c = await call('mail_read_message', { id: 8105 });
  ok(/NOT ON THIS MAC/.test(c) && /Mail is not open, so it could not be asked to download it \(Mail Files never starts Mail\)/.test(c) && !fetches().length, 'Mail closed: nothing asked, Mail not started, and the reply says so', c.slice(-300));
  si.mail({ running: true, fetch: '' }); si.forget();
  const r = await call('mail_read_message', { id: 8105 });
  ok(/NOT ON THIS MAC/.test(r) && /Mail was asked to download it and answered with an error: .*made-up refusal/.test(r) && /\| FETCH +\| #8105 [^|]*\| Alder Works\/INBOX; NOT fetched: /.test(await logText()), 'a refusal: said, and written in the access log', r.slice(-300));
  si.mail({ fetch: 'never' }); si.forget();
  const t0 = Date.now(); const n = await call('mail_read_message', { id: 8105 }); const took = Date.now() - t0;
  ok(/NOT ON THIS MAC/.test(n) && /Mail was asked to download it and has not finished\. Ask again in a minute\./.test(n) && took < 12_000, `a file that never comes: waited for within the time of the request (${(took / 1000).toFixed(1)} s, the request given 12 s here), then "ask again in a minute"; never a made-up text`, n.slice(-300));
  si.mail({ fetch: 'marks' }); si.forget();
  const mk = await call('mail_read_message', { id: 8104 });
  ok(/Mail CHANGED the read mark \(from unread to read\) while it downloaded the message\./.test(mk) && /Mail CHANGED the read mark/.test(await logText()), 'a read mark that changed (which Mail must not do): said plainly, and in the log', mk.slice(0, 300));
  // (1.1.1, point 3, finding 26) A refusal "Mail keeps another message under that number": both sides are
  // written into the access log, what the connector expected and what Mail gave, for every script that checks.
  si.mail({ fetch: 'ok', numbers: { 8105: 8102 } }); si.forget();
  const ns = await call('mail_read_message', { id: 8105 });
  const side = (script, n, other) => new RegExp(`\\| NOT SAME \\| #${n} +\\| ${script} in Alder Works/INBOX; expected: Message-ID <[^>]+>, subject "Not here ${n}", received 20\\d\\d-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d; Mail gave: number ${n}, Message-ID <[^>]+>, subject "Not here ${other}", received 20\\d\\d-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d`);
  ok(/NOT ON THIS MAC/.test(ns) && /Mail keeps another message under that number/.test(ns) && side('fetch-message', 8105, 8102).test(await logText()), 'a refusal because Mail keeps another message under the number: both sides in the access log, what was expected and what Mail gave', (await logText()).split('\n').filter((l) => /NOT SAME|#8105/.test(l)).slice(-2).join(' / '));
  const flag = await call('mail_set_status', { ids: [8105], flagged: true });
  ok(flag.isError && /Under the number 8105, Mail keeps another message/.test(flag) && side('set-status', 8105, 8102).test(await logText()) && (await readOf(8102)).flagged === 0 && (await readOf(8105)).flagged === 0, '... so too for a flag: refused, neither message flagged, both sides in the log', String(flag).slice(0, 200));
  si.mail({ numbers: {} });
}

console.log('C. The original of a forward');
{
  si.mail({ fetch: 'ok' }); si.forget();
  const fw = await call('mail_create_draft', { kind: 'forward', message: 8106, to: 'a@b.example', body: 'For your file.' });
  ok(/^Forward draft created/m.test(fw) && /^The original: It was not on this Mac: Mail Files asked Mail to download it/m.test(fw) && fetches().length === 1 && si.calls().some((c) => c.script === 'draft-new'), 'a forward of a message Mail has not downloaded: it is brought down first, then the draft is made', fw.slice(0, 400));
  ok(JSON.stringify(await readOf(8106)) === JSON.stringify({ read: 0, flagged: 0 }), '... and it stays unread');
}

console.log('D. The catch-up: a count that asks Mail nothing, then in the background on the user\'s yes; the status');
{
  await s.stop();
  for (let i = 0; i < 53; i++) await missing(8200 + i, { date: new Date(Date.parse('2025-06-01T10:00:00Z') + i * 3600_000).toISOString() });
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '50' });
  const st = async () => String(await s.call('mail_connector_status'));
  const until = async (test, ms = 30_000) => { const end = Date.now() + ms; for (;;) { if (await test()) return true; if (Date.now() > end) return false; await sleep(200); } };
  ok(/How many messages are not on this Mac now \(the line above counts what the index found when it read them\): mail_fetch_missing counts them, asking Mail nothing\./.test(await st()), 'the status says what its count is, and where the count of now is had');
  si.mail({ fetch: 'ok' }); si.forget();
  const pv = String(await s.call('mail_fetch_missing', {}));
  const tok = (/confirm_token "([0-9a-f]+)"/.exec(pv) || [])[1];
  const total = Number((/Not on this Mac: (\d+) messages\./.exec(pv) || [])[1]); const parts = Number((/only in part \(some attachments not here\): (\d+)/.exec(pv) || [])[1]);
  ok(/^COUNT \(Mail was asked nothing\)\./.test(pv) && total >= 54 && parts >= 1 && /By account:\n {2}Alder Works: 54 not here, 0 in part/.test(pv) && /\n {2}2025: 53 not here, 0 in part/.test(pv) && !/Deleted Messages|Junk/.test(pv) && !si.calls().length && tok,
    'the count: per account, mailbox and year, Trash and Junk left out, Mail asked nothing; a token', pv.slice(0, 500));
  ok(new RegExp(`Not on this Mac now, as mail_fetch_missing counted at .+: ${total} messages, and ${parts} messages? only in part\\.`).test(await st()), 'the status shows that count');
  ok((await s.call('mail_fetch_missing', { confirm_token: 'abcdef123456' })).isError && !fetches().length, 'without the right token nothing is fetched');
  const go = String(await s.call('mail_fetch_missing', { confirm_token: tok }));
  ok(/^Started in the background: \d+ messages to bring down, one at a time, newest first\./.test(go) && /stop set to true stops it/.test(go), 'with the token: started in the background, and the reply says how to follow and stop it', go);
  ok(await until(async () => /^ {2}The catch-up of .+ ended at .+: \d+ messages brought down, 0 messages asked of Mail and not here in time, of \d+\. Done\.$/m.test(await st()), 120_000), 'it runs to its end by itself, and the status says so', (await st()).split('\n').filter((l) => /catch-up/.test(l)).join(' | '));
  const n = fetches().length;
  ok(n === total + parts && /^Every message of the covered mailboxes is on this Mac in full\. Nothing to bring down\./.test(String(await s.call('mail_fetch_missing', {}))), `every missing message was brought down (${n})`);
  { const order = fetches().map((c) => Number(c.args[2])).filter((x) => x >= 8200 && x < 8300); ok(order.length === 53 && order.every((x, i) => i === 0 || x < order[i - 1]), 'newest first', order.slice(0, 5).join(' ')); }
  // Stopped when asked; another request to Mail goes first meanwhile.
  await s.stop();
  for (let i = 0; i < 12; i++) await missing(8300 + i);
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '50' });
  si.mail({ fetch: 'ok', fetchSlowMs: 700 }); si.forget();
  const tok2 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok2 });
  await until(async () => fetches().length >= 2, 10_000);
  const again = String(await s.call('mail_fetch_missing', { confirm_token: tok2 }));
  const t0 = Date.now(); const mk = await s.call('mail_set_status', { ids: [101], flagged: true }); const waited = Date.now() - t0;
  await until(async () => si.calls().findIndex((c) => c.script === 'set-status') < si.calls().length - 1, 5000);
  ok(!mk.isError && waited < 3000 && si.calls().findIndex((c) => c.script === 'set-status') < si.calls().length - 1, `another request to Mail goes first: it waited ${(waited / 1000).toFixed(1)} s, at most for the message the catch-up was at, and the catch-up went on after it`, String(mk).slice(0, 120));
  ok(/^A catch-up is running already; nothing more was started\./.test(again), 'a second start while one runs: nothing more is started', again);
  const stop = String(await s.call('mail_fetch_missing', { stop: true }));
  ok(/^The catch-up stops after the message it is at\./.test(stop), 'told to stop: it says it stops after the message it is at', stop);
  ok(await until(async () => /The catch-up of .+ ended at .+ Stopped when asked to\.$/m.test(await st()), 10_000) && fetches().length < 12, `it stops (${fetches().length} of 12 brought down), and the status says why`);
  // At the first sign of trouble it stops by itself.
  si.mail({ fetch: '', fetchSlowMs: 0 }); si.forget();
  const tok3 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok3 });
  ok(await until(async () => /The catch-up of .+ ended at .+ STOPPED at #\d+: Mail was asked to download it and answered with an error/m.test(await st()), 10_000) && fetches().length === 1, 'at the first sign of trouble it stops by itself, asks nothing more, and the status says why');
  const lg = String(await s.call('mail_access_log', { lines: 300 }));
  ok(/\| FETCH +\| catch-up +\| started in the background on the user's yes: \d+ message\(s\) to bring down/.test(lg) && /\| FETCH +\| catch-up +\| asked to stop/.test(lg) && /\| FETCH +\| catch-up +\| ended: /.test(lg) && /\| FETCH +\| count +\| \d+ not on this Mac, \d+ in part; Mail asked nothing/.test(lg), 'the count, the start, the stop and the end of each catch-up have their lines in the access log');
}
console.log('E. The catch-up with nobody watching (1.1.1, points 5 and 6): a message the check does not accept is skipped');
{
  await s.stop();
  for (let i = 0; i < 5; i++) await missing(8400 + i);
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12', MAILFILES_CATCHUP_WAIT_SECONDS: '2' });
  const st = async () => String(await s.call('mail_connector_status'));
  const until = async (test, ms = 30_000) => { const end = Date.now() + ms; for (;;) { if (await test()) return true; if (Date.now() > end) return false; await sleep(200); } };
  const lineOf = async () => (await st()).split('\n').filter((l) => /catch-up/.test(l)).join(' | ');
  // In this "Mail" the number 8403 belongs to another message: the identity check refuses it every time.
  si.mail({ fetch: 'ok', fetchSlowMs: 0, numbers: { 8403: 8402 } }); si.forget();
  const tok = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok });
  const ended = await until(async () => /The catch-up of .+ ended at /.test(await st()), 60_000);
  const asked = fetches().map((c) => Number(c.args[2]));
  ok(ended && /The catch-up of .+ ended at .+: \d+ messages brought down, 0 messages asked of Mail and not here in time, of \d+, 1 message skipped because Mail keeps another message under its number \(#8403\)\. Done\.$/m.test(await st()) && [8400, 8401, 8402, 8404].every((n) => asked.includes(n)) && asked.filter((n) => n === 8403).length === 1,
    'a message the check does not accept: left untouched, counted as skipped with its number, and the catch-up goes on to its end', await lineOf());
  const lg = String(await s.call('mail_access_log', { lines: 300 }));
  ok(/\| NOT SAME \| #8403 +\| fetch-message in Alder Works\/INBOX; expected: .+; Mail gave: number 8403, Message-ID <m8402@/.test(lg) && /\| FETCH +\| catch-up +\| #8403 skipped: Mail keeps another message under that number; the catch-up goes on/.test(lg) && /\| FETCH +\| catch-up +\| ended: .+1 skipped/.test(lg),
    '... and the log has both sides, the skip and the count at the end', lg.split('\n').filter((l) => /8403|ended/.test(l)).slice(-3).join(' / '));
  si.mail({ numbers: {} });
  // (point 6) One slow answer from Mail: a line in the log, a wait (5 minutes; 2 seconds here), and that
  // message asked for once more. Slow again: it stops.
  await s.stop();
  for (let i = 0; i < 3; i++) await missing(8410 + i);
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12', MAILFILES_CATCHUP_WAIT_SECONDS: '2' });
  si.mail({ fetch: 'ok', fetchBusy: { 8411: 1 } }); si.forget();
  const tok2 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok2 });
  const ended2 = await until(async () => /The catch-up of .+ ended at /.test(await st()), 90_000);
  const asked2 = fetches().map((c) => Number(c.args[2]));
  const lg2 = String(await s.call('mail_access_log', { lines: 300 }));
  ok(ended2 && /The catch-up of .+ ended at .+: (\d+) messages brought down, 0 messages asked of Mail and not here in time, of \1, 1 wait of 2 seconds after a slow answer from Mail\. Done\.$/m.test(await st()) && asked2.filter((n) => n === 8411).length === 2 && /\| FETCH +\| catch-up +\| Mail did not answer in time for #8411; waiting 2 seconds, then asking for it once more/.test(lg2),
    'one slow answer from Mail: a line in the log, a wait, the same message asked for once more, and the catch-up goes on to its end', `${await lineOf()} / asked for #8411: ${asked2.filter((n) => n === 8411).length} times`);
  await s.stop();
  for (let i = 0; i < 3; i++) await missing(8420 + i);
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12', MAILFILES_CATCHUP_WAIT_SECONDS: '2' });
  si.mail({ fetch: 'ok', fetchBusy: { 8421: 2 } }); si.forget();
  const tok3 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok3 });
  const ended3 = await until(async () => /The catch-up of .+ ended at /.test(await st()), 90_000);
  const asked3 = fetches().map((c) => Number(c.args[2]));
  ok(ended3 && /The catch-up of .+ ended at .+ STOPPED at #8421: Mail did not answer in time twice, 2 seconds apart\./m.test(await st()) && asked3.filter((n) => n === 8421).length === 2 && asked3[asked3.length - 1] === 8421,
    'slow again after the wait: it stops there, asks nothing more, and the status says why', `${await lineOf()} / asked: ${asked3.join(' ')}`);
  si.mail({ fetchBusy: {} });
  // (the decision of 1 December) After three waits within one hour the catch-up stops, once the third message has
  // been asked for again, and says how many waits there were.
  await s.stop();
  for (let i = 0; i < 5; i++) await missing(8430 + i, { date: `2026-09-12T10:0${i}:00Z` });
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12', MAILFILES_CATCHUP_WAIT_SECONDS: '2' });
  si.mail({ fetch: 'ok', fetchBusy: { 8434: 1, 8433: 1, 8432: 1 } }); si.forget();
  const tok4 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok4 });
  const ended4 = await until(async () => /The catch-up of .+ ended at /.test(await st()), 120_000);
  const asked4 = fetches().map((c) => Number(c.args[2]));
  const lg4 = String(await s.call('mail_access_log', { lines: 300 }));
  ok(ended4 && /The catch-up of .+ ended at .+: 3 messages brought down, .+, 3 waits of 2 seconds after a slow answer from Mail\. STOPPED after #8432: Mail was slow to answer 3 times within an hour, and the catch-up waited 2 seconds each time\./m.test(await st())
    && [8434, 8433, 8432].every((n) => asked4.filter((x) => x === n).length === 2) && !asked4.includes(8431) && !asked4.includes(8430) && /\| FETCH +\| catch-up +\| ended: 3 brought down, .+3 wait\(s\) after a slow answer/.test(lg4),
    'three waits within an hour: the catch-up stops after the third message has been asked for again, asks nothing more, and the status and the log say how many waits there were', `${await lineOf()} / asked: ${asked4.join(' ')}`);
  si.mail({ fetchBusy: {} });
}

console.log('F. A message whose Message-ID Mail answers wrongly (1.1.1, finding 26, point 2)');
{
  // For some forwards written in Outlook, Mail's scripting answers the Message-ID of the forwarded message, while
  // the message's own header and Mail's index hold the forward's (points 1 and 2, 1 December 2026).
  await s.stop();
  for (const id of [8501, 8502, 8503, 8504]) await addPlain(made, { id, subject: `FW: Forward ${id}`, text: 'a made-up forward', date: '2026-09-11T10:00:00Z' });
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12' });
  si.mail({ running: true, numbers: { 8503: 8504 }, givesId: { 8501: '<orig-8501@elsewhere.example>', 8502: '<orig-8502@elsewhere.example>', 8503: '<orig-8503@elsewhere.example>' }, headerIds: { 8502: '<other-8502@elsewhere.example>' } }); si.forget();
  const a = await s.call('mail_set_status', { ids: [8501], flagged: true });
  const b = await s.call('mail_set_status', { ids: [8502], flagged: true });
  const c = await s.call('mail_set_status', { ids: [8503], flagged: true });
  const lg = String(await s.call('mail_access_log', { lines: 300 }));
  ok(!a.isError && (await readOf(8501)).flagged === 1 && /\| SAME BY HEADER \| #8501 +\| set-status in Alder Works\/INBOX; Mail answered Message-ID <orig-8501@elsewhere\.example>, but the message's own header holds <[^>]+>, the one expected, so it was taken as this message \(finding 26\)/.test(lg)
    && b.isError && /Under the number 8502, Mail keeps another message/.test(b) && (await readOf(8502)).flagged === 0
    && c.isError && /Under the number 8503, Mail keeps another message/.test(c) && (await readOf(8503)).flagged === 0 && (await readOf(8504)).flagged === 0
    && !/SAME BY HEADER \| #850[23]/.test(lg),
    'Mail answers another Message-ID: the message is taken when its own header holds the expected one, and the log says so; refused when the header holds another, or when Mail keeps another message under the number', `${String(a).slice(0, 80)} / ${String(b).slice(0, 60)} / ${String(c).slice(0, 60)} / ${lg.split('\n').filter((l) => /850[1-4]/.test(l)).slice(-4).join(' / ')}`);
  si.mail({ numbers: {}, givesId: {}, headerIds: {} });
}

console.log('G. The catch-up stops after 20 skips in a row, and gives way while a window is open (1.4.0, Part 2 item 4)');
{
  await s.stop();
  const many = Array.from({ length: 21 }, (_, i) => 8600 + i);
  for (const id of many) await missing(id, { date: '2026-09-12T10:00:00Z' });
  s = await start(made, { MAILFILES_REQUEST_SECONDS: '12', MAILFILES_WINDOW_SECONDS: '4' });
  const st = async () => String(await s.call('mail_connector_status'));
  const until = async (test, ms = 30_000) => { const end = Date.now() + ms; for (;;) { if (await test()) return true; if (Date.now() > end) return false; await sleep(200); } };
  // In this "Mail" every number of 8600 to 8620 belongs to another message: the check refuses each.
  si.mail({ fetch: 'ok', fetchSlowMs: 0, numbers: Object.fromEntries(many.map((n) => [n, 8402])) }); si.forget();
  const tok = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok });
  const ended = await until(async () => /The catch-up of .+ ended at /.test(await st()), 90_000);
  const asked = fetches().map((c) => Number(c.args[2])).filter((n) => n >= 8600);
  ok(ended && /The catch-up of .+ ended at .+ STOPPED after #86\d\d: 20 messages in a row were skipped because Mail keeps another message under their numbers\. Mail may have renumbered its messages/.test(await st()) && asked.length === 20,
    `20 skips in a row: the catch-up stops, asks for no 21st, and says that Mail may have renumbered its messages (${asked.length} asked)`, (await st()).split('\n').filter((l) => /catch-up/.test(l)).join(' | '));
  si.mail({ numbers: {} });
  // While a window of the connector is open on the Mac the catch-up asks Mail nothing; afterwards it goes on.
  for (const id of [8701, 8702, 8703, 8704, 8705, 8706]) await missing(id, { date: '2026-09-13T10:00:00Z' });
  si.mail({ fetch: 'ok', fetchSlowMs: 300 }); si.forget(); si.answer('wait');
  const tok2 = (/confirm_token "([0-9a-f]+)"/.exec(String(await s.call('mail_fetch_missing', {}))) || [])[1];
  await s.call('mail_fetch_missing', { confirm_token: tok2 });
  await until(async () => fetches().length >= 1, 10_000);
  const pre = String(await s.call('mail_delete_messages', { ids: [8501] }));
  const del = await s.call('mail_delete_messages', { ids: [8501], confirm_token: (/confirm_token "([0-9a-f]+)"/.exec(pre) || [])[1] });
  const shown = si.windows().map((w) => w.at).pop() || 0;
  const during = fetches().filter((c) => c.at > shown + 1000 && c.at < shown + 3500).length;
  const ended2 = await until(async () => /The catch-up of .+ ended at .+ Done\.$/m.test(await st()), 60_000);
  ok(del.isError && shown > 0 && during === 0 && ended2 && fetches().length >= 6 && /\| FETCH +\| catch-up +\| waits while a window of the connector is open on the Mac/.test(String(await s.call('mail_access_log', { lines: 300 }))),
    `while a window of the connector is open the catch-up asks Mail nothing (${during} asked then), and goes on to its end after it (${fetches().length} asked)`, String(del).slice(0, 160));
  si.answer('yes');
}
await s.stop();
done();
