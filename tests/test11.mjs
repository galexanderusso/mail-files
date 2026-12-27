// Suite 11: drafts on the server and the credentials (1.4.0). The real connector and its parts, against the stand-ins:
// a made-up IMAP server for imap.gmail.com and imap.mail.me.com, a made-up Graph and Microsoft sign-in, a made-up
// Keychain in a file, a stand-in browser, the stand-ins for Mail and the window. No real server, no real Keychain, no
// real browser is ever reached: what this suite proves is the connector's side; how the real servers answer is proven
// only by the trials on real mail.
//   A  the parts alone: the message, the door to the network, the listener, the Keychain in parts, IMAP
//   B  an app password set in the window on the Mac (iCloud, Google), never in the chat, the log or a command line
//   C  drafts by IMAP: new, reply, reply to all, forward; read back; Mail asked nothing; what can go wrong
//   D  the Microsoft sign-in and drafts through Graph
//   F  folders on the Exchange account through Graph: made, made inside, renamed, deleted when empty; Mail asked nothing
//   E  forgetting a credential: back to Mail's scripting
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { freshStore, start, judge, addPlain, part, sleep } from './lib/env.mjs';
import { startImap } from './lib/fake-imap.mjs';
import { startGraph } from './lib/fake-graph.mjs';

const { ok, done } = judge('test11');
const { DatabaseSync } = await import('node:sqlite');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const made = freshStore('t11');
const A = made.facts.accounts.A; const B = made.facts.accounts.B;
const GG = 'D1B2C3D4-5555-4EEE-8EEE-000000000005'; const IC = 'E1B2C3D4-6666-4FFF-8FFF-000000000006';
const G_USER = 'g.tester@gmail.example'; const I_USER = 'g.tester@icloud.example'; const X_USER = made.facts.me.B;
const G_PASS = 'abcdefghijklmnop'; const I_PASS = 'abcd-efgh-ijkl-mnop';
const url = (acc, scheme, p) => `${scheme}://${acc}/${p.split('/').map(encodeURIComponent).join('/')}`;
const boxIds = {};
{
  const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
  const add = (acc, scheme, p) => (boxIds[`${acc}/${p}`] = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(url(acc, scheme, p)).lastInsertRowid));
  for (const p of ['INBOX', '[Gmail]/All Mail', '[Gmail]/Sent Mail', '[Gmail]/Drafts']) add(GG, 'imap', p);
  for (const p of ['INBOX', 'Sent Messages', 'Drafts']) add(IC, 'imap', p);
  add('local', 'local', 'Kept on this Mac'); // "On My Mac", for the rule that no draft is written from it
  // Exchange folders the made-up Graph knows by the same identifiers Mail's index holds for them.
  for (const p of ['Graph parent', 'Graph empty', 'Graph full', 'Graph busy']) { const id = add(B, 'ews', p); db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-t11-${id}`, id, 'made-up-sync-state'); }
  { const id = add(B, 'ews', 'Send Later'); db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-t11-${id}`, id, 'made-up-sync-state'); }
  // The inbox's identifier as Mail keeps it ("+" and "/"), which Graph writes otherwise ("_" and "-").
  db.prepare('UPDATE ews_folders SET folder_id = ? WHERE mailbox_id = (SELECT ROWID FROM mailboxes WHERE url = ?)').run('AAMkAG/made+up/inbox=', url(B, 'ews', 'INBOX'));
  db.close();
  const adb = new DatabaseSync(made.accountsFile);
  adb.exec(`INSERT INTO ZACCOUNT VALUES (5, 1, NULL, 7, '${GG}', 'Gmail made up', '${G_USER}'); INSERT INTO ZACCOUNT VALUES (6, 1, NULL, 7, '${IC}', 'iCloud made up', '${I_USER}'); INSERT INTO Z_2ENABLEDDATACLASSES VALUES (5, 2), (6, 2);`);
  adb.close();
}
await addPlain(made, { account: GG, id: 9902, subject: 'In the Google inbox', text: 'A made-up message in the Google inbox.\nSecond line.', from: ['Ana Souza', 'ana@elsewhere.example'] });
await addPlain(made, { account: IC, id: 9903, subject: 'In the iCloud inbox', text: 'A made-up message in the iCloud inbox.', from: ['Bruno Lima', 'bruno@elsewhere.example'], attachmentName: 'offer.pdf' });
await addPlain(made, { account: IC, id: 9905, subject: 'To several on iCloud', text: 'A made-up message to the user\'s two addresses and others.', from: ['Fabio Reis', 'fabio@elsewhere.example'], to: [['G Tester', I_USER], ['G Tester', 'g.tester.alias@icloud.example'], ['Dora Melo', 'dora@elsewhere.example']], cc: [['Eva Lopes', 'eva@elsewhere.example']] });
await addPlain(made, { account: B, id: 9904, subject: 'On the Exchange account', text: 'A made-up message on Exchange.', from: ['Carla Dias', 'carla@elsewhere.example'] });
await addPlain(made, { account: B, mailbox: 'Send Later', id: 9906, subject: 'Goes out on Tuesday', text: 'A made-up scheduled message.', from: ['G Tester', X_USER], to: [['Dora Melo', 'dora@elsewhere.example']] });
// (1.4.0) Older sent mail under another name than the one set in Mail: on Exchange, and on iCloud where Mail has no name set.
await addPlain(made, { account: IC, mailbox: 'Sent Messages', id: 9907, subject: 'Sent long ago', text: 'A made-up older letter.', from: ['Gil Oldname', I_USER], to: [['Dora Melo', 'dora@elsewhere.example']] });
fs.writeFileSync(path.join(made.home, 'Downloads', 'report.pdf'), Buffer.from('%PDF-1.4 made up report'));
fs.writeFileSync(path.join(made.home, 'Downloads', 'big.bin'), crypto.randomBytes(3_200_000));

// The stand-in servers.
const imapUsers = { [G_USER]: { pass: G_PASS, folders: [['INBOX', []], ['[Gmail]/All Mail', ['\\All']], ['[Gmail]/Drafts', ['\\Drafts']], ['[Gmail]/Sent Mail', ['\\Sent']]] }, [I_USER.split('@')[0]]: { pass: I_PASS, folders: [['INBOX', []], ['Drafts', ['\\Drafts']], ['Sent Messages', ['\\Sent']]] } };
const gmail = await startImap({ users: imapUsers }); const icloud = await startImap({ users: imapUsers });
const exFolders = ['Graph parent', 'Graph empty', 'Graph full', 'Graph busy'].map((n) => ({ id: `AAMkAG-made-up-t11-${boxIds[`${B}/${n}`]}`, name: n, total: n === 'Graph full' ? 3 : 0 }));
exFolders.push({ id: 'AAMkAG-made-up-t11-server-only', name: 'On the server only', parent: exFolders[0].id }); // Mail's index does not hold it yet
const graph = await startGraph({ user: X_USER, folders: exFolders });
const APP = '11111111-2222-4333-8444-555555555555'; const TENANT = '66666666-7777-4888-9999-000000000000';
const HOSTS = JSON.stringify({ 'imap.gmail.com': gmail.port, 'imap.mail.me.com': icloud.port, 'graph.microsoft.com': graph.port, 'login.microsoftonline.com': graph.port });
const f = (n) => path.join(made.base, n);
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const secrets = (...list) => fs.writeFileSync(f('window-secrets.txt'), list.join('\n'));

console.log('A. The parts alone');
{
  // The parts read their test settings when they are loaded: these are the same the connector gets.
  Object.assign(process.env, { MAILFILES_MAIL_ROOT: made.mailFolder, MAILFILES_ACCOUNTS_DB: made.accountsFile, MAILFILES_DATA_DIR: made.data, MAILFILES_HOME_DIR: made.home, MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_TEST_CA: path.join(HERE, 'fixtures', 'tls', 'servers.crt'), MAILFILES_KEYCHAIN_CMD: JSON.stringify([process.execPath, path.join(HERE, 'lib', 'keychain-as-told.mjs')]), KEYCHAIN_FILE: f('keychain-parts.json'), KEYCHAIN_CALLS: f('keychain-parts-calls.jsonl') });
  const { composeDraft, quotable } = await part('lib/compose.js');
  const { readContent } = await part('lib/content.js');
  const c = composeDraft({ from: { name: 'Alex Tester', address: G_USER }, to: [{ name: 'Ana Souza', address: 'ana@elsewhere.example' }], cc: [{ address: 'copy@elsewhere.example' }], subject: 'Offer for São Paulo, two blanks:  here', text: 'Dear Ana,\n\nthe offer is attached. Ünïcödé text.\n\nRegards', files: [{ name: 'Oferta São Paulo.pdf', bytes: Buffer.from('%PDF-1.4 x'.repeat(50)) }], messageId: '<fixed@gmail.example>' });
  const raw = c.bytes; const txt = raw.toString('latin1');
  ok([...raw].every((b) => b < 128) && !/[^\r]\n/.test(txt) && txt.split('\r\n').every((l) => l.length <= 998), 'the message is 7-bit, with CRLF line ends and no line longer than the standard allows (point 1)');
  const back = readContent(raw);
  ok(back.subject === 'Offer for São Paulo, two blanks: here' && back.from.length === 1 && back.from[0].address === G_USER && back.to[0].address === 'ana@elsewhere.example' && back.cc[0].address === 'copy@elsewhere.example' && back.messageId === '<fixed@gmail.example>', 'read back: the subject in its own letters, From set to the account\'s own address, To, Cc, the Message-ID', JSON.stringify({ s: back.subject, f: back.from }));
  ok(back.text.startsWith('Dear Ana,\n\nthe offer is attached. Ünïcödé text.') && !/^>/m.test(back.text), 'the text read back is the text given, at quote level 0, with no empty first line', back.text.slice(0, 80));
  ok(/font-family: Tahoma; font-size: 15px;/.test(txt.replace(/=\r\n/g, '')) && !/signature|--\s*\r\n/i.test(back.text), 'the formatted part is in Tahoma 15, and no signature is added');
  ok(back.attachments.length === 1 && back.attachments[0].name === 'Oferta São Paulo.pdf' && back.attachments[0].size === 500, 'the attachment, its name in its own letters and its bytes whole');
  // (1.4.0-rc.4, finding f) The two marks of a draft of Mail's, and no other line of Mail's own.
  const marksOf = (b) => { const h = b.toString('latin1').split('\r\n\r\n')[0]; return { kind: (h.match(/^X-Uniform-Type-Identifier: com\.apple\.mail-draft$/gm) || []).length, id: (h.match(/^X-Universally-Unique-Identifier: ([0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12})$/m) || [])[1] || '', other: h.match(/^(X-(?!Uniform-Type-Identifier|Universally-Unique-Identifier)[^:]*|.*Apple Mail.*)/gim) || [] }; };
  const mk1 = marksOf(c.bytes); const mk2 = marksOf(composeDraft({ from: { address: G_USER }, to: [], subject: 'x', text: 'x' }).bytes);
  ok(mk1.kind === 1 && mk1.id && mk2.kind === 1 && mk2.id && mk1.id !== mk2.id && !mk1.other.length && /^MIME-Version: 1\.0$/m.test(txt.replace(/\r/g, '')), 'every draft carries the two marks Mail puts on its own drafts, the identifier made afresh for each, and no other line of Mail\'s (finding f)', JSON.stringify([mk1, mk2]));
  const r = composeDraft({ from: { address: I_USER }, to: [{ address: 'bruno@elsewhere.example' }], subject: 'Re: x', text: 'My answer.', quote: { line: 'On 1 May 2026, Bruno wrote:', text: 'Line one\n> an older quote', html: '<html><body><p>Line one</p><img src="cid:pic1@x"><script>bad()</script></body></html>' }, inReplyTo: '<o@x>', references: ['<a@x>', '<o@x>'] });
  const rt = readContent(r.bytes);
  ok(/^My answer\.\n\nOn 1 May 2026, Bruno wrote:\n\n> Line one\n> > an older quote$/.test(rt.text) && r.picturesLeft === 1, 'a reply: the user\'s text first, at level 0, then the original quoted once; a picture held inside the original is counted and left out (point 4)', rt.text);
  const rh = r.bytes.toString('latin1').replace(/=\r\n/g, '');
  ok((rh.match(/<blockquote type=3D"cite">/g) || []).length === 1 && !/bad\(\)|cid:/.test(rh) && /In-Reply-To: <o@x>/.test(rh) && /References: <a@x>\r\n <o@x>/.test(rh), 'its formatted part quotes the original once, without its scripts or pictures, and it carries In-Reply-To and References');
  ok(quotable('<p>x</p><img src="cid:a"><IMG SRC=\'cid:b\'>').left === 2, 'pictures held inside the message are counted in either spelling');
  // (1.4.0-rc.2, a cosmetic point) A forward without text of its own begins with the forwarded message, no empty lines.
  const fw = composeDraft({ from: { address: I_USER }, to: [{ address: 'dora@elsewhere.example' }], subject: 'Fwd: x', text: '', forward: { head: ['Begin forwarded message:', '', 'From: a@elsewhere.example'], text: 'The forwarded text.', html: '<html><body><p>The forwarded text.</p></body></html>' } });
  const fwh = fw.bytes.toString('latin1').replace(/=\r\n/g, '');
  ok(readContent(fw.bytes).text.startsWith('Begin forwarded message:') && /font-size: 15px;=22><blockquote type=3D=22cite=22>|font-size: 15px;"><blockquote type=3D"cite">/.test(fwh), 'a forward without text of its own begins with the forwarded message, in both parts, without empty lines above it', fwh.slice(fwh.indexOf('font-size: 15px'), fwh.indexOf('font-size: 15px') + 80));
  // (1.4.0-rc.2, point 2 of the check) The original's HTML is gone through once: time that grows with its size.
  for (const [what, html] of [['"<form " repeated', '<form '.repeat(32000)], ['"<body>" repeated', '<body>'.repeat(32000)], ['"<script " repeated, 1.3 MB', '<script '.repeat(170000)]]) {
    const t0 = performance.now(); const q = quotable(html); const ms = Math.round(performance.now() - t0);
    ok(ms < 600 && typeof q.html === 'string', `hostile HTML for the quote, ${what} (${html.length.toLocaleString('en')} characters): done in well under a second (point 2: 3.2 s before for the first)`, `${ms} ms`);
  }
  // (1.4.0-rc.3, point 1 of the check of rc.2) The same for pictures: text up to a ">" is tested once, and a ">" that
  // lies after the end of the body is not searched for again.
  for (const [what, html] of [['"<img " repeated, then one ">"', `${'<img '.repeat(128_000)}>`], ['"<img src=x " repeated, then one ">"', `${'<img src=x '.repeat(128_000)}>`], ['"<img " repeated up to the end of the body', `<body>${'<img '.repeat(250_000)}</body>`], ['"<form " repeated up to the end of the body', `<body>${'<form '.repeat(200_000)}</body>`]]) {
    const t0 = performance.now(); const q = quotable(html); const ms = Math.round(performance.now() - t0);
    ok(ms < 600 && typeof q.html === 'string' && q.left === 0, `pictures in the quote in one pass, ${what} (${html.length.toLocaleString('en')} characters): done in well under a second (the check of rc.2: 12 s and 80 s before for the first two)`, `${ms} ms`);
  }
  ok(JSON.stringify(quotable('<img <img src=x <img src="cid:a"> b <img src=y> <img <img src=cid:b>')) === JSON.stringify({ html: '[picture] b <img src=y> [picture]', left: 2 }), 'and what comes out is as before: a picture of the message named behind other openings is still found', JSON.stringify(quotable('<img <img src=x <img src="cid:a"> b <img src=y> <img <img src=cid:b>')));
  // (1.4.0-rc.3) A capital letter whose small form is longer (the Turkish dotted I): every place is found where it stands.
  const tr = quotable(`<html><body><p>${'\u0130'.repeat(30)}</p><script>bad()</script><p>B</p><img src="cid:x"><p>End</p></body></html>`);
  ok(tr.html === `<p>${'\u0130'.repeat(30)}</p><p>B</p>[picture]<p>End</p>` && tr.left === 1, 'an original with the Turkish dotted capital I: quoted letter for letter, its scripts and pictures left out', JSON.stringify(tr));
  const huge = `<html><body><p>${'word '.repeat(450_000)}</p></body></html>`;
  const qr = composeDraft({ from: { address: I_USER }, to: [{ address: 'bruno@elsewhere.example' }], subject: 'Re: huge', text: 'Short answer.', quote: { line: 'On 1 May 2026, Bruno wrote:', text: 'The plain text of the huge original.', html: huge } });
  const qh = qr.bytes.toString('latin1').replace(/=\r\n/g, '');
  ok(quotable(huge).tooBig && qr.quoteFromText && /The plain text of the huge original\./.test(qh) && !/word word word/.test(qh), 'an original whose formatted part is over 2 MB: the quote is made from its plain text (point 2)');
  const { serverLines } = await part('core/serverdraft.js');
  const sl = serverLines({ kind: 'reply', account: { name: 'iCloud made up' }, orig: { id: 1, subject: 'huge' }, fromTresorit: [] }, { m: { from: { address: I_USER }, subject: 'Re: huge', to: [], cc: [], bcc: [], attached: [], notOnMac: [] }, how: 'by IMAP', look: null, quoteFromText: true }, null).join('\n');
  ok(/The original's formatted part is larger than 2 MB, so the quote is made from its plain text, without its formatting\./.test(sl), 'and the reply says so');

  const net = await part('lib/net.js');
  const refused = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
  ok(/does not connect to "example\.com"/.test(await refused(() => net.connectTls('example.com', 993))) && /on port 993 only, not 143/.test(await refused(() => net.connectTls('imap.gmail.com', 143))) && /https only/.test(await refused(() => net.httpsRequest('http://graph.microsoft.com/v1.0/me/'))) && /does not connect to "elsewhere\.example"/.test(await refused(() => net.httpsRequest('https://elsewhere.example/v1.0/me/'))),
    'the door refuses another host, another port, and anything but https, before anything is opened');
  ok(/outside https:\/\/graph\.microsoft\.com\/v1\.0\/me\//.test(await refused(() => net.graphAddress('https://elsewhere.example/v1.0/me/x'))) && /outside/.test(await refused(() => net.graphAddress('https://graph.microsoft.com/beta/me/x'))) && /outside/.test(await refused(() => net.graphAddress('https://user@graph.microsoft.com/v1.0/me/x'))) && net.graphAddress('https://graph.microsoft.com/v1.0/me/mailFolders?$skip=2') === 'https://graph.microsoft.com/v1.0/me/mailFolders?$skip=2',
    'an address given back by Graph is followed only when it is Graph\'s own, under v1.0/me (point 5)');
  const wrong = await startImap({ users: imapUsers, cert: 'wrong' });
  process.env.MAILFILES_TEST_HOSTS = JSON.stringify({ 'imap.gmail.com': wrong.port });
  const net2 = await import(`${(await import('node:url')).pathToFileURL(path.join(path.dirname(path.dirname(process.env.SERVER)), 'server', 'lib', 'net.js')).href}?wrong`);
  process.env.MAILFILES_TEST_HOSTS = HOSTS;
  ok(/certificate of imap\.gmail\.com could not be checked/.test(await refused(() => net2.connectTls('imap.gmail.com', 993))) && wrong.state.commands.length === 0, 'a server whose certificate does not name the host is refused, and nothing is said to it');
  await wrong.close();
  const r302 = await net.httpsRequest('https://graph.microsoft.com/v1.0/me/redirect-me', { headers: { Authorization: 'Bearer x' } });
  ok(r302.status === 302 && graph.state.requests.filter((q) => q.path.includes('redirect')).length === 1 && !graph.state.requests.some((q) => q.host === 'elsewhere.example'), 'a redirect is not followed: the answer is taken as it comes, and nothing is asked again by itself');
  // The listener: the one path with the one state, a plain page, closed after the one answer.
  const http = await import('node:http');
  const get = (port, p) => new Promise((res) => { http.get({ host: '127.0.0.1', port, path: p }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', () => res({ status: 0 })); });
  const l = await net.listenOnce({ path: '/mail-files', state: 'S1', timeoutMs: 5000 });
  // (1.4.0-rc.2, fault 379) A connection that has sent part of a request is not idle, so the server's close alone keeps
  // it open: it must be closed with the rest after the one answer.
  const half = (await import('node:net')).connect(l.port, '127.0.0.1'); let halfClosed = false; half.on('close', () => { halfClosed = true; }); half.on('error', () => {});
  await new Promise((r) => half.on('connect', r)); half.write('GET /mail-files?state=S1 HTTP/1.1\r\nHost: 127.0.0.1\r\n');
  const w1 = await get(l.port, '/mail-files?code=x&state=WRONG'); const w2 = await get(l.port, '/other?code=x&state=S1'); const w3 = await get(l.port, '/mail-files?code=good&state=S1');
  const got = await l.result; const w4 = await get(l.port, '/mail-files?code=again&state=S1');
  ok(w1.status === 404 && w2.status === 404 && w3.status === 200 && /you can close this page/.test(w3.body) && got.code === 'good' && w4.status === 0, 'the sign-in listener answers only its one path with the matching state, shows a plain page, and is closed after that one answer (point 6)', JSON.stringify([w1.status, w2.status, w3.status, w4.status]));
  for (let k = 0; k < 20 && !halfClosed; k++) await new Promise((r) => setTimeout(r, 50));
  ok(halfClosed, 'a connection that has sent only part of a request is closed as well once the one answer has been given');
  half.destroy();
  const l2 = await net.listenOnce({ path: '/mail-files', state: 'S2', timeoutMs: 600 });
  ok((await l2.result) === null && (await get(l2.port, '/mail-files?state=S2')).status === 0, 'without an answer the listener closes by itself when its time is over');

  const kc = await part('lib/keychain.js');
  const long = `0.A${'xY9._-*!'.repeat(560)}`;
  let longErr = ''; try { await kc.setSecret('made-up@example.com', long); } catch (e) { longErr = e.message; }
  const calls = lines(f('keychain-parts-calls.jsonl'));
  ok((await kc.getSecret('made-up@example.com')) === long && calls.every((x) => !JSON.stringify(x.argv).includes('xY9')) && calls.filter((x) => x.cmd === '-i').reduce((n, x) => n + x.lines.length, 0) === 3 && !longErr, 'a secret as long as a Microsoft renewal token (4,483 characters) is kept in parts and read back whole; it is given on standard input only, never on a command line (point 7)', JSON.stringify(calls.map((x) => x.cmd)));
  await kc.removeSecret('made-up@example.com');
  const left = JSON.parse(fs.readFileSync(f('keychain-parts.json'), 'utf8'));
  ok(Object.keys(left).length === 0 && (await kc.getSecret('made-up@example.com')) === null, 'removing it removes every part');
  let msg = ''; try { await kc.setSecret('x@example.com', 'with "quote'); } catch (e) { msg = e.message; }
  ok(/holds characters Mail Files does not keep/.test(msg), 'a secret that could break out of its line is refused');
  // (1.4.0-rc.2, point 5 of the check) A new secret the Keychain fails to keep leaves the one kept before.
  process.env.KEYCHAIN_FAIL = f('keychain-fail.txt');
  await kc.setSecret('renew@example.com', long);
  const newer = `0.B${'zW8._-*!'.repeat(560)}`;
  fs.writeFileSync(f('keychain-fail.txt'), 'add');
  let m5 = ''; try { await kc.setSecret('renew@example.com', newer); } catch (e) { m5 = e.message; }
  fs.writeFileSync(f('keychain-fail.txt'), '');
  ok(/did not keep the new one; the one kept before is unchanged/.test(m5) && (await kc.getSecret('renew@example.com')) === long, 'a new renewal token the Keychain fails to keep: the one kept before is still there, whole (point 5)', m5);
  await kc.setSecret('renew@example.com', newer);
  const items = Object.keys(JSON.parse(fs.readFileSync(f('keychain-parts.json'), 'utf8'))).filter((k) => k.includes('renew@example.com'));
  ok((await kc.getSecret('renew@example.com')) === newer && items.length === 3, 'kept the next time, and the old parts removed after the switch', items.join(' | '));
  await kc.removeSecret('renew@example.com');
  ok(!Object.keys(JSON.parse(fs.readFileSync(f('keychain-parts.json'), 'utf8'))).some((k) => k.includes('renew@example.com')), 'and removed with all its parts');

  const { imapSession, IMAP_COMMANDS } = await part('lib/imap.js');
  const dl = () => Date.now() + 8000;
  gmail.state.commands.length = 0;
  const name = await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: dl() }, (s) => s.drafts());
  ok(name === '[Gmail]/Drafts' && gmail.state.commands.join('|') === `LOGIN ${G_USER} ***|M2 LIST "" "*"|M3 LOGOUT`, 'the Drafts folder is the one the server marks \\Drafts ([Gmail]/Drafts on Google), found with LIST only', gmail.state.commands.join('|'));
  // (1.4.0-rc.5, finding m) Not exactly one marked: the marks are asked for when the server offers that; then Mail's own choice.
  const look = async (mode, ofMail) => { gmail.state.mode = mode; gmail.state.commands.length = 0; let r; try { r = await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: dl() }, async (s) => ({ name: await s.drafts(ofMail), said: s.draftsSaid })); } catch (x) { r = { name: '', said: x.message }; } return { ...r, asked: gmail.state.commands.slice(1, -1).map((x) => x.replace(/^M\d+ /, '')).join('|') }; };
  const PLAIN = 'LIST "" "*"'; const MARKS = 'LIST "" "*" RETURN (SPECIAL-USE)';
  const m1 = await look('special-use', []);
  ok(m1.name === '[Gmail]/Drafts' && !m1.said && m1.asked === `${PLAIN}|CAPABILITY|${MARKS}`, 'no folder marked in the plain list, and the server offers SPECIAL-USE: the marks are asked for, and the one marked is taken (finding m)', JSON.stringify(m1));
  const m2 = await look('no-drafts', ['[Gmail]/Drafts']); const m3 = await look('special-none', ['[Gmail]/Drafts']); const m4 = await look('two-drafts', ['[Gmail]/Drafts']);
  ok(m2.name === '[Gmail]/Drafts' && m2.said === 'the folder "[Gmail]/Drafts" that Mail lists as this account\'s Drafts, because imap.gmail.com marks no folder as Drafts' && m2.asked === `${PLAIN}|CAPABILITY`, 'SPECIAL-USE not offered: the marks are not asked for, the folder Mail uses is taken, and it is said (finding m)', JSON.stringify(m2));
  const { draftsOfMail } = await part('core/credentials.js');
  ok(draftsOfMail({ mailboxes: [{ kind: 'drafts', path: 'Drafts', listed: true }, { kind: 'drafts', path: 'Old/Drafts', listed: false }, { kind: 'drafts', path: 'Not asked/Drafts', listed: null }, { kind: 'sent', path: 'Sent' }] }).join('|') === 'Drafts|Not asked/Drafts', 'a Drafts mailbox that Mail was seen not to show does not count as one Mail uses (finding m)');
  ok(m3.name === '[Gmail]/Drafts' && m3.said === m2.said && m3.asked === `${PLAIN}|CAPABILITY|${MARKS}` && m4.name === '[Gmail]/Drafts' && m4.said === 'the folder "[Gmail]/Drafts" that Mail lists as this account\'s Drafts, because imap.gmail.com marks 2 folders as Drafts', 'none marked even when asked, or two marked: the same (finding m)', `${JSON.stringify(m3)} ${JSON.stringify(m4)}`);
  for (const [mode, ofMail, rx, what] of [['no-drafts', [], /marks no folder as Drafts, and Mail has no Drafts mailbox for this account, so Mail Files does not choose one\.$/, 'none marked, and Mail has none'], ['two-drafts', [], /marks 2 folders as Drafts, and Mail has no Drafts mailbox for this account, so Mail Files does not choose one\.$/, 'two marked, and Mail has none'],
    ['no-drafts', ['[Gmail]/Drafts', 'Old/Drafts'], /and Mail has 2 Drafts mailboxes for this account \("\[Gmail\]\/Drafts", "Old\/Drafts"\), so Mail Files does not choose one\.$/, 'none marked, and Mail has two'], ['no-drafts', ['Drafts'], /and the folder "Drafts" that Mail lists as this account's Drafts is not among the folders it lists, so Mail Files does not choose one\.$/, 'none marked, and the server does not list Mail\'s by that name']]) {
    const x = await look(mode, ofMail); ok(!x.name && rx.test(x.said), `${what}: refused, never guessed (point 3)`, x.said);
  }
  gmail.state.mode = 'login-no'; let e1 = ''; try { await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: dl() }, (s) => s.drafts()); } catch (x) { e1 = x.message; }
  ok(/did not accept the sign-in for g\.tester@gmail\.example: the password is wrong, or it was revoked\.$/.test(e1) && !e1.includes(G_PASS) && !/Invalid credentials/.test(e1), 'a refused sign-in is said in a fixed sentence: never the server\'s own words, which here repeat the password', e1);
  gmail.state.mode = 'no-appenduid';
  const put = await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: dl() }, async (s) => { const folder = await s.drafts(); const p = await s.append(folder, c.bytes); await s.examine(folder); return { p, hits: await s.searchMessageId('<fixed@gmail.example>') }; });
  ok(put.p.uid === null && put.hits.length === 1 && gmail.state.commands.some((x) => /^M\d+ UID SEARCH HEADER Message-ID "<fixed@gmail\.example>"$/.test(x)), 'without APPENDUID the draft is found by its Message-ID under EXAMINE (point 2)');
  const ap = gmail.state.appended[gmail.state.appended.length - 1];
  ok(ap.flags && !ap.plus && ap.bytes.equals(c.bytes) && ap.folder === '[Gmail]/Drafts', 'APPEND sends the message whole, marked \\Draft and \\Seen, as a literal for which the server\'s "+" is waited (point 1)');
  gmail.state.mode = 'cut'; let e2 = ''; try { await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: dl() }, async (s) => s.append(await s.drafts(), c.bytes)); } catch (x) { e2 = x.message; }
  ok(/closed the connection/.test(e2), 'a line closed half way is said so', e2);
  gmail.state.mode = 'slow'; gmail.state.slowMs = 3000; let e3 = ''; const t0 = Date.now(); try { await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: Date.now() + 1500 }, (s) => s.drafts()); } catch (x) { e3 = x.message; }
  ok(/did not answer in time/.test(e3) && Date.now() - t0 < 2500, 'a slow server is not waited for past the time given', `${e3} ${Date.now() - t0} ms`);
  gmail.state.mode = ''; gmail.state.slowMs = 0;
  // (1.4.0-rc.2, point 7 of the check) What comes in is joined once a line or a literal is whole, not at every piece.
  const big = Buffer.alloc(32 * 1024 * 1024, 65);
  const rb = await imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: Date.now() + 120_000 }, async (x) => { const fo = await x.drafts(); const p = await x.append(fo, big); await x.examine(fo); const t1 = Date.now(); const b = await x.readBack(p.uid); return { ms: Date.now() - t1, same: Boolean(b && b.equals(big)) }; });
  gmail.state.appended.pop();
  ok(rb.same && rb.ms < 1000, 'a draft of 32 MB is read back whole in under a second: what comes in is not copied again at every piece (point 7: 3 s before)', `${rb.ms} ms`);
  ok(gmail.state.forbidden.length === 0 && IMAP_COMMANDS.join() === 'LOGIN,LIST,CAPABILITY,APPEND,EXAMINE,UID FETCH,UID SEARCH,SELECT,UID MOVE,LOGOUT', 'no other command was ever said to the server', gmail.state.forbidden.join(' | '));
}

let s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20' });
const si = made.standIns;
const call = (...x) => s.call(...x);
const FULL = 'Gil Alexander-Tester'; // the full name set in the made-up Mail
const kinds = [[A, 'Alder Works', true, 'x', 'imap'], [B, 'Personal', true, 'y', 'unknown', FULL], [made.facts.accounts.C, 'Old ERP', false, 'z', 'imap'], [GG, 'Gmail made up', true, 'g', 'imap', FULL], [IC, 'iCloud made up', true, `${I_USER},g.tester.alias@icloud.example`, 'iCloud']];
si.mail({ accounts: kinds });
const pf = await call('mail_preflight', { with_mail: true });
ok(/^RESULT: PASSED\./m.test(pf), 'the self-check with Mail passes on the made-up store', pf.split('\n').filter((l) => /FAIL/.test(l)).join(' | ').slice(0, 300));
const logText = async () => String(await call('mail_access_log', { lines: 300 }));

console.log('B. An app password set in the window on the Mac');
{
  si.forget(); si.answer('yes'); secrets('not a password', 'abcd efgh ijkl mnoq', G_PASS.replace(/(....)/g, '$1 ').trim());
  const r = await call('mail_set_credential', { account: 'Gmail made up' });
  const w = si.windows();
  ok(/^Set: the app password for the Google account "Gmail made up" \(g\.tester@gmail\.example\) is kept in the Keychain of this Mac\./.test(r) && w.length === 3 && w.every((x) => x.secretWindow), 'Google: three windows (a wrong form, a password the server refuses, the right one, blanks allowed); kept after the third', r.slice(0, 300));
  ok(/myaccount\.google\.com\/apppasswords/.test(w[0].message) && /Any program running under your account can read it there without a question from macOS; it opens the whole mailbox and could be used to send mail/.test(w[0].message) && /not in the form of an app password/.test(w[1].message) && /did not accept the sign-in/.test(w[2].message), 'the window says where to make it, the warning that was accepted, and why the try before failed');
  ok(w.every((x) => /This window closes by itself after \d+ seconds\. If you have stopped the request in Claude, choose "Cancel"\.$/.test(x.message)), 'the password window ends with the line of finding 20', w[0].message.slice(-160));
  const kept = JSON.parse(fs.readFileSync(f('keychain.json'), 'utf8'));
  ok(Object.values(kept).includes(G_PASS) && !JSON.stringify(lines(f('keychain-calls.jsonl'))).includes(G_PASS), 'kept in the (made-up) Keychain, and never on a command line');
  const all = `${r}\n${await logText()}\n${fs.readFileSync(f('window-shown.jsonl'), 'utf8')}\n${fs.readdirSync(made.data, { recursive: true }).filter((n) => fs.statSync(path.join(made.data, n)).isFile()).map((n) => fs.readFileSync(path.join(made.data, n), 'latin1')).join('\n')}`;
  ok(!all.includes(G_PASS) && !all.includes('abcd efgh ijkl mnoq') && !all.includes('mnoq'), 'what was typed is in no reply, no window record, no line of the log and no file of the data folder (point 8)');
  si.forget(); secrets('x', 'y', 'z');
  const r3 = await call('mail_set_credential', { account: 'iCloud made up' });
  ok(r3.isError && /Nothing was kept\..*After three tries this request ends/.test(r3) && si.windows().length === 3 && (r3.match(/That was not in the form of/g) || []).length === 1, 'three wrong forms end the request (point 8), and the reason is named once (finding n)', r3);
  si.forget(); si.answer('no');
  const r4 = await call('mail_set_credential', { account: 'iCloud made up' });
  ok(/^Nothing was kept: Cancel was pressed in the window on the Mac\./.test(r4), 'Cancel in the window: nothing kept');
  // (1.4.0-rc.4, finding d) The button "Cancel" of the real window ends its script with error -128: that is a "no".
  si.answer('cancel'); const rc1 = await call('mail_set_credential', { account: 'iCloud made up' });
  const rc2 = await call('mail_forget_credential', { account: 'Gmail made up' });
  si.answer('script-error'); const rc3 = await call('mail_set_credential', { account: 'iCloud made up' });
  ok(/^Nothing was kept: Cancel was pressed in the window on the Mac\./.test(rc1) && /^Nothing was removed: "Keep it" was pressed/.test(rc2) && /^Nothing was kept: the window on the Mac was not answered\./.test(rc3) && /\| CREDENTIAL +\| iCloud made up \| app password: cancelled in the window/.test(await logText()), '"Cancel" as the real window answers it (error -128) is a "no", in both windows; any other error stays "not answered" (finding d)', [rc1, rc2, rc3].map((x) => String(x).slice(0, 90)).join(' | '));
  // (1.4.0-rc.4, finding e) A password the server refuses, and then "Cancel": the refusal is still named, and logged.
  fs.writeFileSync(f('window-answers.txt'), 'yes\ncancel'); secrets('wxyz-wxyz-wxyz-wxyz');
  const re = await call('mail_set_credential', { account: 'iCloud made up' }); const le = await logText();
  ok(/^Nothing was kept: Cancel was pressed in the window on the Mac\. Before that: imap\.mail\.me\.com did not accept the sign-in[^\n]*revoked\. Drafts of/.test(re) && /\| CREDENTIAL +\| iCloud made up \| app password: try 1 refused: imap\.mail\.me\.com did not accept the sign-in[^\n]*; nothing kept/.test(le) && !`${re}${le}`.includes('wxyz') && !/Invalid credentials/.test(`${re}${le}`), 'a refused sign-in is named in the reply even when the next window is cancelled, and has its line in the log; never the password, never the server\'s words (finding e)', re);
  // (1.4.0-rc.4, finding c) iCloud: the name before the "@" first, then the full address; both are one try of the three.
  const iName = I_USER.split('@')[0]; const ic0 = icloud.state.users; const logins = () => icloud.state.commands.filter((c) => c.startsWith('LOGIN')).join(' | ');
  icloud.state.users = { [I_USER]: ic0[iName] }; icloud.state.commands.length = 0; si.answer('yes'); secrets(I_PASS);
  const rf2 = await call('mail_set_credential', { account: 'iCloud made up' }); const l2 = logins(); const log2 = await logText();
  icloud.state.commands.length = 0; const rf3 = await call('mail_create_draft', { kind: 'new', account: 'iCloud made up', to: 'ana@elsewhere.example', subject: 'By the full address', body: 'x' }); const l3 = logins();
  icloud.state.users = {}; icloud.state.commands.length = 0; si.forget(); secrets(I_PASS, I_PASS, I_PASS);
  const rf4 = await call('mail_set_credential', { account: 'iCloud made up' });
  ok(/Mail Files signed in with it once, with the full address, "g\.tester@icloud\.example", and read/.test(rf2) && l2 === `LOGIN ${iName} *** | LOGIN ${I_USER} ***` && /app password kept in the Keychain for g\.tester@icloud\.example \(tried once: signed in with the full address, "g\.tester@icloud\.example" and read/.test(log2), 'iCloud: the name is not taken, the full address is: kept, and the reply and the log say which (finding c)', `${l2} | ${rf2.slice(0, 300)}`);
  ok(/^New draft placed/.test(rf3) && l3 === `LOGIN ${I_USER} ***`, 'a draft then signs in with the form that was taken, and tries no other', `${l3} | ${rf3.slice(0, 120)}`);
  ok(rf4.isError && si.windows().length === 3 && (rf4.match(/did not accept the sign-in, neither for g\.tester nor for g\.tester@icloud\.example: the password is wrong, or it was revoked\./g) || []).length === 1 && logins().split('|').length === 6, 'neither is taken: one refusal that names both, said once after three tries (finding n), and the two names together count as one of the three tries', rf4);
  // Only a refused sign-in leads to the second name; anything else that goes wrong after it does not.
  const noDraftsFolder = { [iName]: { pass: 'ponm-lkji-hgfe-dcba', folders: ic0[iName].folders.filter(([n]) => n !== 'Drafts') } };
  icloud.state.users = noDraftsFolder; icloud.state.commands.length = 0; si.forget(); si.answer('yes'); secrets('ponm-lkji-hgfe-dcba');
  const rf5 = await call('mail_set_credential', { account: 'iCloud made up' }); const l5 = logins(); const w5 = si.windows().length; const log5 = await logText();
  ok(l5 === `LOGIN ${iName} ***` && !/did not accept the sign-in/.test(rf5), 'signed in, but the Drafts folder is not found: the full address is not tried, since the sign-in was not what failed (finding c)', `${l5} | ${rf5.slice(0, 300)}`);
  // (1.4.0-rc.5, finding n) Only a refused sign-in asks for the password again.
  ok(rf5.isError && w5 === 1 && /Nothing was kept\. imap\.mail\.me\.com accepted the password, so it is not asked for again, but then: imap\.mail\.me\.com marks no folder as Drafts, and the folder "Drafts" that Mail lists as this account's Drafts is not among the folders it lists[^\n]*\. Drafts of "iCloud made up" go by Mail's scripting, as before\.$/.test(rf5) && !/three tries/.test(rf5) && /\| CREDENTIAL +\| iCloud made up \| app password: the sign-in was accepted, but imap\.mail\.me\.com marks no folder[^\n]*; nothing kept/.test(log5) && !fs.readFileSync(f('keychain.json'), 'utf8').includes('ponm-') && !`${rf5}${log5}`.includes('ponm-'), 'a failure after an accepted sign-in: one window only, the request ends, the reply and the log say the password was accepted, nothing kept (finding n)', `${w5} window(s) | ${rf5}`);
  icloud.state.users = ic0; const cuts = [];
  for (const mode of ['list-cut', 'login-cut']) { icloud.state.mode = mode; si.forget(); secrets(I_PASS); cuts.push([String(await call('mail_set_credential', { account: 'iCloud made up' })), si.windows().length]); }
  icloud.state.mode = '';
  ok(cuts.every(([, n]) => n === 1) && /Nothing was kept\. imap\.mail\.me\.com accepted the password, so it is not asked for again, but then: the connection to imap\.mail\.me\.com failed/.test(cuts[0][0]) && /Nothing was kept\. Whether the password is right is not known: the connection to imap\.mail\.me\.com failed/.test(cuts[1][0]) && !cuts.some(([t]) => /three tries/.test(t)), 'the connection breaks: after the sign-in the reply says the password was accepted, before it that this is not known; one window each time (finding n)', cuts.map(([t, n]) => `${n}: ${t}`).join(' | '));

  // (1.4.0-rc.5, finding m) The server marks no folder as Drafts, as iCloud's was seen not to: Mail's own is taken, and said.
  icloud.state.users = ic0; icloud.state.mode = 'no-drafts'; si.answer('yes'); secrets(I_PASS);
  const WHY = 'the folder "Drafts" that Mail lists as this account\'s Drafts, because imap.mail.me.com marks no folder as Drafts';
  const rm = await call('mail_set_credential', { account: 'iCloud made up' }); const lm = await logText(); const n9 = icloud.state.appended.length;
  const rmd = await call('mail_create_draft', { kind: 'new', account: 'iCloud made up', to: 'ana@elsewhere.example', subject: 'Into the folder of Mail', body: 'x' });
  ok(/^Set: the app password for the iCloud account/.test(rm) && rm.includes(`Mail Files takes ${WHY}.`) && lm.includes(`and read the Drafts folder's name: ${WHY}; nothing written`), 'iCloud marks no folder as Drafts: the password is kept all the same, and the reply and the log say which folder was taken and why (finding m)', String(rm).slice(0, 700));
  ok(/^New draft placed/.test(rmd) && rmd.includes(`\nPlaced in ${WHY}.\n`) && icloud.state.appended.length === n9 + 1 && icloud.state.appended[n9].folder === 'Drafts', 'a draft then goes into that folder, and its reply says so (finding m)', String(rmd).slice(0, 500));
  const pfm = String(await call('mail_preflight', {}));
  ok(/^ok {4}iCloud made up: the app password kept for it signs in at imap\.mail\.me\.com, and its Drafts folder is found$/m.test(pfm) && pfm.includes(`its Drafts folder is ${WHY} (nothing written)`), 'the self-check finds it the same way, and says so (finding m)', (pfm.match(/^.*iCloud made up:.*$/gm) || []).join(' | '));
  icloud.state.mode = '';
  icloud.state.users = ic0; icloud.state.commands.length = 0; icloud.state.appended.length = 0; si.forget();
  si.answer('yes'); secrets(I_PASS);
  const r5 = await call('mail_set_credential', { account: 'iCloud made up' });
  ok(/with the part of the address before the "@", "g\.tester",/.test(r5) && logins() === `LOGIN ${iName} ***`, 'iCloud: the name before the "@" is taken at once, and the full address is not tried', `${logins()} | ${r5.slice(0, 250)}`);
  ok(/^Set: the app password for the iCloud account "iCloud made up"/.test(r5) && /account\.apple\.com/.test(si.windows().pop().message), 'iCloud: an app-specific password in its form xxxx-xxxx-xxxx-xxxx is kept', r5.slice(0, 200));
  // (1.4.0-rc.2, answer 3) While the switch for Claude Helper (Plugin) is on, the password window says so too.
  si.windowsOfMail({ switch: 'on' }); si.forget(); si.answer('no');
  await call('mail_set_credential', { account: 'iCloud made up' });
  const wOn = si.windows().pop().message;
  si.windowsOfMail({ switch: 'off' }); si.forget();
  await call('mail_set_credential', { account: 'iCloud made up' });
  const wOff = si.windows().pop().message;
  ok(/Claude Helper \(Plugin\) is switched on: programs can press buttons in this window\./.test(wOn) && !/Claude Helper/.test(wOff) && /This window closes by itself/.test(wOn), 'the password window carries the line on Claude Helper (Plugin) while the switch is on, as every window of the connector does, and not when it is off (answer 3)', wOn.slice(-420));
  si.answer('yes');
  const r6 = await call('mail_set_credential', { account: 'Alder Works' });
  ok(r6.isError && /Mail Files places drafts on the server for iCloud, Google and Exchange accounts only/.test(r6), 'another IMAP account: no credential is asked for', r6);
  const st = String(await call('mail_connector_status'));
  ok(/^ {2}Gmail made up: credential: .*\. Sender's name on a draft: "Gil Alexander-Tester"\.$/m.test(st) && /^ {2}iCloud made up: credential: .*\. Sender's name on a draft: none, because Mail has no full name for this account\.$/m.test(st) && /^ {2}The sender's name is the full name Mail has for the account\. It is set in Mail, under Settings, Accounts, the account, Account Information, Email Address; Mail Files takes it up at the next self-check with Mail\.$/m.test(st), 'the status gives the sender\'s name of each account, and where it is set', st.split('\n').filter((l) => /Sender's name|sender's name/.test(l)).join(' | '));
  ok(/Gmail made up: credential: app password set on [^;]+\(revoke it at myaccount\.google\.com when no longer needed\); drafts go on the server by IMAP\./.test(st) && /iCloud made up: credential: app password set on/.test(st) && /Personal: credential: the Microsoft sign-in is not set up/.test(st) && /connects to these five hosts and nothing else/.test(st), 'the status names each account\'s credential and the date it was set, and the five hosts', st.split('\n').filter((l) => /credential|five hosts/.test(l)).join(' | '));
}

console.log('C. Drafts by IMAP');
{
  si.forget(); const before = gmail.state.appended.length;
  // When the draft reaches the stand-in server, Mail's index (made up) lists it in Drafts, as Mail would after its look.
  gmail.state.onAppend = null;
  const r = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'Ana Souza <ana@elsewhere.example>', cc: 'copy@elsewhere.example', bcc: 'hidden@elsewhere.example', subject: 'Made-up offer', body: 'Dear Ana,\n\nthe made-up offer.\n\nRegards', attachments: ['report.pdf'] });
  const ap = gmail.state.appended.slice(before);
  ok(/^New draft placed in Drafts on the server of the account "Gmail made up" \(by IMAP\)\. It has NOT been sent/.test(r) && ap.length === 1 && ap[0].folder === '[Gmail]/Drafts' && ap[0].flags, 'a new draft on Google: placed in [Gmail]/Drafts by IMAP, marked as a draft; the reply says it was not sent', r.slice(0, 200));
  ok(!si.calls().some((x) => /^draft/.test(x.script)), 'Mail was asked nothing for it');
  ok(/Recipients: all 3 there\./.test(r) && /Attached files: all there \(1\)\./.test(r) && /Text: there\./.test(r) && /Form: ordinary text, written by Mail Files: not Mail's "quoted" form, with no empty first line\./.test(r), 'read back from the server: recipients, the file and the text all there, in ordinary form');
  ok(/^X-Uniform-Type-Identifier: com\.apple\.mail-draft\r$/m.test(ap[0].bytes.toString('latin1')) && /^Mail removes it from Drafts when it is sent; if it is still listed there afterwards, delete it by hand\.$/m.test(r) && !/AFTER SENDING/.test(r), 'the draft on the server carries the mark, and the reply says in one quiet line what becomes of it in Drafts (finding f)', r);
  const back = (await part('lib/content.js')).readContent(ap[0].bytes);
  ok((back.from[0] || {}).address === G_USER && back.bcc[0].address === 'hidden@elsewhere.example' && back.text.startsWith('Dear Ana,') && back.attachments[0].name === 'report.pdf', 'what the server holds: From the account\'s own address, the blind copy, the text, the file');
  ok(/Mail does not show it yet: it appears in Drafts in Mail when Mail next looks at the server/.test(r) && /\| DRAFT +\| Made-up offer \| new draft placed in Drafts on the server of Gmail made up by IMAP, to ana@elsewhere\.example, 1 attachment\(s\); not sent; read back: sender there, recipients 3 of 3, files 1 of 1, text there; not yet in Mail/.test(await logText()), '"Mail shows it" only when Mail\'s index has it; a DRAFT line in the log');
  // (1.4.0-rc.4, finding g) The sender, on this route too: said at the top, and read back.
  ok(/^Subject: Made-up offer\nFrom: Gil Alexander-Tester <g\.tester@gmail\.example>$/m.test(r) && /^ {2}Sender: Gil Alexander-Tester <g\.tester@gmail\.example>, this account's\.$/m.test(r), 'the reply names the sender the server holds ("From: ...") (finding g)', r);
  ok((back.from[0] || {}).name === FULL && !/has no name beside/.test(r), 'Google: the sender\'s name is the full name set in Mail for the account', JSON.stringify(back.from));
  const n0 = icloud.state.appended.length;
  const rr = await call('mail_create_draft', { kind: 'reply', message: 9903, body: 'Thank you, Bruno.' });
  const a2 = icloud.state.appended[n0]; const t2 = a2 ? a2.bytes.toString('latin1') : '';
  ok(a2 && /^From: g\.tester@icloud\.example\r$/m.test(t2) && /^The sender has no name beside the address: Mail has no full name for this account\. It is set in Mail, under Settings, Accounts,/m.test(rr) && !`${t2}${rr}`.includes('Oldname'), 'iCloud, with no name set in Mail: the address alone, said in the reply; never a name found in older sent mail', `${(t2.match(/^From:.*$/m) || [''])[0]} | ${rr.slice(0, 500)}`);
  // (1.5.0, points 3 and 4 of the list) A name that is not known is never called "none": Mail did not give it, or was not asked.
  {
    const nameLine = (t) => (/^The sender has no name beside the address: (.*) It is set in Mail/m.exec(String(t)) || [])[1] || '';
    const ofStatus = (t) => (/^ {2}iCloud made up: credential: .* Sender's name on a draft: (.*)$/m.exec(String(t)) || [])[1] || '';
    const small = { kind: 'new', account: 'iCloud made up', to: 'ana@elsewhere.example', subject: 'No name', body: 'x' };
    const markFile = path.join(made.data, 'preflight-passed.json');
    si.mail({ accounts: kinds.map((k) => (k[0] === IC ? [k[0], k[1], k[2], k[3], k[4], null] : k)) });
    const pfN = await call('mail_preflight', { with_mail: true });
    const notGiven = [nameLine(await call('mail_create_draft', small)), ofStatus(await call('mail_connector_status'))];
    si.mail({ accounts: kinds }); await call('mail_preflight', { with_mail: true });
    const mark = JSON.parse(fs.readFileSync(markFile, 'utf8')); const { fullNames: _f, namesNotGiven: _n, ...older } = mark.mailAccounts;
    fs.writeFileSync(markFile, JSON.stringify({ ...mark, mailAccounts: older }));
    const notAsked = [nameLine(await call('mail_create_draft', small)), ofStatus(await call('mail_connector_status'))];
    await call('mail_preflight', { with_mail: true });
    ok(/^RESULT: PASSED\./m.test(pfN) && /^whether Mail has a full name for this account is not known, because Mail did not give it when it was asked/.test(notGiven[0]) && /^not known: whether Mail has a full name/.test(notGiven[1]), 'Mail does not give the full name of an account when asked: the reply and the status say that it is not known, not that there is none', notGiven.join(' | '));
    ok(/^Mail has not been asked for the full name of this account yet/.test(notAsked[0]) && /^not known: Mail has not been asked for the full name/.test(notAsked[1]), 'Mail has not been asked for the name yet: said so, in the reply and in the status', notAsked.join(' | '));
    ok(/^none, because Mail has no full name for this account\.$/.test(ofStatus(await call('mail_connector_status'))), 'and an account for which Mail says it has none is still called that');
  }
  const c2 = a2 ? (await part('lib/content.js')).readContent(a2.bytes) : { text: '', to: [] };
  ok(/^Reply draft placed in Drafts on the server of the account "iCloud made up" \(by IMAP\)/.test(rr) && a2.folder === 'Drafts' && /^Thank you, Bruno\.\n\nOn [^\n]*, Bruno Lima wrote:\n\n> A made-up message in the iCloud inbox\./.test(c2.text) && !/^> > /m.test(c2.text) && c2.to.map((p) => p.address).join() === 'bruno@elsewhere.example' && /In-Reply-To: <m9903@elsewhere\.example>/.test(t2) && /^Subject: Re: In the iCloud inbox\r$/m.test(t2),
    'a reply on iCloud: to the sender, "Re:", In-Reply-To, the user\'s text at level 0 and the original quoted once', `${rr.slice(0, 120)} | ${c2.text}`);
  const n1 = gmail.state.appended.length;
  await call('mail_create_draft', { kind: 'reply_all', message: 9902, body: 'To all.', cc: 'added@elsewhere.example' });
  const c3 = (await part('lib/content.js')).readContent(gmail.state.appended[n1].bytes);
  ok(c3.to.map((p) => p.address).join() === `ana@elsewhere.example,${made.facts.me.A}` && c3.cc.map((p) => p.address).join() === 'added@elsewhere.example' && !c3.to.concat(c3.cc).some((p) => p.address === G_USER), 'a reply to all: the sender and everybody else, never the account\'s own address, and the copy added');
  // (1.4.0-rc.2, point 8 of the check) A reply to all leaves out every address of the account, as Mail's own does.
  const n6 = icloud.state.appended.length;
  const rall = await call('mail_create_draft', { kind: 'reply_all', message: 9905, body: 'To all of you.' });
  const c6 = (await part('lib/content.js')).readContent(icloud.state.appended[n6].bytes);
  ok(c6.to.map((p) => p.address).join() === 'fabio@elsewhere.example,dora@elsewhere.example' && c6.cc.map((p) => p.address).join() === 'eva@elsewhere.example' && /Left out of the recipients, as addresses of this account \(as Mail's own reply to all does\): g\.tester@icloud\.example, g\.tester\.alias@icloud\.example\./.test(rall),
    'a reply to all on iCloud: every address Mail gives for the account is left out, not only the one it signs in with, and the reply names them (point 8)', `${c6.to.map((p) => p.address)} | ${c6.cc.map((p) => p.address)} | ${String(rall).split('\n').find((l) => /Left out/.test(l)) || ''}`);
  const { ownAddresses } = await part('core/serverdraft.js');
  const own = ownAddresses({ store: {} }, { kind: 'icloud', id: 'X' }, 'made.up@me.com'); const ownG = ownAddresses({ store: {} }, { kind: 'google', id: 'Y' }, 'made.up@me.com');
  ok(['made.up@icloud.com', 'made.up@me.com', 'made.up@mac.com'].every((x) => own.has(x)) && ownG.size === 1, 'on iCloud the same name at icloud.com, me.com and mac.com counts as the account\'s own; on another kind of account it does not');
  // (1.4.0-rc.4, finding i) A reply to which nobody was added: the recipients come from the original, and that is said.
  const recip = (t) => (/^ {2}Recipients: .*$/m.exec(t) || [''])[0].trim();
  const rAdd = await call('mail_create_draft', { kind: 'reply', message: 9905, body: 'And Gil.', cc: 'gil@elsewhere.example' });
  ok(recip(rr) === 'Recipients: from the original, 1 there.' && recip(rall) === 'Recipients: from the original, 3 there.' && recip(rAdd) === 'Recipients: from the original, 1 there; added, 1 there.', 'a reply says which recipients come from the original and which were added (finding i)', [rr, rall, rAdd].map(recip).join(' | '));
  const n2 = icloud.state.appended.length;
  const rf = await call('mail_create_draft', { kind: 'forward', message: 9903, to: 'dora@elsewhere.example', body: 'For you.' });
  const c4 = (await part('lib/content.js')).readContent(icloud.state.appended[n2].bytes);
  ok(/^Subject: Fwd: In the iCloud inbox$/m.test(rf) && c4.attachments.map((x) => x.name).join() === 'offer.pdf' && /Begin forwarded message:/.test(c4.text) && /Attached files: all there \(1\)\./.test(rf), 'a forward on iCloud: "Fwd:", the original\'s head and text, and its attachment');
  // (1.4.0-rc.2, point 1 of the check) The server took the draft and a later step failed: never "NOT placed".
  gmail.state.mode = 'examine-no'; const n4 = gmail.state.appended.length;
  const rw = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Taken, then a failure', body: 'x' });
  ok(rw.isError && /^Error: A draft WAS placed in Drafts on the server of "Gmail made up" \(by IMAP, in "\[Gmail\]\/Drafts"\), but Mail Files could not read it back: imap\.gmail\.com did not open \[Gmail\]\/Drafts for reading\. It has NOT been sent\. Look at it in Mail .*delete it there by hand before asking again/.test(rw) && !/NOT placed/.test(rw) && gmail.state.appended.length === n4 + 1
    && /\| DRAFT +\| Taken, then a failure \| new draft placed in Drafts on the server of Gmail made up by IMAP, in "\[Gmail\]\/Drafts", but Mail Files could not read it back: /.test(await logText()), 'IMAP: the server took the draft and a later step failed: the reply says a draft WAS placed, to look at it in Mail and delete it by hand before asking again, never "NOT placed"; a line in the log (point 1)', String(rw).slice(0, 300));
  gmail.state.mode = 'cut';
  const rcut = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Handed over, no answer', body: 'x' });
  ok(rcut.isError && /^Error: Whether a draft was placed in Drafts on the server of "Gmail made up" is NOT known: Mail Files handed it over by IMAP, to "\[Gmail\]\/Drafts", but then the connection failed \(imap\.gmail\.com closed the connection\), before the server said whether it took it\. It has NOT been sent\. Look in Drafts in Mail/.test(rcut) && !/NOT placed/.test(rcut), 'IMAP: the draft handed over and the line closed before an answer: "not known", never "NOT placed" (point 1)', String(rcut).slice(0, 300));
  gmail.state.mode = '';
  // (1.4.0-rc.2, point 4 of the check) A draft too large for IMAP: refused before anything is connected.
  fs.writeFileSync(path.join(made.home, 'Downloads', 'sixteen.bin'), crypto.randomBytes(16 * 1024 * 1024));
  const logins = gmail.state.logins; const n5 = gmail.state.appended.length;
  const rbig = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Too large for IMAP', body: 'x', attachments: ['sixteen.bin'] });
  ok(rbig.isError && /This draft would come to [\d.,]+ MB as written for the server .*more than the 20 MB Mail Files places by IMAP: iCloud and Google are likely to refuse it\. Nothing was placed and nothing was sent\..*up to 25 MB in all.*mail_forget_credential/.test(rbig) && gmail.state.logins === logins && gmail.state.appended.length === n5, 'a file of 16 MB (about 21 MB as written for the server): refused before anything is connected, and the reply says why and that the way through Mail takes larger files (point 4)', String(rbig).slice(0, 300));
  fs.rmSync(path.join(made.home, 'Downloads', 'sixteen.bin'));
  // A password the server no longer takes: nothing is placed, and the reply says so in its own words.
  const kc = JSON.parse(fs.readFileSync(f('keychain.json'), 'utf8')); const k = Object.keys(kc).find((x) => kc[x] === G_PASS); kc[k] = 'zzzzzzzzzzzzzzzz'; fs.writeFileSync(f('keychain.json'), JSON.stringify(kc));
  const n3 = gmail.state.appended.length;
  const rx = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Refused', body: 'x' });
  ok(rx.isError && /The draft was NOT placed on the server of "Gmail made up": imap\.gmail\.com did not accept the sign-in for g\.tester@gmail\.example: the password is wrong, or it was revoked\. Nothing was sent\. Mail was not asked\./.test(rx) && gmail.state.appended.length === n3 && !rx.includes('zzzz'), 'a password the server refuses: nothing placed, nothing sent, Mail not asked, and the password not repeated', rx);
  kc[k] = G_PASS; fs.writeFileSync(f('keychain.json'), JSON.stringify(kc));
  const gu = gmail.state.users; gmail.state.users = { [G_USER]: { ...gu[G_USER], folders: gu[G_USER].folders.filter(([n]) => n !== '[Gmail]/Drafts') } };
  const rn = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'No drafts folder', body: 'x' });
  ok(rn.isError && /The draft was NOT placed[^\n]*marks no folder as Drafts, and the folder "\[Gmail\]\/Drafts" that Mail lists as this account's Drafts is not among the folders it lists/.test(rn), 'no folder marked \\Drafts, and the server does not list Mail\'s either: refused, nothing placed', rn);
  gmail.state.users = gu;
  // (1.4.0-rc.2, answer to question 2) Each rule kept from the route through Mail that is enforced before the
  // route is chosen, once on the server route, with the app password set: refused before anything is connected.
  {
    const T = path.join(made.home, 'Tresors'); const vault = path.join(T, 'Vault'); const w = (p, bytes) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; };
    w(path.join(vault, 'Closed to Mail Files', 'x.pdf'), 'x'); w(path.join(vault, 'Patents', 'IP_quarantine 2026', 'claims.pdf'), 'x'); w(path.join(made.home, 'Documents', 'outside.pdf'), 'x'); w(path.join(vault, 'Offers', 'Offer.pdf'), '%PDF-1.4 offer');
    fs.symlinkSync(path.join(made.home, 'Documents', 'outside.pdf'), path.join(vault, 'Offers', 'link out.pdf'));
    const many = []; for (let i = 1; i <= 11; i++) many.push(w(path.join(vault, 'Many', `file ${i}.txt`), `n${i}`));
    const heavy = []; for (let i = 1; i <= 3; i++) heavy.push(w(path.join(vault, 'Big', `big ${i}.bin`), Buffer.alloc(9_000_000, 65)));
    const base = { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Must not be placed', body: 'x' };
    const cases = [
      [{ attachments: ['Vault/Closed to Mail Files/x.pdf'] }, /cannot be attached: .*a folder of Tresorit that is closed to Mail Files/, 'a file from a closed folder of Tresorit'],
      [{ attachments: ['Vault/Patents/IP_quarantine 2026/claims.pdf'] }, /cannot be attached: .*a folder with "IP_quarantine" in its name/, 'a file from a folder with "IP_quarantine" in its name'],
      [{ attachments: ['Vault/Offers/link out.pdf'] }, /cannot be attached: .*a link on the way leads out of Tresorit/, 'a link out of a tresor'],
      [{ attachments: many }, /^Error: 11 files from Tresorit were named for this draft\. At most 10 are attached in one draft/, 'more than 10 files from Tresorit'],
      [{ attachments: heavy }, /^Error: The files from Tresorit named for this draft are [\d.]+ MB together\. At most 25 MB/, 'more than 25 MB from Tresorit'],
      [{ account: 'On My Mac' }, /A draft cannot be written from "On My Mac"/, '"On My Mac"'],
    ];
    for (const [extra, rx, what] of cases) {
      const lg = gmail.state.logins; const ap = gmail.state.appended.length;
      const r = await call('mail_create_draft', { ...base, ...extra });
      ok(r.isError && rx.test(r) && gmail.state.logins === lg && gmail.state.appended.length === ap, `the server route, the app password set: ${what}: refused as on the route through Mail, before anything is connected`, String(r).slice(0, 200));
    }
    const ok10 = await call('mail_create_draft', { ...base, subject: 'From a tresor', attachments: ['Vault/Offers/Offer.pdf'] });
    ok(/^New draft placed in Drafts on the server/.test(ok10) && /From Tresorit \(1 file\)\. Before the draft is sent, see that each is the file that is meant:\n {2}Vault\/Offers\/Offer\.pdf/.test(ok10) && /Attached files: all there \(1\)\./.test(ok10), 'a file from a tresor goes with a draft on the server route, listed with its place in Tresorit', String(ok10).slice(0, 300));
    // To, Cc and Bcc apart, in the reply and in what the server holds.
    const n7 = gmail.state.appended.length;
    const apart = await call('mail_create_draft', { ...base, subject: 'Who gets what', cc: 'copy@elsewhere.example; second.copy@elsewhere.example', bcc: 'blind@elsewhere.example' });
    const c7 = (await part('lib/content.js')).readContent(gmail.state.appended[n7].bytes);
    ok(/^To: ana@elsewhere\.example$/m.test(apart) && /^Cc: copy@elsewhere\.example, second\.copy@elsewhere\.example$/m.test(apart) && /^Bcc \(blind copy\): blind@elsewhere\.example$/m.test(apart) && /It has NOT been sent/.test(apart)
      && c7.to.map((p) => p.address).join() === 'ana@elsewhere.example' && c7.cc.map((p) => p.address).join() === 'copy@elsewhere.example,second.copy@elsewhere.example' && c7.bcc.map((p) => p.address).join() === 'blind@elsewhere.example', 'To, Cc and Bcc apart, in the reply and on the server; "It has NOT been sent"', String(apart).slice(0, 300));
    // The self-check with Mail not passed: drafts are off on every route.
    const markFile = path.join(made.data, 'preflight-passed.json'); const markWas = fs.readFileSync(markFile, 'utf8');
    fs.writeFileSync(markFile, JSON.stringify({ ...JSON.parse(markWas), acting: null }));
    const lg = gmail.state.logins; const off = await call('mail_create_draft', { ...base });
    fs.writeFileSync(markFile, markWas);
    ok(off.isError && /Creating drafts is switched off: the self-check with Mail has not passed on this Mac/.test(off) && gmail.state.logins === lg, 'the server route, the app password set: without the self-check with Mail passed, drafts stay off', String(off).slice(0, 200));
    // An account removed from Mail: read only on every route.
    { const adb = new DatabaseSync(made.accountsFile); adb.exec('DELETE FROM ZACCOUNT WHERE Z_PK = 5; DELETE FROM Z_2ENABLEDDATACLASSES WHERE Z_2ENABLEDACCOUNTS = 5'); adb.close(); }
    si.mail({ accounts: kinds.filter((k) => k[0] !== GG) });
    const pfR = String(await call('mail_preflight', { with_mail: true }));
    const lg2 = gmail.state.logins; const gone = await call('mail_create_draft', { ...base, account: GG }); const lg3 = gmail.state.logins; // (before the self-check below signs in again)
    { const adb = new DatabaseSync(made.accountsFile); adb.exec(`INSERT INTO ZACCOUNT VALUES (5, 1, NULL, 7, '${GG}', 'Gmail made up', '${G_USER}'); INSERT INTO Z_2ENABLEDDATACLASSES VALUES (5, 2);`); adb.close(); }
    si.mail({ accounts: kinds });
    const pfB = String(await call('mail_preflight', { with_mail: true }));
    ok(gone.isError && /is not available for the account "[^"]+": it was removed from Mail on this Mac/.test(gone) && lg3 === lg2 && /^RESULT: PASSED/m.test(pfB), 'the server route, the app password set: an account removed from Mail is read only; nothing is connected', `${String(gone).slice(0, 200)} | ${(pfR.match(/^RESULT.*$/m) || [''])[0]}`);
  }
  si.forget();
  const ra = await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'ana@elsewhere.example', subject: 'By Mail', body: 'x' });
  ok(/^New draft created in Mail on the account "Alder Works"/.test(ra) && /Route: by Mail's scripting, because drafts go on the server for iCloud, Google and Exchange accounts only; this one is other IMAP\.$/.test(ra) && si.calls().some((x) => x.script === 'draft-new'), 'another IMAP account: the 1.3.0 route through Mail, and the reply says why', ra.slice(-200));
  ok(gmail.state.forbidden.length === 0 && icloud.state.forbidden.length === 0, 'no command but the seven was ever said to either server');
}

console.log('D. The Microsoft sign-in and drafts through Graph');
{
  const r0 = await call('mail_set_credential', { account: 'Personal' });
  ok(r0.isError && /The Microsoft sign-in is not set up yet: the app "Mail Files" has to be registered by the organisation/.test(r0) && !lines(f('browser-shown.jsonl')).length, 'without the app\'s identifiers in the settings: refused, and no browser opened', r0);
  si.forget();
  const r0b = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Exchange by Mail', body: 'x' });
  ok(/Route: by Mail's scripting, because the Microsoft sign-in is not set up yet/.test(r0b), 'and drafts on Exchange keep the 1.3.0 route');
  await s.stop(); s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20', MAILFILES_MS_APP_ID: APP, MAILFILES_MS_TENANT_ID: TENANT });
  const tries = [['wrong-state', /No answer came from the Microsoft sign-in within 1 minute/, 'an answer with another state is ignored'], ['other-path', /No answer came/, 'an answer on another path is ignored'], ['error', /did not give Mail Files a code \(access_denied\)/, 'a refusal at Microsoft']];
  for (const [how, rx, what] of tries) {
    fs.writeFileSync(f('browser-answer.txt'), how);
    const r = await call('mail_set_credential', { account: 'Personal' });
    ok(r.isError && rx.test(r) && /Nothing was kept\./.test(r), `${what}: nothing kept`, r);
  }
  graph.state.mode = 'token-no'; fs.writeFileSync(f('browser-answer.txt'), 'ok');
  const rt = await call('mail_set_credential', { account: 'Personal' });
  ok(rt.isError && /Microsoft refused the sign-in \(invalid_client\)/.test(rt) && !/secret words|made-up-code/.test(rt), 'a refused exchange of the code: Microsoft\'s own words are not passed on', rt);
  graph.state.mode = 'mail-send';
  const rs = await call('mail_set_credential', { account: 'Personal' });
  ok(rs.isError && /permission to send mail \(Mail\.Send\), which Mail Files never takes\. Nothing was kept/.test(rs), 'a token that carries Mail.Send is refused and nothing kept');
  graph.state.mode = 'other-user';
  const ro = await call('mail_set_credential', { account: 'Personal' });
  ok(ro.isError && /The sign-in was for someone\.else@alder-works\.example, not for g\.tester@personal\.example\. Nothing was kept/.test(ro), 'a sign-in with another account is refused');
  graph.state.mode = '';
  const r1 = await call('mail_set_credential', { account: 'Personal' });
  const opened = lines(f('browser-shown.jsonl')).filter((x) => x.url).pop();
  const u = new URL(opened.url);
  ok(/^Signed in: the Exchange account "Personal"/.test(r1) && /never Mail\.Send/.test(r1), 'signed in, and the reply names the permissions', r1.slice(0, 200));
  ok(u.origin === 'https://login.microsoftonline.com' && u.pathname === `/${TENANT}/oauth2/v2.0/authorize` && u.searchParams.get('client_id') === APP && u.searchParams.get('code_challenge_method') === 'S256' && /^http:\/\/localhost:\d+$/.test(u.searchParams.get('redirect_uri')) && u.searchParams.get('scope') === 'offline_access https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/User.Read' && u.searchParams.get('login_hint') === X_USER,
    'the browser was opened at Microsoft\'s own page, for the organisation and the app named, with PKCE, the loopback address and the three permissions only', opened.url.slice(0, 300));
  const kept = JSON.parse(fs.readFileSync(f('keychain.json'), 'utf8'));
  const rtok = Object.entries(kept).find(([k]) => k.endsWith(X_USER));
  ok(rtok && /^#parts 2$/.test(rtok[1]) && !(await logText()).includes('RRRR'), 'the renewal token is kept in the Keychain in parts, and never in the log');
  // The original lies at the (made-up) server in the folder Mail shows it in, and once more in another.
  const exBox = (p) => { const db = new DatabaseSync(made.indexFile); try { return String(db.prepare('SELECT f.folder_id AS f FROM ews_folders f JOIN mailboxes m ON m.ROWID = f.mailbox_id WHERE m.url = ?').get(url(B, 'ews', p)).f); } finally { db.close(); } };
  const graphId = (x) => x.replace(/\+/g, '_').replace(/\//g, '-');
  const inboxId = graphId(exBox('INBOX'));
  graph.state.addOriginal('<m9904@elsewhere.example>', { subject: 'On the Exchange account', from: 'carla@elsewhere.example', folder: graphId(exBox('Graph parent')) });
  const idHere = graph.state.addOriginal('<m9904@elsewhere.example>', { subject: 'On the Exchange account', from: 'carla@elsewhere.example', folder: inboxId });
  const readIt = (await part('lib/content.js')).readContent;
  const drafts = () => [...graph.state.messages.values()].filter((x) => x.isDraft);
  const marked = (d) => /^X-Uniform-Type-Identifier: com\.apple\.mail-draft\r$/m.test(d.raw.toString('latin1')) && /^X-Universally-Unique-Identifier: [0-9A-F-]{36}\r$/m.test(d.raw.toString('latin1'));
  si.forget();
  const rn = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', bcc: 'blind@elsewhere.example', subject: 'Through Graph', body: 'Dear Carla,\n\na made-up letter & more <b>.', attachments: ['report.pdf'] });
  const d = drafts().find((x) => x.subject === 'Through Graph');
  ok(/^New draft placed in Drafts on the server of the account "Personal" \(through Microsoft Graph\)\. It has NOT been sent/.test(rn) && d && marked(d) && /font-family: Tahoma; font-size: 15px;/.test(d.body.content) && d.attachments.map((x) => x.name).join() === 'report.pdf' && /Recipients: all 2 there\./.test(rn) && /^ {2}Text: there\.$/m.test(rn) && d.bccRecipients[0].emailAddress.address === 'blind@elsewhere.example' && !si.calls().some((x) => /^draft/.test(x.script)), 'a new draft on Exchange: the message Mail Files writes itself, whole, with the two marks, in Tahoma 15, with its file and blind copy; Mail asked nothing (finding f)', rn.slice(0, 900));
  const fromX = new RegExp(`^From: (?:[^\\n]* <)?${X_USER.replace(/\./g, '\\.')}>?$`, 'm');
  ok(d && ((d.from || {}).emailAddress || {}).address === X_USER && fromX.test(rn) && /^ {2}Sender: [^\n]*, this account's\.$/m.test(rn) && graph.state.senderless === 0, 'it carries its sender, and the reply names the sender the server holds (finding g)', rn.slice(0, 900));
  ok(d && d.raw && (readIt(d.raw).from[0] || {}).name === FULL && /^From: Gil Alexander-Tester </m.test(rn), 'Exchange: the full name set in Mail, not the one in older sent mail ("G Tester")', (rn.match(/^From:.*$/m) || [''])[0]);
  const nd = drafts().length;
  const rr = await call('mail_create_draft', { kind: 'reply_all', message: 9904, body: 'Thank you, Carla.', bcc: 'hidden@elsewhere.example' });
  const dr = drafts().slice(nd)[0]; const cr = dr ? readIt(dr.raw) : { to: [], cc: [], bcc: [], text: '' };
  ok(/^Reply-to-all draft placed in Drafts on the server of the account "Personal" \(through Microsoft Graph\)/.test(rr) && dr && marked(dr) && ((dr.from || {}).emailAddress || {}).address === X_USER && cr.subject === 'Re: On the Exchange account' && /^In-Reply-To: <m9904@elsewhere\.example>\r$/m.test(dr.raw.toString('latin1')) && /^References: <m9904@elsewhere\.example>\r$/m.test(dr.raw.toString('latin1')) && /^Thank you, Carla\.\n\nOn [^\n]*, Carla Dias wrote:\n\n> A made-up message on Exchange\.$/.test(cr.text) && cr.to[0].address === 'carla@elsewhere.example' && !cr.to.concat(cr.cc).some((p) => p.address === X_USER) && cr.bcc.map((p) => p.address).join() === 'hidden@elsewhere.example',
    'a reply to all on Exchange is written as on Google: sender, marks, In-Reply-To and References, the text at level 0 and the original quoted once, the blind copy added (findings f, g)', `${rr.slice(0, 200)} | ${cr.text}`);
  const rfw = await call('mail_create_draft', { kind: 'forward', message: 9904, to: 'dora@elsewhere.example', body: '' });
  const df = drafts().slice(nd + 1)[0];
  ok(df && marked(df) && df.subject === 'Fwd: On the Exchange account' && readIt(df.raw).text.startsWith('Begin forwarded message:') && !graph.state.requests.some((q) => /create(Reply|ReplyAll|Forward)|\/attachments$/.test(q.path)), 'a forward as well; Graph is never asked to make a reply or a forward of its own', String(rfw).slice(0, 300));
  // (1.4.0-rc.5) The original is not looked for on the server any more: the draft is written from the message on this Mac, so
  // it makes no difference how often, or in which folder, the server has it.
  const lost = graph.state.messages.get(idHere); const extra = graph.state.addOriginal('<m9904@elsewhere.example>', { folder: inboxId }); lost.parentFolderId = 'AAMkAG-nowhere-known'; const n6 = drafts().length;
  const h2 = await call('mail_create_draft', { kind: 'reply', message: 9904, body: 'Whichever it is.' }); const dh = drafts()[n6];
  ok(/^Reply draft placed in Drafts on the server of the account "Personal"/.test(h2) && dh && /^In-Reply-To: <m9904@elsewhere\.example>\r$/m.test(dh.raw.toString('latin1')) && !graph.state.looked, 'a reply on Exchange is placed wherever and however often the server has the original, and Graph is never asked for it', `${String(h2).slice(0, 300)} | looked ${graph.state.looked}`);
  graph.state.messages.delete(extra);
  const other = await call('mail_create_draft', { kind: 'forward', message: 9903, account: 'Personal', to: 'dora@elsewhere.example', body: 'From another account.' });
  ok(/^Forward draft placed/.test(other) && !graph.state.looked, 'a message of another account forwarded from the Exchange account: placed, and not looked for there', String(other).slice(0, 200));
  // (1.4.0-rc.4) A message scheduled with Send Later as the original: allowed on this route, since it is only read.
  si.forget(); const rLater = await call('mail_create_draft', { kind: 'forward', message: 9906, to: 'dora@elsewhere.example', body: 'As scheduled.' });
  ok(/^Forward draft placed in Drafts on the server of the account "Personal"/.test(rLater) && !graph.state.looked && !si.calls().some((x) => /draft|fetch|get/.test(x.script)), 'a scheduled message forwarded on the server route: allowed, only read from Mail\'s store, and Mail asked nothing about it', String(rLater).slice(0, 250));
  graph.state.mode = 'from-other';
  const ro2 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Another sender', body: 'x' });
  graph.state.mode = '';
  ok(/^LOOK AT THIS DRAFT BEFORE IT IS USED: [^\n]*\nIts sender is not this account's address: Someone Else <someone\.else@alder-works\.example>\.\n/.test(ro2) && /^ {2}Sender: NOT THIS ACCOUNT'S: Someone Else/m.test(ro2) && /\| DRAFT +\| Another sender \|[^\n]*sender NOT this account's/.test(await logText()), 'a draft whose sender at the server is not the account\'s is called out at the top of the reply, and in the log (finding g)', ro2.slice(0, 400));
  // (1.4.0-rc.5) The server keeps it as an ordinary message, or does not say what it is: called out; a draft: said as well.
  const kinds5 = []; for (const mode of ['not-draft', 'draft-unsaid']) { graph.state.mode = mode; kinds5.push(String(await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: `Kind ${mode}`, body: 'x' }))); }
  graph.state.mode = '';
  ok(/^LOOK AT THIS DRAFT BEFORE IT IS USED: [^\n]*\nThe server holds it as an ordinary message, not as a draft: it may not open in Mail as a letter that can be changed and sent\.\n/.test(kinds5[0]) && /^ {2}Kind: NOT AS IT SHOULD BE: the server holds it as an ordinary message, not as a draft\.$/m.test(kinds5[0]) && /^LOOK AT THIS DRAFT[^\n]*\nThe server does not say that it is a draft: /.test(kinds5[1]) && /\| DRAFT +\| Kind not-draft \|[^\n]*read back: NOT held as a draft, sender there/.test(await logText()), 'the server does not hold it as a draft: called out at the top of the reply, in the list and in the log', kinds5[0].slice(0, 500));
  ok(/^ {2}Kind: a draft\.$/m.test(rn) && /^ {2}Kind: a draft\.$/m.test(rr) && !/ordinary message, not/.test(rn), 'held as a draft: the reply says so, for a new one and for a reply', rn.slice(-500));
  fs.writeFileSync(path.join(made.home, 'Downloads', 'two5.bin'), crypto.randomBytes(2_500_000)); const lg = graph.state.messages.size;
  const rb = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Over the limit', body: 'x', attachments: ['two5.bin'] });
  ok(!rb.isError && /^New draft placed/.test(rb) && /Handed over in parts, because it is larger than Graph takes at once/.test(rb) && graph.state.messages.size === lg + 1, 'a draft over about 4 MB as handed to Graph: no longer refused (1.5.0), but handed over in parts (suite 12 has the rest)', rb);
  fs.writeFileSync(path.join(made.home, 'Downloads', 'two.bin'), crypto.randomBytes(2_000_000));
  ok(/^New draft placed/.test(await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Two megabytes', body: 'x', attachments: ['two.bin'] })), 'and one with a file of 2 MB goes');
  graph.state.mode = 'throttle'; const t0 = Date.now();
  // (1.4.0-rc.2, fault 399) The request is given 20 seconds here: a connector that waited the 62 seconds out would
  // otherwise end the suite on the client's own time limit instead of failing this check.
  const rq = await Promise.race([call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Throttled', body: 'x' }).catch((e) => `(the request ended: ${e.message})`), new Promise((r) => setTimeout(() => r('(no answer within 20 seconds)'), 20_000))]);
  ok(rq.isError && /Graph asked Mail Files to wait 62 seconds \(too many requests\), longer than this request has left\. Nothing was sent\. Try again in a minute\./.test(rq) && Date.now() - t0 < 15_000, 'throttled with a wait of 62 seconds: not waited out, and said so (point 5)', `${rq} ${Date.now() - t0} ms`);
  graph.state.mode = 'throttle-once';
  const rq2 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Throttled once', body: 'x' });
  ok(/^New draft placed/.test(rq2), 'a short wait that fits in the request is waited out once', rq2.slice(0, 120));
  // (1.4.0-rc.2, point 9 of the check) An access token refused before its time: one new one, one more try.
  graph.state.mode = 'unauthorized-once'; graph.state.unauthorized = 0; const tk = graph.state.tokens;
  const ru = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'After a refused token', body: 'x' });
  ok(/^New draft placed/.test(ru) && graph.state.tokens === tk + 1 && graph.state.unauthorized === 1, 'Graph refuses the access token once (401): one new access token, one more try, and the draft is placed (point 9)', `${String(ru).slice(0, 120)} | tokens ${graph.state.tokens - tk}`);
  graph.state.mode = 'unauthorized'; graph.state.unauthorized = 0; const tk2 = graph.state.tokens;
  const ru2 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'Refused twice', body: 'x' });
  ok(ru2.isError && /The draft was NOT placed on the Exchange server of "Personal": Microsoft did not accept Mail Files' sign-in for this account, also with a new access token\. Sign in again with mail_set_credential\. Nothing was sent\./.test(ru2) && graph.state.tokens === tk2 + 1 && graph.state.unauthorized === 2, 'refused again: the fixed sentence, after one new token and one more try only', String(ru2).slice(0, 300));
  graph.state.mode = '';
  // (1.4.0-rc.2, point 1 of the check) Graph made the draft and the second call failed: never "NOT placed".
  graph.state.mode = 'read-fail'; const m0 = graph.state.messages.size;
  const rpa = await call('mail_create_draft', { kind: 'reply', message: 9904, body: 'Not read back.' });
  ok(rpa.isError && /^Error: A draft WAS placed in Drafts on the server of "Personal" \(through Microsoft Graph\), but Mail Files could not read it back: Graph refused it \(ServiceBroken\)\. It has NOT been sent\. Look at it in Mail/.test(rpa) && !/NOT placed/.test(rpa) && graph.state.messages.size === m0 + 1 && /\| DRAFT +\| #9904 Re: On the Exchange account \| reply draft placed in Drafts on the server of Personal through Microsoft Graph, but Mail Files could not read it back/.test(await logText()), 'Graph: the draft made and its reading back refused: a draft WAS placed, and the log says so (point 1)', String(rpa).slice(0, 300));
  graph.state.mode = 'make-cut';
  const rmc = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'carla@elsewhere.example', subject: 'No answer from Graph', body: 'x' });
  ok(rmc.isError && /^Error: Whether a draft was placed in Drafts on the server of "Personal" is NOT known: Mail Files handed it over through Microsoft Graph, but then the connection to graph\.microsoft\.com failed/.test(rmc) && !/NOT placed/.test(rmc), 'Graph: the request to make the draft got no answer: "not known", never "NOT placed" (point 1)', String(rmc).slice(0, 300));
  graph.state.mode = '';
  ok(graph.state.forbidden.length === 0 && !graph.state.requests.some((q) => /send/i.test(q.path)), 'Graph was never asked to send', graph.state.forbidden.join(' | '));
  ok(/Personal: credential: signed in to Microsoft since/.test(String(await call('mail_connector_status'))), 'the status says the Exchange account is signed in, and since when');
  ok(/\| NET +\| graph\.microsoft\.com \| Graph; 201; \d+ ms/.test(await logText()), 'every connection is in the access log: the host, what for, the answer, how long');
}

console.log('G. The self-check signs in once to each account with a credential, and writes nothing');
{
  const appendsBefore = gmail.state.appended.length + icloud.state.appended.length; const graphBefore = graph.state.requests.filter((r) => r.method !== 'GET' && !/token$/.test(r.path)).length;
  const pfS = String(await call('mail_preflight', {}));
  ok(/^ok {4}Gmail made up: the app password kept for it signs in at imap\.gmail\.com, and its Drafts folder is found$/m.test(pfS) && /Gmail made up: signed in at imap\.gmail\.com by IMAP as g\.tester@gmail\.example; its Drafts folder is "\[Gmail\]\/Drafts" \(nothing written\)/.test(pfS)
    && /^ok {4}iCloud made up: the app password kept for it signs in at imap\.mail\.me\.com, and its Drafts folder is found$/m.test(pfS)
    && /^ok {4}Personal: the Microsoft sign-in kept for it works, and Graph finds its Drafts folder$/m.test(pfS) && /Personal: signed in to Microsoft as [^;]+; Graph finds its Drafts folder "Drafts" \(nothing written\)/.test(pfS)
    && /^RESULT: PASSED/m.test(pfS) && gmail.state.appended.length + icloud.state.appended.length === appendsBefore && graph.state.requests.filter((r) => r.method !== 'GET' && !/token$/.test(r.path)).length === graphBefore,
    'the self-check signs in once to each account with a credential and reads the name of its Drafts folder; nothing is written on any server', (pfS.match(/^.*(made up|Personal):.*$/gm) || []).join(' | '));
  // (1.5.0, point 1 of the list) As right after an install: no earlier self-check counts, so the kinds are not known yet.
  const signIns = (t) => (String(t).match(/^ok {4}[^:\n]+: the (?:app password|Microsoft sign-in) kept for it/gm) || []).map((l) => l.slice(6).split(':')[0]).sort().join();
  const freshly = () => fs.rmSync(path.join(made.data, 'preflight-passed.json'), { force: true });
  freshly(); const pfW = String(await call('mail_preflight', {}));
  ok(signIns(pfW) === 'Personal' && ['Gmail made up', 'iCloud made up'].every((n) => pfW.includes(`  ${n}: no sign-in tried, because its kind is not known yet. The self-check with Mail (with_mail set to true, while Mail is open) asks Mail for it and then signs in`)), 'right after an install, without Mail: iCloud and Google are not passed over in silence; each has its line, with the reason', (pfW.match(/^.*(made up|Personal|Works):.*$/gm) || []).join(' | '));
  freshly(); const pfM = String(await call('mail_preflight', { with_mail: true }));
  ok(/^RESULT: PASSED/m.test(pfM) && signIns(pfM) === 'Gmail made up,Personal,iCloud made up' && /^ {2}Alder Works: no sign-in tried, because Mail Files signs in to iCloud, Google and Exchange accounts only; this one is other IMAP$/m.test(pfM), 'right after an install, with Mail: the kinds come first, so every account with a credential is signed in to, and the one left out is named', (pfM.match(/^.*(made up|Personal|Works):.*$/gm) || []).join(' | '));
  icloud.state.mode = 'login-no'; const pfL = String(await call('mail_preflight', { with_mail: true })); icloud.state.mode = '';
  ok(/^FAIL {2}iCloud made up: the app password kept for it signs in/m.test(pfL) && /^RESULT: PASSED\. \d+ of \d+ checks passed, 1 failed/m.test(pfL) && /^Drafts and changes are now switched ON for: [^\n]*iCloud made up/m.test(pfL), 'a sign-in that fails is named and switches nothing off: marks, moves and drafts through Mail go on', pfL.split('\n').slice(0, 5).join(' / '));
  // (After 1.5.2-rc.2) A new installation can come with empty settings: seen on 21 December 2026. The account was signed in to Microsoft before
  // (the data folder keeps the date), and the two identifiers are missing now: said in one line under the result.
  const EMPTIED = /^SETTINGS TO FILL IN AGAIN: /m;
  await s.stop(); s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20' });
  const LACK = 'SETTINGS TO FILL IN AGAIN: Personal was signed in to Microsoft before \\(since [^)]+\\), and the app ID or the organisation ID is missing from the connector\'s settings now\\. A new installation can come with empty settings: fill in both again, and look at the others too\\. Until then drafts and folders of that account go by Mail\\.';
  // (1.5.3, point 5) The two identifiers were noted while they were in the settings: they are shown, to be copied. Said first, once.
  const pfE = String(await call('mail_preflight', {})); const top = pfE.split('\n\n')[0];
  ok(/^RESULT: PASSED/m.test(pfE) && new RegExp(`^${LACK} To copy into the settings: app ID ${APP.toLowerCase()}; organisation ID ${TENANT.toLowerCase()}\\. `).test(top) && (pfE.match(/SETTINGS TO FILL IN AGAIN/g) || []).length === 1,
    'the two identifiers came back empty after a new installation: the self-check says so first, names the account, and shows what to copy into the settings (1.5.3)', pfE.slice(0, 1200));
  // Without a note (an installation that had none before): told from the date of the sign-in, as since 1.5.2.
  await s.stop(); fs.rmSync(path.join(made.data, 'settings-noted.json'), { force: true }); s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20' });
  const pfG = String(await call('mail_preflight', {})); ok(/^RESULT: PASSED/m.test(pfG) && new RegExp(`^${LACK}$`, 'm').test(pfG.split('\n\n')[0]), 'after 1.5.2-rc.2: the same without a note of the settings: the self-check says so in one line and names the account and what to fill in', pfG.slice(0, 1200));
  await s.stop(); s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20', MAILFILES_MS_APP_ID: APP, MAILFILES_MS_TENANT_ID: TENANT });
  const pfF = String(await call('mail_preflight', { with_mail: true }));
  ok(!EMPTIED.test(pfF) && !EMPTIED.test(pf) && /^ok {4}Personal: the Microsoft sign-in kept for it works/m.test(pfF), 'after 1.5.2-rc.2: with the two identifiers filled in again nothing is said, and the kept sign-in works as before; nor for an account that was never signed in to Microsoft', `${pf.slice(0, 700)} | ${pfF.slice(0, 700)}`);
}

console.log('F. Folders on the Exchange account through Graph');
{
  const fid = (n) => `AAMkAG-made-up-t11-${boxIds[`${B}/${n}`]}`;
  const tokenOf = (t) => (/confirm_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
  const go = async (tool, args) => { const pre = await call(tool, args); return { pre, r: await call(tool, { ...args, confirm_token: tokenOf(pre) }) }; };
  si.forget(); si.answer('yes'); si.windowsOfMail({ switch: 'off' });
  const m1 = await go('mail_create_mailbox', { account: 'Personal', name: 'Made by Graph' });
  const made1 = [...graph.state.folders.values()].find((x) => x.displayName === 'Made by Graph');
  const w1g = si.windows();
  ok(/How: through Microsoft Graph, straight on the Exchange server\. Mail was not asked/.test(m1.pre) && /^Created on the Exchange server: Personal\/Made by Graph, approved in the window on the Mac, through Microsoft Graph/.test(m1.r) && made1 && made1.parentFolderId === 'root'
    && w1g.length === 1 && /Personal\/Made by Graph/.test(w1g[0].message) && /through Microsoft Graph/.test(w1g[0].message), 'a folder at the top level, made through Graph after the click on the Mac, with the switch for Claude Helper off', `${m1.pre.slice(0, 200)} | ${m1.r.slice(0, 200)}`);
  const m2 = await go('mail_create_mailbox', { account: 'Personal', parent: 'Graph parent', names: ['Inside one', 'Inside two'] });
  const ins = [...graph.state.folders.values()].filter((x) => x.parentFolderId === fid('Graph parent')).map((x) => x.displayName).join();
  ok(/^2 of 2 mailboxes created inside "Graph parent"/.test(m2.r) && ins === 'On the server only,Inside one,Inside two', 'two folders inside a folder, by the parent\'s own identifier on the server', m2.r.slice(0, 200));
  const mk = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Made by Graph' });
  ok(mk.isError && /The mailbox "Made by Graph" was created through the connector less than a minute ago, and Mail has not written it into its index yet.* Mail shows it after its next look at the server\. Try again in a few minutes\./.test(mk) && !/at once/.test(mk), 'a folder just made through Graph, named before Mail has it: "Mail shows it after its next look at the server", not "at once" (finding k)', mk);
  // (1.5.2) A move into it is not refused: the preview is given at once, and says that Mail does not list it yet.
  const mkm = await call('mail_move_messages', { ids: [9904], to_mailbox: 'Made by Graph' });
  ok(!mkm.isError && /^PREVIEW\. Nothing has been moved yet\./.test(mkm) && /To: {3}Personal\/Made by Graph \(made by Mail Files less than a minute ago on the Exchange server; Mail does not list it yet\)/.test(mkm) && /confirm_token "[0-9a-f]+"/.test(mkm), '1.5.2: a move into a folder Mail Files has just made through Graph: the preview at once, naming the folder and saying that Mail does not list it yet', mkm);
  const m3 = await go('mail_create_mailbox', { account: 'Personal', parent: 'Graph parent', name: 'On the server ONLY' });
  ok(m3.r.isError && /Personal\/Graph parent\/On the server ONLY was NOT made\. Graph did not make it: the server has a folder of that name there already\./.test(m3.r), 'a name the server has there already: not made, and said so', m3.r);
  si.mail({ rules: { 'Graph parent': 2 } });
  const rn = await go('mail_rename_mailbox', { account: 'Personal', mailbox: 'Graph parent', new_name: 'Graph parent renamed' });
  si.mail({ rules: {} });
  ok(/2 of Mail's rules on this Mac move or copy messages into this mailbox\. After the rename they would still name the old mailbox/.test(rn.pre), 'the preview of a rename through Graph counts Mail\'s rules that name the mailbox, as the route through Mail does', rn.pre);
  ok(/How: through Microsoft Graph, on the Exchange server/.test(rn.pre) && /^Renamed on the Exchange server: Personal\/Graph parent is now Personal\/Graph parent renamed/.test(rn.r) && graph.state.folders.get(fid('Graph parent')).displayName === 'Graph parent renamed', 'a folder renamed through Graph, after the click on the Mac', rn.r.slice(0, 200));
  // (1.4.0-rc.2, point 3 of the check) The folder Graph has under the identifier must be the mailbox meant.
  const gb = graph.state.folders.get(fid('Graph busy')); gb.displayName = 'Someone else\'s folder';
  const rnx = await go('mail_rename_mailbox', { account: 'Personal', mailbox: 'Graph busy', new_name: 'Not this one' });
  ok(rnx.r.isError && /Personal\/Graph busy was NOT renamed: the folder the server has under its identifier is named "Someone else's folder", not "Graph busy"\. Nothing was changed\./.test(rnx.r) && gb.displayName === 'Someone else\'s folder', 'a rename through Graph: Graph\'s folder under that identifier has another name: refused, both names given, nothing renamed (point 3)', String(rnx.r).slice(0, 300));
  gb.displayName = 'Graph busy';
  const ge = graph.state.folders.get(fid('Graph empty')); ge.parentFolderId = fid('Graph full');
  const dx = await go('mail_delete_mailbox', { account: 'Personal', name: 'Graph empty' });
  ok(dx.r.isError && /"Personal\/Graph empty" was NOT deleted: the folder the server has under its identifier lies inside another folder, not at the top level of the account\./.test(dx.r) && graph.state.folders.has(fid('Graph empty')), 'a delete through Graph: the folder with that name lies elsewhere on the server: refused, nothing deleted (point 3)', String(dx.r).slice(0, 300));
  ge.parentFolderId = 'root'; ge.displayName = 'GRAPH EMPTY';
  const d1 = await go('mail_delete_mailbox', { account: 'Personal', name: 'Graph empty' });
  ok(/It is deleted on the Exchange server\. It does not go to Deleted Items; do not count on getting it back\./.test(d1.pre) && /^Deleted on the Exchange server: Personal\/Graph empty, approved in the window on the Mac, through Microsoft Graph, which no longer finds it\. It did not go to Deleted Items; do not count on getting it back\./.test(d1.r) && graph.state.deleted.some((x) => x.id === fid('Graph empty')) && /It does not go to Deleted Items; do not count on getting it back\./.test(si.windows().pop().message) && !/recoverable/.test(d1.pre + d1.r),
    'an empty folder deleted through Graph; the preview, the window and the reply say that it does not go to Deleted Items and not to count on getting it back', d1.r.slice(0, 300));
  // (1.4.0) With Mail closed: the same way, and nothing says that Mail has to be open for it.
  si.mail({ running: false });
  const shut = await call('mail_delete_mailbox', { account: 'Personal', names: ['Graph full', 'Graph busy'] }); const stShut = await call('mail_connector_status');
  const mShut = await go('mail_create_mailbox', { account: 'Personal', name: 'Made with Mail closed' });
  si.mail({ running: true });
  ok(/How: through Microsoft Graph/.test(shut) && /Mail is not open, so Mail's rules were not counted\.$/m.test(shut) && !/has to be open/.test(shut) && !/Only a few/.test(shut) && /^Created on the Exchange server: Personal\/Made with Mail closed/.test(mShut.r),
    'with Mail closed, a folder is made through Graph, and the preview of a delete through Graph says neither that Mail has to be open nor that only a few fit in one request', `${shut} | ${mShut.r}`);
  ok(/Mail is NOT open \([^)]*reading, drafts on the server and folders through Microsoft Graph do not\)/.test(stShut) && /creating mailboxes: [^\n]*on an Exchange account through Microsoft Graph when it is signed in to Microsoft in Mail Files, otherwise through Mail's own window "New Mailbox"[^\n]*Renaming: [^\n]*on an Exchange account through Microsoft Graph when it is signed in; otherwise/.test(stShut) && !/Drafts and changes \(through the Mail application\)/.test(stShut) && /one small request at a time, or, for an account whose credential is set, drafts on iCloud, Google and Exchange and folders on Exchange straight on its server\./.test(stShut),
    'the status says which work needs Mail open and which goes through Microsoft Graph', stShut.split('\n').filter((l) => /Mail is|creating|Drafts and changes/.test(l)).join(' | '));
  const d2 = await go('mail_delete_mailbox', { account: 'Personal', name: 'Graph full' });
  ok(d2.r.isError && /"Personal\/Graph full" was NOT deleted: the server says it holds 3 messages and 0 folders\./.test(d2.r) && graph.state.folders.has(fid('Graph full')), 'a folder the server says is not empty: not deleted', d2.r);
  graph.state.mode = 'throttle';
  const d3 = await go('mail_delete_mailbox', { account: 'Personal', name: 'Graph busy' });
  graph.state.mode = '';
  ok(d3.r.isError && /NOT deleted: Graph could not say whether it is empty \(Graph asked Mail Files to wait 62 seconds/.test(d3.r) && graph.state.folders.has(fid('Graph busy')), 'throttled: nothing deleted, and said so', d3.r);
  ok(!si.calls().some((x) => /^(ui-|select-mailbox|make-|rename-mailbox|open-viewer|empty-state)/.test(x.script)) && graph.state.forbidden.length === 0, "Mail's scripting and Mail's windows were not used for any of it", si.calls().map((x) => x.script).join());
  ok(/\| MAILBOX +\| Personal\/Graph empty \| deleted on the Exchange server through Microsoft Graph \(the plain delete\); Graph no longer finds it; approved in the window on the Mac/.test(await logText()), 'each is in the access log');
  const sn = /^ {2}network: .*$/m.exec(await call('mail_connector_status'))[0];
  ok(/used since this copy started: [^\n]*graph\.microsoft\.com \(last \d{4}-/.test(sn) && !/none of them/.test(sn), 'the last line of the status says which of the five hosts have been used (finding a)', sn);
  // (1.4.0-rc.4, finding l) Mail has taken in the delete, and its index still lists the folder, without the server's
  // identifier; beside it one that lost its identifier without Mail Files.
  const taken = (sql, ...x) => { const db = new DatabaseSync(made.indexFile); try { db.prepare(sql).run(...x); } finally { db.close(); } };
  for (const n of ['Graph empty', 'Graph busy']) taken('DELETE FROM ews_folders WHERE mailbox_id = ?', boxIds[`${B}/${n}`]);
  await s.stop(); s = await start(made, { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20', MAILFILES_MS_APP_ID: APP, MAILFILES_MS_TENANT_ID: TENANT }); // (what is remembered is in the data folder)
  const sl = await call('mail_connector_status'); const day = new Date().getFullYear();
  ok(new RegExp(`^ {4}Personal: Graph empty: deleted by Mail Files on ${day}-[^;\\n]*, left in Mail's index\\. There is nothing to remove in Mail, and nothing is moved into it\\.$`, 'm').test(sl) && /^ {4}Personal: 1 mailbox for which Mail's index holds no identifier of the Exchange server[^\n]*: Graph busy\./m.test(sl), 'a folder Mail Files deleted through Graph is named as that in the status, with its date, and not among the possible false mailboxes; another one still is (finding l)', sl.split('\n').filter((l) => /^ {4}Personal/.test(l)).join(' | ').slice(0, 700));
  const dr2 = await call('mail_delete_mailbox', { account: 'Personal', name: 'Graph empty' });
  ok(dr2.isError && /"Personal\/Graph empty" was deleted by Mail Files on [^\n]*, on the Exchange server\. It is only left in Mail's index; Mail Files does not use it, and there is nothing to remove in Mail\./.test(dr2), 'and no tool uses that folder, also after the connector was started again', dr2);
  // (1.5.0, point 2 of the list) A folder of that name is made again: the left-over entry does not stand in its way.
  const again = await go('mail_create_mailbox', { account: 'Personal', name: 'Graph empty' });
  const newOnes = () => [...graph.state.folders.values()].filter((x) => x.displayName.toLowerCase() === 'graph empty');
  ok(/"Personal\/Graph empty" in Mail's index is only a left-over: the folder was deleted by Mail Files on [^\n]*\. The Exchange server has no folder of that name \(asked just now\), so the entry does not stand in the way\./.test(again.pre) && /^Created on the Exchange server: Personal\/Graph empty/.test(again.r) && newOnes().length === 1, 'a new folder of the same name as a left-over entry: the server is asked, and the folder is made', `${again.pre} | ${again.r}`);
  const early = await call('mail_move_messages', { ids: [9904], to_mailbox: 'Graph empty' });
  ok(!early.isError && /Personal\/Graph empty \(made by Mail Files less than a minute ago on the Exchange server; Mail does not list it yet\)/.test(early) && !/was deleted/.test(early), 'before Mail has taken it in: "just made", not the entry of the folder before it (1.5.2: in a preview given at once)', early);
  taken('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)', newOnes()[0].id, boxIds[`${B}/Graph empty`], 'made-up-sync-state'); await sleep(1700);
  const later = await call('mail_move_messages', { ids: [9904], to_mailbox: 'Graph empty' });
  const idNow = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Graph empty' });
  ok(!later.isError && /confirm_token/.test(later) && String(idNow).includes(newOnes()[0].id), 'once Mail has it: the new folder is used, by its own identifier', `${later} | ${idNow}`);
  // Two entries whose names differ in capitals only: the real one is taken, never the left-over beside it.
  const addBox = (p, sid, deleted) => {
    const db = new DatabaseSync(made.indexFile); let id; try { id = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(url(B, 'ews', p)).lastInsertRowid); if (sid) db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(sid, id, 'made-up-sync-state'); } finally { db.close(); }
    if (deleted) { const file = path.join(made.data, 'mailboxes-deleted.json'); let l = []; try { l = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ } l.push({ account: B, box: id, path: p, when: new Date().toISOString() }); fs.writeFileSync(file, JSON.stringify(l)); }
  };
  addBox('GRAPH TWICE', '', true); addBox('Graph twice', 'AAMkAG-made-up-the-real-one', false); addBox('Server has it', '', true);
  graph.state.folders.set('sv1', { id: 'sv1', displayName: 'Server Has It', parentFolderId: 'root', totalItemCount: 0, childFolderCount: 0 }); await sleep(1700);
  const twice = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'GRAPH TWICE' });
  ok(!twice.isError && /AAMkAG-made-up-the-real-one/.test(twice), 'a real mailbox and a left-over entry of the same name: the real one is taken', twice);
  const onSrv = await call('mail_create_mailbox', { account: 'Personal', name: 'Server has it' });
  ok(onSrv.isError && /The Exchange server has a folder "Server has it" already, and Mail does not show it yet\./.test(onSrv) && !/confirm_token/.test(onSrv), 'the name of a left-over entry that the server has for another folder: refused before any window', onSrv);
}

console.log('F2. A folder made through Graph, used at once (1.5.2)');
{
  const tokenOf = (t) => (/confirm_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
  const goOnOf = (t) => (/continue_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
  const go = async (tool, args) => { const pre = await call(tool, args); return { pre, r: await call(tool, { ...args, confirm_token: tokenOf(pre) }) }; };
  const gf = (n) => [...graph.state.folders.values()].find((x) => x.displayName === n);
  const gid = (n) => (gf(n) || {}).id || 'not made';
  // Mail takes in a folder the server has: its row in Mail's index, with the server's identifier for it.
  const mailLists = (p, sid) => { const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000'); try { const id = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(url(B, 'ews', p)).lastInsertRowid); db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(sid, id, 'made-up-sync-state'); } finally { db.close(); } };
  const ENV = { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20', MAILFILES_MS_APP_ID: APP, MAILFILES_MS_TENANT_ID: TENANT };
  si.forget(); si.answer('yes'); si.windowsOfMail({ switch: 'off' });
  // Point 1: nested folders in one request, the parent first, the inner one by the identifier Graph gave for the parent.
  const n1 = await go('mail_create_mailbox', { account: 'Personal', names: ['Trial 152', 'Trial 152/inner'] });
  ok(!n1.r.isError && /^2 of 2 mailboxes created at the top level of the account Personal, approved in the window on the Mac:/.test(n1.r) && /Personal\/Trial 152\/inner: created on the Exchange server through Microsoft Graph\./.test(n1.r) && gf('Trial 152') && gf('inner') && (gf('inner') || {}).parentFolderId === gid('Trial 152') && si.windows().length === 1,
    '1.5.2 point 1: a folder and a folder inside it in one request, one window: the inner one made inside the new one, by the identifier Graph gave', `${n1.pre} | ${n1.r}`);
  // The decision of 21 December 2026: several folders in one request are made in alphabetical order, each before the folders inside it,
  // whatever the order they were named in (Mail shows new folders in the order they were made).
  const order0 = graph.state.requests.filter((q) => q.method === 'POST' && /mailFolders/.test(q.path)).length;
  const ab = await go('mail_create_mailbox', { account: 'Personal', names: ['Zeta made up', 'alpha made up/first inside', 'Beta made up', 'alpha made up'] });
  const madeOrder = graph.state.requests.filter((q) => q.method === 'POST' && /mailFolders/.test(q.path)).slice(order0).map((q) => (q.body && q.body.displayName) || q.displayName || '');
  ok(!ab.r.isError && /in this order:\n {2}alpha made up\n {2}alpha made up\/first inside\n {2}Beta made up\n {2}Zeta made up/.test(ab.pre) && [gf('alpha made up'), gf('first inside'), gf('Beta made up'), gf('Zeta made up')].every(Boolean) && (gf('first inside') || {}).parentFolderId === gid('alpha made up')
    && /^4 of 4 mailboxes created[^\n]*\n {2}Personal\/alpha made up: [^\n]*\n {2}Personal\/alpha made up\/first inside: [^\n]*\n {2}Personal\/Beta made up: [^\n]*\n {2}Personal\/Zeta made up: /.test(ab.r),
    'several folders in one request: made in alphabetical order (capitals aside), each before the folders inside it, and the preview lists them in that order', `${ab.pre} | ${ab.r} | ${madeOrder.join()}`);
  // Point 1: two requests one right after the other; the parent is not in Mail's index yet.
  const a1 = await go('mail_create_mailbox', { account: 'Personal', name: 'Associations made up' });
  const asked = graph.state.requests.length;
  const a2 = await go('mail_create_mailbox', { account: 'Personal', parent: 'Associations made up', name: 'SCI' });
  ok(!a1.r.isError && !a2.pre.isError && /inside "Associations made up" \(made by Mail Files less than a minute ago on the Exchange server; Mail does not list it yet\)/.test(a2.pre) && /^Created on the Exchange server: Personal\/Associations made up\/SCI, approved in the window on the Mac/.test(a2.r) && gf('SCI') && (gf('SCI') || {}).parentFolderId === gid('Associations made up')
    && graph.state.requests.slice(asked).some((q) => q.method === 'GET' && q.path.includes(`/mailFolders/${gid('Associations made up')}`)),
    '1.5.2 point 1: a folder inside one Mail Files has just made, in the next request: made at once, inside it, after Graph was asked for it by its identifier', `${a2.pre} | ${a2.r}`);
  // (1.5.2-rc.2, point 4) After a folder is made through Graph, the reply says that a move into it can be asked for at once.
  ok(/^Created on the Exchange server: Personal\/Associations made up, [^\n]*Mail shows it after its next look at the server\. A move into it can be asked for at once: after the click in the window, Mail Files waits for Mail's index to hold the folder, and then moves\.$/.test(a1.r) && !/nothing is moved into it/.test(a1.r)
    && /\n\nMail shows them after its next look at the server\. A move into one of them can be asked for at once: after the click in the window, Mail Files waits for Mail's index to hold the folder, and then moves\.$/.test(n1.r),
    '1.5.2-rc.2 point 4: the reply after a folder made through Graph says that a move into it can be asked for at once, for one folder and for several', `${a1.r} | ${n1.r}`);
  // Point 1: the parent as recorded must be the folder the server has under that identifier: its name and its place.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Renamed away' }); (gf('Renamed away') || {}).displayName = 'Renamed in Outlook';
  const rw = await go('mail_create_mailbox', { account: 'Personal', parent: 'Renamed away', name: 'Never made' });
  ok(rw.pre.isError && /the folder the server has under the identifier Mail Files was given for it is named "Renamed in Outlook", not "Renamed away"\. Nothing was made\./.test(rw.pre) && !gf('Never made'), '1.5.2 point 1: a parent from the record that the server has under another name since: refused, nothing made', String(rw.pre));
  await go('mail_create_mailbox', { account: 'Personal', name: 'Moved away' }); (gf('Moved away') || {}).parentFolderId = gid('Trial 152');
  const mw = await go('mail_create_mailbox', { account: 'Personal', parent: 'Moved away', name: 'Never made either' });
  ok(mw.pre.isError && /the folder the server has under the identifier Mail Files was given for it lies elsewhere on the server now\. Nothing was made\./.test(mw.pre) && !gf('Never made either'), '1.5.2 point 1: a parent from the record that lies elsewhere on the server since: refused, nothing made', String(mw.pre));
  // Point 1: the parent is asked of Graph again just before anything is made inside it.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Renamed between' });
  const rbPre = await call('mail_create_mailbox', { account: 'Personal', parent: 'Renamed between', name: 'Not made inside' });
  (gf('Renamed between') || {}).displayName = 'Renamed meanwhile';
  const rb = await call('mail_create_mailbox', { account: 'Personal', parent: 'Renamed between', name: 'Not made inside', confirm_token: tokenOf(rbPre) });
  ok(!rbPre.isError && rb.isError && /is named "Renamed meanwhile", not "Renamed between"\. Nothing was made\./.test(rb) && !gf('Not made inside'), '1.5.2 point 1: a parent from the record renamed between the preview and the click: refused, nothing made', `${rbPre} | ${rb}`);
  // Elsewhere a name with "/" is refused as before.
  const ic = await call('mail_create_mailbox', { account: 'iCloud made up', names: ['Outer', 'Outer/Inner'] });
  ok(ic.isError && /"Outer\/Inner" holds "\/"/.test(ic) && !/confirm_token/.test(ic), 'a folder inside another in one request is made through Graph only: on iCloud a name with "/" is refused as before', ic);
  const loose = await call('mail_create_mailbox', { account: 'Personal', names: ['Alone/Inner'] });
  ok(loose.isError && /"Alone\/Inner" holds "\/"/.test(loose), 'through Graph too, a name with "/" whose first part is not made in the same request is refused as before', loose);

  // Point 2: a move into a folder just made: the preview at once, then Mail Files waits for Mail's index by itself.
  await addPlain(made, { account: B, id: 9910, subject: 'Moved at once', text: 'A made-up message, to be moved into a new folder.', from: ['Carla Dias', 'carla@elsewhere.example'] });
  await addPlain(made, { account: B, id: 9911, subject: 'Moved after a token', text: 'A made-up message, to be moved later.', from: ['Carla Dias', 'carla@elsewhere.example'] });
  await sleep(1700);
  await go('mail_create_mailbox', { account: 'Personal', name: 'Move here at once' });
  si.forget(); si.answer('yes'); const graphMoves = () => graph.state.requests.filter((q) => /\/move$/.test(q.path)).length; const gm0 = graphMoves();
  const mp = await call('mail_move_messages', { ids: [9910], to_mailbox: 'Move here at once' });
  setTimeout(() => mailLists('Move here at once', gid('Move here at once')), 2500);
  const mr = await call('mail_move_messages', { ids: [9910], to_mailbox: 'Move here at once', confirm_token: tokenOf(mp) });
  ok(!mp.isError && /Mail does not list it yet/.test(mp) && !mr.isError && /Mail listed Personal\/Move here at once after \d+ s\./.test(mr) && /1 message moved, approved in the window on the Mac\./.test(mr) && /moved to Personal\/Move here at once; it is now message #\d+/.test(mr) && si.windows().length === 1 && si.calls().filter((x) => x.script === 'move').length === 1,
    '1.5.2 point 2: one preview, one click; Mail Files waits until Mail lists the folder, then moves through Mail, and the message is seen in its place', `${mp} | ${mr}`);
  ok(graphMoves() === gm0 && /\| MOVE +\| #9910 Moved at once \| Personal\/INBOX -> Personal\/Move here at once [^\n]*approved in the window on the Mac/.test(await logText()), 'the move goes through Mail, not through Graph, and is in the log');
  // Point 2: Mail has not listed it within the request: a token to go on, the same messages, the same folder, no new window.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Slow to be listed' });
  await s.stop(); s = await start(made, { ...ENV, MAILFILES_REQUEST_SECONDS: '24' }); // (a shorter request, so that the wait runs out soon; the record is in the data folder)
  si.forget(); si.answer('yes');
  const tp = await call('mail_move_messages', { ids: [9911], to_mailbox: 'Slow to be listed' });
  const tr = await call('mail_move_messages', { ids: [9911], to_mailbox: 'Slow to be listed', confirm_token: tokenOf(tp) });
  ok(/Mail does not list it yet/.test(tp) && /^Mail does not list Personal\/Slow to be listed yet, so nothing has been moved yet \(approved in the window on the Mac\)\./.test(tr) && /continue_token "[0-9a-f]+" \(valid for 10 minutes\)\. No new window opens on the Mac/.test(tr) && !si.calls().some((x) => x.script === 'move') && si.windows().length === 1,
    '1.5.2 point 2: not listed within the request: nothing moved, a token to go on without a new window', tr);
  const other = await call('mail_move_messages', { ids: [9904], to_mailbox: 'Slow to be listed', continue_token: goOnOf(tr) });
  ok(other.isError && /belongs to a different request/.test(other), 'the token to go on is good only for the same messages and the same folder', other);
  mailLists('Slow to be listed', gid('Slow to be listed')); await sleep(1700);
  const tc = await call('mail_move_messages', { ids: [9911], to_mailbox: 'Slow to be listed', continue_token: goOnOf(tr) });
  ok(!tc.isError && /1 message moved, approved in the window on the Mac in an earlier request\./.test(tc) && /moved to Personal\/Slow to be listed; it is now message #\d+/.test(tc) && si.windows().length === 1, '1.5.2 point 2: with the token, once Mail lists it: moved, no new window', tc);
  // (1.5.2-rc.2, point 6) Mail lists the folder late in the wait, and what is left of the request is too little to move 18 messages: a token
  // to go on, in place of a move that could not end in time.
  const many = []; for (let i = 0; i < 18; i++) { many.push(9920 + i); await addPlain(made, { account: B, id: 9920 + i, subject: `Many to move ${i + 1}`, text: 'A made-up message, one of eighteen.', from: ['Carla Dias', 'carla@elsewhere.example'] }); }
  await sleep(1700);
  await go('mail_create_mailbox', { account: 'Personal', name: 'Listed late for many' }); si.forget(); si.answer('yes');
  const lp = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed late for many' });
  setTimeout(() => mailLists('Listed late for many', gid('Listed late for many')), 4000);
  const lr = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed late for many', confirm_token: tokenOf(lp) });
  ok(/^Mail listed Personal\/Listed late for many after \d+ s\. Too little of this request's time is left to move 18 messages within it, so nothing has been moved yet \(approved in the window on the Mac\)\./.test(lr) && /continue_token "[0-9a-f]+" \(valid for 10 minutes\)\. No new window opens on the Mac/.test(lr) && !si.calls().some((x) => x.script === 'move') && si.windows().length === 1,
    '1.5.2-rc.2 point 6: Mail lists the folder late in the wait and too little time is left for 18 messages: nothing moved, a token to go on without a new window', lr);
  // Listed while the window was open (Mail Files reads Mail's index anew after 1.5 s, so a folder listed right after the preview is seen at the
  // first look after the click): the same, because the window has used up time too.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Listed during the window' }); si.forget(); si.answer('yes'); await sleep(1700);
  const wp = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed during the window' });
  mailLists('Listed during the window', gid('Listed during the window'));
  const wr = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed during the window', confirm_token: tokenOf(wp) });
  ok(/Mail does not list it yet/.test(wp) && /^Mail listed Personal\/Listed during the window after \d+ s\. Too little of this request's time is left to move 18 messages within it, so nothing has been moved yet/.test(wr) && goOnOf(wr) && !si.calls().some((x) => x.script === 'move') && si.windows().length === 1,
    '1.5.2-rc.2 point 6: Mail lists the folder while the window is open and too little time is left: nothing moved, a token to go on', `${wp} | ${wr}`);
  // With the token, the folder listed at the first look of the new request: all are moved, although 18 need more than the 24 s of one request
  // here. A token given then would have no end.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Listed between requests' }); si.forget(); si.answer('yes');
  const bp = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed between requests' });
  const br = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed between requests', confirm_token: tokenOf(bp) });
  mailLists('Listed between requests', gid('Listed between requests'));
  const bc = await call('mail_move_messages', { ids: many, to_mailbox: 'Listed between requests', continue_token: goOnOf(br) });
  ok(/^Mail does not list Personal\/Listed between requests yet/.test(br) && !bc.isError && /^18 messages moved, approved in the window on the Mac in an earlier request\.\nMail listed Personal\/Listed between requests after \d+ s\./.test(bc) && si.calls().filter((x) => x.script === 'move').length === 18 && si.windows().length === 1,
    '1.5.2-rc.2 point 6: with the token, Mail listing the folder at the first look: all 18 moved, no new window, no further token', `${br} | ${bc}`);
  // A folder of that name that Mail lists, but under another identifier than the one Graph gave: not that folder.
  await go('mail_create_mailbox', { account: 'Personal', name: 'Listed otherwise' }); mailLists('Listed otherwise', 'AAMkAG-made-up-someone-elses'); await sleep(1700);
  const lo = await call('mail_move_messages', { ids: [9904], to_mailbox: 'Listed otherwise' });
  ok(!lo.isError && /^PREVIEW/.test(lo) && !/Mail does not list it yet/.test(lo), 'a folder of that name that Mail lists under another identifier is taken as any listed folder, as before', lo);
  await s.stop(); s = await start(made, ENV);
}

{
  // (1.4.0-rc.4, finding b) The description of the tool names both routes.
  const dd = (await s.client.listTools()).tools.find((t) => t.name === 'mail_create_draft').description;
  ok(/BY THE SERVER, when the credential of the account is set [^.]*: Mail Files writes the draft itself, as ordinary text, [^.]*Mail need not be open\./.test(dd) && /BY MAIL, when no credential of the account is set: Mail has to be open, [^.]*"quoted" form/.test(dd), 'the description of mail_create_draft names both routes: by the server, and by Mail (finding b)', dd);
}

console.log('E. Forgetting a credential');
{
  si.forget(); si.answer('no'); si.windowsOfMail({ switch: 'on' });
  const r0 = await call('mail_forget_credential', { account: 'Gmail made up' });
  ok(/Claude Helper \(Plugin\) is switched on: programs can press buttons in this window\./.test(si.windows()[si.windows().length - 1].message), 'the window to forget a credential carries the line too while the switch is on');
  si.windowsOfMail({ switch: 'off' });
  ok(/^Nothing was removed: "Keep it" was pressed/.test(r0) && /This window closes by itself after \d+ seconds\. If you have stopped the request in Claude, choose "Keep it"\.$/.test(si.windows().pop().message), '"Keep it": nothing removed; the window ends with the line of finding 20');
  si.answer('yes');
  const r = await call('mail_forget_credential', { account: 'Gmail made up' });
  ok(/^Removed: the app password of "Gmail made up" \(g\.tester@gmail\.example\) is no longer kept on this Mac\..*revoke it at myaccount\.google\.com\/apppasswords\.$/.test(r) && !Object.values(JSON.parse(fs.readFileSync(f('keychain.json'), 'utf8'))).includes(G_PASS), 'removed after the click on the Mac; the reply says where to revoke it', r);
  si.forget();
  const rd = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'After forgetting', body: 'x' });
  ok(/Route: by Mail's scripting, because no app password for Google is kept for this account/.test(rd) && si.calls().some((x) => x.script === 'draft-new'), 'drafts of that account go by Mail again at once');
  const rx = await call('mail_forget_credential', { account: 'Personal' });
  ok(/^Removed: the Microsoft sign-in of "Personal"/.test(rx) && !Object.keys(JSON.parse(fs.readFileSync(f('keychain.json'), 'utf8'))).some((k) => k.includes(X_USER)), 'the Microsoft sign-in is removed with all its parts');
}

await s.stop(); await gmail.close(); await icloud.close(); await graph.close();
done();
