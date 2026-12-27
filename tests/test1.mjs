// Suite 1: the parts that read a message, each on its own. No connector is started.
// Headers and character sets, parts and their numbers, formatted text, Mail's message files, messages stored in
// parts, file names, the places files may go, and the PDF writer.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, BUNDLE, part, judge, sha, freshStore } from './lib/env.mjs';

const { ok, done } = judge('test1');
const mime = await part('lib/mime.js');
const { htmlToText } = await part('lib/htmltext.js');
const { splitEmlx, rebuild } = await part('lib/emlx.js');
const places = await part('lib/places.js');
const { readContent } = await part('lib/content.js');
const { messagesToPdf } = await part('lib/render.js');
const { pdfTextOf } = await part('preflight.js');
const { pdfFonts, listSetting } = await part('lib/config.js');
const { TextIndex } = await part('lib/textindex.js');
const { MailStore, fold } = await part('lib/store.js');
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`);
const L = (s) => Buffer.from(s, 'utf8').toString('latin1'); // text as the bytes of a header

console.log('A. Headers');
eq(mime.decodeWords('=?UTF-8?B?UmVsYXTDs3Jpbw==?= =?UTF-8?Q?_a=C3=A7=C3=A3o?='), 'Relatório ação', 'two encoded words are joined without the space between them');
eq(mime.decodeWords('=?utf-8?B?5pel?= =?utf-8?B?5pys?= plain =?iso-8859-1?Q?caf=E9?='), '日本 plain café', 'encoded words of two character sets next to plain text');
eq(mime.decodeWords('=?UTF-8?B?44GT44KT?= =?UTF-8?B?' + Buffer.from('にちは').toString('base64') + '?='), 'こんにちは', 'Japanese in two words');
eq(mime.decodeWords(`=?UTF-8?B?${Buffer.from('日本語').subarray(0, 4).toString('base64')}?= =?UTF-8?B?${Buffer.from('日本語').subarray(4).toString('base64')}?=`), '日本語', 'a character split across two encoded words');
eq(mime.decodeWords(L('Relatório')), 'Relatório', 'UTF-8 written straight into a header');
eq(mime.decodeWords(Buffer.from([0x63, 0x61, 0x66, 0xe9]).toString('latin1')), 'café', 'Western European bytes written straight into a header');
eq(mime.decodeWords('=?windows-1251?B?' + Buffer.from([0xc4, 0xee, 0xe3, 0xee, 0xe2, 0xee, 0xf0]).toString('base64') + '?='), 'Договор', 'Cyrillic in windows-1251');
eq(mime.decodeWords('=?ISO-2022-JP?B?GyRCOCtAUT1xGyhC?='), '見積書', 'Japanese in ISO-2022-JP');
eq(mime.decodeWords('=?x-unknown-set?Q?caf=C3=A9?='), 'café', 'an unknown character set falls back without failing');
eq(mime.decodeWords('=?utf-8?q?under_score=3F?='), 'under score?', 'underscore and =3F in a Q word');
eq(mime.parseParams("application/pdf; name*=utf-8''Relat%C3%B3rio%20%E6%97%A5.pdf").params.name, 'Relatório 日.pdf', 'a file name in the extended form');
eq(mime.parseParams('attachment; filename*0*=utf-8\'\'Rel%C3%A1; filename*1*=t%C3%B3rio; filename*2=".pdf"').params.filename, 'Relátório.pdf', 'a file name continued over three pieces');
eq(mime.parseParams('text/plain; charset="utf-8"; format=flowed'), { value: 'text/plain', params: { charset: 'utf-8', format: 'flowed' } }, 'plain parameters');
eq(mime.parseParams('attachment; filename="a;b \\"c\\".txt"').params.filename, 'a;b "c".txt', 'a quoted name with a semicolon and quotes inside');
eq(mime.parseAddresses('Ana Souza <ana@example.com>, "Lee, Kim" <kim@example.org>, bare@example.net, =?utf-8?Q?J=C3=BCrgen?= <j@x.de>, team: a@b.c, d@e.f;, x@y.z (Mr X)'),
  [{ name: 'Ana Souza', address: 'ana@example.com' }, { name: 'Lee, Kim', address: 'kim@example.org' }, { name: '', address: 'bare@example.net' }, { name: 'Jürgen', address: 'j@x.de' }, { name: '', address: 'a@b.c' }, { name: '', address: 'd@e.f' }, { name: 'Mr X', address: 'x@y.z' }], 'addresses: names, quotes, a group, a comment');
eq(mime.parseAddresses(''), [], 'no addresses');

console.log('B. Parts');
const msg = Buffer.from([
  'From: Ana <ana@example.com>', 'To: b@example.org', 'Subject: =?UTF-8?Q?Or=C3=A7amento?=', 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed;', ' boundary="B1"', '', 'preamble', '--B1',
  'Content-Type: multipart/alternative; boundary=B2', '', '--B2', 'Content-Type: text/plain; charset=iso-8859-1', 'Content-Transfer-Encoding: quoted-printable', '',
  'Ol=E1, segue o or=E7amento.=', ' Fim.', '--B2', 'Content-Type: text/html; charset=utf-8', '', L('<p>Olá, <b>segue</b> o orçamento.</p>'), '--B2--', '', '--B1',
  'Content-Type: application/pdf; name="=?UTF-8?B?b3LDp2FtZW50by5wZGY=?="', 'Content-Disposition: attachment; filename="=?UTF-8?B?b3LDp2FtZW50by5wZGY=?="', 'Content-Transfer-Encoding: base64', '',
  'JVBERi0xLjQK', 'SGVsbG8=', '--B1', 'Content-Type: image/png', 'Content-ID: <img1@x>', 'Content-Transfer-Encoding: base64', '', 'iVBORw0KGgo=', '--B1--', 'epilogue', ''].join('\r\n'), 'latin1');
const root = mime.parseMessage(msg); const d = mime.describe(root);
eq(mime.headerText(root, 'subject'), 'Orçamento', 'the subject');
eq(d.plain.map((p) => [p.number, mime.partText(msg, p)]), [['1.1', 'Olá, segue o orçamento. Fim.']], 'the plain text is part 1.1, soft line break undone');
eq(d.html.map((p) => [p.number, htmlToText(mime.partText(msg, p))]), [['1.2', 'Olá, segue o orçamento.']], 'the formatted text is part 1.2');
eq(d.attachments.map((p) => [p.number, mime.attachmentName(p), mime.partBytes(msg, p).toString('latin1')]), [['2', 'orçamento.pdf', '%PDF-1.4\nHello'], ['3', 'part 3.png', '\x89PNG\r\n\x1a\n']], 'attachments are parts 2 and 3; one without a name gets one');
const single = Buffer.from('Subject: x\nContent-Type: text/plain\n\nhello\n', 'latin1');
eq(mime.parseMessage(single).number, '1', 'a message that is not in parts is part 1');
const noClose = Buffer.from('Content-Type: multipart/mixed; boundary=Z\n\n--Z\nContent-Type: text/plain\n\none\n--Z\nContent-Type: text/plain\n\ntwo, and the closing line is missing\n', 'latin1');
eq(mime.describe(mime.parseMessage(noClose)).plain.map((p) => mime.partText(noClose, p).trim()), ['one', 'two, and the closing line is missing'], 'a message whose last boundary is missing still gives its parts');
const fake = Buffer.from('Content-Type: multipart/mixed; boundary=Z\n\n--Z\nContent-Type: text/plain\n\na line with --Z in it and\n--Zebra at its start\n--Z--\n', 'latin1');
eq(mime.describe(mime.parseMessage(fake)).plain.length, 1, 'the boundary inside a line, or as the start of a longer word, does not cut the part');
ok(mime.parseMessage(Buffer.from('\nno headers at all\n')).fields.length === 0, 'a message with no headers does not fail');
ok(mime.parseMessage(Buffer.alloc(0)).parts.length === 0, 'an empty message does not fail');
let deep = 'x'; for (let i = 0; i < 60; i++) deep = `Content-Type: multipart/mixed; boundary=b${i}\n\n--b${i}\n${deep}\n--b${i}--`;
ok(mime.leaves(mime.parseMessage(Buffer.from(deep))).length >= 1, 'parts nested sixty deep do not exhaust the program');
const bytes = Buffer.from(`Olá = teste \n linha longa ${'x'.repeat(120)} fim \r\núltima `, 'utf8');
eq(mime.decodeQuotedPrintable(Buffer.from(mime.encodeQuotedPrintable(bytes, '\r\n'), 'latin1')).toString('utf8'), bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'quoted-printable there and back');
ok(mime.encodeQuotedPrintable(bytes, '\n').split('\n').every((l) => l.length <= 76), 'quoted-printable lines stay within 76 characters');
const blob = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 256));
ok(mime.decodeBase64(Buffer.from(mime.encodeBase64Lines(blob, '\r\n'))).equals(blob) && mime.encodeBase64Lines(blob).split('\n').every((l) => l.length <= 76), 'base64 there and back, in lines of 76');
eq(mime.decodeBytes(Buffer.from('+ZeVnLIqe-', 'latin1'), 'utf-7'), '日本語', 'UTF-7, which the runtime itself does not know');

console.log('C. Formatted text');
const html = '<html><head><title>t</title><style>p{color:red}</style><script>x()</script></head><body><div>Dear all,</div><div><br></div><div>See <a href="https://example.com/a">the page</a> &amp; reply to <a href="mailto:a@b.c">a@b.c</a>.</div><blockquote>old &eacute;<br>line two<blockquote>deeper</blockquote></blockquote><ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol><table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table><pre>x  y\n  z</pre><p>caf&#233; &#x65E5; &nbsp;end<img src="https://tracker.example/p.gif" alt="logo"></p><!-- hidden --></body></html>';
eq(htmlToText(html).split('\n'), ['Dear all,', '', 'See the page <https://example.com/a> & reply to a@b.c.', '> old é', '> line two', '> > deeper', '', '- one', '- two', '', '1. first', '2. second', '', 'a b', 'c d', '', 'x  y', '  z', '', 'café 日 end[logo]'], 'paragraphs, links, quotes, lists, a table, preformatted text, entities; style, script and comments left out');
ok(!htmlToText(html).includes('tracker.example'), 'the address of a picture on the internet is not carried over');
eq(htmlToText('<p>unclosed <b>bold<p>next'), 'unclosed bold\n\nnext', 'unclosed tags');
eq(htmlToText('a < b and c > d'), 'a < b and c > d', 'a stray < is text');
ok(htmlToText('<div>'.repeat(20000) + 'x').trim() === 'x', 'twenty thousand nested tags');

console.log('C2. Formatted text that is badly formed, on purpose or not (finding 1 on 1.0.0-rc.1)');
{
  const { spawnSync } = await import('node:child_process'); const { fileURLToPath } = await import('node:url');
  const helper = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib', 'timed-html.mjs');
  for (const name of ['tag never closed', 'link never closed', 'script tag never closed', 'comment never closed', 'declaration never closed', 'quotes of two kinds, never closed', 'a table row of very many cells', 'quotes inside quotes, very deep', 'lists inside lists, very deep', 'very many links', 'very many entities', 'a stray < before every word']) {
    // Judged by the work, not by the clock: the time the processor spent on the conversion must stay under a second.
    // (Two of these checks failed once on a Mac whose every core was taken by other work, with nothing changed: the
    // clock had run on while the program waited for its turn. A conversion whose time grows with the square of its
    // length takes minutes of work here, and is stopped after a minute by the clock.)
    const r = spawnSync(process.execPath, [helper, name, '300000'], { env: process.env, encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28 });
    let m = null; try { m = JSON.parse(r.stdout); } catch { m = null; }
    ok(m && m.cpu < 1000, `${name}, 300,000 times: ${m ? `${m.cpu} ms of work for ${(m.in / 1e6).toFixed(1)} MB` : 'converted with under a second of work'}`, m ? `${m.cpu} ms of work, ${m.ms} ms by the clock` : r.error && r.error.code === 'ETIMEDOUT' ? 'not finished after 60 seconds: stopped' : (r.stderr || 'no answer').slice(0, 200));
  }
  const big = `<p>before</p><img alt="chart" src="data:image/png;base64,${'A'.repeat(3_000_000)}"><p>after</p>`;
  eq(htmlToText(big), 'before\n\n[chart]\n\nafter', 'a picture carried inside the message (3 MB in one tag) is still taken as a tag, not poured into the text');
  eq(htmlToText('<html><head><title>t</title><style>p{}</style><body><p>the head was never closed</p></body></html>'), 'the head was never closed', 'a head that is never closed does not swallow the message');
  eq(htmlToText('<p>kept</p><!-- a comment that never ends <p>gone</p>'), 'kept', 'a comment that never ends hides what follows it, as in a browser, and nothing before it');
  eq(htmlToText('<p>a</p><script>if (a < b && c > d) x("</p>")</script><p>b</p><STYLE>p > a { }</STYLE><p>c</p>'), 'a\n\nb\n\nc', 'script and style are left out whole, whatever signs they hold and however the tag is written');
  eq(htmlToText('<p title="a > b">x</p><p data-x=\'<b>\'>y</p>'), 'x\n\ny', 'a > or a tag inside a quoted value does not end the tag');
  eq(htmlToText('1 < 2 and 3 > 2, <not a tag, <b>bold</b> x<y'), '1 < 2 and 3 > 2, <not a tag, bold x<y', 'a < that begins no tag stays in the text');
  { const huge = '<p>word</p>'.repeat(700_000); const t0 = Date.now(); const cut = htmlToText(huge, { maxMs: 20 }); const took = Date.now() - t0; ok(took < 400 && cut.startsWith('word\n\nword') && cut.length < 700_000 * 6 - 2, `with a time limit (as the background reading sets one) the conversion stops when the time is up and keeps what it has (${took} ms)`); }
  ok(htmlToText('<blockquote>'.repeat(60) + 'deep').length < 200 && htmlToText('<blockquote>'.repeat(60) + 'deep').endsWith('deep'), 'quoting deeper than twenty levels is shown as twenty');
}

console.log("D. Mail's message files");
const wrap = (m, count = m.length, pad = '') => Buffer.concat([Buffer.from(`${count}${pad}\n`), m, Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>date-received</key><integer>1772442942</integer><key>flags</key><integer>8590195713</integer><key>remote-id</key><string>4471</string></dict></plist>\n')]);
const one = splitEmlx(wrap(single));
ok(one.message.equals(single), 'the message is cut out by the length on the first line');
eq([one.notes.flags, one.notes['date-received'], one.notes['remote-id']], [8590195713, 1772442942, '4471'], "Mail's own notes are read");
ok(splitEmlx(wrap(single, single.length, '     ')).message.equals(single), 'spaces after the length are ignored');
ok(splitEmlx(wrap(single, single.length - 1)).message.equals(single), 'a length that is one short: the end is found from the notes');
ok(splitEmlx(wrap(single, single.length + 3)).message.equals(single), 'a length that is too long: the end is found from the notes');
ok(splitEmlx(single).message.equals(single) && splitEmlx(single).plain, 'a bare message without the wrapping is taken as it is');

console.log('E. Messages stored in parts');
const made = freshStore('t1');
const store = new MailStore({ mailFolder: made.mailFolder, accountsFile: made.accountsFile, dataDir: made.data, tag: 't1' });
for (const f of made.facts.messages.filter((m) => m.partial)) {
  const l = store.load(store.get(f.id));
  const complete = f.attachments.every((a) => a.onDisk);
  if (complete) ok(sha(l.raw) === f.sha, `message ${f.id}: put together again byte for byte (${f.attachments.length} attachment(s), line ends ${JSON.stringify(f.eol)})`, `${l.raw.length} bytes against ${f.size}`);
  else ok(l.missing.length === 1 && l.missing[0].name === 'absent.pdf' && l.restored.length === 1 && sha(mime.partBytes(l.raw, readContent(l.raw).attachments[0].node)) === f.attachments[0].sha, `message ${f.id}: the attachment that is there is restored, the other is reported missing`);
}
{
  const f = made.facts.messages.find((m) => m.id === 15021); const m = store.get(15021); const at = store.fileOf(m);
  ok(at.partial && /Data\/5\/1\/Messages\/15021\.partial\.emlx$/.test(at.file.split(path.sep).join('/')), 'message 15021 is looked for in Data/5/1/Messages (its number divided by 1000, digits reversed)');
  ok(/Data\/9\/5\/1\/Messages\/159566\.emlx$/.test(store.fileOf(store.get(159566)).file.split(path.sep).join('/')) && /Data\/Messages\/101\.emlx$/.test(store.fileOf(store.get(101)).file.split(path.sep).join('/')), 'message 159566 is in Data/9/5/1 and message 101 directly in Data/Messages');
  const onDisk = fs.readdirSync(path.join(at.attachmentsDir, '2')).filter((n) => n !== '.DS_Store');
  ok(onDisk[0] !== 'Relatório ação.pdf' && onDisk[0].normalize('NFC') === 'Relatório ação.pdf', 'the attachment file is found although its accents are stored the other way on disk');
  const light = store.load(m, { whole: false });
  ok(light.raw.length < f.size / 2 && readContent(light.raw).attachments.every((a) => !a.onThisMac), 'reading for the search index does not fetch the attachments');
}
ok(store.load(store.get(401)) === null, 'a message with no file is "not on this Mac", not an error');
const stripped = Buffer.from('Content-Type: application/pdf; name="a.pdf"\nContent-Transfer-Encoding: base64\nX-Apple-Content-Length: 12\n\n', 'latin1');
ok(rebuild(stripped, path.join(BASE, 't1', 'no-such-folder')).missing.length === 1, 'an attachment folder that does not exist: reported missing');
ok(rebuild(single, null).wasPartial === false, 'a complete message is left exactly as it is');
store.dispose();

console.log('F. Names and places');
eq(places.cleanName('  a/b\\c: d\n e.pdf. '), 'a-b-c d e.pdf', 'separators, a colon and a line break leave a file name');
eq(places.cleanName('Re: 10:30 meeting'), 'Re 10-30 meeting', 'a colon before a space is dropped, another becomes a hyphen');
eq(places.cleanName('...hidden'), 'hidden', 'leading dots are dropped (the file would be hidden)');
eq(places.cleanName('見積書 2026 - Relatório.xlsx'), '見積書 2026 - Relatório.xlsx', 'Japanese and accents are kept');
ok(Buffer.byteLength(places.cleanName(`${'日'.repeat(200)}.pdf`), 'utf8') <= 200 && places.cleanName(`${'日'.repeat(200)}.pdf`).endsWith('.pdf'), 'a very long name is cut to what a Mac allows, between characters, ending kept');
eq(places.attachmentFileName('../../outside/evil.txt'), 'evil.txt', 'only the last part of an attachment name is used');
eq(places.attachmentFileName('..'), 'attachment', 'a name that is only dots');
eq(places.attachmentFileName('C:\\Users\\x\\report.docx'), 'report.docx', 'a Windows path');
{ const t = new Set(); eq([places.freshName('a.pdf', t), places.freshName('A.PDF', t), places.freshName('a.pdf', t), places.freshName('b', t), places.freshName('b', t)], ['a.pdf', 'A (2).PDF', 'a (3).pdf', 'b', 'b (2)'], 'the second file of a name gets (2), whatever its capitals'); }
{
  { // 1.3.1: the program names no folder of its own; the folders closed to Mail Files come from the setting only.
    const got = [undefined, '', '   ', '${user_config.tresorit_closed}', ' ; ', 'none', 'NONE', 'Vault/Keys; /Second Tresor/Old/ ;'].map((v) => { const x = listSetting(v); return [x.state, ...x.list]; });
    eq(got, [['empty'], ['empty'], ['empty'], ['empty'], ['empty'], ['none'], ['none'], ['filled', 'Vault/Keys', 'Second Tresor/Old']], 'no folder of Tresorit is closed by the program itself: an empty setting (or none) names none, and the two are told apart (1.5.3)');
  }
  const p = places.makePlaces({ home: made.home, dataDir: made.data, mailFolder: made.mailFolder, tresorit: [path.join(made.home, 'Library', 'CloudStorage', 'Tresorit-made-up')], closed: ['Vault/Closed to Mail Files', 'Second Tresor/Keys'] });
  const refused = (to, sub) => { try { p.folder(to, sub); return ''; } catch (e) { return e.message; } };
  fs.mkdirSync(path.join(made.home, 'Documents', 'Case 12'));
  ok(p.folder('').endsWith('/home/Downloads') && p.folder('Desktop').endsWith('/home/Desktop') && p.folder('~/Documents/Case 12').endsWith('/home/Documents/Case 12') && p.folder('Documents', 'New: one').endsWith('/home/Documents/New one'), 'Downloads by default; Desktop; a folder from the home folder that exists; a new folder inside one, its name cleaned');
  ok(/"Documents\/Case 13\/x" is not a folder that exists\. The nearest folder that does exist is ~\/Documents\./.test(refused('Documents/Case 13/x')) && /is not a folder that exists/.test(refused('Downloads/w.txt/x')) && !fs.existsSync(path.join(made.home, 'Documents', 'Case 13')), 'a place that does not exist is refused with the nearest folder that does, and is not made');
  ok(/Mail's own folder/.test(refused(made.mailFolder)) && /Mail's own folder/.test(refused(path.join(made.vdir, 'MailData', 'x'))), "Mail's own folder is refused");
  // Revision 3 of the brief: a folder inside a tresor is a place that can be saved in, with guards of its own.
  fs.mkdirSync(path.join(made.home, 'Tresors', 'Vault', 'Case 12'), { recursive: true }); fs.mkdirSync(path.join(made.home, 'Documents', 'Outside')); fs.symlinkSync(path.join(made.home, 'Documents', 'Outside'), path.join(made.home, 'Tresors', 'Vault', 'way out'));
  fs.symlinkSync(path.join(made.home, 'Tresors', 'Second Tresor', 'Keys'), path.join(made.home, 'Tresors', 'Vault', 'to the keys')); fs.mkdirSync(path.join(made.home, 'Tresors', 'Vault', '.hidden'));
  ok(p.folder('Tresors/Vault').endsWith('/home/Tresors/Vault') && p.folder('Tresors/Vault/Case 12').endsWith('/Tresors/Vault/Case 12') && p.folder('Tresorit: Vault/Case 12').endsWith('/Tresors/Vault/Case 12') && p.folder(path.join(made.home, 'Tresors', 'Vault'), 'New: one').endsWith('/Tresors/Vault/New one') && p.inTresorit(p.folder('Tresors/Vault')) && !p.inTresorit(p.folder('Documents')) && p.show(p.folder('Tresors/Vault/Case 12')) === 'Tresorit: Vault/Case 12',
    'a folder inside a tresor can be saved in: named from the home folder, as "Tresorit: ...", or in full; it is shown by the name of its tresor and the path inside it');
  const t = { top: refused('Tresors'), topNew: refused('Tresors', 'Beside'), noTresor: refused('Tresors/Nowhere'), closed: refused('Tresors/Vault/Closed to Mail Files'), closedDeep: refused('Tresors/second tresor/KEYS', 'x'), closedNew: refused('Tresors/Vault', 'closed to mail files'),
    dots: refused('Tresors/Vault/../../Documents'), dots2: refused(`${made.home}/Tresors/Vault/Case 12/../..`), link: refused('Tresors/Vault/way out'), linkIn: refused('Tresors/Vault/to the keys'), hidden: refused('Tresors/Vault/.hidden'), view: refused('Library/CloudStorage/Tresorit-made-up/Vault'), unsynced: refused('Tresors/Vault', '~$notes'), unsynced2: refused('Tresors/Vault', 'x.tmp') };
  ok(/top level of Tresorit, beside the tresors/.test(t.top) && /top level of Tresorit/.test(t.topNew) && /is not a folder that exists|is not a tresor/.test(t.noTresor) && !fs.existsSync(path.join(made.home, 'Tresors', 'Beside')), 'the top level of Tresorit, beside the tresors, is refused, and nothing is made there', `${t.top} | ${t.topNew} | ${t.noTresor}`);
  ok(/"Vault\/Closed to Mail Files", a folder of Tresorit that is closed to Mail Files/.test(t.closed) && /closed to Mail Files/.test(t.closedDeep) && /closed to Mail Files/.test(t.closedNew) && /closed to Mail Files/.test(t.linkIn), 'a folder that the settings close to Mail Files is refused: itself, anything inside it, whatever the capitals, as a new folder, and through a link from another place', `${t.closed} | ${t.closedDeep} | ${t.closedNew} | ${t.linkIn}`);
  ok(/uses "\.\." to step out/.test(t.dots) && /uses "\.\."/.test(t.dots2) && /a link on the way leads out of Tresorit/.test(t.link) && /hidden/.test(t.hidden), 'a path that leaves the tresor by ".." or through a link is refused, each in its own words; so is a hidden folder', `${t.dots} | ${t.link}`);
  ok(/other view of Tresorit, under Library\/CloudStorage/.test(t.view) && /Tresors/.test(t.view), 'the other view of Tresorit under Library/CloudStorage stays closed, and the refusal names the right place', t.view);
  ok(/cannot be used as the name of a new folder in Tresorit: Tresorit does not sync/.test(t.unsynced2) && /cannot be used as the name of a new folder in Tresorit/.test(t.unsynced) && p.folder('Documents', 'x.tmp').endsWith('/Documents/x.tmp'), 'a new folder whose name Tresorit would not sync is refused inside Tresorit, with the reason (and not elsewhere)', `${t.unsynced} | ${t.unsynced2}`);
  { const set = new Set(); fs.writeFileSync(path.join(made.home, 'Tresors', 'Vault', 'Case 12', 'a.pdf'), 'old'); fs.writeFileSync(path.join(made.home, 'Tresors', 'Vault', 'Case 12', 'b (2).eml'), 'old'); const dir = path.join(made.home, 'Tresors', 'Vault', 'Case 12');
    eq([p.freeName(dir, 'a.pdf', set), p.freeName(dir, 'a.pdf', set), p.freeName(dir, 'b', set, ['.eml', '.pdf']), p.freeName(dir, 'b', set, ['.eml', '.pdf']), p.freeName(dir, 'c.txt', set)], ['a (2).pdf', 'a (3).pdf', 'b', 'b (3)', 'c.txt'], 'inside Tresorit a name that is taken on disk gets a number, and so does one whose other ending is taken');
    eq([p.fitName('2026-07-01 1000 A - Fwd file.part_1'), p.fitName('~$Correspondence'), p.fitName('Notes.tmp'), p.fitName('Ordinary name'), p.unusable('Thumbs.db') !== '', p.unusable('report.pdf')], ['2026-07-01 1000 A - Fwd file part_1', 'Correspondence', 'Notes tmp', 'Ordinary name', true, ''], 'a name the connector makes up itself is made fit for Tresorit; an ordinary name is left as it is'); }
  // (1.4.0-rc.4, point 10) The working folders of the connectors.
  { const names = ['TresoritConnector', 'MacFilesConnector', 'MailFilesConnector', 'LedgerFilesConnector', 'RustDataSearch']; for (const n of names) fs.mkdirSync(path.join(made.home, n, 'transfer'), { recursive: true });
    fs.symlinkSync(path.join(made.home, 'TresoritConnector', 'transfer'), path.join(made.home, 'Documents', 'to a connector')); fs.mkdirSync(path.join(made.home, 'Documents', 'TresoritConnector')); fs.writeFileSync(path.join(made.home, 'TresoritConnector', 'transfer', 'made up.pdf'), 'x');
    const said = [...names.flatMap((n) => [refused(n), refused(`${n}/transfer`), refused(n, 'New')]), refused('tresoritconnector/Transfer'), refused('Documents/to a connector')];
    ok(said.every((x) => /the working folder of a connector, into which Mail Files saves nothing\./.test(x)) && !names.some((n) => fs.existsSync(path.join(made.home, n, 'New'))), 'nothing is saved into the working folder of a connector: itself, anything inside it, a new folder, whatever the capitals, and through a link', said.filter((x) => !/working folder/.test(x)).join(' | '));
    let fromTransfer = ''; try { fromTransfer = p.file('TresoritConnector/transfer/made up.pdf').name; } catch (e) { fromTransfer = e.message; }
    ok(refused('Documents/TresoritConnector') === '' && fromTransfer === 'made up.pdf', 'a folder of that name elsewhere is an ordinary folder; and a file may still be attached from the transfer folder of Tresorit Files', refused('Documents/TresoritConnector')); }
  ok(/Library folder/.test(refused('Library/Preferences')) && /hidden/.test(refused('.ssh')) && /hidden/.test(refused('Documents/.git/x')), 'the Library and hidden folders are refused');
  ok(/own data folder/.test(refused(made.data)) && /outside your home folder/.test(refused('/etc')) && /outside your home folder/.test(refused('/')), "the connector's data folder and places outside the home folder are refused");
  ok(/application/.test(refused('Documents/Thing.app/Contents')) && /Name a folder/.test(refused('~')), 'an application, and the home folder itself, are refused');
  ok(/outside your home folder/.test(refused('Documents/../../../etc')), 'a path that climbs out with .. is judged by where it leads');
  fs.symlinkSync(made.mailFolder, path.join(made.home, 'Documents', 'shortcut'));
  ok(/Mail's own folder/.test(refused('Documents/shortcut')) && /Mail's own folder/.test(refused('Documents/shortcut/new')), "a link that leads into Mail's folder is judged by where it leads");
  const f = path.join(made.home, 'Downloads', 'w.txt');
  eq([places.writeFile(f, 'one', false), places.writeFile(f, 'two', false), fs.readFileSync(f, 'utf8'), places.writeFile(f, 'three', true), fs.readFileSync(f, 'utf8')], ['saved', 'exists', 'one', 'replaced', 'three'], 'a file is written once; not replaced without overwrite; replaced with it');
  ok(fs.readdirSync(path.join(made.home, 'Downloads')).join() === 'w.txt', 'no temporary file is left behind');
}

console.log('G. The PDF');
{
  const raw = Buffer.from(['From: =?UTF-8?B?55Sw5LitIOWkqumDjg==?= <tanaka@nihon.example>', 'To: G Tester <g@alder.example>, Jürgen <j@x.de>'.replace('Jürgen', '=?UTF-8?Q?J=C3=BCrgen?='), 'Subject: =?UTF-8?B?6KaL56mN5pu4?= and (brackets) \\ back', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(`Olá. Привет. 見積書を添付いたします。\n> quoted line\n${'word '.repeat(400)}\nhttps://example.com/${'x'.repeat(300)}\n${Array.from({ length: 120 }, (_, i) => `line ${i + 1}`).join('\n')}\nlast line of all`).toString('base64')].join('\n'));
  const item = { msg: { id: 1, subject: '', fromName: '', fromAddress: 'tanaka@nihon.example', received: new Date('2026-02-12T03:00:00Z'), sent: new Date('2026-02-12T03:00:00Z') }, content: readContent(raw), mailboxLabel: 'Alder Works/INBOX' };
  const pdf = messagesToPdf([item], { fonts: pdfFonts() });
  const text = pdfTextOf(pdf.bytes);
  ok(pdf.bytes.subarray(0, 8).toString('latin1') === '%PDF-1.5' && pdf.bytes.subarray(-6).toString('latin1') === '%%EOF\n', 'the file begins and ends as a PDF does');
  const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf.bytes.toString('latin1'))[1]);
  ok(pdf.bytes.subarray(xref, xref + 4).toString('latin1') === 'xref', 'its table of contents is where the last lines say it is');
  { const all = pdf.bytes.toString('latin1'); const offs = [...all.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1])); ok(offs.length > 5 && offs.every((o, i) => all.startsWith(`${i + 1} 0 obj`, o)), `every one of its ${offs.length} objects is where the table says`); }
  ok(pdf.pages >= 3 && new RegExp(`Page ${pdf.pages} of ${pdf.pages}`).test(text), `a long message runs over ${pdf.pages} pages, each numbered`);
  ok(text.includes('line 120') && text.includes('last line of all') && text.includes('From:') && text.includes('Date:') && text.includes('Thursday, 12 February 2026'), 'header block and the whole text are there, to the last line');
  ok(text.includes('(brackets) \\ back'), 'brackets and a backslash in the subject come through');
  ok(!/https:\/\/example\.com\/x{300}/.test(text.replace(/\n/g, '\u0000')) && text.replace(/\n/g, '').includes(`https://example.com/${'x'.repeat(300)}`), 'a web address longer than a line is cut over several lines, nothing lost');
  if (pdf.embedded) {
    ok(text.includes('Olá. Привет.') && text.includes('Jürgen'), 'accents and Cyrillic can be read back out of the PDF');
    const hasCjk = !pdf.missing.includes('見'.codePointAt(0));
    ok(hasCjk ? text.includes('見積書を添付いたします') && text.includes('田中 太郎') : true, hasCjk ? 'Japanese can be read back out of the PDF' : 'NOTE: this computer has no font with Japanese; such letters show as a small square');
    ok(pdf.bytes.length < 400_000, `the PDF carries only the letters it uses (${Math.round(pdf.bytes.length / 1000)} KB)`);
  } else { ok(true, 'NOTE: this computer has no font the PDF can carry; the plain typewriter font is used'); ok(text.includes('Ol\u00e1.'), 'Western European accents come through in the plain font'); ok(true, '(not applicable without a font)'); }
  const plain = messagesToPdf([item], { fonts: { regular: ['/no/such/font.ttf'], bold: [] } });
  ok(!plain.embedded && pdfTextOf(plain.bytes).includes('last line of all') && plain.missing.length > 0, 'with no font at all a PDF is still made, and the letters it cannot show are counted');
  const both = messagesToPdf([item, { ...item, msg: { ...item.msg, id: 2 } }], { fonts: pdfFonts(), title: 'Two', cover: { title: 'Two messages', lines: ['a line'] } });
  const t2 = pdfTextOf(both.bytes);
  ok(/Message 1 of 2/.test(t2) && /Message 2 of 2/.test(t2) && t2.indexOf('Messages in this document') < t2.indexOf('Message 1 of 2') && both.bytes.toString('latin1').includes('/Outlines'), 'a combined PDF has a first page that lists the messages, and bookmarks');
}

console.log('H. The search index, on its own');
{
  const ix = new TextIndex(path.join(BASE, 't1', 'ix'));
  ix.begin(); ix.put(1, 's1', 'ok', { subject: 'Orçamento de março', people: 'João Conceição joao@fornecedor.example', body: 'Atenção à cláusula de rescisão. Invoice 2026-044 attached.', files: 'Relatório ação.pdf' }); ix.put(2, 's2', 'ok', { subject: 'Other', people: 'x', body: 'nothing of note', files: '' }); ix.put(3, 's3', 'absent', { subject: 'Never downloaded invoice', people: 'y', body: '', files: '' }); ix.commit();
  eq(ix.search('ORCAMENTO').ids, [1], 'a word is found without its accents and capitals');
  eq(ix.search('clausula rescisao').ids, [1], 'two words, both must occur');
  eq(ix.search('"clausula de rescisao"').ids, [1], 'words in quotes must occur together');
  eq(ix.search('"rescisao clausula"').ids, [], '... and in that order');
  eq(ix.search('fornec*').ids, [1], 'a word ending in * finds what begins so');
  eq(ix.search('invoice').ids.sort(), [1, 3], 'a message that is not on this Mac is still found by its subject');
  eq(ix.search('2026-044').ids, [1], 'a number with a hyphen');
  eq(ix.search('relatorio').ids, [1], 'the name of an attachment');
  ok(ix.search('"').usable === false && ix.search('   ').usable === false && ix.search('*').usable === false, 'a search with no word in it is recognised as such');
  ok(Array.isArray(ix.search('AND OR NOT NEAR ( ) : ^ -x col:y').ids), "the index's own command words and signs are taken as plain words");
  ok(/Invoice 2026-044 attached/.test(ix.passages('invoice', [1, 2, 3]).get(1)) && !ix.passages('invoice', [1, 2, 3]).has(2), 'the passage around the words is given for the messages asked about');
  ix.begin(); ix.remove(1); ix.commit();
  eq(ix.search('orcamento').ids, [], 'a message taken out of the index is no longer found');
  eq(ix.stats().read, 1, 'the count of what has been read');
  ix.close();
  fs.writeFileSync(path.join(BASE, 't1', 'ix', 'search.sqlite'), 'this is not a database');
  const again = new TextIndex(path.join(BASE, 't1', 'ix'));
  ok(again.search('nothing').ids.length === 0 && /damaged/.test(again.problem), 'a damaged index is set aside and started again instead of stopping the connector');
  again.close();
}
eq(fold('Orçamento AÇÃO Ünïcode'), 'orcamento acao unicode', 'matching ignores capitals and accents');

console.log('H2. Which saved files call for care');
{
  const { kindOf } = await part('lib/kinds.js'); const B = (t) => Buffer.from(t, 'latin1');
  const cases = [['run.command', B('echo'), 'a script'], ['RUN.SH', B('#!/bin/sh'), 'a script'], ['notes.txt', B('#!/usr/bin/python3\nimport os'), 'a script, although its name ends in .txt'], ['invoice.pdf', Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1, 2, 3, 4]), 'a program, although its name ends in .pdf'], ['photo.jpg', B('MZ\x90\x00'), 'a program, although its name ends in .jpg'], ['tool', Buffer.from([0x7f, 0x45, 0x4c, 0x46]), 'a program, although its name ends in nothing that says so'], ['Setup.pkg', B('xar!'), 'an installer'], ['disk.DMG', B('xxxx'), 'an installer'], ['a.zip', B('PK\x03\x04'), 'an archive, which can hold programs'], ['a.tar.gz', B('\x1f\x8b'), 'an archive, which can hold programs'], ['report.pdf', B('PK\x03\x04'), 'an archive, which can hold programs, although its name ends in .pdf'], ['budget.xlsm', B('PK\x03\x04'), 'an Office file that can carry macros'], ['page.html', B('<html>'), 'a web page, which can run scripts in the browser'], ['link.webloc', B('<?xml'), 'a shortcut, which can open a place or start a program'],
    // rc.5, part C: kinds asked to be added
    ['wifi.mobileconfig', B('<?xml'), 'a configuration profile, which can install settings and certificates on the Mac'], ['page.webarchive', B('bplist00'), 'a web page, which can run scripts in the browser'], ['Xcode.xip', B('xar!'), 'an installer'], ['disk.sparseimage', B('xxxx'), 'an installer'], ['backup.sparsebundle', B('xxxx'), 'an installer'], ['master.CDR', B('xxxx'), 'an installer'], ['disc.toast', B('xxxx'), 'an installer'],
    ['report.pdf', B('%PDF-1.7'), ''], ['letter.docx', B('PK\x03\x04'), ''], ['sheet.xlsx', B('PK\x03\x04'), ''], ['photo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), ''], ['notes.txt', B('hello'), ''], ['', Buffer.alloc(0), ''], ['no ending', B('plain words'), ''], ['calendar.ics', B('BEGIN:VCALENDAR'), '']];
  const wrong = cases.filter(([n, b, want]) => kindOf(n, b) !== want).map(([n, b, want]) => `${n}: "${kindOf(n, b)}" for "${want}"`);
  ok(!wrong.length, `${cases.length} names and contents: programs, installers, scripts, shortcuts, archives, Office files with macros and web pages are told, by the ending of the name and by what the file holds; ordinary documents and pictures are left alone`, wrong.join(' | '));
}

console.log('H3. What the README says of the one question the connector asks the system (rc.5, part D)');
{
  const readme = fs.readFileSync(path.join(BUNDLE, 'README.md'), 'utf8').replace(/\s+/g, ' ');
  ok(/asks the operating system once who the user is/.test(readme) && /a look-up on this computer,? (and )?not a network connection/.test(readme), 'the README says that the connector asks the operating system once who the user is, and that this is a look-up on this computer and not a network connection');
}

console.log("I. Is it the real store? Asked with the HOME setting pointing elsewhere (the gap in finding 4)");
{
  // Nothing of the real store is opened here. The settings part is asked where folders are, in a program of its own
  // started with other settings; it works that out from names alone (and from where a link in a name leads).
  const os = await import('node:os'); const { spawnSync } = await import('node:child_process'); const { fileURLToPath } = await import('node:url');
  const helper = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib', 'where-am-i.mjs');
  const trueHome = os.userInfo().homedir; const elsewhere = path.join(BASE, 't1', 'another-home'); fs.mkdirSync(elsewhere, { recursive: true });
  const six = { MAILFILES_CONFIRM_CMD: '["/bin/echo"]', MAILFILES_MAIL_CMD: '["/bin/echo"]', MAILFILES_MAIL_PAUSE_MS: '1', MAILFILES_PREFLIGHT_GATE: 'off', MAILFILES_HOME_DIR: elsewhere, MAILFILES_ACCOUNTS_DB: path.join(elsewhere, 'accounts.sqlite'), MAILFILES_MARK_CMD: '["/bin/echo"]' };
  const ask = (env) => JSON.parse(spawnSync(process.execPath, [helper], { env: { PATH: process.env.PATH || '', SERVER: process.env.SERVER, ...six, ...env }, encoding: 'utf8' }).stdout || '{}');
  const a = ask({ HOME: elsewhere, MAILFILES_MAIL_ROOT: path.join(trueHome, 'Library', 'Mail') });
  ok(a.real === true && a.honoured.length === 0 && a.ignored.length === 7, "HOME set to another folder and the user's true Mail folder named outright: it is the real store, and none of the seven settings for the tests counts", JSON.stringify(a));
  ok(a.accounts === path.join(trueHome, 'Library', 'Accounts', 'Accounts4.sqlite'), "the list of accounts is then looked for in the user's true home folder too, so that an account switched off in Mail stays left out", a.accounts);
  const b = ask({ HOME: elsewhere, MAILFILES_MAIL_ROOT: path.join(trueHome, 'Library', 'Mail', 'V10', '..', '..', 'Mail') });
  const c2 = ask({ HOME: elsewhere, MAILFILES_MAIL_ROOT: path.join(trueHome, 'Library', 'Mail', 'V10') });
  ok(b.real === true && b.honoured.length === 0 && c2.real === true && c2.honoured.length === 0, 'the same in a roundabout spelling, and for a folder inside it');
  const d = ask({ HOME: elsewhere });
  ok(d.real === true && d.honoured.length === 0 && d.mail === path.join(elsewhere, 'Library', 'Mail'), 'HOME set to another folder and no place named: the store is looked for there, and that counts as the real one too (the settings for the tests stay ignored)', JSON.stringify(d));
  const e = ask({ HOME: trueHome, MAILFILES_MAIL_ROOT: path.join(BASE, 't1', 'Library', 'Mail') }); const f = ask({ HOME: elsewhere, MAILFILES_MAIL_ROOT: path.join(BASE, 't1', 'Library', 'Mail') });
  ok(e.real === false && e.honoured.length === 7 && e.ignored.length === 0 && f.real === false && f.honoured.length === 7, 'a made-up store in a scratch folder is not the real store, whatever HOME says: there the settings for the tests count, as the tests need');
}
done();
