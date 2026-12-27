// Suite 12: one draft instead of two (1.5.0). The real connector against the stand-ins of suite 11: a made-up IMAP
// server, a made-up Graph, a made-up Keychain, the stand-ins for Mail and the window. No real server is ever reached:
// how iCloud, Google and Exchange answer is proven only by the trials on real mail.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { freshStore, start, judge, addPlain, part, sleep } from './lib/env.mjs';
import { startImap } from './lib/fake-imap.mjs';
import { startGraph } from './lib/fake-graph.mjs';

const { ok, done } = judge('test12');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { DatabaseSync } = await import('node:sqlite');
const made = freshStore('t12');
const A = made.facts.accounts.A; const B = made.facts.accounts.B;
const GG = 'D1B2C3D4-5555-4EEE-8EEE-000000000005'; const IC = 'E1B2C3D4-6666-4FFF-8FFF-000000000006';
const G_USER = 'g.tester@gmail.example'; const I_USER = 'g.tester@icloud.example'; const X_USER = made.facts.me.B;
const G_PASS = 'abcdefghijklmnop'; const I_PASS = 'abcd-efgh-ijkl-mnop'; const FULL = 'Gil Alexander-Tester';
{
  const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
  const add = (acc, scheme, p) => { const u = `${scheme}://${acc}/${p.split('/').map(encodeURIComponent).join('/')}`; const was = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(u); return was ? Number(was.id) : Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(u).lastInsertRowid); };
  for (const p of ['INBOX', '[Gmail]/All Mail', '[Gmail]/Drafts', '[Gmail]/Trash']) add(GG, 'imap', p);
  for (const p of ['INBOX', 'Drafts', 'Deleted Messages']) add(IC, 'imap', p);
  for (const p of ['Drafts', 'Send Later', 'Deleted Items']) { const id = add(B, 'ews', p); db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-t12-${id}`, id, 'made-up-sync-state'); }
  db.close();
  const adb = new DatabaseSync(made.accountsFile);
  adb.exec(`INSERT INTO ZACCOUNT VALUES (5, 1, NULL, 7, '${GG}', 'Gmail made up', '${G_USER}'); INSERT INTO ZACCOUNT VALUES (6, 1, NULL, 7, '${IC}', 'iCloud made up', '${I_USER}'); INSERT INTO Z_2ENABLEDDATACLASSES VALUES (5, 2), (6, 2);`);
  adb.close();
}
await addPlain(made, { account: GG, id: 9902, subject: 'In the Google inbox', text: 'A made-up message in the Google inbox.\nSecond line.', from: ['Ana Souza', 'ana@elsewhere.example'], conversation: 770011 });
await addPlain(made, { account: IC, id: 9903, subject: 'In the iCloud inbox', text: 'A made-up message in the iCloud inbox.', from: ['Bruno Lima', 'bruno@elsewhere.example'] });
await addPlain(made, { account: B, id: 9904, subject: 'On the Exchange account', text: 'A made-up message on Exchange.', from: ['Carla Dias', 'carla@elsewhere.example'], conversation: 770022 });
await addPlain(made, { account: A, id: 9905, subject: 'At Alder Works', text: 'A made-up message.', from: ['Ana Souza', 'ana@elsewhere.example'] });
// (1.5.2-rc.3, point 1) A message the account wrote to itself: a reply to it has no recipient at all.
await addPlain(made, { account: B, id: 9906, subject: 'To myself', text: 'A made-up note to myself.', from: [FULL, X_USER], to: [[FULL, X_USER]], conversation: 770033 });
fs.writeFileSync(path.join(made.home, 'Downloads', 'report.pdf'), Buffer.from('%PDF-1.4 made up report'));
const folders = { google: [['INBOX', []], ['[Gmail]/All Mail', ['\\All']], ['[Gmail]/Drafts', ['\\Drafts']], ['[Gmail]/Trash', ['\\Trash']]], icloud: [['INBOX', []], ['Drafts', ['\\Drafts']], ['Deleted Messages', ['\\Trash']]] };
const gmail = await startImap({ users: { [G_USER]: { pass: G_PASS, folders: folders.google } } });
const icloud = await startImap({ users: { [I_USER.split('@')[0]]: { pass: I_PASS, folders: folders.icloud } } });
const graph = await startGraph({ user: X_USER });
const HOSTS = JSON.stringify({ 'imap.gmail.com': gmail.port, 'imap.mail.me.com': icloud.port, 'graph.microsoft.com': graph.port, 'login.microsoftonline.com': graph.port, 'outlook.office365.com': graph.port });
const f = (n) => path.join(made.base, n);
const ENV = { MAILFILES_TEST_HOSTS: HOSTS, MAILFILES_SIGNIN_SECONDS: '4', MAILFILES_WINDOW_SECONDS: '20', MAILFILES_MS_APP_ID: '11111111-2222-4333-8444-555555555555', MAILFILES_MS_TENANT_ID: '66666666-7777-4888-9999-000000000000' };

// The parts of the connector asked directly in this suite look at the same made-up places (they read this when they are loaded).
Object.assign(process.env, { MAILFILES_MAIL_ROOT: made.mailFolder, MAILFILES_ACCOUNTS_DB: made.accountsFile, MAILFILES_DATA_DIR: made.data, MAILFILES_HOME_DIR: made.home, MAILFILES_TEST_CA: path.join(HERE, 'fixtures', 'tls', 'servers.crt'), MAILFILES_KEYCHAIN_CMD: JSON.stringify([process.execPath, path.join(HERE, 'lib', 'keychain-as-told.mjs')]), KEYCHAIN_FILE: f('keychain.json'), ...ENV });
const { composeDraft } = await part('lib/compose.js');
const { readContent } = await part('lib/content.js');
const tokenOf = (t) => (/confirm_token "([0-9a-f]+)"/.exec(t) || [])[1];

console.log('A. A new version of a draft, from the bytes of the old one');
{
  const { changedDraft, replaceOwnText, bareOfThread } = await part('lib/compose.js');
  const me = { name: FULL, address: G_USER }; const ana = { name: 'Ana Souza', address: 'ana@elsewhere.example' };
  const reply = composeDraft({ from: me, to: [ana], cc: [{ address: 'copy@elsewhere.example' }], subject: 'Re: Offer', text: 'My old answer.\nSecond line.', quote: { line: 'On 1 May 2026, Ana wrote:', text: 'Line one\nLine two', html: '<html><body><p>Line one</p><p>Line two, <b>bold</b></p></body></html>' }, files: [{ name: 'Oferta São Paulo.pdf', bytes: crypto.randomBytes(5000) }, { name: 'b.txt', bytes: Buffer.from('b') }], inReplyTo: '<o@x>', references: ['<a@x>', '<o@x>'] });
  const head = (b) => b.toString('latin1').split('\r\n\r\n')[0]; const get = (b, n) => (new RegExp(`^${n}: (.*(?:\\r\\n[ \\t].*)*)`, 'mi').exec(head(b)) || [])[1];
  const raw = reply.bytes; const old = readContent(raw);
  const s1 = changedDraft(raw, { subject: 'Re: Offer, São Paulo' }); const n1 = readContent(s1.bytes);
  const bodyOf = (b) => b.toString('latin1').slice(b.toString('latin1').indexOf('\r\n\r\n'));
  ok(n1.subject === 'Re: Offer, São Paulo' && bodyOf(s1.bytes) === bodyOf(raw) && n1.to[0].name === 'Ana Souza' && n1.cc[0].address === 'copy@elsewhere.example' && n1.from[0].address === G_USER, 'only the subject named: every part goes over byte for byte, and the recipients and the sender stay');
  ok(get(s1.bytes, 'In-Reply-To') === '<o@x>' && get(s1.bytes, 'References') === get(raw, 'References') && n1.messageId !== old.messageId && n1.messageId === s1.messageId && get(s1.bytes, 'X-Uniform-Type-Identifier') === 'com.apple.mail-draft' && get(s1.bytes, 'X-Universally-Unique-Identifier') !== get(raw, 'X-Universally-Unique-Identifier'), 'it stays in its thread; its Message-ID and its marks of a draft are new');
  ok([...s1.bytes].every((b) => b < 128) && !/[^\r]\n/.test(s1.bytes.toString('latin1')), 'and it is 7-bit with CRLF line ends');
  const s2 = changedDraft(raw, { text: 'My new answer. Ünï.\n\nRegards' }); const n2 = readContent(s2.bytes);
  ok(n2.text === `My new answer. Ünï.\n\nRegards\n\nOn 1 May 2026, Ana wrote:\n\n> Line one\n> Line two` && s2.what === 'quote' && !s2.lost.length, 'a reply: the text above the quote is replaced, the quote stays as it was (point C)', n2.text);
  const h2 = s2.bytes.toString('latin1').replace(/=\r\n/g, '').replace(/=3D/g, '=');
  ok((h2.match(/<blockquote type="cite">/g) || []).length === 1 && /Line two, <b>bold<\/b>/.test(h2) && !/My old answer/.test(h2) && (h2.match(/<div style="font-family: Tahoma/g) || []).length === 1 && (h2.match(/<div[ >]/g) || []).length === (h2.match(/<\/div>/g) || []).length, 'the same in the formatted part: one quote with its formatting, Tahoma once, every block closed', h2.slice(h2.indexOf('<body'), h2.indexOf('</body>')));
  const twice = changedDraft(s2.bytes, { text: 'A third.' }); const h3 = twice.bytes.toString('latin1').replace(/=\r\n/g, '').replace(/=3D/g, '=');
  ok(readContent(twice.bytes).text === 'A third.\n\nOn 1 May 2026, Ana wrote:\n\n> Line one\n> Line two' && (h3.match(/<div[ >]/g) || []).length === (h3.match(/<\/div>/g) || []).length, 'and changed a second time: nothing piles up');
  const partsOf = (c) => c.attachments.map((x) => `${x.name}:${x.size}`).join('|'); const same = (b) => { const c = readContent(b); return c.attachments.map((x) => b.toString('latin1', x.node.start, x.node.end)); };
  ok(partsOf(n2) === partsOf(old) && JSON.stringify(same(s2.bytes)) === JSON.stringify(same(raw)), 'the files go over byte for byte, with the text changed as well');
  const s3 = changedDraft(raw, { remove: [old.attachments[0].part], add: [{ name: 'new.pdf', bytes: Buffer.from('%PDF new') }], to: [{ address: 'bruno@elsewhere.example' }], cc: [], bcc: [ana] }); const n3 = readContent(s3.bytes);
  ok(n3.attachments.map((x) => x.name).join() === 'b.txt,new.pdf' && n3.text === old.text && n3.to.length === 1 && n3.to[0].address === 'bruno@elsewhere.example' && !n3.cc.length && n3.bcc[0].address === ana.address, 'a file taken out, one added, each list of recipients the new one, an empty one taken away; the text stays', n3.attachments.map((x) => x.name).join());
  const fw = composeDraft({ from: me, to: [ana], subject: 'Fwd: Offer', text: '', forward: { head: ['Begin forwarded message:', '', 'From: a@elsewhere.example'], text: 'The forwarded text.', html: '<html><body><p>The forwarded text.</p></body></html>' } });
  const f1 = changedDraft(fw.bytes, { text: 'See below.' }); const f2 = changedDraft(f1.bytes, { text: '', subject: 'My own words' }); const f3 = changedDraft(f2.bytes, { text: 'Again.' });
  ok(f1.what === 'forward' && /^See below\.\n\nBegin forwarded message:\n\nFrom: a@elsewhere\.example\n\nThe forwarded text\.$/.test(readContent(f1.bytes).text) && readContent(f2.bytes).text === readContent(fw.bytes).text && f3.what === 'forward', 'a forward: the text above the forwarded message, found also when there was none, and when the subject no longer says "Fwd:" (point C)', readContent(f1.bytes).text);
  const nw = composeDraft({ from: me, to: [ana], subject: 'Offer', text: 'Old text.\n\nOld end.' }); const w1 = changedDraft(nw.bytes, { text: 'New text.' });
  ok(w1.what === 'all' && readContent(w1.bytes).text === 'New text.' && !/Old/.test(w1.bytes.toString('latin1')), 'a new draft: the whole text is replaced (point C)');
  const refuses = (html, opt) => replaceOwnText(html, 'x', opt).refused || '';
  ok(/belongs to a thread, but the quoted message is not marked/.test(refuses('<html><body><div>Mine</div><div class="gmail_quote">On Monday, Ana wrote: y</div></body></html>', { thread: true })) && /seems to hold an earlier message/.test(refuses('<body>Mine<div id="divRplyFwdMsg">From: x</div></body>')) && /neither a reply nor a forward/.test(refuses('<body>Mine<blockquote type="cite">A saying</blockquote></body>')) && /plain text without formatting/.test(changedDraft(Buffer.from('Subject: Re: x\r\nFrom: a@b.example\r\n\r\nMine\r\n> theirs'), { text: 'x' }).refused), 'where the place cannot be told, nothing is guessed: refused, with the reason');
  // A draft Mail's scripting made: its text lies in Mail's own wrapper, a blockquote that quotes nothing.
  const wrap = '<html><body><div><br></div><div class="Apple-Mail-URLShareWrapperClass"><blockquote type="cite" style="border-left-style: none;">Mine</blockquote></div></body></html>';
  ok(replaceOwnText(wrap, 'New').what === 'all' && /<div>New<\/div>/.test(replaceOwnText(wrap, 'New').html) && !/Mine/.test(replaceOwnText(wrap, 'New').html) && /belongs to a thread/.test(refuses(wrap, { thread: true })), 'text a program handed to Mail: on a new draft replaced, on a reply refused, never taken for the quote');
  const rich = replaceOwnText('<html><head><style>p{}</style><meta charset="iso-8859-1"></head><body dir="auto"><div style="color: red">My <b>own</b> <img src="cid:pic@x"></div><div id="AppleMailSignature">Gil</div><div><blockquote type="cite"><p>Theirs</p><img src="cid:inq@x"></blockquote></div>below it</body></html>', 'New', { thread: true });
  ok(rich.lost.join() === 'formatting,pictures,a signature' && /<style>p\{\}<\/style>/.test(rich.html) && /charset="?utf-8/.test(rich.html) && /<p>Theirs<\/p>/.test(rich.html) && /below it/.test(rich.html) && !/My|AppleMailSignature|pic@x/.test(rich.html), 'what is lost with the old text is named (formatting, pictures, a signature); what stands below the quote stays', JSON.stringify(rich.lost) + rich.html);
  ok(!replaceOwnText('<body><div>The signature of the contract</div></body>', 'x').lost.length, 'the word "signature" in the text is not taken for one');
  // Pictures: one in the quote stays beside the formatted text, one of the replaced text goes with it, files stay.
  const pic = (id) => `--R\r\nContent-Type: image/png; name="${id}.png"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: inline; filename="${id}.png"\r\nContent-ID: <${id}@x>\r\n\r\niVBORw0KGgo=\r\n`;
  const rel = Buffer.from(`From: ${G_USER}\r\nTo: ana@elsewhere.example\r\nSubject: Re: Pictures\r\nIn-Reply-To: <o@x>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="Q"\r\n\r\n--Q\r\nContent-Type: text/plain\r\n\r\nMine\r\n\r\n> Theirs\r\n--Q\r\nContent-Type: multipart/related; boundary="R"\r\n\r\n--R\r\nContent-Type: text/html\r\n\r\n<html><body>Mine <img src="cid:own@x"><blockquote type="cite">Theirs <img src="cid:quoted@x"></blockquote></body></html>\r\n${pic('own')}${pic('quoted')}${pic('loose')}--R--\r\n--Q--\r\n`, 'latin1');
  const pr = changedDraft(rel, { text: 'New' }); const pc = readContent(pr.bytes); const pt = pr.bytes.toString('latin1');
  ok(pc.attachments.map((x) => x.name).join() === 'quoted.png,loose.png' && /multipart\/related/.test(pt) && pt.indexOf('quoted.png') < pt.indexOf('loose.png') && pc.text === 'New\n\n> Theirs', 'a picture of the quote stays, one of the replaced text goes with it, and a file that is named nowhere stays', `${pc.attachments.map((x) => x.name).join()} | ${pc.text}`);
  const plainOnly = Buffer.from(`From: ${G_USER}\r\nSubject: Note\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAll mine`, 'latin1');
  ok(readContent(changedDraft(plainOnly, { text: 'New' }).bytes).text === 'New' && readContent(changedDraft(plainOnly, { add: [{ name: 'a.txt', bytes: Buffer.from('a') }] }).bytes).text === 'All mine', 'a draft in plain text: its text replaced, or a file added beside it');
  ok(bareOfThread('RE: Fwd:  AW: Re[2]: Offer  12') === 'Offer 12' && bareOfThread('Reply to: x') === 'Reply to: x' && bareOfThread('Re:') === '', 'a subject without "Re:", "Fwd:" and their kin');
  for (const [what, html] of [['"<blockquote " repeated', '<blockquote '.repeat(120_000)], ['"<blockquote>" repeated', '<blockquote>'.repeat(120_000)], ['"<meta " repeated', '<meta '.repeat(200_000)], ['"<div" repeated', '<div'.repeat(300_000)]]) {
    const t0 = performance.now(); replaceOwnText(html, 'x', { thread: true }); replaceOwnText(html, 'x'); const ms = Math.round(performance.now() - t0);
    ok(ms < 900, `hostile HTML, ${what} (${html.length.toLocaleString('en')} characters): gone through in well under a second`, `${ms} ms`);
  }
}

let s = await start(made, ENV);
const si = made.standIns;
const call = (...x) => s.call(...x);
const logText = async () => String(await call('mail_access_log', { lines: 400 }));
si.mail({ accounts: [[A, 'Alder Works', true, 'x', 'imap'], [B, 'Personal', true, 'y', 'unknown', FULL], [made.facts.accounts.C, 'Old ERP', false, 'z', 'imap'], [GG, 'Gmail made up', true, 'g', 'imap', FULL], [IC, 'iCloud made up', true, I_USER, 'iCloud', FULL]] });
{
  const pf = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED\./m.test(pf), 'the self-check with Mail passes on the made-up store', pf.split('\n').filter((l) => /FAIL/.test(l)).join(' | ').slice(0, 400));
  si.answer('yes'); fs.writeFileSync(f('browser-answer.txt'), 'ok');
  fs.writeFileSync(f('window-secrets.txt'), G_PASS); const g = await call('mail_set_credential', { account: 'Gmail made up' });
  fs.writeFileSync(f('window-secrets.txt'), I_PASS); const i = await call('mail_set_credential', { account: 'iCloud made up' });
  const x = await call('mail_set_credential', { account: 'Personal' });
  ok(![g, i, x].some((r) => r.isError), 'the three accounts are signed in', [g, i, x].map((r) => r.slice(0, 160)).join(' | '));
  // The self-check says for iCloud and Google what changing a draft needs.
  const p1 = await call('mail_preflight', {}); gmail.state.noMove = true; const was = icloud.state.users; icloud.state.users = { [I_USER.split('@')[0]]: { pass: I_PASS, folders: folders.icloud.slice(0, 2) } }; const p2 = await call('mail_preflight', {}); gmail.state.noMove = false; icloud.state.users = was;
  ok(/Gmail made up: for changing a draft: its Trash is "\[Gmail\]\/Trash"; the server moves the old version there in one step/.test(p1) && /Gmail made up: for changing a draft: [^\n]*does not offer to move a message in one step, so the old version goes there through Mail, which has to be open/.test(p2) && /iCloud made up: for changing a draft: NO Trash folder could be told/.test(p2) && /^RESULT: PASSED/m.test(p2), 'the self-check says whether a draft can be changed at iCloud and Google: the Trash, and the move in one step', `${p1.slice(-1500)}`);
  const st = await call('mail_connector_status'); ok(/changing a draft that is there already \(1\.5\.1\): on the account's server only, as a new version on every account, after a click in the window on this Mac; the old one then goes to the Trash \(on Exchange to Deleted Items\)/.test(st) && /five hosts/.test(st) && !/in place/.test(st), '1.5.1: the status says where and how a draft is changed');
}
// A message of the made-up index put into another mailbox, or out of it, as Mail does when it has looked at the server.
const index = (sql, ...x) => { const db = new DatabaseSync(made.indexFile); try { db.exec('PRAGMA busy_timeout = 3000'); return db.prepare(sql).run(...x); } finally { db.close(); } };
let nextId = 9950;
// A draft in Mail's index under a number, with the Message-ID it has on the server.
const inIndex = async (account, mailbox, subject, { messageId = null, conversation = null, to = [['Ana Souza', 'ana@elsewhere.example']], text = 'A made-up draft.', date = undefined } = {}) => {
  const id = nextId++; const me = { [GG]: G_USER, [IC]: I_USER, [B]: X_USER, [A]: made.facts.me.A }[account];
  await addPlain(made, { account, mailbox, id, subject, text, from: [FULL, me], to, conversation, ...(date ? { date } : {}) });
  if (messageId) index('UPDATE message_global_data SET message_id_header = ? WHERE message_id = ?', messageId, id);
  await sleep(1700); return id; // (the connector reads the index again after a second and a half at the soonest)
};

console.log('B. Another draft of the same letter');
{
  const none = await call('mail_create_draft', { kind: 'reply', message: 9902, body: 'My first answer.' });
  ok(!none.isError && /^Reply draft placed in Drafts/.test(none) && !/ANOTHER DRAFT/.test(none), 'no other draft: not a word about one', none.slice(0, 300));
  const same = await inIndex(GG, '[Gmail]/Drafts', 'Re: In the Google inbox');
  const r1 = await call('mail_create_draft', { kind: 'reply', message: 9902, body: 'My second answer.' });
  ok(!r1.isError && new RegExp(`^ANOTHER DRAFT IS IN DRAFTS FOR THE SAME CONVERSATION OR THE SAME SUBJECT, as Mail's index has it:\\n  #${same}  2026-06-25[^\\n]*  \\(a reply\\) Re: In the Google inbox\\nAsk the user whether both are meant: a reply and a forward of one message are two letters\\.`).test(r1), 'a second reply to the same message: the first lines of the reply name the draft that is there, with its number, date and kind, and the user is to be asked whether both are meant (point 3 of the check of rc.1)', r1.slice(0, 500));
  const thread = await inIndex(GG, '[Gmail]/Drafts', 'Quite another subject', { conversation: 770011 });
  const r2 = await call('mail_create_draft', { kind: 'reply_all', message: 9902, body: 'A third.' });
  ok(new RegExp(`^2 OTHER DRAFTS ARE IN DRAFTS FOR THE SAME CONVERSATION OR THE SAME SUBJECT[\\s\\S]*#${thread} [^\\n]*  \\(new\\) Quite another subject`).test(r2) && r2.includes(`#${same} `), 'a draft of the same conversation with another subject is named too', r2.slice(0, 500));
  const r3 = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'fwd: RE:  in the google INBOX', body: 'A new letter.' });
  ok(new RegExp(`^ANOTHER DRAFT IS IN DRAFTS[\\s\\S]*#${same} `).test(r3) && !r3.includes(`#${thread} `), 'a new draft with the same subject but for "Re:", "Fwd:" and capitals; a draft of a thread it does not belong to is not named', r3.slice(0, 500));
  const r4 = await call('mail_create_draft', { kind: 'new', account: 'iCloud made up', to: 'ana@elsewhere.example', subject: 'In the Google inbox', body: 'From another account.' });
  ok(!r4.isError && !/ANOTHER DRAFT/.test(r4), 'a draft of another account is not named', r4.slice(0, 300));
  await inIndex(A, 'Drafts', 'A letter by Mail');
  const r5 = await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'ana@elsewhere.example', subject: 'A letter by Mail', body: 'Through Mail.' });
  ok(!r5.isError && /^ANOTHER DRAFT IS IN DRAFTS/.test(r5) && /Route: by Mail's scripting/.test(r5) && (r5.match(/A letter by Mail\n/g) || []).length >= 1, 'and on the way through Mail as well, without the draft just made', r5.slice(0, 500));
  for (const id of [same, thread]) index('DELETE FROM messages WHERE ROWID = ?', id); await sleep(1700);
}

console.log('C. What is asked of Graph for a draft that is there already');
const netPart = await part('lib/net.js'); const graphPart = await part('lib/graph.js');
const inGraph = async (mime) => { const r = await graphPart.placeDraft(X_USER, mime, { deadline: Date.now() + 10_000 }); return [...graph.state.messages.values()].find((x) => x.id === r.id); };
{
  const opts = { deadline: Date.now() + 20_000 };
  const c = composeDraft({ from: { name: FULL, address: X_USER }, to: [{ address: 'ana@elsewhere.example' }], subject: "It's a draft", text: 'Old.', files: [{ name: 'a.txt', bytes: Buffer.from('aaa') }] });
  const d = await inGraph(c.bytes);
  const ids = await graphPart.findDrafts(X_USER, c.messageId, opts); const r = await graphPart.readDraft(X_USER, ids[0], opts);
  ok(ids.length === 1 && ids[0] === d.id && r.isDraft === true && r.attachments.length === 1 && r.attachments[0].id && r.internetMessageHeaders.some((x) => x.name === 'X-Uniform-Type-Identifier') && /^W\//.test(r['@odata.etag']), 'a draft found in Drafts by its Message-ID, and read whole, with its files and its header lines');
  try {
    const whole = await graphPart.draftMime(X_USER, d.id, opts);
    ok(Buffer.isBuffer(whole) && whole.equals(c.bytes), '1.5.1: a draft read whole, in MIME form, as the server has it');
    await graphPart.setRecipients(X_USER, d.id, { toRecipients: [{ emailAddress: { address: 'bruno@elsewhere.example' } }], subject: 'Not this' }, opts);
    ok(d.toRecipients[0].emailAddress.address === 'bruno@elsewhere.example' && d.subject === "It's a draft" && graph.state.patches.length === 1 && graph.state.patches[0].fields.join() === 'toRecipients' && !graph.state.patches[0].ifMatch, '1.5.1: setting the recipients changes the recipients and nothing else');
    ok(!graphPart.changeDraft && !graphPart.removeFile, '1.5.1 point a: nothing in the door changes a draft in place or takes a file out of one any more');
    d.isDraft = false; let e = null; try { await graphPart.draftToDeletedItems(X_USER, d.id, opts); } catch (x) { e = x; } d.isDraft = true;
    ok(e && /not a draft/.test(e.message) && d.parentFolderId === 'drafts' && !graph.state.moved.length, '1.5.1 point a: a message the server does not call a draft is not moved', String(e));
    const moved = await graphPart.draftToDeletedItems(X_USER, d.id, opts); const there = await graphPart.findDeleted(X_USER, c.messageId, opts); const left = await graphPart.findDrafts(X_USER, c.messageId, opts);
    ok(moved && d.parentFolderId === 'deleteditems' && there.length === 1 && there[0] === d.id && !left.length && graph.state.moved.length === 1, '1.5.1 point a: a draft moved to Deleted Items, and found there by its Message-ID, no longer in Drafts');
    graph.state.moved.length = 0;
  } catch (e) { ok(false, '1.5.1: the door reads a draft whole, sets its recipients and moves it to Deleted Items', String(e && e.stack || e).slice(0, 300)); }
  graph.state.messages.clear(); graph.state.patches.length = 0; graph.state.counts = {};
}

console.log('D. The one message that is moved by IMAP');
{
  const { imapSession } = await part('lib/imap.js'); const at = (fn, extra = {}) => imapSession('imap.gmail.com', { user: G_USER, pass: G_PASS, deadline: Date.now() + 15_000, ...extra }, fn);
  const c = composeDraft({ from: { address: G_USER }, to: [{ address: 'ana@elsewhere.example' }], subject: 'Old', text: 'Old.' });
  const put = await at((x) => x.append('[Gmail]/Drafts', c.bytes));
  const t = await at(async (x) => { const tr = await x.trash(); const can = await x.offers('MOVE'); await x.draftToTrash({ drafts: '[Gmail]/Drafts', uid: put.uid, uidValidity: gmail.state.uidValidity, trash: tr.name }); await x.examine(tr.name); return { tr, can, there: await x.searchMessageId(c.messageId) }; });
  ok(t.tr.name === '[Gmail]/Trash' && !t.tr.said && t.can && t.there.length === 1 && gmail.state.moves.length === 1 && gmail.state.moves[0].to === '[Gmail]/Trash', 'one message out of Drafts into the folder the server marks as Trash, in one step, and found there');
  const put2 = await at((x) => x.append('[Gmail]/Drafts', c.bytes)); const errs = [];
  for (const [set, args] of [[{}, { uidValidity: 1 }], [{ moveFault: 'no' }, {}], [{ selectNo: true }, {}]]) { Object.assign(gmail.state, { moveFault: '', selectNo: false }, set); try { await at((x) => x.draftToTrash({ drafts: '[Gmail]/Drafts', uid: put2.uid, uidValidity: gmail.state.uidValidity, trash: '[Gmail]/Trash', ...args })); errs.push('none'); } catch (e) { errs.push(e.message); } }
  Object.assign(gmail.state, { moveFault: '', selectNo: false });
  ok(/numbered its messages anew/.test(errs[0]) && /did not move it/.test(errs[1]) && /did not open/.test(errs[2]) && gmail.state.moves.length === 1, 'numbered anew, refused, not opened: nothing is moved, and each says so', errs.join(' | '));
  ok(!gmail.state.forbidden.length && gmail.state.commands.filter((x) => /MOVE/.test(x)).every((x) => /UID MOVE \d+ /.test(x)), 'and no other command was said', gmail.state.forbidden.join(' | '));
  gmail.state.appended.length = 0; gmail.state.moves.length = 0; gmail.state.commands.length = 0;
}

console.log('E. The fifth host');
{
  const { uploadAddress, httpsRequest, HOSTS: allowed } = netPart; const good = "https://outlook.office365.com/api/gv1.0/users('a@b')/messages('AAMk=')/AttachmentSessions('AAMk')?authtoken=secret-access-code-x";
  let taken; try { taken = uploadAddress(good) === new URL(good).toString() && Boolean(uploadAddress(good.replace('/api/gv1.0/users', '/API/beta/Users').replace('/messages', '/Messages'))); } catch (e) { taken = `refused: ${e.message}`; }
  ok(allowed['outlook.office365.com'] === 443 && Object.keys(allowed).length === 5 && taken === true, 'outlook.office365.com is the fifth host, for the address of an upload session, in any letter case', String(taken));
  const bad = [good.replace('outlook.office365.com', 'outlook.office365.com.evil.example'), good.replace('outlook.office365.com', 'outlook.office.com'), good.replace('https:', 'http:'), good.replace('outlook.office365.com', 'x:y@outlook.office365.com'), good.replace('outlook.office365.com', 'outlook.office365.com:8443'), "https://outlook.office365.com/api/gv1.0/users('a@b')/messages('AAMk=')/send", "https://outlook.office365.com/api/gv1.0/users('a@b')/messages('AAMk=')/AttachmentSessions('x')/../../send", 'https://outlook.office365.com/', good.replace("/AttachmentSessions('AAMk')", '/send'), 'not an address', undefined];
  const said = bad.map((x) => { try { uploadAddress(x); return ''; } catch (e) { return e instanceof netPart.NetRefused ? e.message : `OTHER ${e.message}`; } });
  ok(said.every((x) => x && !x.startsWith('OTHER') && !/secret-access-code/.test(x)), 'any other host, port, path or form is refused, and no refusal shows the access code', said.map((x, i) => (x && !x.startsWith('OTHER') ? '' : bad[i])).join(' '));
  const tries = []; for (const [url, opt] of [[good, {}], [good, { method: 'PUT' }], [good, { method: 'GET', upload: true }], [good, { method: 'POST', upload: true }], [good, { method: 'PUT', upload: true, headers: { AUTHORIZATION: 'Bearer x' } }], ['https://graph.microsoft.com/v1.0/me/', { method: 'PUT', upload: true }]]) { try { await httpsRequest(url, opt); tries.push('let through'); } catch (e) { tries.push(e instanceof netPart.NetRefused ? 'refused' : e.message); } }
  ok(tries.every((x) => x === 'refused'), 'that host is asked for an upload only, by PUT or DELETE, and never with the sign-in', tries.join(' | '));
}

console.log('F. A larger file, in pieces');
{
  const opts = () => ({ deadline: Date.now() + 20_000 }); const c = composeDraft({ from: { name: FULL, address: X_USER }, to: [], subject: 'Large', text: 'Large.' });
  const d = await inGraph(c.bytes); const big = crypto.randomBytes(7_000_001); const st = graph.state; st.puts.length = 0;
  await graphPart.addLargeFile(X_USER, d.id, { name: 'São Paulo.bin', bytes: big }, opts());
  ok(d.attachments.length === 1 && d.attachments[0].name === 'São Paulo.bin' && d.attachments[0].bytes.equals(big) && st.puts.length === 3 && st.puts.every((p) => p.bytes <= 3_200_000) && st.puts[1].from === 3_200_000 && !st.uploads.size, 'a file of 7 MB goes up in three pieces, in order, and is there byte for byte', JSON.stringify(st.puts));
  const faults = []; const bad = async (set, back) => { st.counts = {}; st.dropped = 0; const n = st.puts.length; Object.assign(st, set); let e = null; try { await graphPart.addLargeFile(X_USER, d.id, { name: 'x.bin', bytes: big }, set.opts || opts()); } catch (x) { e = x; } Object.assign(st, back); faults.push({ said: String(e && e.message), puts: st.puts.length - n, dropped: st.dropped }); };
  await bad({ failAt: { PUT: 2 } }, { failAt: {} }); await bad({ uploadAsks: 100 }, { uploadAsks: undefined }); await bad({ uploadHost: 'attachments.office.net' }, { uploadHost: '' }); await bad({ uploadPath: '/api/x/elsewhere' }, { uploadPath: '' }); await bad({ opts: { deadline: Date.now() + 2100 }, pieceMs: 900 }, { pieceMs: 0 });
  ok(d.attachments.length === 1 && faults[0].dropped === 1 && faults[1].dropped === 1 && faults[4].dropped === 1 && /did not take the file \(500\)/.test(faults[0].said) && /another piece of the file/.test(faults[1].said) && /ran out/.test(faults[4].said), 'a piece refused, another one asked for, the time run out: the session is ended and the draft holds no half of a file', JSON.stringify(faults));
  ok(faults[2].puts === 0 && /"attachments\.office\.net", and Mail Files uploads to outlook\.office365\.com only/.test(faults[2].said) && faults[3].puts === 0 && !faults.some((x) => /secret-access-code/.test(x.said)) && !st.forbidden.length, 'an address at another host, or another path: nothing is uploaded; no error shows the access code; the sign-in is never shown there', `${JSON.stringify(faults)} ${st.forbidden.join()}`);
  st.uploads.clear(); st.messages.clear(); st.counts = {}; st.puts.length = 0;
}

console.log('G. A draft on Exchange: a new version, then the old one to Deleted Items (1.5.1)');
const change = (args) => call('mail_change_draft', args);
const yes = async (args) => { const pre = await change(args); return { pre, r: await change({ ...args, confirm_token: tokenOf(pre) || 'none' }) }; };
const quote = { line: 'On 1 May 2026, Ana wrote:', text: 'Their line.', html: '<p>Their <b>line</b>.</p>' };
const exDraft = async (subject, more = {}, box = 'Drafts') => {
  const c = composeDraft({ from: { name: FULL, address: X_USER }, to: [{ name: 'Ana Souza', address: 'ana@elsewhere.example' }], cc: [{ address: 'copy@elsewhere.example' }], subject, text: 'My old answer.', files: [{ name: 'a.txt', bytes: Buffer.from('aaa') }, { name: 'b.txt', bytes: Buffer.from('bbbb') }], ...more });
  const d = await inGraph(c.bytes); return { c, d, id: await inIndex(B, box, subject, { messageId: c.messageId }) };
};
const thread = { quote, inReplyTo: '<o@x>', references: ['<o@x>'] };
const inFolder = (folder) => [...graph.state.messages.values()].filter((x) => x.parentFolderId === folder);
// (1.5.1, decision 2 and point B) Mail looks at the server while the request waits: the new version comes into its index with `text` in its copy on the
// Mac, and the old one leaves it (unless `keepOld`).
const mailLooks = (account, mailbox, oldId, { text, keepOld = false, on = (fn) => { graph.state.afterPlace = (d) => { graph.state.afterPlace = null; fn(d.internetMessageId, d.subject); }; } } = {}) => on((messageId, subject) => setTimeout(async () => { if (!keepOld) index('DELETE FROM messages WHERE ROWID = ?', oldId); await inIndex(account, mailbox, subject, { messageId, text, date: new Date().toISOString() }); }, 50)); // (a new draft is indexed with the time it came)
const past = (r) => String(r).replace(/^(?:MAIL (?:DOES NOT SHOW|STILL LISTS)[^\n]*\n)+\n/, '');
{
  const st = graph.state; st.patches.length = 0; st.moved.length = 0; si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  const { c, d, id } = await exDraft('Re: Offer 12', thread); const oldId = d.id;
  const a1 = { draft: `#${id}`, subject: 'Re: Offer 12, new price', body: 'My new answer.\n\nRegards' };
  const n0 = st.requests.length; const p1 = await change(a1);
  ok(/^PREVIEW\. Nothing has been changed yet\./.test(p1) && /Subject: "Re: Offer 12" becomes "Re: Offer 12, new price"/.test(p1) && /the text above the quote is replaced/.test(p1) && /What stays: To Ana Souza <ana@elsewhere\.example>; Cc copy@elsewhere\.example; the quote; the files a\.txt; b\.txt; its place in the thread\./.test(p1)
    && /How: a new version is placed in "Drafts", read back, and only then the old one is moved to Deleted Items, where it can be taken back\. Nothing is erased\./.test(p1) && /A window will then open on the Mac/.test(p1) && !/in place|ERASES/.test(p1) && st.requests.slice(n0).every((r) => r.method === 'GET'), '1.5.1: the preview on Exchange says that a new version is placed and the old one moved to Deleted Items, and that a window comes; nothing but looking has happened', p1);
  si.answer('no'); const n1 = await change({ ...a1, confirm_token: tokenOf(p1) }); const w1 = si.windows();
  ok(n1.isError && /The user chose "Do not change"/.test(n1) && w1.length === 1 && /A new version is placed in Drafts, and the old one is then moved to Deleted Items, where it can be taken back\. Nothing is erased\./.test(w1[0].message) && st.messages.size === 1 && st.requests.slice(n0).every((r) => r.method === 'GET'), '1.5.1: the window on the Mac comes before anything is placed, and says where the old one goes; "Do not change": nothing is', `${n1} | ${JSON.stringify(w1)}`);
  si.answer('yes'); si.forget(); const n2 = st.requests.length; const r1 = (await yes(a1)).r;
  const now = inFolder('drafts'); const gone = inFolder('deleteditems'); const nc = now.length === 1 ? readContent(now[0].raw) : null; const raw1 = nc ? now[0].raw.toString('latin1') : '';
  ok(now.length === 1 && gone.length === 1 && gone[0] === d && d.raw.equals(c.bytes) && nc.subject === 'Re: Offer 12, new price' && nc.text.startsWith('My new answer.\n\nRegards\n\nOn 1 May 2026, Ana wrote:') && nc.to[0].address === 'ana@elsewhere.example' && nc.cc[0].address === 'copy@elsewhere.example'
    && now[0].attachments.map((x) => `${x.name}:${x.bytes}`).join() === d.attachments.map((x) => `${x.name}:${x.bytes}`).join() && /^In-Reply-To: <o@x>/m.test(raw1) && /^X-Uniform-Type-Identifier: com\.apple\.mail-draft/m.test(raw1) && nc.messageId !== c.messageId, '1.5.1: after "Change" one draft is in Drafts, the new version, in its thread, with its files byte for byte and the marks of a draft; the old one lies whole and untouched in Deleted Items', `${now.length} ${gone.length} ${nc && JSON.stringify(nc.text)} | ${r1}`);
  const asked = st.requests.slice(n2).map((x) => `${x.method} ${x.path.replace(/^\/v1\.0\/me/, '').replace(/[^/]+-made-up/g, 'ID')}`);
  const at = (re) => asked.findIndex((x) => re.test(x));
  ok(at(/^GET \/messages\/ID\/\$value$/) >= 0 && at(/^GET \/messages\/ID\/\$value$/) < at(/^POST \/messages$/) && at(/^POST \/messages$/) < at(/^POST \/messages\/ID\/move$/) && !asked.some((x) => /^(PATCH|DELETE)/.test(x)) && !st.patches.length && st.moved.length === 1 && st.moved[0].from === oldId, '1.5.1: in this order: the old version read whole, the new one placed, and only then the old one moved; nothing is changed in the old one, and nothing erased', asked.join(' | '));
  ok(/^MAIL DOES NOT SHOW THE NEW VERSION YET\. Do not send this draft from Mail until it does\./.test(r1) && new RegExp(`^MAIL STILL LISTS THE OLD VERSION \\(#${id}\\) IN DRAFTS: it is not to be sent, nor opened and saved\\.`, 'm').test(r1) && /The draft is changed, on the Exchange server of the account "Personal"\. It has NOT been sent/.test(r1) && /The new version is in "Drafts"; the old one was moved to Deleted Items and can be taken back from there\. Nothing was erased\./.test(r1) && /All of it is as asked, and what was not named is as before/.test(r1), '1.5.1 decision 2 and point B: while Mail shows the new version not yet, and the old one still, the first lines say so, and not to send it', r1);
  const L = await logText(); ok(/CHANGE DRAFT\s[^\n]*through Microsoft Graph: subject, text; new version placed and read back, the old one moved to Deleted Items; not sent; approved in the window on the Mac/.test(L) && !/My new answer/.test(L), '1.5.1: the log has a line for it, without the text', L.split('\n').filter((l) => /CHANGE/.test(l)).pop());
  const again = await change({ ...a1, confirm_token: tokenOf(p1) }); ok(again.isError && /not valid/.test(again) && inFolder('drafts').length === 1, 'a token is good for one time');
  // Mail shows it (decision 2).
  const e2 = await exDraft('Re: Seen by Mail', thread); mailLooks(B, 'Drafts', e2.id, { text: 'Seen in Mail.' }); const r2 = (await yes({ draft: e2.id, body: 'Seen in Mail.' })).r;
  ok(!/^MAIL (?:DOES NOT SHOW|STILL LISTS)/m.test(r2) && /^The draft is changed, on the Exchange server/.test(r2) && /Mail shows the new version in Drafts as #\d+, with the new text\./.test(r2), '1.5.1 decision 2: when Mail lists the new version and its copy on the Mac holds the new text, that is said, and nothing first', r2);
  const e3 = await exDraft('Re: Seen too early', thread); mailLooks(B, 'Drafts', e3.id, { keepOld: true }); const r3 = (await yes({ draft: e3.id, body: 'Not yet in Mail.' })).r;
  ok(/^MAIL DOES NOT SHOW THE NEW VERSION YET\. [^\n]*Mail lists it in Drafts as #\d+, but its copy on this Mac does not hold the new text yet/.test(r3) && new RegExp(`^MAIL STILL LISTS THE OLD VERSION \\(#${e3.id}\\)`, 'm').test(r3), '1.5.1 decision 2: listed, but its copy on the Mac without the new text: not shown yet, said first', r3);
  // Point B: the old one is looked for by its Message-ID, also when Mail lists it under another number.
  let relisted = null; const eB = await exDraft('Old listed anew'); graph.state.afterPlace = () => { graph.state.afterPlace = null; setTimeout(async () => { index('DELETE FROM messages WHERE ROWID = ?', eB.id); relisted = await inIndex(B, 'Drafts', 'Old listed anew', { messageId: eB.c.messageId }); }, 50); };
  const rB = (await yes({ draft: eB.id, subject: 'Old listed anew, new' })).r;
  ok(relisted && new RegExp(`^MAIL STILL LISTS THE OLD VERSION \\(#${relisted}\\) IN DRAFTS`, 'm').test(rB), '1.5.1 point B: the old version is looked for by its Message-ID, also when Mail lists it under another number', `#${relisted} | ${rB}`);
  const e4 = await exDraft('Seen with its subject'); mailLooks(B, 'Drafts', e4.id); const r4 = (await yes({ draft: e4.id, subject: 'Seen with its new subject' })).r;
  ok(!/^MAIL (?:DOES NOT SHOW|STILL LISTS)/m.test(r4) && /Mail shows the new version in Drafts as #\d+, with the new subject\./.test(r4), '1.5.1 decision 2: a change of the subject, and Mail lists the new version under it: shown', r4);
  // A file taken out, recipients, a new draft (point A: a new draft has no thread, and its new version a conversation of its own).
  fs.writeFileSync(path.join(made.home, 'Downloads', 'new.txt'), 'new file'); si.forget();
  const e5 = await exDraft('A new letter'); const q = { draft: e5.id, add_files: ['new.txt'], remove_files: ['A.TXT'], to: 'bruno@elsewhere.example; carla@elsewhere.example', cc: [], bcc: ['hidden@elsewhere.example'] }; const n5 = st.requests.length; const r5 = await yes(q); const n5c = inFolder('drafts').find((x) => x.subject === 'A new letter');
  ok(!r5.r.isError && /Taken out: a\.txt \([^)]*\); it stays in the old version, in Deleted Items/.test(r5.pre) && !/ERASES/.test(r5.pre + JSON.stringify(si.windows())) && n5c && n5c.attachments.map((x) => x.name).join() === 'b.txt,new.txt' && e5.d.parentFolderId === 'deleteditems' && e5.d.attachments.map((x) => x.name).join() === 'a.txt,b.txt'
    && n5c.toRecipients.length === 2 && !n5c.ccRecipients.length && n5c.bccRecipients.length === 1 && !st.requests.slice(n5).some((x) => x.method === 'DELETE') && /^(?:MAIL [^\n]*\n)*\n?The draft is changed/.test(r5.r), '1.5.1 point b: a file taken out is not carried into the new version and stays in the old one in Deleted Items; nothing is erased; each list of recipients is the new one; a new draft is not stopped for its conversation (point A)', `${r5.pre} | ${r5.r}`);
  // Changed: since the preview; while it is read whole; after the new version is placed.
  const e6 = await exDraft('Changed in between'); const p6 = await change({ draft: e6.id, subject: 'Third' }); st.touch(e6.d, { subject: 'Changed in Outlook' }); const r6 = await change({ draft: e6.id, subject: 'Third', confirm_token: tokenOf(p6) });
  ok(/^THE DRAFT HAS CHANGED SINCE THE PREVIEW/.test(r6) && /"Changed in Outlook" becomes "Third"/.test(r6) && tokenOf(r6) && inFolder('drafts').filter((x) => x.internetMessageId === e6.c.messageId).length === 1 && !inFolder('drafts').some((x) => x.subject === 'Third'), 'changed elsewhere since the preview: nothing is done, and a new preview of the draft as it is now comes', r6);
  st.beforeValue = (x) => { if (x === e6.d) { st.beforeValue = null; st.touch(x, { subject: 'Changed while read' }); } }; const r7 = await change({ draft: e6.id, subject: 'Third', confirm_token: tokenOf(r6) });
  ok(r7.isError && /The draft has changed on the server since the preview[^\n]*Nothing was done/.test(r7) && !inFolder('drafts').some((x) => x.subject === 'Third') && e6.d.parentFolderId === 'drafts', '1.5.1 point d: changed while it was being read whole: nothing is placed, nothing is moved', r7);
  st.afterPlace = () => { st.afterPlace = null; st.touch(e6.d, { subject: 'Changed in the last moment' }); }; const r8 = (await yes({ draft: e6.id, subject: 'Fourth' })).r;
  ok(/^TWO DRAFTS ARE THERE NOW\. The new version is in Drafts, but the old one \(#\d+\) changed on the server after the preview, so it was not moved/.test(r8) && e6.d.parentFolderId === 'drafts' && inFolder('drafts').some((x) => x.subject === 'Fourth'), '1.5.1 point d: changed after the new version was placed: the old one is left, and both are named', r8);
  // The new version not as it should be: the old one stays.
  const e7 = await exDraft('Read back amiss'); st.dropOnPlace = 'b.txt'; const r9 = (await yes({ draft: e7.id, subject: 'Read back amiss, new' })).r; st.dropOnPlace = '';
  ok(r9.isError && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the file b\.txt is missing/.test(r9) && /so Mail Files moved it to Deleted Items, where it can be taken back\. The old draft \(#\d+\) is in Drafts as it was/.test(r9) && e7.d.parentFolderId === 'drafts' && !inFolder('drafts').some((x) => x.subject === 'Read back amiss, new') && inFolder('deleteditems').some((x) => x.subject === 'Read back amiss, new'), '1.5.1: read back with something missing: the old one is not moved (1.5.2, point 6: the new one goes to Deleted Items, and the reply says so)', r9);
  const e7s = await exDraft('Subject not taken'); st.afterPlace = (d) => { st.afterPlace = null; d.subject = 'Something else'; }; const r9s = (await yes({ draft: e7s.id, subject: 'Subject not taken, new' })).r;
  ok(r9s.isError && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the subject is "Something else"/.test(r9s) && e7s.d.parentFolderId === 'drafts', 'what the server did not take is called out, from what it gives back, and the old one stays (1.5.1)', r9s);
  // Point A: a reply counted to another conversation stops; with its subject changed it is said, and not stopped.
  const e8 = await exDraft('Re: Another conversation', thread); st.newConversation = true; const ra = (await yes({ draft: e8.id, body: 'In another one.' })).r;
  const e9 = await exDraft('Re: Subject and conversation', thread); const rb = (await yes({ draft: e9.id, subject: 'Re: A new subject for it' })).r; st.newConversation = false;
  ok(ra.isError && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the server counts it to another conversation\)/.test(ra) && e8.d.parentFolderId === 'drafts' && !inFolder('drafts').some((x) => x !== e8.d && x.subject === 'Re: Another conversation') && !rb.isError && e9.d.parentFolderId === 'deleteditems' && /Exchange counts the new version to another conversation than the old one, as its subject changed/.test(rb), '1.5.1 point A: a reply counted to another conversation is not moved, unless its subject was changed: then it is said (1.5.2, point 6: the new one goes to Deleted Items)', `${ra} | ${rb}`);
  // The marks of a draft (point A of the check of the plan of 1.5.0), on the new version.
  const em = await exDraft('Marks lost'); st.dropMarksOnPlace = true; const rm = (await yes({ draft: em.id, subject: 'Marks lost, new' })).r; st.dropMarksOnPlace = false;
  ok(!rm.isError && /The server does not hold the two marks Mail puts on its drafts on the new version/.test(rm) && /look whether it is still listed there/.test(rm) && em.d.parentFolderId === 'deleteditems', 'the marks of a draft gone after the change: said, with what to do (point A)', rm);
  const en = await exDraft('Marks not said'); st.noHeaders = true; const rn = (await yes({ draft: en.id, subject: 'Marks not said, new' })).r; st.noHeaders = false;
  ok(!rn.isError && /whether the two marks Mail puts on its drafts are on the new version/.test(rn), 'and when the server does not give its header lines: said that this is not known', rn);
  // The move.
  const e10 = await exDraft('Move refused'); st.counts = {}; st.failAt = { move: 1 }; const rc = (await yes({ draft: e10.id, subject: 'Move refused, new' })).r; st.failAt = {};
  ok(/^TWO DRAFTS ARE THERE NOW\. The new version is in Drafts, but the old one \(#\d+\) was not moved to Deleted Items/.test(past(rc)) && /Only the new one is to be sent/.test(rc) && tokenOf(rc) && e10.d.parentFolderId === 'drafts', '1.5.1: the move refused: both are there, said first, with a token to finish', rc);
  si.forget(); const gc = await change({ confirm_token: tokenOf(rc) });
  ok(!gc.isError && /^(?:MAIL [^\n]*\n)*\n?The draft is changed/.test(gc) && e10.d.parentFolderId === 'deleteditems' && !si.windows().length && inFolder('drafts').filter((x) => /^Move refused/.test(x.subject)).length === 1, '1.5.1: the token alone moves that one draft, without a new window', gc);
  const e11 = await exDraft('Move cut'); st.counts = {}; st.cutAt = { move: 1 }; const rd = (await yes({ draft: e11.id, subject: 'Move cut, new' })).r; st.cutAt = {};
  ok(/Whether the old one \(#\d+\) was moved to Deleted Items is NOT known/.test(rd) && !tokenOf(rd), '1.5.1: no answer to the move: not known, and said so', rd);
  const e12 = await exDraft('Move stays'); st.moveStays = true; const re = (await yes({ draft: e12.id, subject: 'Move stays, new' })).r; st.moveStays = false;
  ok(/^TWO DRAFTS ARE THERE NOW[^\n]*the server said it moved the old version, but it still lies in Drafts/.test(past(re)), '1.5.1: "moved", and it still lies in Drafts: not believed', re);
  const e13 = await exDraft('Move vanish'); st.moveVanish = true; const rf = (await yes({ draft: e13.id, subject: 'Move vanish, new' })).r; st.moveVanish = false;
  ok(/^LOOK FOR THE OLD VERSION: the server said it moved the old version; it is gone from Drafts, but Mail Files does not find it in Deleted Items/.test(past(rf)), '1.5.1: "moved", and it is not in Deleted Items: said first', rf);
  // Larger: the letter first without its recipients, the files, the recipients last, on the new version only.
  const big = crypto.randomBytes(7_000_000); fs.writeFileSync(path.join(made.home, 'Downloads', 'Big G.bin'), big); st.patches.length = 0; si.forget();
  const e14 = await exDraft('Re: A larger one', thread); let seen = null; st.afterPlace = (x) => { st.afterPlace = null; seen = { to: x.toRecipients.length, files: x.attachments.length }; };
  const rg = (await yes({ draft: e14.id, add_files: ['Big G.bin'], body: 'With a large file.' })).r; const n14 = inFolder('drafts').find((x) => x.subject === 'Re: A larger one');
  ok(!rg.isError && seen && seen.to === 0 && seen.files === 0 && n14 && n14.attachments.map((x) => x.name).join() === 'a.txt,b.txt,Big G.bin' && n14.attachments[2].bytes.equals(big) && n14.attachments[0].bytes.equals(Buffer.from('aaa')) && st.patches.length === 1 && st.patches[0].id === n14.id && st.patches[0].fields.sort().join() === 'bccRecipients,ccRecipients,toRecipients' && n14.toRecipients.length === 1 && e14.d.parentFolderId === 'deleteditems',
    '1.5.1 points b and e: a larger new version goes as the letter without files and recipients, then the files (the old ones from the old version, byte for byte), the recipients last, set on the new version only; then the old one is moved', `${JSON.stringify(seen)} ${n14 && n14.attachments.map((x) => x.name).join()} ${JSON.stringify(st.patches)} | ${rg}`);
  const e14b = await exDraft('A larger one, refused'); st.counts = {}; st.failAt = { 'POST file': 1 }; const rg2 = (await yes({ draft: e14b.id, add_files: ['Big G.bin'], subject: 'A larger one, refused, new' })).r; st.failAt = {};
  ok(/^TWO DRAFTS ARE THERE NOW, AND THE NEW VERSION IS NOT FINISHED: it has no recipients yet and is not to be sent like this\. The old one \(#\d+\) is in Drafts as it was/.test(rg2) && /Why it stopped: [^\n]*The unfinished new version goes to the Trash with mail_delete_messages/.test(rg2) && !tokenOf(rg2) && e14b.d.parentFolderId === 'drafts', '1.5.1 point e: a file refused on the way: the new version is not finished and has no recipients, the old one stays, and the reply says so first', rg2);
  // Going on after the time ran out, and the old one changed meanwhile (answer 2).
  const e15 = await exDraft('Slow and changed'); st.pieceMs = 16_000; const rh = (await yes({ draft: e15.id, add_files: ['Big G.bin'], subject: 'Slow and changed, new' })).r; st.pieceMs = 0;
  st.touch(e15.d, { subject: 'Changed while waiting' }); const gh = await change({ confirm_token: tokenOf(rh) });
  ok(tokenOf(rh) && /The old one \(#\d+\) changed on the server while the work waited, so nothing more was done/.test(gh) && /TWO DRAFTS ARE THERE NOW/.test(gh) && e15.d.parentFolderId === 'drafts', '1.5.1 answer 2: going on, the old version read again first; changed meanwhile: nothing more is done, and both are named', `${rh} | ${gh}`);
  // Too large to be read whole (answer 1).
  fs.writeFileSync(path.join(made.home, 'Downloads', 'huge.bin'), ''); fs.truncateSync(path.join(made.home, 'Downloads', 'huge.bin'), 26_000_000);
  const e16 = await exDraft('Too large'); const ri = await change({ draft: e16.id, add_files: ['huge.bin'] });
  ok(ri.isError && /more than 25 MB/.test(ri) && /make it again with mail_create_draft, and move the old one to the Trash with mail_delete_messages/.test(ri) && !tokenOf(ri), '1.5.1 answer 1: a draft whose files would come to more than 25 MB is refused at the preview, with the other way', ri);
  // Point C: an old version in Deleted Items is never named as another draft.
  const inTrash = await inIndex(B, 'Deleted Items', 'Re: Offer 13'); const e17 = await exDraft('Re: Offer 13', thread); const rj = await change({ draft: e17.id, subject: 'Re: Offer 13, new' });
  ok(!rj.isError && !new RegExp(`#${inTrash}\\b`).test(rj) && !/OTHER DRAFT/.test(rj), '1.5.1 point C: an old version in Deleted Items is not named as another draft', rj); index('DELETE FROM messages WHERE ROWID = ?', inTrash);
  // Another draft of the letter (point E of 1.5.0), open in Mail, Mail closed.
  const e18 = await exDraft('Re: Ninth'); const other = await inIndex(B, 'Drafts', 'RE: Ninth'); const rk = (await yes({ draft: e18.id, cc: 'x@elsewhere.example' })).r;
  ok(new RegExp(`^ANOTHER DRAFT IS IN DRAFTS[^\\n]*\\n  #${other} `, 'm').test(rk), 'another draft of the same letter is named here too (point E)', rk); index('DELETE FROM messages WHERE ROWID = ?', other);
  const e18o = await exDraft('Re: Tenth'); si.mail({ titles: ['Inbox', 'Re: Tenth'] }); const o1 = await change({ draft: e18o.id, subject: 'Eleventh' }); si.mail({ titles: ['Inbox'] }); // (after a change #e18 no longer stands for that draft)
  ok(o1.isError && /A window of Mail with the subject of this draft is open\. Mail saves an open draft again by itself/.test(o1), 'open in a window of Mail: refused until it is closed', o1);
  const e19 = await exDraft('Re: Twelfth'); si.mail({ running: false }); const o4 = (await yes({ draft: e19.id, subject: 'Re: Twelfth, new' })).r; si.mail({ running: true });
  ok(!o4.isError && e19.d.parentFolderId === 'deleteditems', 'with Mail closed it works as well: Mail is not needed for it', o4);
  // What is refused.
  const e20 = await exDraft('Refusals'); const dup = await inGraph(e20.c.bytes); const t1 = await change({ draft: e20.id, subject: 'x' }); st.messages.delete(dup.id);
  ok(t1.isError && /holds 2 drafts with the same Message-ID/.test(t1), 'two with the same Message-ID: not guessed', t1);
  e20.d.isDraft = false; const t2 = await change({ draft: e20.id, subject: 'x' }); e20.d.isDraft = true; ok(t2.isError && /holds it as an ordinary message, not as a draft/.test(t2), 'a message the server does not call a draft is not changed', t2);
  st.messages.delete(e20.d.id); const t3 = await change({ draft: e20.id, subject: 'x' }); ok(t3.isError && /does not hold this draft \(any more\)/.test(t3) && /Nothing was changed/.test(t3), 'a draft that is no longer on the server', t3);
  const guess = await exDraft('Guess', { text: 'Mine' }); guess.d.body.content = '<html><body>Mine<blockquote type="cite">A saying</blockquote></body></html>';
  const g1 = await change({ draft: guess.id, body: 'New' }); ok(g1.isError && /Mail Files does not guess/.test(g1), 'where the own text cannot be told the text is refused (point C of 1.5.0)', g1);
  const miss = await change({ draft: guess.id, remove_files: ['z.txt'] }); const twice = await change({ draft: guess.id, add_files: ['new.txt', 'new.txt'] }); const none = await change({ draft: guess.id }); const empty = await change({ draft: guess.id, subject: '  ' });
  ok(/holds no file named "z\.txt"\. Its files are: a\.txt; b\.txt/.test(miss) && /would hold two files named "new\.txt"/.test(twice) && /Say what to change/.test(none) && /new subject is empty/.test(empty) && [miss, twice, none, empty].every((x) => x.isError), 'a file that is not there, two of one name, nothing named, an empty subject: refused', [miss, twice, none, empty].join(' | '));
  const sent = await change({ draft: 9904, subject: 'x' }); const later = await inIndex(B, 'Send Later', 'Scheduled'); const lt = await change({ draft: later, subject: 'x' });
  ok(sent.isError && /not in Drafts\. Only a draft can be changed/.test(sent) && lt.isError && /Send Later/.test(lt), 'mail that was received, and a message scheduled with Send Later, are never changed', `${sent} | ${lt}`);
  const byMail = await inIndex(A, 'Drafts', 'By Mail'); const bm = await change({ draft: byMail, subject: 'x' });
  ok(bm.isError && /is not changed: [^\n]*A draft is changed on the account's server only\. Either set the account's credential \(mail_set_credential\), and ask again; or move the old draft to the Trash with mail_delete_messages and make a new one with mail_create_draft/.test(bm), 'an account without a credential: refused, with the reason and what to do instead', bm);
  const bad = await change({ confirm_token: 'abc' }); const no = await change({ subject: 'x' }); ok(bad.isError && /not valid/.test(bad) && no.isError && /Give the number of the draft/.test(no), 'a token that was not given, and no number');
  ok(!st.forbidden.length, 'nothing else was asked of Graph: no move but to Deleted Items', st.forbidden.join(' | '));
  st.messages.clear(); st.patches.length = 0;
}

console.log('H. A draft on iCloud and Google: a new version, then the old one to the Trash');
const imDraft = async (srv, subject, more = {}) => {
  const g = srv === gmail; const me = g ? G_USER : I_USER; const folder = g ? '[Gmail]/Drafts' : 'Drafts';
  const c = composeDraft({ from: { name: FULL, address: me }, to: [{ name: 'Ana Souza', address: 'ana@elsewhere.example' }], subject, text: 'My old answer.', files: [{ name: 'a.txt', bytes: Buffer.from('aaa') }], ...more });
  const row = { user: g ? G_USER : I_USER.split('@')[0], folder, flags: true, bytes: c.bytes, uid: srv.state.uidNext++ }; srv.state.appended.push(row);
  return { c, row, id: await inIndex(g ? GG : IC, folder, subject, { messageId: c.messageId }) };
};
{
  const st = gmail.state; const at = (folder) => st.appended.filter((x) => x.folder === folder); const D = '[Gmail]/Drafts'; const T = '[Gmail]/Trash';
  si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes'); st.appended.length = 0; st.moves.length = 0; st.commands.length = 0;
  const one = await imDraft(gmail, 'Re: Letter', thread); const a1 = { draft: one.id, body: 'My new answer.', cc: 'copy@elsewhere.example' };
  const p1 = await change(a1);
  ok(/^PREVIEW/.test(p1) && /a new version is placed in "\[Gmail\]\/Drafts", read back, and only then the old one is moved to the Trash \("\[Gmail\]\/Trash"\)\. Nothing is erased\./.test(p1) && /A window will then open on the Mac/.test(p1) && at(D).length === 1 && !st.commands.some((x) => /APPEND|SELECT|MOVE/.test(x)), 'the preview says how, and that a window comes; nothing but looking has happened', p1);
  si.answer('no'); const n1 = await change({ ...a1, confirm_token: tokenOf(p1) }); const w1 = si.windows();
  ok(n1.isError && /The user chose "Do not change"/.test(n1) && w1.length === 1 && /A new version is placed in Drafts, and the old one is then moved to the Trash \("\[Gmail\]\/Trash"\), where it can be taken back\. Nothing is erased\./.test(w1[0].message) && at(D).length === 1 && !st.commands.some((x) => /APPEND|SELECT|MOVE/.test(x)), 'the window comes before anything is placed: "Do not change", and nothing is', `${n1} | ${JSON.stringify(w1)}`);
  si.answer('yes'); st.commands.length = 0; const r1 = (await yes(a1)).r; const now = at(D)[0]; const c1 = readContent(now.bytes);
  ok(/^The draft is changed, on the server of the account "Gmail made up"\. It has NOT been sent/.test(past(r1)) && /the old one was moved to the Trash \("\[Gmail\]\/Trash"\) and can be taken back/.test(r1) && at(D).length === 1 && at(T).length === 1 && at(T)[0].bytes.equals(one.c.bytes) && c1.text.startsWith('My new answer.\n\nOn 1 May 2026') && c1.cc[0].address === 'copy@elsewhere.example' && c1.attachments[0].name === 'a.txt' && c1.messageId !== one.c.messageId && /In-Reply-To: <o@x>/.test(now.bytes.toString('latin1')) && now.flags === true, 'after "Change": one draft in Drafts, the new version, in its thread; the old one whole in the Trash', `${[at(D).length, at(T).length, JSON.stringify(c1.text), c1.cc.length, c1.attachments.map((x) => x.name).join(), now.flags].join(' | ')} | ${r1}`);
  const order = st.commands.map((x) => x.replace(/^\S+ /, '')).filter((x) => /^(APPEND|SELECT|UID MOVE|UID FETCH)/.test(x)).map((x) => x.split(' ').slice(0, x.startsWith('UID') ? 2 : 1).join(' ')).join();
  ok(/UID FETCH,APPEND,UID FETCH,SELECT,UID MOVE$/.test(order) && st.moves.length === 1 && !st.forbidden.length, 'in this order: placed, read back, and only then the old one moved', `${order} ${st.forbidden.join()}`);
  const L = await logText(); ok(/CHANGE DRAFT\s[^\n]*by IMAP: cc, text; new version placed and read back, the old one moved to "\[Gmail\]\/Trash"[^\n]*; not sent; approved in the window on the Mac/.test(L) && !/My new answer/.test(L), 'and a line in the log', L.split('\n').filter((l) => /CHANGE/.test(l)).pop());
  ok(/^MAIL DOES NOT SHOW THE NEW VERSION YET\. Do not send this draft from Mail until it does\./.test(r1) && new RegExp(`^MAIL STILL LISTS THE OLD VERSION \\(#${one.id}\\) IN DRAFTS`, 'm').test(r1), '1.5.1 decision 2 and point B: on Google too the first lines say that Mail does not show the new version yet and still lists the old one', r1);
  { const e = await imDraft(gmail, 'Seen by Mail at Google'); st.appendHolds = (b) => { st.appendHolds = null; const c = readContent(b); setTimeout(async () => { index('DELETE FROM messages WHERE ROWID = ?', e.id); await inIndex(GG, '[Gmail]/Drafts', c.subject, { messageId: c.messageId, text: 'Seen at Google.', date: new Date().toISOString() }); }, 50); return b; };
    const r = (await yes({ draft: e.id, body: 'Seen at Google.' })).r; st.appendHolds = null;
    ok(!/^MAIL /m.test(r) && /^The draft is changed/.test(r) && /Mail shows the new version in Drafts as #\d+, with the new text\./.test(r), '1.5.1 decision 2: on Google, when Mail lists the new version with the new text, that is said, and nothing first', r);
    for (let i = st.appended.length - 1; i >= 0; i--) if (st.appended[i].folder === D && readContent(st.appended[i].bytes).subject === 'Seen by Mail at Google') st.appended.splice(i, 1); }
  // Failures between the steps: the old draft is always still there.
  const two = await imDraft(gmail, 'Second letter'); const a2 = { draft: two.id, subject: 'Second letter, new' }; const oldThere = () => at(D).some((x) => x.bytes.equals(two.c.bytes));
  const tidy = () => { for (let i = st.appended.length - 1; i >= 0; i--) if (st.appended[i] !== two.row) st.appended.splice(i, 1); st.moves.length = 0; };
  tidy(); st.mode = 'append-no'; const f1 = (await yes(a2)).r; st.mode = '';
  ok(f1.isError && /The draft was NOT changed: /.test(f1) && /The old one is in Drafts as it was/.test(f1) && oldThere() && !st.moves.length, 'the server does not take the new version: the old one stays', f1); tidy();
  st.appendHolds = (b) => Buffer.from(b.toString('latin1').replace('a.txt', 'z.txt').replace('a.txt', 'z.txt'), 'latin1'); const f2 = (await yes(a2)).r; st.appendHolds = null;
  ok(f2.isError && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the file a\.txt is missing[^)]*\), so Mail Files moved it to the Trash \("\[Gmail\]\/Trash"\), where it can be taken back\. The old draft \(#\d+\) is in Drafts as it was\. Nothing was sent\./.test(f2) && oldThere() && st.moves.length === 1 && st.moves[0].uid !== two.row.uid && at(D).length === 1, 'read back with something missing: the old one is not moved (1.5.2, point 6: the new one goes to the Trash by the same move, and the reply says so)', f2); tidy();
  st.noMove = true; st.appendHolds = (b) => Buffer.from(b.toString('latin1').replace('a.txt', 'z.txt').replace('a.txt', 'z.txt'), 'latin1'); const f2m = (await yes(a2)).r; st.appendHolds = null; st.noMove = false;
  ok(f2m.isError && /^(?:Error: )?TWO DRAFTS ARE THERE NOW\. The new version was placed, but the server does not hold all of the new version/.test(f2m) && oldThere() && !st.moves.length, '1.5.2 point 6: a server that does not offer the move: both stay, as in 1.5.1', f2m); tidy();
  st.appendHolds = (b) => { st.appendHolds = null; two.row.uid = st.uidNext++; return Buffer.from(b.toString('latin1').replace('a.txt', 'z.txt').replace('a.txt', 'z.txt'), 'latin1'); }; const f2c = (await yes(a2)).r; st.appendHolds = null;
  ok(f2c.isError && /^(?:Error: )?TWO DRAFTS ARE THERE NOW\. The new version was placed, but the server does not hold all of the new version/.test(f2c) && oldThere() && !st.moves.length, '1.5.2 point 6, by IMAP: the old one saved anew meanwhile: both stay, as in 1.5.1', f2c); tidy();
  st.moveFault = 'no'; const f3 = (await yes(a2)).r; st.moveFault = '';
  ok(/^TWO DRAFTS ARE THERE NOW\. The new version is in Drafts, but the old one \(#\d+\) was not moved to the Trash/.test(f3) && /Only the new one is to be sent/.test(f3) && tokenOf(f3) && oldThere() && at(D).length === 2, 'the old one not moved: both are there, said in the first line, with a token to finish', f3);
  si.forget(); const g3 = await change({ confirm_token: tokenOf(f3) });
  ok(!g3.isError && /^The draft is changed/.test(past(g3)) && !oldThere() && at(D).length === 1 && at(T).length === 1 && !si.windows().length, 'the token alone moves that one draft, without a new window', g3);
  two.row.folder = D; two.row.uid = st.uidNext++; tidy();
  st.moveFault = 'cut'; const f4 = (await yes(a2)).r; st.moveFault = '';
  ok(/Whether the old one \(#\d+\) was moved to the Trash is NOT known/.test(f4) && !tokenOf(f4), 'the line closed during the move: not known, and said so', f4); two.row.folder = D; two.row.uid = st.uidNext++; tidy();
  st.moveFault = 'stays'; const f5 = (await yes(a2)).r; st.moveFault = '';
  ok(/^TWO DRAFTS ARE THERE NOW[^\n]*the server said it moved the old version, but it still lies in Drafts/.test(f5), '"moved", and it still lies there: not believed', f5); tidy();
  st.moveFault = 'vanish'; const f6 = (await yes(a2)).r; st.moveFault = '';
  ok(/^LOOK FOR THE OLD VERSION: the server said it moved the old version; it is gone from Drafts, but Mail Files does not find it in "\[Gmail\]\/Trash"/.test(f6), '"moved", and it is not in the Trash: said first', f6); two.row.folder = D; two.row.uid = st.uidNext++; tidy();
  st.mode = 'no-appenduid'; const f7 = (await yes(a2)).r; st.mode = ''; ok(!f7.isError && /^The draft is changed/.test(past(f7)) && !oldThere(), 'a server that gives no number for the new version: it is found by its Message-ID', f7); two.row.folder = D; two.row.uid = st.uidNext++; tidy();
  // Changed in between.
  const p5 = await change(a2); two.row.uid = st.uidNext++; const r5 = await change({ ...a2, confirm_token: tokenOf(p5) });
  ok(/^THE DRAFT HAS CHANGED SINCE THE PREVIEW/.test(r5) && tokenOf(r5) && at(D).length === 1, 'saved again elsewhere since the preview: nothing is done, and a new preview comes', r5);
  // No MOVE at the server (point B).
  st.noMove = true; si.mail({ running: false }); const b1 = await change(a2); si.mail({ running: true });
  ok(b1.isError && /does not offer to move a message in one step, so the old version of the draft goes to the Trash through Mail/.test(b1) && !tokenOf(b1) && at(D).length === 1, 'the server cannot move and Mail is closed: refused at the preview, before anything is placed (point B)', b1);
  const p6 = await change(a2); si.mail({ running: false }); const b2 = await change({ ...a2, confirm_token: tokenOf(p6) }); si.mail({ running: true });
  ok(/through Mail, because the server does not offer to do it in one step/.test(p6) && b2.isError && at(D).length === 1, 'closed after the preview: refused as well, before anything is placed', b2);
  si.forget(); const b3 = (await yes(a2)).r; const moved = si.calls().filter((c) => c.script === 'move');
  ok(/^The draft is changed/.test(past(b3)) && /the old one was moved to the Trash/.test(b3) && moved.length === 1 && at(D).length === 2 && !st.moves.length && si.windows().length === 1, 'with Mail open Mail moves the old one, under the one click', `${b3} | ${JSON.stringify(moved)}`);
  st.noMove = false; st.mode = ''; tidy();
  // Two with one Message-ID, gone, no Trash.
  const three = await imDraft(gmail, 'Third letter'); const twin = { ...three.row, uid: st.uidNext++ }; st.appended.push(twin); const t1 = await change({ draft: three.id, subject: 'x' }); st.appended.splice(st.appended.indexOf(twin), 1);
  ok(t1.isError && /holds 2 drafts with the same Message-ID/.test(t1), 'two with the same Message-ID: not guessed', t1);
  const was = st.users; st.users = { [G_USER]: { pass: G_PASS, folders: folders.google.filter(([n]) => n !== T) } }; const n2 = at(D).length; const t2 = await change({ draft: three.id, subject: 'x' });
  ok(t2.isError && /Trash/.test(t2) && /Nothing was changed/.test(t2) && at(D).length === n2, 'no Trash at the server: refused before anything is placed', t2); st.users = was;
  ok(!st.forbidden.length && !icloud.state.forbidden.length, 'never a command that erases, copies or marks', st.forbidden.join(' | '));
  // iCloud.
  icloud.state.appended.length = 0; const ic = await imDraft(icloud, 'From iCloud'); si.answer('yes'); const i1 = (await yes({ draft: ic.id, remove_files: ['a.txt'], to: 'bruno@elsewhere.example' })).r;
  const iD = icloud.state.appended.filter((x) => x.folder === 'Drafts'); ok(!i1.isError && /^The draft is changed, on the server of the account "iCloud made up"/.test(past(i1)) && iD.length === 1 && !readContent(iD[0].bytes).attachments.length && icloud.state.appended.filter((x) => x.folder === 'Deleted Messages').length === 1 && /can be taken back from there/.test(i1), 'the same on iCloud; a file taken out is still in the old version in the Trash', i1);
  // The window answered late.
  st.appended.length = 0; st.moves.length = 0;
}

console.log('I. The window answered late: nothing is begun that cannot be finished');
{
  const st = gmail.state; st.appended.length = 0; st.moves.length = 0; st.commands.length = 0; const late = await imDraft(gmail, 'Answered late');
  await s.stop(); s = await start(made, { ...ENV, MAILFILES_WINDOW_SECONDS: '45' }); si.forget(); si.answer('yes-after-43');
  const r = (await yes({ draft: late.id, subject: 'In time' })).r; si.answer('yes'); const begun = st.commands.some((x) => /APPEND|SELECT/.test(x));
  ok(!r.isError && /^The user chose "Change", but too little time was left in this request, so nothing has been changed yet\./.test(r) && tokenOf(r) && !begun, 'a click after 43 seconds: nothing is begun, and a token goes on after the same click', r);
  si.forget(); const g = await change({ confirm_token: tokenOf(r) });
  ok(!g.isError && /^The draft is changed/.test(past(g)) && !si.windows().length && readContent(st.appended.find((x) => x.folder === '[Gmail]/Drafts').bytes).subject === 'In time', 'the next request does it, without a second window', g);
  await s.stop(); s = await start(made, ENV);
}

console.log('J. Larger files in a draft on Exchange');
{
  const st = graph.state; const only = () => [...st.messages.values()][0]; const reset = () => { st.messages.clear(); st.counts = {}; st.failAt = {}; st.cutAt = {}; st.patches.length = 0; st.puts.length = 0; st.pieceMs = 0; };
  const dl = (n, size) => { const b = crypto.randomBytes(size); fs.writeFileSync(path.join(made.home, 'Downloads', n), b); return b; };
  const small = dl('small.bin', 900_000); const mid = dl('mid.bin', 2_500_000); const big = dl('Big São.bin', 7_000_000);
  reset(); st.beforePatch = () => { st.seen = { to: (only().toRecipients || []).length, files: only().attachments.length }; };
  const ask = { kind: 'new', account: 'Personal', to: 'ana@elsewhere.example', cc: 'copy@elsewhere.example', subject: 'Large letter', body: 'See the files.', attachments: ['small.bin', 'mid.bin', 'Big São.bin'] };
  const r1 = await call('mail_create_draft', ask); const d1 = only();
  ok(!r1.isError && /^New draft placed in Drafts on the server of the account "Personal" \(through Microsoft Graph\)/.test(r1) && st.messages.size === 1 && d1.attachments.length === 3 && d1.attachments.find((x) => x.name === 'Big São.bin').bytes.equals(big) && d1.attachments.find((x) => x.name === 'mid.bin').bytes.equals(mid) && d1.attachments.find((x) => x.name === 'small.bin').bytes.equals(small), 'files of 10 MB together: the draft is made, each file whole', r1);
  ok(st.seen.to === 0 && st.seen.files === 3 && st.patches.length === 1 && st.patches[0].fields.sort().join() === 'bccRecipients,ccRecipients,toRecipients' && d1.toRecipients[0].emailAddress.address === 'ana@elsewhere.example', 'the recipients come last, when every file is there', JSON.stringify([st.seen, st.patches]));
  ok(/Handed over in parts, because it is larger than Graph takes at once/.test(r1) && /Recipients: all 2 there/.test(r1) && /Attached files: all there \(3, each with its size\)/.test(r1) && /Kind: a draft/.test(r1) && st.puts.length === 3, 'the reply says how, and what the server holds, with the size of each file', r1);
  reset(); const r0 = await call('mail_create_draft', { ...ask, subject: 'Small letter', attachments: ['small.bin'] });
  ok(!r0.isError && st.patches.length === 0 && !st.counts['POST file'] && !/Handed over in parts/.test(r0), 'up to the limit of before: in one request, as before', r0);
  // Stopped on the way.
  reset(); st.failAt = { 'POST file': 2 }; const f1 = await call('mail_create_draft', ask); st.failAt = {}; const dx = only();
  ok(/^THIS DRAFT IS NOT FINISHED, AND IT HAS NO RECIPIENTS YET/.test(f1) && /It has NOT been sent/.test(f1) && /Done: the letter; the file small\.bin/.test(f1) && /NOT done: the file mid\.bin [^\n]*; the file Big São\.bin [^\n]*; the recipients\./.test(f1) && /goes to the Trash with mail_delete_messages/.test(f1) && tokenOf(f1) && !(dx.toRecipients || []).length && dx.attachments.length === 1, 'a file refused: the reply says first that the draft has no recipients, what is done and what is not, and offers the Trash', f1);
  const g1 = await change({ confirm_token: tokenOf(f1) });
  ok(!g1.isError && /^New draft placed in Drafts/.test(g1) && st.messages.size === 1 && dx.attachments.map((x) => x.name).join() === 'small.bin,mid.bin,Big São.bin' && dx.toRecipients.length === 1, 'the token alone goes on with the same draft, and nothing is added twice', g1);
  reset(); st.cutAt = { 'POST file': 1 }; const f2 = await call('mail_create_draft', ask); st.cutAt = {}; const dy = only(); st.touch(dy, { attachments: [{ id: 'came', name: 'small.bin', size: 900_120, bytes: small }] });
  const g2 = await change({ confirm_token: tokenOf(f2) });
  ok(/Whether that last step was done is not known; Mail Files looks first when it goes on/.test(f2) && !g2.isError && dy.attachments.filter((x) => x.name === 'small.bin').length === 1 && dy.attachments.length === 3, 'no answer to a file: when it goes on it looks first, and the file that came is not added again', `${f2} | ${g2}`);
  reset(); st.failAt = { PUT: 2 }; const f3 = await call('mail_create_draft', ask); st.failAt = {};
  ok(/^THIS DRAFT IS NOT FINISHED/.test(f3) && only().attachments.length === 2 && !/secret-access-code/.test(f3 + await logText()) && !fs.readdirSync(made.data, { recursive: true }).some((n) => fs.statSync(path.join(made.data, n)).isFile() && fs.readFileSync(path.join(made.data, n)).includes('secret-access-code')), 'the upload stopped in the middle: no half file, and the access code is in no reply, no log and no file', f3);
  reset(); st.uploadHost = 'attachments.office.net'; const f4 = await call('mail_create_draft', ask); st.uploadHost = '';
  ok(/^THIS DRAFT IS NOT FINISHED/.test(f4) && /"attachments\.office\.net", and Mail Files uploads to outlook\.office365\.com only/.test(f4) && !st.puts.length, 'another host in the answer: nothing goes there, and the reply names it', f4);
  // A file changed while the work waited.
  reset(); st.failAt = { 'POST file': 1 }; const f5 = await call('mail_create_draft', ask); st.failAt = {}; dl('small.bin', 800_000); const g5 = await change({ confirm_token: tokenOf(f5) });
  ok(/^THIS DRAFT IS NOT FINISHED/.test(g5) && /The file small\.bin has changed since/.test(g5) && !only().attachments.length, 'a file that changed while the work waited is not attached', g5); dl('small.bin', 900_000);
  // A slow line: one file does not go up in the time of one request.
  reset(); st.pieceMs = 16_000; const f6 = await call('mail_create_draft', { ...ask, attachments: ['mid.bin', 'Big São.bin'] });
  const f7 = await change({ confirm_token: tokenOf(f6) }); st.pieceMs = 0; const g7 = await change({ confirm_token: tokenOf(f7) });
  ok(/Why it stopped: the time of one request ran out/.test(f6) && /NOT ATTACHED: Big São\.bin \([^)]*\)\. On this connection the time of one request is not enough for it/.test(f7) && !g7.isError && /^NOT ATTACHED: Big São\.bin[^\n]*\n\nNew draft placed/.test(g7) && only().attachments.length === 1 && only().toRecipients.length === 1, 'a line too slow for one file: it is tried once with the whole time of a request, then left out and said, and the rest is finished', `${f6} | ${f7} | ${g7}`);
  {
    const { goOnLarger } = await part('core/serverdraft.js'); const de = only(); const n = { name: 'Big São.bin', size: big.length }; const m = { subject: 'Large letter', text: '', to: [{ address: 'ana@elsewhere.example' }], cc: [], bcc: [], files: [{ name: 'mid.bin', size: mid.length }, n], attached: ['mid.bin (2.5 MB)', 'Big São.bin (7.0 MB)'] };
    const x = () => ({ job: { address: X_USER, id: de.id, done: [], leftOut: [n], steps: [{ do: 'patch', last: true, fields: { ccRecipients: [] } }] }, m, composed: { messageId: 'x' }, bytes: 9, own: new Set([X_USER]) });
    const came = { id: 'late', name: n.name, size: big.length + 120, bytes: big }; st.touch(de, { attachments: [...de.attachments, came] }); const k1 = await goOnLarger(x(), Date.now() + 20_000);
    st.touch(de, { attachments: [...de.attachments, { ...came, id: 'late2' }] }); const k2 = await goOnLarger(x(), Date.now() + 20_000);
    ok(!k1.notAttached.length && !k1.parts.some((l) => /NOT ATTACHED/.test(l)) && k1.m.files.length === 2 && !k1.look.sizes.length && /Big São\.bin is there as well, and should not be/.test(k2.look.sizes.join()), 'a file that arrived after all is not called left out, and one that is there twice is named', JSON.stringify([k1.parts, k1.look, k2.look.sizes]));
  }
  // Too large to be sent; too large altogether; a text that is too large by itself.
  reset(); dl('huge.bin', 26_000_000); const h1 = await call('mail_create_draft', { ...ask, attachments: ['huge.bin'] });
  ok(!h1.isError && /The files come to 26[^\n]* An Exchange account may by default send 35 MB and receive 36 MB, and files grow by a third on the way/.test(h1), 'more than 25 MB of files: the reply warns that it may be refused when it is sent', h1);
  reset(); const huge = path.join(made.home, 'Downloads', 'toolarge.bin'); fs.writeFileSync(huge, ''); fs.truncateSync(huge, 151_000_000); const h2 = await call('mail_create_draft', { ...ask, attachments: ['toolarge.bin'] }); fs.rmSync(huge);
  ok(h2.isError && /Microsoft takes up to 150 MB/.test(h2) && /Nothing was placed/.test(h2) && !st.messages.size, 'more than Microsoft takes: refused before anything is placed', h2);
  const h3 = await call('mail_create_draft', { ...ask, attachments: undefined, body: 'A long line of text. '.repeat(90_000) });
  ok(h3.isError && /The letter alone, without any file, would come to/.test(h3) && !st.messages.size, 'a text too large by itself: refused, with what to do', h3);
  st.patchIgnores = 'toRecipients'; const h4 = await call('mail_create_draft', { ...ask, attachments: ['mid.bin', 'small.bin'] }); st.patchIgnores = '';
  ok(/^LOOK AT THIS DRAFT BEFORE IT IS USED/.test(h4) && /NOT ALL THERE\. Missing: ana@elsewhere\.example/.test(h4), 'a recipient the server did not take is called out', h4);
  reset(); st.dropMarks = true; const h5 = await call('mail_create_draft', { ...ask, attachments: ['mid.bin'] }); st.dropMarks = false; ok(/no longer holds all of the marks Mail puts on its drafts/.test(h5), 'the marks of a draft gone after the recipients were set: said (point A)', h5);
  // A reply and a forward with a large original attachment, and a larger file added to a draft that is there.
  reset(); const r8 = await call('mail_create_draft', { kind: 'reply', message: 9904, body: 'With files.', attachments: ['Big São.bin'] }); const d8 = only();
  ok(!r8.isError && /^Reply draft placed/.test(r8) && d8.toRecipients[0].emailAddress.address === 'carla@elsewhere.example' && /blockquote type="cite"/.test(d8.body.content) && d8.attachments[0].bytes.equals(big) && d8.headers.some((x) => /^in-reply-to$/i.test(x.name)), 'a reply with a large file: in its thread, with its quote', r8);
  reset(); const e9 = await exDraft('Add a large one'); si.answer('yes'); const r9 = (await yes({ draft: e9.id, add_files: ['Big São.bin'], subject: 'With a large one' })).r; const n9 = [...st.messages.values()].find((x) => x.subject === 'With a large one');
  ok(!r9.isError && /^(?:(?:MAIL|ANOTHER)[\s\S]*)?The draft is changed, on the Exchange server/m.test(r9) && n9 && n9.attachments.length === 3 && n9.attachments[2].bytes.equals(big) && n9.toRecipients.length === 1 && e9.d.parentFolderId === 'deleteditems', '1.5.1: a larger file added to a draft that is there already: in the new version', r9);
  ok(!st.forbidden.length, 'nothing else was asked of Microsoft', st.forbidden.join(' | ')); st.beforePatch = null; reset();
}

console.log('K. What the trials of 1.5.0-rc.1 found');
{
  const st = graph.state; si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  // Finding 3: an address that is there already keeps its name.
  const k1 = await exDraft('Names kept');
  const n0 = await change({ draft: k1.id, to: 'ANA@elsewhere.example' });
  ok(n0.isError && /"To" is that already/.test(n0) && /Nothing would change/.test(n0), 'finding 3: the same address without its name is no change of "To"', n0);
  const n1 = await yes({ draft: k1.id, to: 'ana@elsewhere.example; bruno@elsewhere.example', cc: 'Copy Desk <copy@elsewhere.example>' });
  const k1n = [...st.messages.values()].find((x) => x.parentFolderId === 'drafts' && x.subject === 'Names kept') || { toRecipients: [], ccRecipients: [] };
  ok(!n1.r.isError && /To: Ana Souza <ana@elsewhere\.example> becomes Ana Souza <ana@elsewhere\.example>, bruno@elsewhere\.example/.test(n1.pre) && k1n !== k1.d && (k1n.toRecipients[0] || { emailAddress: {} }).emailAddress.name === 'Ana Souza' && (k1n.ccRecipients[0] || { emailAddress: {} }).emailAddress.name === 'Copy Desk',
    'finding 3: an address given without its name keeps the name the draft has for it; a name given is taken (in the new version, 1.5.1)', `${n1.pre}\n${JSON.stringify([k1n.toRecipients, k1n.ccRecipients])}`);
  // Finding 4: a new draft on Exchange has a conversation of its own, and no place in a thread.
  const k2 = await exDraft('A plain new letter');
  const n2 = await change({ draft: k2.id, subject: 'A plain new letter, again' });
  ok(/What stays: [^\n]*; its sender\./.test(n2) && !/its place in the thread/.test(n2), 'finding 4: what stays of a new draft on Exchange is its sender, not a place in a thread', n2);
  // Point 3 of the check of rc.1: the kind of each other draft, read from its subject.
  const kf = await inIndex(GG, '[Gmail]/Drafts', 'Fwd: Kinds told apart'); const kr = await inIndex(GG, '[Gmail]/Drafts', 'RES: Kinds told apart');
  const kn = await call('mail_create_draft', { kind: 'new', account: 'Gmail made up', to: 'ana@elsewhere.example', subject: 'Kinds told apart', body: 'A new letter.' });
  ok(new RegExp(`#${kf}  [^\\n]*  \\(a forward\\) Fwd: Kinds told apart`).test(kn) && new RegExp(`#${kr}  [^\\n]*  \\(a reply\\) RES: Kinds told apart`).test(kn), 'point 3 of the check of rc.1: a forward and a reply in another language are told by their subjects', kn.slice(0, 500));
  for (const x of [kf, kr]) index('DELETE FROM messages WHERE ROWID = ?', x); await sleep(1700);
  // Finding 5: Mail's index was seen to show part of a change only.
  ok(!/Send it only once Mail shows the whole change/.test(n1.r) && /^MAIL DOES NOT SHOW THE NEW VERSION YET\./.test(n1.r), '1.5.1, in the place of finding 5: after a change on Exchange the reply says first whether Mail shows the new version', n1.r);
  // Finding 2: Mail saves a draft anew, with a new number (when it is opened or when its window is closed: remark b of the trials of rc.2).
  const k3 = await exDraft('Open in Mail now');
  si.mail({ titles: ['Inbox', 'Open in Mail now'] }); const o1 = await change({ draft: k3.id, subject: 'Something else' }); si.mail({ titles: [] });
  ok(o1.isError && /Close that window in Mail/.test(o1) && /may have been saved anew, with a new number: search for it again in the mailbox "drafts"/.test(o1) && !/when its window is closed/.test(o1), 'finding 2: the refusal of an open draft says that the draft may have a new number, and to search again', o1);
  // (1.5.3, point 3) Mail may still show the subject marked while the files went up (or the server hold it, and Mail the real one): a draft
  // open under either is open. A short subject and one cut at the limit are the two that were missed.
  {
    const long = `A long subject ${'x'.repeat(240)}`; const cut = `${long.slice(0, 247)} (draft)`;
    const tried = async (server, titles) => { const d = await exDraft(server); si.mail({ titles: ['Inbox', ...titles] }); const r = await change({ draft: d.id, cc: 'x@elsewhere.example' }); si.mail({ titles: [] }); return r; };
    const refused = (r) => r.isError && /A window of Mail with the subject of this draft is open/.test(r) && !tokenOf(r);
    // (1.5.3-rc.2, point 4) The window shows the marked subject and the server holds the real one: closed WITHOUT saving, and the files looked for.
    const unsaved = (r, title) => r.isError && r.includes(`A window of Mail shows this draft under the subject "${title}"`) && /Close that window WITHOUT saving \(what was typed in it is lost\)/.test(r) && /search for the draft again in the mailbox "drafts"[^.]*mail_list_attachments whether it still holds its files, before anything else is done with it\. If it does not, make it anew with mail_create_draft\. Nothing was changed\.$/.test(r) && !/saving the draft, if Mail asks/.test(r) && !tokenOf(r);
    const w1 = await tried('Abc', ['Abc (draft)']); ok(unsaved(w1, 'Abc (draft)'), '1.5.3, point 3: a draft with a short subject, open in Mail under the marked one: refused, and told to close it without saving (rc.2)', w1);
    const w2 = await tried(long, [cut]); ok(unsaved(w2, cut), 'the same for a subject at the limit, whose marked form is cut', w2);
    const w6 = await tried('A subject longer than eight letters', ['A subject longer than eight letters (draft)']); ok(unsaved(w6, 'A subject longer than eight letters (draft)'), 'rc.2: the same for a subject whose window was found before by its beginning', w6);
    const w7 = await tried('Jkl mno pqr', ['Jkl mno pqr']); ok(refused(w7) && /Close that window in Mail \(saving the draft, if Mail asks\)/.test(w7) && !/WITHOUT/.test(w7), 'rc.2: a window with the real subject: the words stay as they were', w7);
    const w3 = await tried('Def (draft)', ['Def']); ok(refused(w3) && /saving the draft, if Mail asks/.test(w3), 'the other way round: the server still holds the marked subject, and Mail shows the real one: refused', w3);
    const w4 = await tried(cut, [long]); ok(refused(w4), 'the other way round for a subject that was cut', w4);
    const w5 = await tried('Ghi', ['Ghi (draft) and more', 'About Ghi', 'Ghj (draft)']); ok(!w5.isError && tokenOf(w5), 'the marked title must fit exactly: a window with more in its title, or another subject, stops nothing', w5);
  }
  const o2 = await change({ draft: 987654, subject: 'Something else' });
  ok(o2.isError && /There is no message number 987654/.test(o2) && /A draft that was open in Mail may have been saved anew, with a new number: search for it again in the mailbox "drafts"/.test(o2) && !/when its window is closed/.test(o2), 'finding 2: a number that is gone: the same is said', o2);
  const k4 = await exDraft('Gone from the server'); st.messages.delete(k4.d.id);
  const o3 = await change({ draft: k4.id, subject: 'Something else' });
  ok(o3.isError && /does not hold this draft \(any more\)/.test(o3) && /may have been saved anew, with a new number: search for it again in the mailbox "drafts"/.test(o3) && !/when its window is closed/.test(o3), 'finding 2: a draft the server no longer holds under its Message-ID: the same is said', o3);
  // Finding 6: a new draft at Google is first in Mail's index under "All Mail" only.
  const k5 = await inIndex(GG, '[Gmail]/All Mail', 'Just made at Google', { messageId: '<just-made-k5@gmail.example>' });
  const o4 = await change({ draft: k5, subject: 'Something else' });
  ok(o4.isError && /is in "All Mail" only, as Mail's index has it/.test(o4) && /Mailbox > Synchronize/.test(o4) && !/never is/.test(o4), 'finding 6: a draft that Mail shows in All Mail only at Google: the refusal says that Mail has not shown it in Drafts yet, and what to do', o4);
  // Point 2 of the check of rc.1: a draft without a subject cannot be told by the title of a window.
  const k6 = await exDraft('');
  si.windowsOfMail({ switch: 'off', others: 1 }); const w1 = await change({ draft: k6.id, body: 'A new text.' });
  si.windowsOfMail({ switch: 'off', minimised: true }); const w2 = await change({ draft: k6.id, body: 'A new text.' });
  si.windowsOfMail({ switch: 'off' }); const w3 = await change({ draft: k6.id, body: 'A new text.' });
  ok(w1.isError && /This draft has no subject/.test(w1) && /Close every window of Mail but its main windows/.test(w1) && /may have been saved anew, with a new number: search for it again in the mailbox "drafts"/.test(w1) && w2.isError && /This draft has no subject/.test(w2) && !w3.isError && /^PREVIEW/.test(w3), 'point 2 of the check of rc.1: a draft without a subject is refused while Mail shows any window but its main windows, minimised ones included; with the main window only it goes on', `${w1} | ${w2} | ${w3.slice(0, 200)}`);
  // (1.5.3-rc.2, point 4) A draft without a subject carries the mark alone while its files go up.
  si.windowsOfMail({ switch: 'off', others: 1 }); si.mail({ titles: ['Inbox', '(draft)'] }); const w8 = await change({ draft: k6.id, body: 'A new text.' }); si.mail({ titles: [] }); si.windowsOfMail({ switch: 'off' });
  ok(w8.isError && /A window of Mail shows this draft under the subject "\(draft\)"/.test(w8) && /Close that window WITHOUT saving/.test(w8), 'rc.2, point 4: a draft without a subject, open under the mark alone: told to close it without saving', w8);
  // Point 4 of the check of rc.1: a file left out comes first, also after a change.
  const k7 = await exDraft('A slow addition'); st.pieceMs = 16_000; const s1 = await yes({ draft: k7.id, add_files: ['Big São.bin'], subject: 'A slow addition, with a file' });
  let last = s1.r; for (let i = 0; i < 3 && tokenOf(last) && !/^NOT ATTACHED/.test(last); i++) { if (i === 1) st.pieceMs = 0; last = await change({ confirm_token: tokenOf(last) }); } st.pieceMs = 0;
  ok(/^(?:MAIL [^\n]*\n)+\nNOT ATTACHED: Big São\.bin[^\n]*\n\n(?:ANOTHER[\s\S]*)?The draft is changed, on the Exchange server/.test(last), 'point 4 of the check of rc.1: after a change, the line on a file left out comes first, after what Mail shows (1.5.1)', `${s1.r} | ${last}`);
}

console.log('L. The size of a file taken out of a draft on Exchange (1.5.2, small finding a of the trials of 1.5.1-rc.1)');
{
  si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  // Graph gives the size of an attachment with more than the file in it (469 bytes for a file of 103 on real mail).
  const l1 = await exDraft('Its own size'); l1.d.attachments.find((x) => x.name === 'a.txt').size = 469;
  const l2 = await yes({ draft: l1.id, remove_files: ['a.txt'] }); const win = (si.windows().pop() || { message: '' }).message;
  ok(/Taken out: a\.txt \(3 bytes\); it stays in the old version, in Deleted Items/.test(l2.pre) && !/469/.test(l2.pre) && /Taken out: a\.txt \(3 bytes\)/.test(win) && !/469/.test(win) && !l2.r.isError,
    '1.5.2: the preview and the window give the size of the file itself, as the old version holds it whole, not the size Graph gives for the attachment', `${l2.pre} | ${win}`);
  // Answer 1 of the check of 1.5.1 still holds: a draft above 25 MB is not read whole, not even for the sizes of the files taken out.
  const l3 = await exDraft('Too large to be read'); l3.d.attachments.find((x) => x.name === 'a.txt').size = 30_000_000; const from = graph.state.requests.length;
  const l4 = await change({ draft: l3.id, remove_files: ['b.txt'] });
  ok(l4.isError && /more than 25 MB/.test(l4) && !graph.state.requests.slice(from).some((q) => /\/\$value$/.test(q.path)), '1.5.2: a draft whose files come to more than 25 MB is refused at the preview without being read whole for the sizes', l4);
}

console.log('M. A file kept from the old version, and a new version that does not come back as it should (1.5.2, points 5 and 6 of the request)');
{
  const st = graph.state; si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  // Point 5: Exchange counts a kept file anew, lower than in the old version, though not below the file's own size.
  const m1 = await exDraft('Counted anew'); m1.d.attachments.find((x) => x.name === 'a.txt').size = 443;
  const m1r = (await yes({ draft: m1.id, body: 'Counted anew, a new text.' })).r;
  ok(!m1r.isError && /The draft is changed, on the Exchange server/.test(m1r) && m1.d.parentFolderId === 'deleteditems', '1.5.2 point 5: a kept file is held against its own size, not against the count Graph gave for it in the old version', m1r);
  // The three figures of 21 December 2026: the file 7,136,210 bytes, counted 7,136,650 in the old version and 7,136,527 in the new one (in parts).
  const zip = crypto.randomBytes(7_136_210);
  const cz = composeDraft({ from: { name: FULL, address: X_USER }, to: [{ address: 'ana@elsewhere.example' }], subject: 'Re: Registration made up', text: 'My old answer.', files: [{ name: 'Registration made up.zip', bytes: zip }], ...thread });
  st.takeLarge = true; const dz = await inGraph(cz.bytes); st.takeLarge = false;
  (dz.attachments.find((x) => x.name === 'Registration made up.zip') || {}).size = 7_136_650;
  const mz = await inIndex(B, 'Drafts', 'Re: Registration made up', { messageId: cz.messageId });
  st.uploadExtra = 317; let m2r = (await yes({ draft: mz, body: 'A new text, the file kept.' })).r;
  for (let i = 0; i < 3 && tokenOf(m2r) && !/The draft is changed/.test(m2r); i++) m2r = await change({ confirm_token: tokenOf(m2r) });
  st.uploadExtra = undefined;
  const nz = inFolder('drafts').find((x) => x !== dz && x.subject === 'Re: Registration made up');
  ok(/The draft is changed, on the Exchange server/.test(m2r) && nz && nz.attachments.some((x) => x.size === 7_136_527 && x.bytes.equals(zip)) && dz.parentFolderId === 'deleteditems',
    '1.5.2 point 5: the three figures of 21 December 2026 pass (the file 7,136,210 bytes, counted 7,136,650 in the old version and 7,136,527 in the new one, sent in parts)', m2r);
  // Point 6: below the file's own size, the new version goes to Deleted Items, and the old one stays untouched.
  const m3 = await exDraft('Below its own size'); const m3pre = await change({ draft: m3.id, body: 'A text that is not to stay.' }); const key3 = m3.d.changeKey;
  st.afterPlace = (d) => { st.afterPlace = null; const f = d.attachments.find((x) => x.name === 'a.txt'); if (f) f.size = 2; }; st.moved.length = 0;
  const m3r = await change({ draft: m3.id, body: 'A text that is not to stay.', confirm_token: tokenOf(m3pre) });
  const n3 = [...st.messages.values()].find((x) => x !== m3.d && x.subject === 'Below its own size');
  ok(/If the new version does not come back as it should, Mail Files moves it to Deleted Items, and the old one stays as it is/.test(m3pre) && m3r.isError
    && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the file a\.txt is there with 2 bytes, not 3\), so Mail Files moved it to Deleted Items, where it can be taken back\. The old draft \(#\d+\) is in Drafts as it was\. Nothing was sent\./.test(m3r)
    && m3.d.parentFolderId === 'drafts' && m3.d.changeKey === key3 && n3 && n3.parentFolderId === 'deleteditems' && st.moved.length === 1,
    '1.5.2 point 6: a new version below the file\'s own size: moved to Deleted Items by Mail Files, the old one untouched, said so, and in the preview beforehand', `${m3pre} | ${m3r}`);
  // The old one changed meanwhile: both stay, as in 1.5.1.
  const m4 = await exDraft('Changed meanwhile'); st.afterPlace = (d) => { st.afterPlace = null; const f = d.attachments.find((x) => x.name === 'a.txt'); if (f) f.size = 2; st.touch(m4.d, { subject: 'Changed by someone' }); }; st.moved.length = 0;
  const m4r = (await yes({ draft: m4.id, body: 'Not to stay either.' })).r;
  ok(/^(?:Error: )?TWO DRAFTS ARE THERE NOW\./.test(m4r) && !st.moved.length && m4.d.parentFolderId === 'drafts' && inFolder('drafts').some((x) => x !== m4.d && x.subject === 'Changed meanwhile'), '1.5.2 point 6: the old one changed meanwhile: both stay, as in 1.5.1', m4r);
  // The move itself refused: both stay, as in 1.5.1, and the reply says that Mail Files tried.
  const m5 = await exDraft('Move refused'); st.afterPlace = (d) => { st.afterPlace = null; const f = d.attachments.find((x) => x.name === 'a.txt'); if (f) f.size = 2; }; st.counts = {}; st.failAt = { move: 1 }; st.moved.length = 0;
  const m5r = (await yes({ draft: m5.id, body: 'Not to stay at all.' })).r; st.failAt = {};
  ok(/^(?:Error: )?TWO DRAFTS ARE THERE NOW\./.test(m5r) && /Mail Files tried to move the new version to Deleted Items/.test(m5r) && m5.d.parentFolderId === 'drafts' && inFolder('drafts').some((x) => x !== m5.d && x.subject === 'Move refused'), '1.5.2 point 6: the move refused: both stay, as in 1.5.1, and the reply says so', m5r);
  // (1.5.2-rc.2, choice 6, decided on 21 December 2026) Placed in an earlier request of the same change (the work went on with a token): the
  // whole change counts, so it is moved by Mail Files too, and the old one stays untouched.
  const m6 = await exDraft('Placed earlier'); st.pieceMs = 16_000; const m6a = (await yes({ draft: m6.id, add_files: ['Big G.bin'], body: 'Placed earlier, a new text.' })).r; st.pieceMs = 0;
  st.uploadExtra = -1; for (const x of inFolder('drafts')) if (x !== m6.d && x.subject === 'Placed earlier') for (const f of x.attachments) if (f.name === 'Big G.bin') f.size = 6_999_999;
  st.moved.length = 0; const m6r = tokenOf(m6a) ? await change({ confirm_token: tokenOf(m6a) }) : ''; st.uploadExtra = undefined;
  const n6 = [...st.messages.values()].find((x) => x !== m6.d && x.subject === 'Placed earlier');
  ok(tokenOf(m6a) && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the file Big G\.bin is there with 6,999,999 bytes, not 7,000,000\), so Mail Files moved it to Deleted Items/.test(m6r) && st.moved.length === 1 && m6.d.parentFolderId === 'drafts' && n6 && n6.parentFolderId === 'deleteditems' && !inFolder('drafts').some((x) => x !== m6.d && x.subject === 'Placed earlier'),
    '1.5.2-rc.2 choice 6: a new version placed in an earlier request of the same change is moved to Deleted Items too; the old one stays untouched', `${m6a} | ${m6r}`);
}

console.log('N. Whether Mail holds the files of a draft on Exchange, pictures inside the text, the words on iCloud (1.5.2-rc.2)');
{
  const st = graph.state; si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  // Mail takes in the draft just placed: in its index, with its copy on this Mac holding one file, or none.
  const mailHolds = (file = null) => { st.afterPlace = (d) => { st.afterPlace = null; const mid = d.internetMessageId; const subj = d.subject; setTimeout(async () => { const id = nextId++; await addPlain(made, { account: B, mailbox: 'Drafts', id, subject: subj, text: 'A made-up draft.', from: [FULL, X_USER], to: [['Ana Souza', 'ana@elsewhere.example']], date: new Date().toISOString(), ...(file ? { attachmentName: file, attachmentBytes: Buffer.from('%PDF-1.4 made up report') } : {}) }); index('UPDATE message_global_data SET message_id_header = ? WHERE message_id = ?', mid, id); }, 50); }; };
  // Point 1, a new draft: Mail's copy without the file.
  mailHolds(null);
  const c1 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'ana@elsewhere.example', subject: 'Holds no file yet', body: 'A made-up letter with a file.', attachments: ['report.pdf'] });
  ok(!c1.isError && /Mail shows it: in Drafts as message #(\d+)\.\nMAIL DOES NOT HOLD ITS FILE ON THIS MAC YET: report\.pdf\. Do not [^\n]*Mail may [^\n]*save it without that file\. Change it with mail_change_draft instead\. To see whether Mail holds it now: mail_list_attachments with #\1\./.test(c1),
    '1.5.2-rc.2 point 1: a draft with a file on Exchange that Mail shows without the file: the reply says so plainly, beside "Mail shows it", and what to do', c1);
  // (1.5.2-rc.3, point 2) The warning also says not to send the draft from Mail, and when Mail usually has the file.
  ok(/YET: report\.pdf\. Do not send this draft from Mail, and do not open and save it there, until it does: Mail may send or save it without that file\. Change it with mail_change_draft instead\./.test(c1), '1.5.2-rc.3 point 2: the warning also says not to send the draft from Mail until Mail holds its file', c1);
  ok(/mail_list_attachments with #\d+\. (?:With a recipient, )?Mail usually has the file within (?:about a minute|a minute or two)\.(\n|$)/.test(c1), '1.5.2-rc.3 point 2: the warning says when Mail usually has the file', c1);
  ok(/mail_list_attachments with #\d+\. Mail usually has the file within a minute or two\.(\n|$)/.test(c1), '1.5.2-rc.3 point 1: for every draft the warning says "within a minute or two", as Mail needed up to two minutes in the trial', c1);
  // The same, Mail's copy with the file.
  mailHolds('report.pdf');
  const c2 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'ana@elsewhere.example', subject: 'Holds its file', body: 'A made-up letter with a file.', attachments: ['report.pdf'] });
  ok(!c2.isError && /Mail shows it: in Drafts as message #\d+\.\nMail's copy on this Mac holds its file\./.test(c2) && !/MAIL DOES NOT HOLD/.test(c2), '1.5.2-rc.2 point 1: Mail\'s copy holds the file: the reply says that', c2);
  // Not shown by Mail yet.
  const c3 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'ana@elsewhere.example', subject: 'Not shown yet', body: 'A made-up letter with a file.', attachments: ['report.pdf'] });
  ok(!c3.isError && /Mail does not show it yet[^\n]*\nWhen Mail shows it, look whether Mail's copy on this Mac holds its file \(mail_list_attachments with its number\) before the draft is /.test(c3), '1.5.2-rc.2 point 1: not shown by Mail yet: the reply says to look at Mail\'s copy before the draft is opened and saved in Mail', c3);
  ok(/before the draft is sent from Mail, or opened and saved there: a draft Mail saves while it does not hold a file is saved without it, and it may be sent without it\. Until then, change it with mail_change_draft, not in Mail\./.test(c3), '1.5.2-rc.3 point 2: not shown by Mail yet: the reply also says to look before the draft is sent from Mail', c3);
  // Not on iCloud or Google, and not for a draft without files.
  const c4 = await call('mail_create_draft', { kind: 'new', account: 'iCloud made up', to: 'ana@elsewhere.example', subject: 'On iCloud with a file', body: 'A made-up letter.', attachments: ['report.pdf'] });
  const c5 = await call('mail_create_draft', { kind: 'new', account: 'Personal', to: 'ana@elsewhere.example', subject: 'No file at all', body: 'A made-up letter.' });
  ok(!c4.isError && !c5.isError && ![c4, c5].some((r) => /Mail's copy|MAIL DOES NOT HOLD/.test(r)), 'the line is for a draft with files on Exchange only', `${c4} | ${c5}`);
  // Point 1, a change: the preview says when Mail's copy does not hold a file the server holds, and the reply says what the copy holds after.
  const n1 = await exDraft('Copy without the files');
  mailLooks(B, 'Drafts', n1.id, { text: 'A new text, made up.' });
  const n1p = await change({ draft: n1.id, body: 'A new text, made up.' });
  ok(/MAIL'S COPY OF THIS DRAFT ON THIS MAC DOES NOT HOLD FILES THE SERVER HOLDS: a\.txt; b\.txt\. This change keeps them as the server holds them\. Do not /.test(n1p), '1.5.2-rc.2 point 1: the preview of a change on Exchange says when Mail\'s copy does not hold files the server holds', n1p);
  ok(/as the server holds them\. Do not send this draft from Mail, and do not open and save it there, until Mail holds them: Mail may send or save it without those files\./.test(n1p), '1.5.2-rc.3 point 2: the preview of a change also says not to send the draft from Mail until Mail holds its files', n1p);
  const n1r = await change({ draft: n1.id, body: 'A new text, made up.', confirm_token: tokenOf(n1p) });
  ok(!n1r.isError && /Mail shows the new version in Drafts as #(\d+), with the new text\. The number #\d+ no longer stands for this draft\.\nMAIL DOES NOT HOLD ITS FILES ON THIS MAC YET: a\.txt; b\.txt\./.test(n1r), '1.5.2-rc.2 point 1: after the change, the reply says beside "Mail shows the new version" that Mail\'s copy does not hold its files yet', n1r);
  // Point 5: a picture inside the text, below the quote, held against its own size; Exchange counts it larger in both versions.
  const pic = 'iVBORw0KGgo='; const own = Buffer.from(pic, 'base64').length;
  const raw = Buffer.from(`From: ${FULL} <${X_USER}>\r\nTo: ana@elsewhere.example\r\nSubject: Re: With a picture\r\nMessage-ID: <pic-152@made.up>\r\nIn-Reply-To: <o@x>\r\nReferences: <o@x>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="R"\r\n\r\n--R\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body><div>My old answer.</div><blockquote type="cite"><div>Their line.</div><img src="cid:pic@made.up"></blockquote></body></html>\r\n--R\r\nContent-Type: image/png; name="picture.png"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: inline; filename="picture.png"\r\nContent-ID: <pic@made.up>\r\n\r\n${pic}\r\n--R--\r\n`, 'latin1');
  const pd = await inGraph(raw); const pf = pd.attachments.find((x) => x.name === 'picture.png'); if (pf) { pf.size = 658; pf.isInline = true; }
  const pid = await inIndex(B, 'Drafts', 'Re: With a picture', { messageId: '<pic-152@made.up>' });
  st.afterPlace = (d) => { st.afterPlace = null; const f = d.attachments.find((x) => x.name === 'picture.png'); if (f) { f.size = 500; f.isInline = true; } };
  const p5 = (await yes({ draft: pid, body: 'A new answer, the picture kept.' })).r;
  ok(pf && !p5.isError && /The draft is changed, on the Exchange server/.test(p5) && /Files: picture\.png \(8 bytes\)/.test(p5) && pd.parentFolderId === 'deleteditems',
    `1.5.2-rc.2 point 5: a picture inside the text is held against its own size (${own} bytes), not against Graph's count for the old version (658), and the reply gives its own size`, p5);
  // Point 3: the description says what happens on iCloud.
  const dd = (await s.client.listTools()).tools.find((t) => t.name === 'mail_change_draft').description;
  ok(/Where the server cannot move a message in one step \(iCloud\), both drafts stay instead, and the reply begins TWO DRAFTS ARE THERE NOW\./.test(dd), '1.5.2-rc.2 point 3: the description of mail_change_draft says that on iCloud both drafts stay', dd);
}

console.log('O. A larger draft without a recipient: its subject marked while its files go up, the real subject last (1.5.2-rc.4)');
{
  // What the real Mail notices is not shown here: the made-up Mail takes the mark because this suite says so. The trials on real mail decide.
  const st = graph.state; si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes'); si.mail({ running: true });
  const only = () => inFolder('drafts')[0];
  const reset = () => { st.messages.clear(); st.counts = {}; st.failAt = {}; st.cutAt = {}; st.patches.length = 0; st.puts.length = 0; st.pieceMs = 0; st.beforePatch = null; st.afterPatch = null; st.patchIgnores = ''; st.afterPlace = null; si.mail({ running: true }); };
  // Mail lists the draft with the subject it was placed with; `marks`: it takes the mark once that is set; `file`: its copy holds that file already.
  let placedAs = '';
  const mailTakes = ({ marks = true, file = null } = {}) => {
    let row = null;
    st.afterPlace = (d) => { st.afterPlace = null; placedAs = d.subject; const mid = d.internetMessageId; const subj = d.subject;
      row = (async () => { await sleep(50); const id = nextId++; await addPlain(made, { account: B, mailbox: 'Drafts', id, subject: subj, text: 'A made-up draft.', from: [FULL, X_USER], to: [[FULL, X_USER]], date: new Date().toISOString(), ...(file ? { attachmentName: file, attachmentBytes: Buffer.from('made up') } : {}) }); index('UPDATE message_global_data SET message_id_header = ? WHERE message_id = ?', mid, id); return id; })(); };
    st.afterPatch = (d, json) => { if (marks && row && / ?\(draft\)$/.test(String(json.subject || ''))) row.then((id) => index('UPDATE subjects SET subject = ? WHERE ROWID = (SELECT subject FROM messages WHERE ROWID = ?)', json.subject, id)); };
  };
  const nthPatch = (what, from, to = 99) => { let n = 0; st.beforePatch = () => { n += 1; st[what] = n >= from && n <= to ? { PATCH: (st.counts.PATCH || 0) + 1 } : {}; }; };
  const big = crypto.randomBytes(7_000_000); fs.writeFileSync(path.join(made.home, 'Downloads', 'Big L.bin'), big);
  const ask = { kind: 'reply', message: 9906, body: 'A made-up answer to myself, with a large file.', attachments: ['Big L.bin'] };
  const REAL = 'Re: To myself'; const MARKED = 'Re: To myself (draft)'; const BOTH = `${MARKED}|${REAL}`;
  const subjects = () => st.patches.filter((p) => p.fields.join() === 'subject').map((p) => p.subject);
  const lastLog = async (kind) => (await logText()).split('\n').filter((l) => new RegExp(`\\s${kind}\\s`).test(l)).pop() || '';
  const timed = async (go) => { const t = Date.now(); const r = await go(); return { r, s: (Date.now() - t) / 1000 }; };
  const NOTE = /\nIt has no recipient, so its subject carried "\(draft\)" while its files went up, and its real subject was set last: without that, Mail was seen to keep its first copy of such a draft, without the files\./;
  // The order: the letter with its real subject, the mark, the files, the recipients, the real subject.
  reset(); mailTakes(); const at = []; st.beforePatch = () => { at.push(`${only().attachments.length}:${only().subject}`); };
  const { r: r1, s: s1 } = await timed(() => call('mail_create_draft', ask)); const d1 = only(); st.beforePatch = null; const L1 = await lastLog('DRAFT');
  ok(!r1.isError && /^Reply draft placed in Drafts on the server of the account "Personal" \(through Microsoft Graph\)/.test(r1) && /Recipients: none from the original/.test(r1) && d1 && d1.toRecipients.length + d1.ccRecipients.length + d1.bccRecipients.length === 0 && d1.attachments.length === 1 && d1.attachments[0].bytes.equals(big),
    'a reply to a message the account wrote to itself, with a file of 7 MB: placed in parts, with no recipient at all', r1);
  ok(placedAs === REAL && at.length === 3 && at[0] === `0:${REAL}`, '1.5.2-rc.4: the letter is placed with its real subject, not with the mark (the server puts a letter in a conversation by the subject it is placed with, and leaves it there)', JSON.stringify([placedAs, at]));
  ok(subjects().join('|') === BOTH && at.join('|') === `0:${REAL}|1:${MARKED}|1:${MARKED}` && st.patches.map((p) => p.fields.length).join() === '1,3,1' && st.patches.every((p) => p.id === d1.id && !p.ifMatch) && d1.subject === REAL,
    '1.5.2-rc.4: the mark is set before the first file, the real subject after the files and the recipients, as the last request; each names the subject alone, on the draft just placed', JSON.stringify([st.patches, at, d1 && d1.subject]));
  ok(NOTE.test(r1) && / Mail may go on showing the mark until it next takes the draft\.\n/.test(r1) && !/THE SUBJECT OF/.test(r1) && /\nSubject: Re: To myself\n/.test(r1), '1.5.2-rc.4: the reply says in one line that the subject was marked while the files went up, and why', r1);
  ok(/; not sent; its subject marked while its files went up: Mail showed the mark, \d+ s waited; read back:/.test(L1) && s1 < 15, '1.5.2-rc.4: Mail showed the mark: no longer waited for, and the log says so, with the seconds', `${s1} s | ${L1}`);
  ok(/MAIL DOES NOT HOLD ITS FILE ON THIS MAC YET: Big L\.bin\. [^\n]*mail_list_attachments with #\d+\. Mail usually has the file within a minute or two\.(\n|$)/.test(r1), '1.5.2-rc.4: when Mail showed the mark, the line on Mail\'s copy is the plain one, as for other drafts', r1);
  // With a recipient: as before; the subject is never touched, and nothing is waited for.
  reset(); mailTakes({ marks: false }); const { r: r2, s: s2 } = await timed(() => call('mail_create_draft', { ...ask, to: 'ana@elsewhere.example' })); const L2 = await lastLog('DRAFT');
  ok(!r2.isError && st.patches.length === 1 && st.patches[0].fields.sort().join() === 'bccRecipients,ccRecipients,toRecipients' && !subjects().length && only().subject === REAL && only().toRecipients.length === 1 && !/its subject carried|THE SUBJECT OF/.test(r2) && !/its subject|ITS REAL SUBJECT|waited/.test(L2) && s2 < 15,
    '1.5.2-rc.4: with a recipient no request names the subject, nothing is waited for, and neither the reply nor the log speaks of it', `${s2} s | ${JSON.stringify(st.patches)} | ${L2} | ${r2}`);
  // Mail holds the files already, whatever subject it shows.
  reset(); mailTakes({ marks: false, file: 'Big L.bin' }); const { r: rf, s: sf } = await timed(() => call('mail_create_draft', ask)); const Lf = await lastLog('DRAFT');
  ok(!rf.isError && sf < 15 && subjects().join('|') === BOTH && only().subject === REAL && /Mail held its files already, \d+ s waited/.test(Lf) && /Mail's copy on this Mac holds its file\./.test(rf) && !/may keep its first copy/.test(rf), '1.5.2-rc.4: Mail already holds the files: the real subject is set at once', `${sf} s | ${Lf} | ${rf}`);
  // Mail is not open (and so does not list the draft yet): no wait, and no time promised.
  reset(); si.mail({ running: false }); const { r: rq, s: sq } = await timed(() => call('mail_create_draft', ask)); const Lq = await lastLog('DRAFT'); si.mail({ running: true });
  ok(!rq.isError && sq < 15 && subjects().join('|') === BOTH && only().subject === REAL && /Mail was not open, 0 s waited; read back:/.test(Lq), '1.5.2-rc.4: Mail is not open: nothing is waited for, the real subject is set at once, and the log says so', `${sq} s | ${Lq}`);
  ok(/Mail was not open, so Mail Files could not see what Mail holds of this draft: look at it with mail_list_attachments once Mail is open, before it is sent\.(\n|$)/.test(rq) && !/usually has|may keep its first copy/.test(rq), '1.5.2-rc.4: and the reply says that Mail Files could not see what Mail holds, with no time promised', rq);
  // Mail is open and does not take the mark: 30 seconds, then the real subject in any case.
  reset(); mailTakes({ marks: false }); const { r: rw, s: sw } = await timed(() => call('mail_create_draft', ask)); const Lw = await lastLog('DRAFT');
  ok(!rw.isError && sw >= 29 && sw < 45 && subjects().join('|') === BOTH && only().subject === REAL && /Mail did NOT show the mark, 30 s waited; read back:/.test(Lw), '1.5.2-rc.4: Mail does not show the mark: waited for 30 seconds, then the real subject is set in any case, and the log says so', `${sw} s | ${Lw}`);
  ok(/Mail did not show the marked subject within 30 seconds, so it may keep its first copy of this draft, without the files\. Do not send it from Mail or save it there: give it its recipient with mail_change_draft, which places a new version that Mail does take\.(\n|$)/.test(rw) && /MAIL DOES NOT HOLD ITS FILE/.test(rw) && !/usually has/.test(rw),
    '1.5.2-rc.4: and the reply says that Mail may keep its first copy, and what to do, with no time promised', rw);
  // The mark refused: the files go up all the same, nothing is waited for, the last request is there all the same.
  reset(); mailTakes({ marks: false }); st.failAt = { PATCH: 1 }; const { r: r5, s: s5 } = await timed(() => call('mail_create_draft', ask)); st.failAt = {}; const L5 = await lastLog('DRAFT');
  ok(!r5.isError && /Reply draft placed in Drafts/.test(r5) && s5 < 15 && only().attachments.length === 1 && subjects().join('|') === REAL && only().subject === REAL && !/THE SUBJECT OF/.test(r5) && !NOTE.test(r5), '1.5.2-rc.4: the mark refused: the files go up all the same, nothing is waited for, and the subject is the real one', `${s5} s | ${JSON.stringify(st.patches)} | ${r5}`);
  ok(/This draft has no recipient, and Mail Files could not mark its subject while its files went up, which makes Mail take such a draft again \(Graph refused it \(ServiceBroken\)\)\. So Mail may keep its first copy of it, without the files: look at what Mail holds of it before it is sent from Mail or saved there\.(\n|$)/.test(r5) && !/usually has/.test(r5) && /; the mark in its subject was NOT set \(Graph refused it \(ServiceBroken\)\), so Mail may keep its first copy; read back:/.test(L5),
    '1.5.2-rc.4: and the reply and the log say that Mail may keep its first copy, with no time promised', `${L5} | ${r5}`);
  // No answer to the mark: gone on as if it were set.
  reset(); mailTakes({ marks: false, file: 'Big L.bin' }); st.cutAt = { PATCH: 1 }; const r5b = await call('mail_create_draft', ask); st.cutAt = {}; const L5b = await lastLog('DRAFT');
  ok(!r5b.isError && subjects().join('|') === REAL && only().subject === REAL && only().attachments.length === 1 && /Mail held its files already, \d+ s waited \(the server had not answered when the mark was set\); read back:/.test(L5b) && !/THE SUBJECT OF/.test(r5b), '1.5.2-rc.4: no answer to the mark: gone on as if it were set, Mail\'s copy looked at, and the real subject set in any case', `${L5b} | ${r5b}`);
  // The last request: tried twice.
  reset(); mailTakes(); st.failAt = { PATCH: 3 }; const r3 = await call('mail_create_draft', ask); st.failAt = {};
  ok(!r3.isError && subjects().join('|') === BOTH && st.counts.PATCH === 4 && only().subject === REAL && !/THE SUBJECT OF/.test(r3), '1.5.2-rc.4: the last request refused once: it is tried a second time, and the subject is the real one', `${st.counts.PATCH} | ${r3}`);
  reset(); mailTakes(); st.cutAt = { PATCH: 3 }; const r3a = await call('mail_create_draft', ask); st.cutAt = {};
  ok(!r3a.isError && st.counts.PATCH === 4 && only().subject === REAL && !/THE SUBJECT OF/.test(r3a), '1.5.2-rc.4: no answer to the last request: it is tried a second time as well', `${st.counts.PATCH} | ${r3a}`);
  reset(); mailTakes(); nthPatch('failAt', 3); const r3b = await call('mail_create_draft', ask); st.beforePatch = null; st.failAt = {}; const L3 = await lastLog('DRAFT');
  ok(!r3b.isError && st.counts.PATCH === 4 && /^THE SUBJECT OF THIS DRAFT IS NOT RIGHT YET: it is "Re: To myself \(draft\)", and it should be "Re: To myself"\. Mail Files marks the subject of a larger draft without a recipient while its files go up, so that Mail takes the draft again with them, and could not set the real one again \(Graph refused it \(ServiceBroken\)\)\. Correct the subject in Mail, or with mail_change_draft, before the draft is sent\.\n\n/.test(r3b)
    && /Reply draft placed in Drafts on the server/.test(r3b) && only().subject === MARKED && subjects().join('|') === MARKED,
  '1.5.2-rc.4: the last request refused twice: not tried a third time; the reply says first, in capitals, that the subject is not right yet, gives both, and says to correct it before the draft is sent', `${st.counts.PATCH} | ${r3b}`);
  ok(/; not sent; ITS REAL SUBJECT WAS NOT SET AGAIN \(it is "Re: To myself \(draft\)"\); its subject marked while its files went up: Mail showed the mark, \d+ s waited; read back:/.test(L3), '1.5.2-rc.4: and the log says that the real subject was not set again', L3);
  reset(); mailTakes({ marks: false }); si.mail({ running: false }); nthPatch('failAt', 3); const r3c = await call('mail_create_draft', ask); st.beforePatch = null; st.failAt = {}; si.mail({ running: true });
  ok(/^THE SUBJECT OF THIS DRAFT IS NOT RIGHT YET: /.test(r3c) && /MAIL DOES NOT HOLD ITS FILE/.test(r3c) && !/usually has/.test(r3c), '1.5.2-rc.4: the same with Mail not open: no time is promised for Mail\'s copy either', r3c);
  reset(); mailTakes(); let nd = 0; st.beforePatch = () => { nd += 1; if (nd >= 3) { st.failAt = { PATCH: (st.counts.PATCH || 0) + 1 }; st.mode = 'read-fail'; } }; const modeWas = st.mode; const r3d = await call('mail_create_draft', ask); st.beforePatch = null; st.failAt = {}; st.mode = modeWas; const L3d = await lastLog('DRAFT');
  ok(/^THE SUBJECT OF THIS DRAFT MAY NOT BE RIGHT: it should be "Re: To myself", and it may be "Re: To myself \(draft\)"\. [^\n]*could not set the real one again \([^\n]+\), and the server did not give the draft back to be read\. Look at it in Mail, and correct the subject there, or with mail_change_draft, before the draft is sent\.\n/.test(r3d) && /; ITS REAL SUBJECT MAY NOT HAVE BEEN SET AGAIN \(/.test(L3d), '1.5.2-rc.4: the last request refused twice, and the draft not given back to be read: the reply says first that the subject may not be right, and the log says so', `${L3d} | ${r3d}`);
  reset(); mailTakes(); let nth = 0; st.beforePatch = () => { nth += 1; st.patchIgnores = nth === 3 ? 'subject' : ''; };
  const r4 = await call('mail_create_draft', ask); st.beforePatch = null; st.patchIgnores = '';
  ok(!r4.isError && /^THE SUBJECT OF THIS DRAFT IS NOT RIGHT YET: it is "Re: To myself \(draft\)", and it should be "Re: To myself"\. [^\n]*, and the server still gives the marked one\. Correct the subject in Mail, or with mail_change_draft, before the draft is sent\.\n/.test(r4) && subjects().join('|') === BOTH,
    '1.5.2-rc.4: the subject read back at the end is held against the real one, whatever the server answered', r4);
  // The wait in two requests: 30 seconds in both together. A file of two pieces, each kept 7 seconds by the stand-in: it is up after 14 of the 38 seconds the job has.
  const mid = crypto.randomBytes(6_000_000); fs.writeFileSync(path.join(made.home, 'Downloads', 'Mid L.bin'), mid);
  // (The wait stops with 8 of those seconds left, so the reply is there after about 30 seconds. Without the seconds in this check deliberate fault 667 went unnoticed.)
  reset(); mailTakes({ marks: false }); st.pieceMs = 7000; const { r: r6, s: s6 } = await timed(() => call('mail_create_draft', { ...ask, attachments: ['Mid L.bin'] })); st.pieceMs = 0; const L6 = await lastLog('DRAFT');
  ok(/^THIS DRAFT IS NOT FINISHED/.test(r6) && /\nDone: the letter; the mark in its subject; the file Mid L\.bin \([^)\n]*\); the recipients\.\nNOT done: its real subject\.\n/.test(r6) && s6 < 33 && only().attachments.length === 1 && only().subject === MARKED && subjects().join('|') === MARKED && Boolean(tokenOf(r6)),
    '1.5.2-rc.4: the time of the request does not hold the whole wait: the real subject is left to the next request, with the time for it never used up', `${s6} s | ${r6}`);
  ok(/It has NOT been sent\. Its subject carries "\(draft\)" until it is finished: "Re: To myself \(draft\)"\.\n/.test(r6) && /NOT finished[^\n]*; its subject still carries the mark; not sent/.test(L6), '1.5.2-rc.4: a draft left half done: the reply and the log say that its subject carries the mark until it is finished', `${L6} | ${r6}`);
  const { r: g6, s: t6 } = await timed(() => change({ confirm_token: tokenOf(r6) })); const M6 = await lastLog('DRAFT');
  ok(!g6.isError && /Reply draft placed in Drafts/.test(g6) && t6 < 25 && subjects().join('|') === BOTH && only().subject === REAL && only().attachments.length === 1 && !/NOT ATTACHED/.test(g6) && /Mail did NOT show the mark, 30 s waited; read back:/.test(M6), '1.5.2-rc.4: the next request waits for what is left of the 30 seconds only, and finishes the draft', `${t6} s | ${M6} | ${g6}`);
  // A file that does not go up: the mark stays until the work goes on.
  reset(); mailTakes(); st.failAt = { PUT: 2 }; const r7 = await call('mail_create_draft', ask); st.failAt = {};
  ok(/^THIS DRAFT IS NOT FINISHED/.test(r7) && only().subject === MARKED && /Its subject carries "\(draft\)" until it is finished: "Re: To myself \(draft\)"\./.test(r7) && /\nNOT done: the file Big L\.bin \([^)\n]*\); the recipients; its real subject\.\n/.test(r7), '1.5.2-rc.4: a file that did not go up: the draft is not finished, and the reply says that its subject carries the mark', r7);
  const g7 = await change({ confirm_token: tokenOf(r7) });
  ok(!g7.isError && /Reply draft placed in Drafts/.test(g7) && only().subject === REAL && only().attachments.length === 1 && only().attachments[0].bytes.equals(big) && !/carries "\(draft\)"/.test(g7), '1.5.2-rc.4: gone on with the token: the file is there, and the real subject is set', g7);
  // The step itself, asked directly.
  const { runJob, markedSubject = () => '' } = await part('core/draftchange.js'); // (a build before this one has no such step: the checks then fail, one by one)
  reset(); const dj = await inGraph(composeDraft({ from: { name: FULL, address: X_USER }, to: [], subject: 'Direct', text: 'A made-up draft.' }).bytes); let looks = 0;
  const j1 = { address: X_USER, id: dj.id, steps: [{ do: 'real', subject: 'Direct' }], done: [], leftOut: [], mark: { real: 'Direct', marked: 'Direct (draft)', set: true, why: '' }, look: async () => { looks += 1; if (looks === 1) throw new Error('made up'); return looks > 2 ? 'marked' : ''; } };
  let o1 = {}; try { o1 = await runJob(j1, Date.now() + 5500); } catch (e) { o1 = { why: e.message }; }
  ok(o1.left === true && !st.patches.length && j1.steps.length === 1 && looks === 0, '1.5.2-rc.4: with 5.5 seconds left the last request is not begun, also as the first step of a request', JSON.stringify([o1, st.patches, looks]));
  let o2 = {}; const { s: q2 } = await timed(async () => { try { o2 = await runJob(j1, Date.now() + 30_000); } catch (e) { o2 = { why: e.message }; } });
  ok(!o2.left && !o2.failed && looks === 3 && q2 >= 3.5 && q2 < 7 && subjects().join('|') === 'Direct' && !j1.steps.length && j1.real && j1.real.saw === 'marked', '1.5.2-rc.4: Mail\'s copy is looked at every 2 seconds; a look that fails counts as "not seen yet", and the first that shows the mark ends the wait', `${q2} s | ${JSON.stringify([o2, looks, j1.real])}`);
  // The mark: plain words, and a subject at the limit of length still takes it.
  const long = 'S'.repeat(255); const ends = `${'S'.repeat(247)} (draft)`; const odd = `${'e'.repeat(244)}${'\u{1F600}'.repeat(5)}`;
  const lone = (t) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t);
  ok(markedSubject('Offer') === 'Offer (draft)' && markedSubject('') === '(draft)' && [long, ends, odd].every((t) => { const m = markedSubject(t); return m.length <= 255 && m !== t && m.endsWith('(draft)') && !lone(m); }),
    '1.5.2-rc.3 point 1: the mark is " (draft)"; a subject of 255 characters is cut to take it, never in the middle of a character, and the marked subject always differs from the real one', [long, ends, odd].map((t) => markedSubject(t).length).join());
  // A change: a new version in parts that has no recipient any more.
  reset(); const e1 = await exDraft('Re: Nobody left', thread); st.patches.length = 0; mailTakes();
  const rc = (await yes({ draft: e1.id, subject: 'Re: Nobody left now', to: [], cc: [], add_files: ['Big L.bin'] })).r; const n1 = inFolder('drafts').find((x) => x !== e1.d); const Lc = await lastLog('CHANGE DRAFT');
  ok(!rc.isError && /The draft is changed, on the Exchange server/.test(rc) && n1 && n1.subject === 'Re: Nobody left now' && placedAs === 'Re: Nobody left now' && e1.d.parentFolderId === 'deleteditems' && n1.toRecipients.length + n1.ccRecipients.length === 0 && st.patches.every((p) => p.id === n1.id) && subjects().join('|') === 'Re: Nobody left now (draft)|Re: Nobody left now' && NOTE.test(rc),
    '1.5.2-rc.4: a new version in parts without a recipient: the same mark and the same last request, on the new version only, and the reply says so', `${placedAs} | ${JSON.stringify(st.patches)} | ${rc}`);
  ok(/new version placed and read back, the old one moved to Deleted Items; its subject marked while its files went up: Mail showed the mark, \d+ s waited/.test(Lc), '1.5.2-rc.4: and the log of the change says so', Lc);
  ok(/Mail shows the new version in Drafts as #\d+\./.test(rc) && !/with the new subject/.test(rc), '1.5.2-rc.4: while Mail still shows the marked subject, the reply does not say that Mail shows the new version "with the new subject"', rc);
  // A change, the last request refused twice: the new version keeps the mark, so it is moved away and the old one stays.
  reset(); const e2 = await exDraft('Re: Nobody left, twice', thread); st.patches.length = 0; st.counts = {}; mailTakes(); nthPatch('failAt', 3);
  const rd = (await yes({ draft: e2.id, to: [], cc: [], add_files: ['Big L.bin'] })).r; st.beforePatch = null; st.failAt = {};
  ok(rd.isError && /^(?:Error: )?THE CHANGE WAS NOT MADE\. The new version did not come back as it should \(the subject is "Re: Nobody left, twice \(draft\)"\), so Mail Files moved it to Deleted Items, where it can be taken back\. The old draft \(#\d+\) is in Drafts as it was\. Nothing was sent\. Its subject: Mail Files marks the subject of a larger draft without a recipient while its files go up, so that Mail takes the draft again with them, and could not set the real one again \(Graph refused it \(ServiceBroken\)\)\./.test(rd)
    && e2.d.parentFolderId === 'drafts' && inFolder('deleteditems').some((x) => x.subject === 'Re: Nobody left, twice (draft)') && !inFolder('drafts').some((x) => x !== e2.d),
  '1.5.2-rc.4: a change whose new version keeps the mark is not made: the new version goes to Deleted Items, the old one stays, and the reply says what happened to the subject', rd);
  // A change stopped half way: both drafts are there, and the new one carries the mark.
  reset(); const e3 = await exDraft('Re: Nobody left, half', thread); st.patches.length = 0; st.counts = {}; mailTakes(); st.failAt = { PUT: 1 };
  const re = (await yes({ draft: e3.id, to: [], cc: [], add_files: ['Big L.bin'] })).r; st.failAt = {}; const Le = await lastLog('CHANGE DRAFT');
  ok(/^TWO DRAFTS ARE THERE NOW, AND THE NEW VERSION IS NOT FINISHED: [^\n]*is not to be sent like this\. Its subject carries "\(draft\)" until it is finished: "Re: Nobody left, half \(draft\)"\. The old one/.test(re) && e3.d.parentFolderId === 'drafts' && /; its subject still carries the mark; the old one left in Drafts/.test(Le), '1.5.2-rc.4: a change stopped half way: the reply and the log say that the subject of the new version carries the mark', `${Le} | ${re}`);
}

await s.stop();
for (const x of [gmail, icloud, graph]) await x.close();
done();
