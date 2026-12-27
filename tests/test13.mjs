// Suite 13: the five points of 1.5.3: names of attachments in pieces, a draft open under its marked subject, Mail Files' own list of files, settings that come back empty, and going
// back to 1.5.2. All on made-up mail, with the stand-ins for Mail, the window and the servers. All names are invented.
import fs from 'node:fs';
import path from 'node:path';
import { freshStore, start, judge, addPlain, part, sleep, numbers, BASE } from './lib/env.mjs';

const { ok, done } = judge('test13');
const { DatabaseSync } = await import('node:sqlite');
const { parseParams } = await part('lib/mime.js');
const word = (s, cs = 'utf-8') => `=?${cs}?B?${Buffer.from(s, cs === 'utf-8' ? 'utf8' : 'latin1').toString('base64')}?=`;

// One made-up message, put into the store as Mail would: `parts` are written as given (headers and body), so that a test decides every line of them.
// `inMail`: the names Mail's own table of attachments gets. `apart`: { part: bytes or null } the parts Mail keeps apart (null: not on this Mac).
async function put(made, { id, subject = 'Made up', html = null, text = 'A made-up letter.', parts = [], inMail = [], date = '2026-06-25T10:00:00Z', account = made.facts.accounts.A, mailbox = 'INBOX', apart = null, noFile = false, mid = `m${id}@elsewhere.example` }) {
  await addPlain(made, { id, subject, text, date, account, mailbox });
  const b = `=_made_${id}`;
  const body = html == null ? `Content-Type: text/plain; charset=utf-8\n\n${text}` : `Content-Type: text/html; charset=utf-8\n\n${html}`;
  const raw = Buffer.from(['From: Somebody Else <somebody@elsewhere.example>', 'To: G Tester <g.tester@alderworks.example>', `Subject: ${subject}`, `Date: ${new Date(date).toUTCString()}`, `Message-ID: <${mid}>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${b}"`, '', `--${b}`, body, ...parts.flatMap((p) => [`--${b}`, `${p.head.join('\n')}\n\n${p.body ?? 'QUJD'}`]), `--${b}--`, ''].join('\n'), 'utf8');
  const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
  for (const n of inMail) db.prepare('INSERT INTO attachments (message, attachment_id, name) VALUES (?, ?, ?)').run(id, '2', n);
  if (mid !== `m${id}@elsewhere.example`) db.prepare('UPDATE message_global_data SET message_id_header = ? WHERE ROWID = (SELECT global_message_id FROM messages WHERE ROWID = ?)').run(`<${mid}>`, id);
  db.close();
  const file = fileOf(made, id, account, mailbox); fs.rmSync(file, { force: true });
  if (noFile) return raw;
  const end = Buffer.from('<?xml version="1.0"?><plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n');
  fs.writeFileSync(apart ? file.replace(/\.emlx$/, '.partial.emlx') : file, Buffer.concat([Buffer.from(`${raw.length}\n`), raw, end]));
  for (const [n, bytes] of Object.entries(apart || {})) if (bytes) { const d = path.join(path.dirname(path.dirname(file)), 'Attachments', String(id), n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, bytes.name), bytes.bytes); }
  return raw;
}
function fileOf(made, id, account = made.facts.accounts.A, mailbox = 'INBOX') {
  const root = path.join(made.vdir, account, ...mailbox.split('/').map((x) => `${x}.mbox`)); const box = fs.readdirSync(root).find((n) => /^[0-9A-F-]{36}$/i.test(n));
  return path.join(root, box, 'Data', ...(Math.floor(id / 1000) > 0 ? String(Math.floor(id / 1000)).split('').reverse() : []), 'Messages', `${id}.emlx`);
}
const pdf = (disposition, type = 'application/pdf') => ({ head: [`Content-Type: ${type}`, `Content-Disposition: ${disposition}`, 'Content-Transfer-Encoding: base64'] });
const logOf = (made) => fs.readdirSync(path.join(made.data, 'logs')).sort().map((n) => fs.readFileSync(path.join(made.data, 'logs', n), 'utf8')).join('');

console.log('A. Names of attachments that come in pieces (point 2)');
{
  const percent = (s) => s.replace(/[^A-Za-z0-9]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`); // (cut anywhere: also within one of these)
  const name = 'Orçamento de março, versão 2.pdf'; const one = word(name); const a = word('Orçamento de março, '); const b = word('versão 2.pdf');
  const forms = {
    'two pieces, cut between two encoded words': `filename*0="${a}"; filename*1="${b}"`,
    'the same with a blank between': `filename*0="${a} "; filename*1="${b}"`,
    'two pieces, cut in the middle of an encoded word': `filename*0="${one.slice(0, 31)}"; filename*1="${one.slice(31)}"`,
    'the pieces in the wrong order': `filename*1="${one.slice(31)}"; filename*0="${one.slice(0, 31)}"`,
    '"filename*=" with an encoded word': `filename*="${one}"`,
    '"filename*=" with no character set between its marks': `filename*=''${one}`,
    'and with a plain name beside it': `filename="x.pdf"; filename*0="${a}"; filename*1="${b}"`,
    ...Object.fromEntries([['us-ascii', 'us-ascii'], ['UTF-8', 'UTF-8'], ['iso-8859-1', 'iso-8859-1'], ['no', '']].map(([k, cs]) => [`(rc.2) pieces with percent signs, a tab between the words, ${k} character set stated`, `filename*0*=${cs}''${percent(`${a}\t${b}`).slice(0, 70)};\n\tfilename*1*=${percent(`${a}\t${b}`).slice(70)}`])),
    '(rc.2) one piece with percent signs in the encoded words only': `filename*=us-ascii''${a.replace(/=/g, '%3D').replace(/\?/g, '%3F')}%20${b}`,
    '(rc.2) the words written plainly behind a character set': `filename*=us-ascii''${one}`,
  };
  for (const [k, f] of Object.entries(forms)) { const got = parseParams(`attachment; ${f}`).params.filename; ok(got === name, `decoded: ${k}`, got); }
  ok(parseParams(`attachment; filename*="=?iso-8859-1?Q?50%25_a=E7=E3o's_'x'.pdf?="`).params.filename === "50%25 ação's 'x'.pdf", 'a percent sign and quotation marks inside an encoded word are left as they are');
  const same = { "filename*=utf-8''Or%C3%A7amento%20x.pdf": 'Orçamento x.pdf', "filename*0*=iso-8859-1''Or%E7a; filename*1*=mento.pdf": 'Orçamento.pdf', 'filename*0="plain "; filename*1="name.pdf"': 'plain name.pdf', [`filename="${a} ${b}"`]: name, 'filename*="a =?what?= b.pdf"': 'a =?what?= b.pdf', "filename*=utf-8''a%20%3D%3Fwhat%3F%3D%2050%25%2520%20b.pdf": 'a =?what?= 50%%20 b.pdf', "filename*=windows-1251''%3D%3Futf-8%3FB%3FQQ%20%E4%E0.pdf": '=?utf-8?B?QQ да.pdf' };
  ok(Object.entries(same).every(([f, w]) => parseParams(`attachment; ${f}`).params.filename === w), 'the forms that were right before stay as they were, and a name that states its character set and holds no whole encoded word stays letter for letter (rc.2)', Object.keys(same).map((f) => parseParams(`attachment; ${f}`).params.filename).join(' | '));

  const made = freshStore('t13a');
  await put(made, { id: 9201, subject: 'In pieces', parts: [pdf(`attachment;\n filename*0="${one.slice(0, 31)}";\n filename*1="${one.slice(31)}"`)], inMail: [name] });
  await put(made, { id: 9202, subject: 'Two files', parts: [pdf('attachment; filename="Offer.pdf"'), pdf('attachment; filename="Terms.pdf"')], inMail: ['Offer.pdf', 'Terms.pdf'] });
  for (let i = 0; i < 6; i++) await put(made, { id: 9210 + i, subject: `No such file ${i}`, parts: [pdf(`attachment; filename="Paper ${i}.pdf"`)], inMail: [`Paper ${i}.pdf`] });
  await addPlain(made, { id: 9220, subject: 'Nothing attached', text: 'x' });
  const s = await start(made);
  const l = await s.call('mail_list_attachments', { ids: [9201] }); const r = await s.call('mail_read_message', { id: 9201 });
  ok(l.includes(`part 2: ${name}`) && r.includes(name) && !/=\?/.test(l + r), 'listed and read by its readable name', l);
  const sv = await s.call('mail_save_attachments', { ids: [9201], names: ['Orçamento de março'], to: 'Desktop' });
  ok(/^1 attachment saved/.test(sv) && fs.readdirSync(path.join(made.home, 'Desktop')).some((n) => n.normalize('NFC') === name) && !/NO ATTACHMENT/.test(sv), 'saved when asked for by its readable name, under that name', sv);

  const n1 = await s.call('mail_save_attachments', { ids: [9202], names: ['Invoice.pdf'], to: 'Desktop' });
  ok(!n1.isError && n1.startsWith('NO ATTACHMENT OF THAT NAME ("Invoice.pdf") in #9202. It holds: Offer.pdf; Terms.pdf.\n0 attachments saved'), 'a name that fits no file: the reply begins with it, and says what the message holds', n1);
  const n2 = await s.call('mail_save_attachments', { ids: [9210, 9211, 9202, 9212, 9213, 9214, 9215, 9220], names: ['offer'], to: 'Desktop' }); const line = n2.split('\n').filter((x) => /NO ATTACHMENT/.test(x));
  ok(/^1 attachment saved/.test(n2) && line.length === 1 && /in 7 of the 8 messages: #9210, #9211, #9212, #9213, #9214, #9215, #9220\./.test(line[0]) && (line[0].match(/It holds: Paper/g) || []).length === 5 && !/#9215: It holds/.test(line[0]) && /mail_list_attachments shows it/.test(line[0]), 'several messages: one line with their numbers, with what the first five hold', n2);
  const n3 = await s.call('mail_save_attachments', { ids: [9202], names: ['Terms', 'Drawing'], to: 'Desktop' });
  ok(/^1 attachment saved/.test(n3) && /^NO ATTACHMENT OF THAT NAME: "Drawing"\.$/m.test(n3), 'one name fits and another fits nothing: the other is named', n3);
  const n4 = await s.call('mail_save_attachments', { ids: [9220], names: ['x'], to: 'Desktop' });
  ok(/^NO ATTACHMENT OF THAT NAME \("x"\) in #9220\. It holds no attachment\./.test(n4), 'a message without any attachment says so', n4);
  await s.stop(); const log = logOf(made);
  ok(/\| SAVE +\| #9202 Two files \| 0 attachment\(s\) to ~\/Desktop; no attachment of that name; names asked for: "Invoice\.pdf"/.test(log) && /\| SAVE +\| #9201 [^|]*\| 1 attachment\(s\) to ~\/Desktop; names asked for: "Orçamento de março"/.test(log), 'the log gives the names that were asked for', log.split('\n').filter((x) => /SAVE/.test(x)).slice(0, 3).join(' '));
}

// ---- The own list of files (point 1) ----
const FAST = { MAILFILES_INDEX_DELAY_MS: '200', MAILFILES_INDEX_INTERVAL_MS: '700' };
const table = (made, sql, ...a) => { const d = new DatabaseSync(path.join(made.data, 'index', 'search.sqlite')); d.exec('PRAGMA busy_timeout = 8000'); try { return d.prepare(sql).all(...a); } catch (e) { if (/no such table/.test(e.message)) return []; throw e; } finally { d.close(); } }; // (1.5.2 has no such tables)
const first = (...a) => table(...a)[0] || {};
const change = (made, sql, ...a) => { const d = new DatabaseSync(path.join(made.data, 'index', 'search.sqlite')); d.exec('PRAGMA busy_timeout = 8000'); try { if (a.length) d.prepare(sql).run(...a); else d.exec(sql); } catch (e) { if (!/no such table/.test(e.message)) throw e; } finally { d.close(); } };
const until = async (fn, ms = 25_000) => { const t = Date.now(); for (;;) { let v = false; try { v = await fn(); } catch { v = false; } if (v || Date.now() - t > ms) return v; await sleep(150); } };
const listed = (s) => until(async () => /own list of files[^\n]*\(complete\)/.test(await s.call('mail_connector_status')));
const block = (r, id) => String(r).split('\n\n').find((x) => new RegExp(`(^|\\n)\\s*#${id} `).test(x)) || '';
const holds = (made) => { const f = path.join(made.data, 'index', 'reader.lock'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${process.pid} ${Date.now()} held by the test`); return () => fs.rmSync(f, { force: true }); }; // (as if another copy were reading: this one waits)
const photo = (cid, name, how = 'inline') => ({ head: ['Content-Type: image/png' + (name ? `; name="${name}"` : ''), `Content-Disposition: ${how}${name ? `; filename="${name}"` : ''}`, ...(cid ? [`Content-ID: <${cid}>`] : []), 'Content-Transfer-Encoding: base64'], body: 'iVBORw0KGgo=' });
const signed = { head: ['Content-Type: application/pkcs7-signature; name="smime.p7s"', 'Content-Disposition: attachment; filename="smime.p7s"', 'Content-Transfer-Encoding: base64'] };
const letter = { head: ['Content-Type: message/rfc822', 'Content-Disposition: attachment'], body: 'From: a@elsewhere.example\nSubject: The letter inside\n\nInside.' };
const invitation = (name) => ({ head: [`Content-Type: text/calendar; charset=utf-8; method=REQUEST${name ? `; name="${name}"` : ''}`], body: 'BEGIN:VCALENDAR\nEND:VCALENDAR' });
const logo = '<p>Kind regards</p><img src="cid:logo@made.up">'; const WHO = { with: 'elsewhere.example', after: '2026-06-24', limit: 200 };

console.log("B. Mail Files' own list of files (point 1)");
{
  const made = freshStore('t13b');
  await put(made, { id: 9301, subject: 'Inline paper', parts: [pdf('inline; filename="Quotation inline.pdf"')] });
  await put(made, { id: 9302, subject: 'Letter in a letter', parts: [letter] });
  await put(made, { id: 9303, subject: 'Photo sent along', html: '<p>See the photo.</p>', parts: [photo('p1@made.up', 'Site photo.png')] });
  await put(made, { id: 9304, subject: 'Logo only', html: logo, parts: [photo('logo@made.up', 'company logo.png')], inMail: ['company logo.png'] });
  await put(made, { id: 9305, subject: 'Paper and logos', html: `${logo}<img src='cid:two%40made.up'>`, parts: [photo('logo@made.up', 'company logo.png'), photo('two@made.up', 'banner.png', 'attachment'), pdf('attachment; filename="Offer.pdf"')], inMail: ['company logo.png', 'banner.png', 'Offer.pdf'] });
  await put(made, { id: 9306, subject: 'Signed', parts: [signed], inMail: ['smime.p7s'] });
  await put(made, { id: 9307, subject: 'Meeting without a name', parts: [invitation('')] });
  await put(made, { id: 9308, subject: 'Meeting with a name', parts: [invitation('invite.ics')] });
  await put(made, { id: 9309, subject: 'Only on the server', parts: [pdf('attachment; filename="Far.pdf"')], inMail: ['Far.pdf'], noFile: true });
  await put(made, { id: 9310, subject: 'Background picture', html: '<table background="http://made.up/bg.gif"><tr><td>x</td></tr></table>', parts: [{ head: ['Content-Type: image/gif', 'Content-Location: http://made.up/bg.gif', 'Content-Transfer-Encoding: base64'] }], inMail: ['bg.gif'] });
  await put(made, { id: 9311, subject: 'Nothing at all' });
  // (1.5.3-rc.2, point 3) Pictures the text gives as <name>: 9330 plain, 9331 formatted, 9332 to 9334 not so.
  await put(made, { id: 9330, subject: 'Signature by its name', text: 'Kind regards\n<Made up logo\n 1.png>\nSomebody Else', parts: [photo('', 'Made up Logo 1.png')], inMail: ['Made up Logo 1.png'], date: '2026-06-20T10:00:00Z' });
  await put(made, { id: 9331, subject: 'The same in formatted text', html: '<p>Kind regards<br>&lt;<span>Logo &amp; banner</span>&nbsp;S&atilde;o.png&gt;</p><p>See &lt;Offer.pdf&gt;</p>', parts: [photo('one@made.up', '=?utf-8?Q?Logo_&_banner_S=C3=A3o.png?='), pdf('inline; filename="Offer.pdf"')], date: '2026-06-20T10:00:00Z' });
  await put(made, { id: 9332, subject: 'Attached, and named in the text', text: 'See <Site photo.png>', parts: [photo('', 'Site photo.png', 'attachment')], date: '2026-06-20T10:00:00Z' });
  await put(made, { id: 9333, subject: 'Its name without brackets, or a part of it', text: 'See Site photo.png and <photo.png> and <Site photo.png.zip>', parts: [photo('', 'Site photo.png')], date: '2026-06-20T10:00:00Z' });
  await put(made, { id: 9334, subject: 'Named in an attached text only', text: 'See the photo.', parts: [photo('', 'Site photo.png'), { head: ['Content-Type: text/plain; name="notes.txt"', 'Content-Disposition: attachment; filename="notes.txt"'], body: '<Site photo.png>' }], date: '2026-06-20T10:00:00Z' });
  await put(made, { id: 9312, subject: 'Missed by the index', parts: [pdf('attachment; filename="Missed.pdf"')] });
  const s = await start(made, FAST);

  // Before the self-check: as in 1.5.2, and it is said.
  const b0 = await s.call('mail_search', { ...WHO, has_attachment: true });
  ok(numbers(b0).sort().join() === '9304,9305,9306,9309,9310' && /NOTE: Mail Files keeps no list of files of its own at present, because the self-check \(mail_preflight\) has not passed yet/.test(b0), "before the self-check has passed: Mail's index decides, and the reply says so", b0);
  await s.call('mail_preflight'); ok(await listed(s), 'the status says how far the list has got, and that it is complete');
  const st = await s.call('mail_connector_status');
  ok(/own list of files \(for has_attachment and attachment_name\): (\d+) of \1 messages looked at \(complete\); it holds \d+ files and 7 pictures inside the text\.$/m.test(st), 'and what it holds', st.split('\n').find((x) => /own list/.test(x)));

  // (1.5.3-rc.2, point 6) What is lacking of a message the list knows, and the messages it does not know, each in its own line; and what the line on the words counts.
  const count = (st) => Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked WHERE state = ?', st).n);
  ok(count('absent') > 0 && new RegExp(`^ {4}${count('absent')} messages? (is|are) not on this Mac: for (it|these) Mail's index decides\\.$`, 'm').test(st) && !/not wholly/.test(st) && /known by sender and subject only: \d+ \(as it was when each was read; attachments are not counted in it\)/.test(st), 'rc.2, point 6: the status says how many messages are not on this Mac, and that the line on the words does not count attachments', st.split('\n').filter((x) => /on this Mac/.test(x)).join(' | '));
  const t1 = await s.call('mail_search', { ...WHO, has_attachment: true });
  ok(numbers(t1).sort().join() === '9301,9302,9303,9305,9308,9309,9312', 'with an attachment: a PDF marked "inline", a letter in a letter, a photo the text does not name and an invitation with a file name count; a logo, a background picture, a signature and an invitation without a name do not', numbers(t1).sort().join());
  ok(/\n2 more messages hold only pictures inside the text\.$/.test(t1) && !/At least/.test(t1), 'and the last line says how many more hold only pictures inside the text', t1.slice(-300));
  ok(/NOTE: 1 message that fits the other conditions is not on this Mac: for it Mail's index decides/.test(t1), "for a message that is not on this Mac Mail's index decides, and it is said", t1.slice(-500));
  ok(/\| 1 attachment: Offer\.pdf \(and 2 pictures inside the text\)/.test(block(t1, 9305)), 'the files come first, the pictures inside the text after them as a number', block(t1, 9305));
  const g0 = { with: 'elsewhere.example', after: '2026-06-19', before: '2026-06-21', limit: 50 }; const g1 = await s.call('mail_search', { ...g0, has_attachment: true }); const g2 = await s.call('mail_search', { ...g0, has_attachment: false });
  ok(numbers(g1).sort().join() === '9331,9332,9333,9334' && numbers(g2).join() === '9330' && /\| 1 picture inside the text$/m.test(block(g2, 9330)) && /\| 1 attachment: Offer\.pdf \(and 1 picture inside the text\)/.test(block(g1, 9331)) && /\| 2 attachments: Site photo\.png, notes\.txt/.test(block(g1, 9334)),
    'rc.2: a picture marked "inline" whose whole name stands between angle brackets in the plain or the formatted text is a picture inside the text; a PDF named so is not, nor a picture marked as an attachment, named without brackets, in part, or in an attached text only', `${numbers(g1)} | ${numbers(g2)} | ${block(g1, 9331)} | ${block(g2, 9330)} | ${block(g1, 9334)}`);
  const f1 = await s.call('mail_search', { ...WHO, has_attachment: false });
  ok(numbers(f1).sort().join() === '9304,9306,9307,9310,9311' && /\| 1 picture inside the text$/m.test(block(f1, 9304)) && !/attachment/.test(block(f1, 9306)) && !/more messages hold only pictures/.test(f1), 'without an attachment: the rest, and each message is on one side only', f1);
  const n1 = await s.call('mail_search', { ...WHO, attachment_name: 'LOGO.png' });
  ok(numbers(n1).sort().join() === '9304,9305' && /found by the name "company logo\.png"/.test(block(n1, 9304)) && /Offer\.pdf \(and 2 pictures inside the text\) \| found by the name "company logo\.png"/.test(block(n1, 9305)), 'by name every file is found as before, pictures inside the text too, and the name is shown', n1);
  const n2 = [await s.call('mail_search', { ...WHO, attachment_name: 'quotation' }), await s.call('mail_search', { ...WHO, attachment_name: 'far.pdf' }), await s.call('mail_search', { ...WHO, attachment_name: 'smime' }), await s.call('mail_search', { ...WHO, attachment_name: 'logo', has_attachment: true })];
  ok(n2.map((x) => numbers(x).join()).join('|') === '9301|9309|9306|9305', 'by name either of the two is enough; with has_attachment the rule holds as well', n2.map((x) => numbers(x).join()).join('|'));
  const la = await s.call('mail_list_attachments', { with: 'elsewhere.example', after: '2026-06-24' });
  ok([9301, 9302, 9303, 9304, 9305, 9306, 9308, 9309, 9310, 9312].every((id) => new RegExp(`#${id}\\b`).test(la)) && !/#9311\b/.test(la) && /company logo\.png[^\n]*shown inside the message/.test(la), 'mail_list_attachments goes on showing every one of them', la);
  const rd = await s.call('mail_read_message', { id: 9305 }); const rl = await s.call('mail_read_message', { id: 9304 });
  ok(/Attachments \(3, of these 2 pictures inside the text\):/.test(rd) && /Attachments \(1, a picture inside the text\):/.test(rl), 'a message that is read says which are pictures inside the text', rd.slice(0, 600));
  const want = '1 attachment: Offer.pdf (and 2 pictures inside the text)'; const w2 = '1 attachment: Quotation inline.pdf';
  const four = [await s.call('mail_search', { from: 'somebody@elsewhere.example', limit: 200 }), await s.call('mail_recent', { days: 3650, limit: 200 }), await s.call('mail_correspondence', { with: ['elsewhere.example'], after: '2026-06-24' })];
  ok(four.every((x) => x.includes(want) && x.includes(w2)), 'one answer everywhere: search, recent and correspondence show the same files', four.map((x) => `${x.includes(want)} ${x.includes(w2)}`).join(' | '));

  // A number given to another message: no line of the list may stand for it.
  const old = first(made, 'SELECT mid FROM own_looked WHERE msg = 9301').mid;
  const undo = holds(made); await sleep(900);
  { const d = new DatabaseSync(made.indexFile); d.exec('PRAGMA busy_timeout = 3000'); d.prepare('UPDATE message_global_data SET message_id_header = ? WHERE ROWID = (SELECT global_message_id FROM messages WHERE ROWID = 9301)').run('<another@elsewhere.example>'); d.close(); }
  { const f = fileOf(made, 9301); const g = fileOf(made, 9311); fs.writeFileSync(f, fs.readFileSync(g)); }
  await sleep(1700); const r1 = await s.call('mail_search', { ...WHO, has_attachment: true }); const now = first(made, 'SELECT mid, files FROM own_looked WHERE msg = 9301');
  ok(old === '<m9301@elsewhere.example>' && !numbers(r1).includes(9301) && now.mid === '<another@elsewhere.example>' && Number(now.files) === 0, 'a number used again for another message: the old line does not stand for it, and it is looked at anew', JSON.stringify([old, now, numbers(r1)]));
  // A file of a message held in part that comes later; and one of the last days whose file changes.
  const today = new Date(Date.now() - 3_600_000).toISOString();
  await put(made, { id: 9320, subject: 'Comes in part', parts: [{ head: ['Content-Type: application/pdf; name="Later.pdf"', 'Content-Disposition: attachment; filename="Later.pdf"', 'Content-Transfer-Encoding: base64', 'X-Apple-Content-Length: 3'], body: '' }], apart: { 2: null } });
  await put(made, { id: 9321, subject: 'Whole a little later', date: today }); await sleep(1700);
  const q1 = await s.call('mail_search', { ...WHO, has_attachment: true, include_trash_junk: false }); const p1 = table(made, 'SELECT msg, state, files FROM own_looked WHERE msg IN (9320, 9321) ORDER BY msg');
  ok(numbers(q1).includes(9320) && /\| 1 attachment: Later\.pdf$/m.test(block(q1, 9320)) && !numbers(q1).includes(9321) && p1.map((x) => x.state).join() === 'part,whole', "rc.2, point 5: a message held in part, whose PDF is not on this Mac and unknown to Mail's index: the own list decides, and names it", `${JSON.stringify(p1)} | ${block(q1, 9320)}`);
  // (1.5.3-rc.2, point 5) As on iCloud: only the pictures of a signature are missing, and Mail's index counts them.
  const gone = (name, type, more = []) => ({ head: [`Content-Type: ${type}; name="${name}"`, `Content-Disposition: inline; filename="${name}"`, ...more, 'Content-Transfer-Encoding: base64', 'X-Apple-Content-Length: 3'], body: '' });
  await put(made, { id: 9322, subject: 'Only its logo is missing', html: logo, parts: [gone('company logo.png', 'image/png', ['Content-ID: <logo@made.up>'])], inMail: ['company logo.png'], apart: { 2: null } });
  await put(made, { id: 9323, subject: 'Logo and paper missing', html: logo, parts: [gone('company logo.png', 'image/png', ['Content-ID: <logo@made.up>']), gone('Paper.pdf', 'application/pdf')], inMail: ['company logo.png', 'Paper.pdf'], apart: { 2: null, 3: null } });
  await put(made, { id: 9324, subject: 'Only its named logo is missing', text: 'Regards <banner.png>', parts: [gone('banner.png', 'image/png')], inMail: ['banner.png'], apart: { 2: null } }); await sleep(1700);
  const v1 = await s.call('mail_search', { ...WHO, has_attachment: true }); const v2 = await s.call('mail_search', { ...WHO, has_attachment: false }); const v3 = await s.call('mail_search', { ...WHO, attachment_name: 'paper.pdf' }); const v4 = await s.call('mail_list_attachments', { ids: [9323] }); const sv5 = await s.call('mail_connector_status');
  ok(!numbers(v1).includes(9322) && !numbers(v1).includes(9324) && numbers(v1).includes(9323) && [9322, 9324].every((id) => numbers(v2).includes(id) && /\| 1 picture inside the text$/m.test(block(v2, id))) && /\| 1 attachment: Paper\.pdf \(and 1 picture inside the text\)/.test(block(v1, 9323)) && numbers(v3).join() === '9323' && /Paper\.pdf[^\n]*NOT ON THIS MAC/.test(v4),
    'rc.2, point 5: a message of which only pictures inside the text are missing does not count, with a paper missing it does, and the names shown come from the own list', `${numbers(v1)} | ${numbers(v2)} | ${block(v1, 9323)}`);
  { const only = 2; const p = count('part'); ok(p > only && new RegExp(`^ {4}${p} messages hold at least one attachment that is not on this Mac \\(the list knows its name\\); for ${only} of these it is only a picture inside the text or the proof of a signature\\.$`, 'm').test(sv5), 'rc.2, point 6: and how many lack an attachment the list knows by its name, with those of which only pictures are missing', `${p} | ${sv5.split('\n').filter((x) => /on this Mac/.test(x)).join(' | ')}`); }
  ok(/NOTE: 1 message that fits the other conditions is not on this Mac: for it Mail's index decides/.test(v1) && !/not wholly/.test(v1 + v2), "rc.2, point 5: the reply speaks of Mail's index only for the message that is not on this Mac at all", v1.slice(-500));
  { const d = path.join(path.dirname(path.dirname(fileOf(made, 9320))), 'Attachments', '9320', '2'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'Later.pdf'), 'ABC'); }
  { const d = new DatabaseSync(made.indexFile); d.exec('PRAGMA busy_timeout = 3000'); d.prepare('UPDATE messages SET ROWID = ROWID WHERE ROWID = 9321').run(); d.close(); const g = fs.readFileSync(fileOf(made, 9302)); fs.writeFileSync(fileOf(made, 9321), g); }
  const q2 = await s.call('mail_search', { ...WHO, has_attachment: true });
  ok(numbers(q2).includes(9320) && numbers(q2).includes(9321) && /Later\.pdf/.test(block(q2, 9320)), 'a file that comes later is seen: of a message held in part, and of one of the last two days', numbers(q2).join());
  // New mail is looked at by the search itself, at most 200 messages at a time.
  for (let i = 0; i < 230; i++) await addPlain(made, { id: 9400 + i, subject: `Many ${i}`, text: 'x', date: new Date(Date.parse('2026-07-01T10:00:00Z') + i * 60_000).toISOString() });
  await put(made, { id: 9399, subject: 'Older than the many', parts: [pdf('inline; filename="Old and new.pdf"')], date: '2026-06-30T10:00:00Z' }); await sleep(1700);
  const m1 = await s.call('mail_search', { ...WHO, has_attachment: true, limit: 50 });
  ok(!numbers(m1).includes(9399) && /NOTE: Mail Files' own list of files covers \d+ of \d+ messages so far\. 31 messages that fit the other conditions are not in it yet: for these Mail's index decides/.test(m1) && /A message with a file may be missing from this result\. To be sure, look at the message by its number/.test(m1) && /At least 4 more messages hold only pictures/.test(m1), 'a search looks at 200 new messages itself, the newest first; how many are left is said, and the number of pictures is "at least"', m1.slice(-900));
  const m2 = await s.call('mail_search', { with: 'elsewhere.example', after: '2026-07-01', before: '2026-07-02', has_attachment: false, limit: 5 }); ok(!/NOTE: Mail Files' own list/.test(m2), 'where every message that fits is in the list, nothing is said', m2.slice(-400));
  const m3 = await s.call('mail_search', { ...WHO, has_attachment: true, limit: 50 });
  ok(numbers(m3).includes(9399) && !/so far\./.test(m3), 'the next search goes on where this one stopped', numbers(m3).join());
  // (1.5.3-rc.2, point 2) Messages an earlier version looked at: a search looks at 200 of them once more, and says of the rest that it is still to be done.
  const marked = (() => { try { change(made, 'UPDATE own_looked SET look = 1'); return true; } catch { return false; } })(); const o1 = await s.call('mail_search', { ...WHO, has_attachment: true, limit: 1 }); const o2 = await s.call('mail_search', { ...WHO, has_attachment: true, limit: 50 });
  ok(marked && /NOTE: \d+ messages that fit the other conditions were looked at by an earlier version of Mail Files and are being looked at once more: until then a picture inside the text may count there as an attachment, and a name may be shown undecoded\./.test(o1) && !/not in it yet/.test(o1) && !/earlier version/.test(o2), 'rc.2: what an earlier version looked at still counts, is looked at once more, and the reply says so until then', `${o1.slice(-600)} | ${o2.slice(-300)}`);
  undo();
  await s.stop();
}

console.log("C. The list and the background reading (point 1), and an index made by 1.5.2");
{
  const made = freshStore('t13c'); const name = 'Orçamento de março.pdf'; const one = word(name);
  await put(made, { id: 9501, subject: 'Name kept undecoded', parts: [{ ...pdf(`attachment; filename*0="${one.slice(0, 25)}"; filename*1="${one.slice(25)}"`), body: 'JVBERi0xLjQK' }], inMail: [name] }); // (a PDF by its first bytes, so that the index has a line for it)
  await put(made, { id: 9503, subject: 'Inline paper', parts: [pdf('inline; filename="Inline.pdf"')] });
  let s = await start(made, FAST); await s.call('mail_preflight'); await listed(s); await s.stop();
  // As 1.5.2 leaves it: no list, and the name as it stood in the message.
  change(made, 'DELETE FROM own_files; DELETE FROM own_looked;'); change(made, 'UPDATE texts SET files = ? WHERE rowid = 9501', one); change(made, 'UPDATE files SET name = ? WHERE msg = 9501', one);
  const before = JSON.stringify(table(made, 'SELECT id, msg, part, state, chars FROM files ORDER BY id')); const docs = JSON.stringify(table(made, 'SELECT * FROM docs ORDER BY id'));
  s = await start(made, FAST); const full = await listed(s); const after = JSON.stringify(table(made, 'SELECT id, msg, part, state, chars FROM files ORDER BY id'));
  ok(full && after === before && JSON.stringify(table(made, 'SELECT * FROM docs ORDER BY id')) === docs, 'the list is filled for the messages already read, and no message and no document is read again for it');
  ok(first(made, 'SELECT files FROM texts WHERE rowid = 9501').files.normalize('NFC') === name && first(made, 'SELECT name FROM files WHERE msg = 9501').name === name, 'names the index held undecoded are put right on the way (point 2)', JSON.stringify(table(made, 'SELECT files FROM texts WHERE rowid = 9501')));
  const byWord = await s.call('mail_search', { text: 'orcamento marco' }); ok(numbers(byWord).includes(9501), 'and are found by their words', byWord.slice(0, 300));
  // Half of it lost, as when the Mac is switched off on the way: only the rest is looked at.
  await s.stop(); const all = Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked').n); change(made, 'DELETE FROM own_looked WHERE msg % 2 = 0'); const left = all - Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked').n);
  s = await start(made, FAST); await listed(s); await sleep(500); await s.stop(); const lines = logOf(made).split('\n').filter((x) => /list of files \|/.test(x));
  ok(left > 20 && new RegExp(`\\| ${left} message\\(s\\) looked at`).test(lines[lines.length - 1]) && Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked').n) === all && Number(first(made, 'SELECT COUNT(*) AS n FROM (SELECT msg, part FROM own_files GROUP BY msg, part HAVING COUNT(*) > 1)').n) === 0, 'after a stop it goes on where it was, and nothing is in it twice', `${left} | ${lines[lines.length - 1]}`);

  // (1.5.3-rc.2, point 2) As 1.5.3-rc.1 leaves it: the list is full, without the mark of the reading, and a name stands undecoded in it and in the index.
  const DROP = () => { try { change(made, 'ALTER TABLE own_looked DROP COLUMN look'); } catch (e) { if (!/no such column/.test(e.message)) throw e; } };
  const looks = () => logOf(made).split('\n').filter((x) => /list of files \|/.test(x)); const names = () => [first(made, 'SELECT name FROM own_files WHERE msg = 9501').name, first(made, 'SELECT files FROM texts WHERE rowid = 9501').files, first(made, 'SELECT name FROM files WHERE msg = 9501').name].map((x) => String(x).normalize('NFC')); const at0 = looks().length;
  DROP(); change(made, 'UPDATE own_files SET name = ?, folded = ? WHERE msg = 9501', one, one.toLowerCase()); change(made, 'UPDATE texts SET files = ? WHERE rowid = 9501', one); change(made, 'UPDATE files SET name = ? WHERE msg = 9501', one);
  s = await start(made, FAST); const b1 = await s.call('mail_connector_status'); const right = await until(() => names().every((x) => x === name), 8000); const f9 = await s.call('mail_search', { attachment_name: 'orcamento de marco', limit: 200 }); await until(() => looks().length > at0, 5000); await sleep(1600); const b2 = await s.call('mail_connector_status'); await s.stop(); const l1 = looks().slice(at0);
  ok(right && numbers(f9).includes(9501), 'rc.2: a list filled by rc.1: a name it held undecoded is put right, in the list and among the words', JSON.stringify(names()));
  ok(l1.length === 1 && new RegExp(`\\| ${all} message\\(s\\) looked at`).test(l1[0]) && /\(complete\)/.test(b1.split('\n').find((x) => /own list of files/.test(x)) || '') && !/looked at by an earlier version/.test(b2) && JSON.stringify(table(made, 'SELECT * FROM docs ORDER BY id')) === docs, 'each message is looked at once more, and once only; the list is complete meanwhile, and no document is read again', `${l1.join(' | ')} | ${b1.split('\n').filter((x) => /list of files|earlier/.test(x))}`);
  // While that is not done (another copy is reading), a search says so for the messages it did not come to itself.
  DROP(); const undo = holds(made); s = await start(made, FAST); const w1 = await s.call('mail_connector_status'); const w2 = await s.call('mail_search', { has_attachment: true, limit: 5 }); await s.stop(); undo();
  ok(new RegExp(`^ {4}${all} messages of these were looked at by an earlier version and are being looked at once more\\.$`, 'm').test(w1) && !/not in it yet/.test(w2), 'meanwhile the status says how many are still to be looked at once more', `${all} | ${w2.slice(-500)}`);

  // "Do not index": not in the list either, and a mailbox put on it later leaves the list.
  const inbox = first(made, 'SELECT COUNT(*) AS n FROM own_looked WHERE msg = 9503').n; s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Alder Works/INBOX' });
  const out = await until(async () => Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked WHERE msg = 9503').n) === 0); const c1 = await s.call('mail_search', { has_attachment: true, limit: 200 }); const c2 = await s.call('mail_search', { account: 'Alder Works', mailbox: 'INBOX', has_attachment: true, limit: 200 });
  ok(Number(inbox) === 1 && out && Number(first(made, 'SELECT COUNT(*) AS n FROM own_files WHERE msg = 9503').n) === 0 && !numbers(c1).includes(9503), 'what "do not index" leaves out is not in the list, and leaves it when the setting changes', c1.slice(-300));
  ok(numbers(c2).includes(9501) && !numbers(c2).includes(9503) && /on the "do not index" list, so Mail Files keeps no list of its files/.test(c2) && Number(first(made, 'SELECT COUNT(*) AS n FROM own_looked WHERE msg = 9501').n) === 0, "such a mailbox named on its own: Mail's index decides, it is said, and nothing of it is kept", c2.slice(-400));
  await s.stop();
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'none', MAILFILES_BACKGROUND_INDEX: 'no' }); const g1 = await s.call('mail_search', { has_attachment: true, limit: 200 });
  ok(numbers(g1).includes(9501) && !numbers(g1).includes(9503) && /keeps no list of files of its own at present, because reading in the background is switched off/.test(g1), 'with the background reading switched off it works as in 1.5.2, and says so', g1.slice(-400));
  await s.stop();
}

console.log('D. Settings that come back empty (point 5)');
{
  const { readSettings } = await part('lib/settings.js').catch(() => ({ readSettings: (dir) => fs.writeFileSync(path.join(dir, 'settings-noted.json'), '{}') })); // (1.5.2 has none)
  const made = freshStore('t13d'); const noteFile = path.join(made.data, 'settings-noted.json'); const note = () => { try { return JSON.parse(fs.readFileSync(noteFile, 'utf8')); } catch { return null; } };
  const APP = '11111111-2222-3333-4444-555555555555'; const ORG = '66666666-7777-8888-9999-000000000000';
  const NONE_SET = { MAILFILES_TRESORIT_CLOSED: '', MAILFILES_NO_INDEX: '', MAILFILES_MS_APP_ID: '${user_config.ms_app_id}', MAILFILES_MS_TENANT_ID: '' };
  const lastStart = () => logOf(made).split('\n').filter((l) => /\| START /.test(l)).pop() || ''; const vault = path.join(made.home, 'Tresors', 'Vault'); fs.mkdirSync(path.join(vault, 'Case 12'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Case 12', 'Offer.pdf'), '%PDF-1.4 made up'); fs.writeFileSync(path.join(vault, 'Closed to Mail Files', 'Keys.pdf'), '%PDF-1.4 made up');
  await put(made, { id: 9601, subject: 'Something to save', parts: [pdf('attachment; filename="Paper.pdf"')], inMail: ['Paper.pdf'] });
  const save = (s, to) => s.call('mail_save_attachments', { ids: [9601], to }); const draft = (s, f) => s.call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'ana@elsewhere.example', subject: 'Made up', body: 'Made up.', attachments: [f] });
  const WORDS = /^THE CLOSED FOLDERS CAME BACK EMPTY\. The setting "Folders in Tresorit closed to Mail Files" is empty now and was filled in before: Vault\/Closed to Mail Files; Second Tresor\/Keys\. Mail Files keeps these folders closed all the same\. Fill the setting in again, or write "none" there when no folder is to be closed\.$/m;

  // A first installation with nothing filled in: no note, and nothing to say.
  let s = await start(made, NONE_SET); let st = await s.call('mail_connector_status'); await s.stop();
  ok(/^Mail Files connector /.test(st) && note() === null && !/CAME BACK EMPTY|CANNOT BE READ/.test(st) && /folders closed: 0, before: nothing noted/.test(lastStart()), 'a first installation: no note is no fault, and nothing is said', lastStart());
  // Filled in: noted, for this user only, and nothing of the credentials.
  s = await start(made, { ...FAST, MAILFILES_NO_INDEX: 'Personal; Alder Works/Clients', MAILFILES_MS_APP_ID: APP, MAILFILES_MS_TENANT_ID: ORG }); st = await s.call('mail_connector_status'); await s.call('mail_preflight', { with_mail: true }); const sv0 = await save(s, 'Tresorit: Vault/Case 12'); await listed(s); await s.stop();
  // (Its rights are looked at the moment it is written as well: at each start the connector closes the whole data folder once more.)
  const apart = fs.mkdtempSync(path.join(BASE, 'note-')); readSettings(apart, { MAILFILES_TRESORIT_CLOSED: 'Vault' }); const rights = fs.statSync(path.join(apart, 'settings-noted.json')).mode & 0o777;
  ok(rights === 0o600 && JSON.stringify(note()) === JSON.stringify({ closed: ['Vault/Closed to Mail Files', 'Second Tresor/Keys'], noIndex: ['Personal', 'Alder Works/Clients'], app: APP, organisation: ORG }) && (fs.statSync(noteFile).mode & 0o777) === 0o600 && fs.readdirSync(made.data).filter((n) => /\.tmp$/.test(n)).length === 0, 'what is filled in is noted: the two lists and the two identifiers and nothing else, for this user only', JSON.stringify(note()));
  ok(/^Mail Files connector /.test(st) && /^1 attachment saved/.test(sv0) && /"Do not index" filled in, closed folders filled in, app ID filled in, organisation ID filled in; folders closed: 2, before: nothing noted/.test(lastStart()) && !lastStart().includes(APP) && !/Vault|Personal/.test(lastStart().split('| connector')[1] || ''), 'with the settings filled in nothing is said; the log says at the start which are filled in, without what they hold', lastStart());

  // All of them back empty, as after removing the connector and installing it anew.
  const kept0 = () => { const d = new DatabaseSync(made.indexFile, { readOnly: true }); const ids = new Set(d.prepare("SELECT m.ROWID AS id FROM messages m JOIN mailboxes b ON b.ROWID = m.mailbox WHERE b.url LIKE '%0002/%' OR b.url LIKE '%/Clients%'").all().map((r) => Number(r.id))); d.close(); return [ids.size, table(made, 'SELECT id FROM docs').filter((r) => ids.has(Number(r.id))).length]; }; // (messages of the closed account and mailbox, and how many of them are in the index)
  const inIndex = kept0(); s = await start(made, { ...FAST, ...NONE_SET });
  st = await s.call('mail_connector_status'); const pf = await s.call('mail_preflight'); const pm = await s.call('mail_preflight', { with_mail: true });
  ok([st, pf, pm].every((x) => /^THE CLOSED FOLDERS CAME BACK EMPTY\./.test(x) && WORDS.test(x) && /^THE LIST "DO NOT INDEX" CAME BACK EMPTY\. It was filled in before: Personal; Alder Works\/Clients\. Mail Files keeps to that list all the same\./m.test(x)) && /^RESULT: PASSED/m.test(pf), 'come back empty: the status and both self-checks say it first, with the names', st.slice(0, 900));
  ok([st, pf, pm].every((x) => new RegExp(`^SETTINGS TO FILL IN AGAIN: [^\\n]*To copy into the settings: app ID ${APP}; organisation ID ${ORG}\\. Mail Files only shows them; it does not use them until they are in the settings\\.`, 'm').test(x)) && /Personal: [^\n]*(not set up|not registered)/.test(st), 'the two identifiers are shown, to be copied into the settings, and not used', st.split('\n').filter((l) => /SETTINGS|Personal:/.test(l)).join(' | '));
  const e1 = await save(s, 'Tresorit: Vault/Case 12'); const e2 = await save(s, 'Desktop'); const e3 = await save(s, 'Tresorit: Vault/Closed to Mail Files'); const e4 = await s.call('mail_export_messages', { ids: [9601], to: 'Tresorit: Vault/Case 12', format: 'eml' });
  ok(WORDS.test(e1.split('\n')[0]) && /^1 attachment saved/m.test(e1) && WORDS.test(e4.split('\n')[0]) && !e4.isError && /^1 attachment saved/.test(e2) && !WORDS.test(e2), 'every reply that saves into Tresorit says it first, and one that saves elsewhere does not', `${e1}\n${e2}\n${e4}`);
  ok(e3.isError && /a folder of Tresorit that is closed to Mail Files \(as noted from the settings of the connector before; the setting has come back empty\)/.test(e3) && !fs.existsSync(path.join(vault, 'Closed to Mail Files', 'Paper.pdf')), 'the folders noted stay closed for saving', e3);
  const d1 = await draft(s, 'Vault/Case 12/Offer.pdf'); const d2 = await draft(s, 'Vault/Closed to Mail Files/Keys.pdf');
  ok(!d1.isError && WORDS.test(d1.split('\n')[0]) && /From Tresorit \(1 file\)/.test(d1) && d2.isError && /closed to Mail Files \(as noted/.test(d2), 'and for attaching; a draft with a file from Tresorit says it first', `${d1}\n${d2}`);
  await sleep(1500); await s.stop();
  ok(inIndex[0] > 5 && inIndex[1] === 0 && kept0()[1] === 0 && note().closed.length === 2 && note().noIndex.length === 2 && note().app === APP && /"Do not index" CAME BACK EMPTY, closed folders CAME BACK EMPTY, app ID CAME BACK EMPTY, organisation ID CAME BACK EMPTY; folders closed: 2, before: 2/.test(lastStart()), 'nothing of the noted accounts and mailboxes is read into the index, and an empty setting does not write over the note', `${inIndex} ${kept0()} ${lastStart()}`);

  // Filled in again with fewer folders: a line in the log and no warning. Then "none".
  s = await start(made, { MAILFILES_TRESORIT_CLOSED: 'Second Tresor/Keys', MAILFILES_NO_INDEX: '', MAILFILES_MS_APP_ID: 'none', MAILFILES_MS_TENANT_ID: 'none' }); st = await s.call('mail_connector_status'); const f1 = await save(s, 'Tresorit: Vault/Closed to Mail Files'); await s.stop();
  ok(!/CLOSED FOLDERS CAME|SETTINGS TO FILL/.test(st) && /^THE LIST "DO NOT INDEX" CAME/.test(st) && /^1 attachment saved/.test(f1) && /folders closed: 1, before: 2/.test(lastStart()) && JSON.stringify(note()) === JSON.stringify({ closed: ['Second Tresor/Keys'], noIndex: ['Personal', 'Alder Works/Clients'], app: '', organisation: '', none: ['app', 'organisation'] }), 'a shorter list holds as given, with the two numbers in the log and no warning; each setting goes its own way', `${st.slice(0, 300)} | ${lastStart()} | ${JSON.stringify(note())}`);
  s = await start(made, { MAILFILES_TRESORIT_CLOSED: 'None', MAILFILES_NO_INDEX: 'none' }); st = await s.call('mail_connector_status'); await s.stop(); const cleared = note();
  s = await start(made, NONE_SET); const st2 = await s.call('mail_connector_status'); await s.stop();
  ok(/^Mail Files connector /.test(st) && /closed to Mail Files" says "none"/i.test(st) && cleared && !cleared.closed.length && !cleared.noIndex.length && /^Mail Files connector /.test(st2) && /"do not index" list: \(empty\)/.test(st2), '"none" clears the note, for both lists, and an empty setting after it says nothing', `${st.slice(0, 200)} | ${JSON.stringify(cleared)} | ${st2.slice(0, 100)}`);

  // (1.5.3-rc.2, point 1) "none" for the two identifiers is an answer, also for an account that was signed in to Microsoft before.
  {
    const two = freshStore('t13d2'); const file = path.join(two.data, 'settings-noted.json'); const held = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }; const LACK = /SETTINGS TO FILL IN AGAIN/;
    fs.mkdirSync(two.data, { recursive: true }); fs.writeFileSync(path.join(two.data, 'credentials.json'), JSON.stringify({ 'g.tester@personal.example': { kind: 'microsoft', set: '2026-12-01T10:00:00.000Z' } }));
    const look = async (app, organisation, all = false) => { const x = await start(two, { ...NONE_SET, MAILFILES_MS_APP_ID: app, MAILFILES_MS_TENANT_ID: organisation }); const out = [await x.call('mail_connector_status')]; if (all) out.push(await x.call('mail_preflight'), await x.call('mail_preflight', { with_mail: true })); await x.stop(); return out; };
    const [e0] = await look('', ''); ok(/^SETTINGS TO FILL IN AGAIN: Personal was signed in to Microsoft before/.test(e0) && held() === null, 'no note and no answer: a sign-in of before is told by its date, as in 1.5.2', e0.slice(0, 300));
    const e1 = await look('none', 'None', true); ok(e1.every((x) => !LACK.test(x)) && /^RESULT: PASSED/m.test(e1[1]) && JSON.stringify(held()) === JSON.stringify({ closed: [], noIndex: [], app: '', organisation: '', none: ['app', 'organisation'] }), '"none" for the two identifiers: nothing is said, in the status and both self-checks, and it is noted as an answer', `${e1.map((x) => x.slice(0, 200)).join(' | ')} | ${JSON.stringify(held())}`);
    const e2 = await look('', '${user_config.ms_tenant_id}', true); ok(e2.every((x) => !LACK.test(x)) && held() && (held().none || []).length === 2, 'an empty setting after it says nothing either', e2.map((x) => x.slice(0, 200)).join(' | '));
    await look(APP, ORG); const h1 = held(); const [e3] = await look('', ''); ok(h1 && !('none' in h1) && h1.app === APP && LACK.test(e3) && e3.includes(`app ID ${APP}; organisation ID ${ORG}`), 'filled in again, the answer is gone: when they come back empty then, it is said, with the two identifiers', `${JSON.stringify(h1)} | ${e3.slice(0, 300)}`);
    fs.writeFileSync(file, JSON.stringify({ closed: [], noIndex: [], app: '', organisation: '', none: 'app' })); const [e4] = await look('', ''); ok(LACK.test(e4) && !/CANNOT BE READ/.test(e4), 'anything else in the place of the answer is no answer, and the note is not taken for damaged', e4.slice(0, 300));
  }

  // A note that is there and cannot be read: nothing is guessed.
  const readBefore = Number(first(made, 'SELECT COUNT(*) AS n FROM docs').n); let bad = 0; let seenBad = ''; change(made, 'DELETE FROM own_looked'); const lookedAt = () => table(made, 'SELECT msg FROM own_looked').length; // (so that a search by attachment would have something to look at)
  for (const text of ['{"closed": ["Vault', '{"closed":"Vault","noIndex":[],"app":"","organisation":""}', '']) {
    fs.writeFileSync(noteFile, text); s = await start(made, { ...FAST, ...NONE_SET }); st = await s.call('mail_connector_status'); const p2 = await s.call('mail_preflight'); const g1 = await save(s, 'Tresorit: Vault/Case 12'); const g2 = await draft(s, 'Vault/Case 12/Offer.pdf'); const g3 = await save(s, 'Desktop'); const g4 = await s.call('mail_search', { has_attachment: true }); await sleep(900); await s.stop();
    const good = [[st, p2].every((x) => /^THE NOTE OF THE SETTINGS CANNOT BE READ \(settings-noted\.json in the data folder: it is damaged\)\. Mail Files does not guess: nothing is saved into Tresorit and nothing is attached from it, and nothing new is read into the search index, until the settings /.test(x)), /NOTHING NEW IS READ/.test(st), /NOTHING NEW IS READ/.test(p2), g1.isError && g2.isError,
      [g1, g2].every((x) => /which folders of Tresorit are closed to Mail Files is not known/.test(x)), !g3.isError && fs.existsSync(path.join(made.home, 'Desktop', 'Paper.pdf')), Number(first(made, 'SELECT COUNT(*) AS n FROM docs').n) === readBefore, fs.readFileSync(noteFile, 'utf8') === text,
      /NOTE: Mail Files keeps no list of files of its own at present, because the setting "Do not index" is empty/.test(g4) && lookedAt() === 0];
    if (good.every(Boolean)) bad++; else seenBad = `${text} | ${good.join()} | ${g1} | ${g2} | ${g3}`;
  }
  ok(bad === 3, 'a note that cannot be read: nothing is guessed, nothing goes into Tresorit or comes from it, nothing new is read, and the reasons are said', seenBad);
  s = await start(made, { MAILFILES_TRESORIT_CLOSED: 'Vault/Closed to Mail Files', MAILFILES_NO_INDEX: '' }); const h1 = await save(s, 'Tresorit: Vault/Case 12'); st = await s.call('mail_connector_status'); await s.stop(); const kept = fs.readFileSync(noteFile, 'utf8');
  s = await start(made, { MAILFILES_TRESORIT_CLOSED: 'Vault/Closed to Mail Files', MAILFILES_NO_INDEX: 'none' }); st = `${st}\n=\n${await s.call('mail_connector_status')}`; await s.stop();
  ok(/^1 attachment saved/.test(h1) && /^THE NOTE OF THE SETTINGS CANNOT BE READ[^\n]*Mail Files does not guess: nothing new is read into the search index, until the setting "Do not index" is filled in or says "none"\./.test(st) && kept === '' && /\n=\nMail Files connector /.test(st) && note().closed.join() === 'Vault/Closed to Mail Files', 'each list given again opens its own part, and the note is written anew once both are given', st.slice(0, 500));

  // Several copies starting at the same moment: the note is whole, whoever wrote it, and nothing is left beside it.
  fs.rmSync(noteFile); const many = await Promise.all(Array.from({ length: 5 }, (_, i) => start(made, i % 2 ? NONE_SET : {}))); await Promise.all(many.map((x) => x.stop()));
  ok(note() && note().closed.length === 2 && !fs.readdirSync(made.data).some((n) => /\.tmp$/.test(n)), 'several copies that start at once: the note is written whole, by those that have the settings', JSON.stringify(note()));
}

// ---- Going back to 1.5.2 ----
// With the released 1.5.2 itself: OLD_SERVER names its server/index.js, or its bundle lies in releases/ beside the tests (told by its fingerprint).
console.log('E. Back to 1.5.2 and forward again');
{
  const SHA = 'f604f0517b5052c43012471c6e847e7913063f356af843ff6d18ad3558ce4416'; let old = process.env.OLD_SERVER || '';
  const bundle = path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/%20/g, ' '))), 'releases', 'mail-files-1.5.2.mcpb');
  if (!old && fs.existsSync(bundle)) {
    const { createHash } = await import('node:crypto'); const { execFileSync } = await import('node:child_process');
    if (createHash('sha256').update(fs.readFileSync(bundle)).digest('hex') === SHA) { const to = path.join(BASE, 'released-1.5.2'); fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true }); execFileSync('unzip', ['-q', bundle, '-d', to]); old = path.join(to, 'server', 'index.js'); }
  }
  if (!old) console.log('  NOT RUN: the released 1.5.2 is not here. Set OLD_SERVER to its server/index.js.');
  else {
    const made = freshStore('t13e'); const names = ['id', 'stamp', 'state', 'files'].join(', '); const ENV = { ...FAST, MAILFILES_NO_INDEX: 'Alder Works/Clients' };
    await put(made, { id: 9701, subject: 'Inline paper', parts: [pdf('inline; filename="Inline.pdf"')] }); await put(made, { id: 9702, subject: 'Logo only', html: logo, parts: [photo('logo@made.up', 'company logo.png')], inMail: ['company logo.png'] }); await put(made, { id: 9704, subject: 'Goes meanwhile', parts: [pdf('inline; filename="Goes.pdf"')] });
    let s = await start(made, ENV); await s.call('mail_preflight'); await listed(s); await s.stop();
    const docs = JSON.stringify(table(made, `SELECT ${names} FROM docs WHERE id <> 9704 ORDER BY id`)); const files = JSON.stringify(table(made, 'SELECT * FROM files WHERE msg <> 9704 ORDER BY id')); const own = JSON.stringify(table(made, 'SELECT * FROM own_looked ORDER BY msg')); const n = JSON.parse(docs).length; const lines9704 = () => table(made, 'SELECT msg FROM own_looked WHERE msg = 9704').length + table(made, 'SELECT msg FROM own_files WHERE msg = 9704').length; const had = lines9704(); const theNote = () => { try { return fs.readFileSync(path.join(made.data, 'settings-noted.json'), 'utf8'); } catch { return null; } }; const noted = theNote();
    // Back on 1.5.2, with a new message coming in and another one deleted.
    await put(made, { id: 9703, subject: 'Came meanwhile', text: 'Keyword: PLOVER.', parts: [pdf('inline; filename="Meanwhile.pdf"')] });
    { const db = new DatabaseSync(made.indexFile); db.prepare('UPDATE messages SET deleted = 1 WHERE ROWID = 9704').run(); db.close(); }
    const upTo = logOf(made).length; const b = await start(made, ENV, old); const pf = await b.call('mail_preflight'); const read = await until(async () => { const ids = table(made, 'SELECT id FROM docs').map((x) => Number(x.id)); return ids.length === n + 1 && ids.includes(9703) && !ids.includes(9704); }); const has = await b.call('mail_search', { with: 'elsewhere.example', after: '2026-06-24', has_attachment: true }); const word1 = await b.call('mail_search', { text: 'PLOVER' }); const st = await b.call('mail_connector_status'); await b.stop(); const there = logOf(made).slice(upTo).split('\n').filter((l) => /read into the search index/.test(l));
    ok(/^Mail Files connector 1\.5\.2 /.test(st) && /^RESULT: PASSED/m.test(pf) && read && numbers(word1).join() === '9703' && numbers(has).join() === '9702', '1.5.2 works on the index and the data folder of this version as before: its self-check passes, it reads the new message, and it searches by its own rule', `${st.slice(0, 60)} | ${numbers(has)} | ${numbers(word1)}`);
    ok(JSON.stringify(table(made, `SELECT ${names} FROM docs WHERE id <> 9703 ORDER BY id`)) === docs && JSON.stringify(table(made, 'SELECT * FROM files WHERE msg <> 9703 ORDER BY id')) === files && first(made, "SELECT value FROM info WHERE key = 'format'").value === '2' && there.length === 1 && / 1 message\(s\) read into/.test(there[0]), 'nothing is read again there, and the index is not built anew', there.join(' | '));
    ok(JSON.stringify(table(made, 'SELECT * FROM own_looked ORDER BY msg')) === own && own.length > 100 && noted && theNote() === noted, 'and it leaves the own list and the note of the settings as they are');
    // Forward again. (The self-check is run anew, as after every installation: until then nothing is read.)
    const from = logOf(made).length; s = await start(made, ENV); const pf2 = await s.call('mail_preflight'); await until(async () => first(made, 'SELECT files FROM own_looked WHERE msg = 9703').files !== undefined); const again = await s.call('mail_search', { with: 'elsewhere.example', after: '2026-06-24', has_attachment: true }); await s.stop(); const log = logOf(made).slice(from);
    ok(/^RESULT: PASSED/m.test(pf2) && numbers(again).sort().join() === '9701,9703' && !/message\(s\) read into the search index/.test(log) && (/\| 1 message\(s\) looked at for Mail Files' own list/.test(log) || /list of files/.test(log) === false), 'forward again: only the message that came meanwhile is looked at, and nothing is read again', log.split('\n').filter((l) => /INDEX/.test(l)).join(' | '));
    ok(had === 2 && lines9704() === 0, 'and the line of a message that was deleted while 1.5.2 was in use is gone from the list', `${had} ${lines9704()}`);
  }
}

done();
