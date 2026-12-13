// Suite 7: the PDF (rc.5, part F).
//   A  pictures: the reader of JPEG and PNG pictures, its limits, hostile pictures
//   B  pictures through the connector: shown in the PDF, pixel for pixel; what is not shown and why; the mark
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { freshStore, start, judge, part, BUNDLE } from './lib/env.mjs';
import { addWith, damaged } from './lib/docs.mjs';
import { makePng, rawPng, header, chunk, withTurn, pictureFile, colourAt } from './lib/pictures.mjs';
import { pathToFileURL } from 'node:url';

const { ok, done } = judge('test7');
const picture = await part('lib/picture.js').catch(() => null);
const { extractImages, getDocumentProxy, extractText } = await import(pathToFileURL(path.join(BUNDLE, 'node_modules/unpdf/dist/index.mjs')).href).catch(() => import('../connector/node_modules/unpdf/dist/index.mjs'));
const jpg = pictureFile('photo.jpg'); const grayJpg = pictureFile('gray.jpg');
const GIF = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(40, 1)]);
const rssMb = () => Math.round(process.memoryUsage.rss() / 1e6);

// What a PDF holds: its text, and its pictures as rows of [red, green, blue, how solid].
async function look(file) {
  if (!file || !fs.existsSync(file)) return { text: '', pictures: [], objects: 0, size: 0 }; // (no such PDF: the checks then fail, each in its place)
  const bytes = fs.readFileSync(file); const doc = await getDocumentProxy(new Uint8Array(bytes));
  const text = (await extractText(doc, { mergePages: true })).text; const pictures = [];
  for (let p = 1; p <= doc.numPages; p++) for (const im of await extractImages(doc, p)) pictures.push({ width: im.width, height: im.height, per: im.data.length / (im.width * im.height), data: im.data });
  return { text, pictures, objects: (bytes.toString('latin1').match(/\/Subtype \/Image/g) || []).length, size: bytes.length };
}
// Is a picture taken out of a PDF the test picture? (Exactly for a PNG; nearly for a JPEG, which is not exact by nature.)
function isTestPicture(im, { slack = 0, grey = false, turned = 0 } = {}) {
  let wrong = 0; const w = im.width; const h = im.height;
  for (let y = 1; y < h; y += 3) for (let x = 1; x < w; x += 3) {
    let [r, g, b] = colourAt(x, y, w, h);
    // (A JPEG blurs the thin line and the borders between the fields: those points are not judged.)
    if (slack && (Math.abs(x * h - y * w) < 8 * Math.max(w, h) || Math.abs(x - w / 2) < 8 || Math.abs(y - h / 2) < 8)) continue;
    if (grey) { const v = Math.round((r + g + b) / 3); r = v; g = v; b = v; }
    const o = (y * w + x) * im.per; const got = im.per >= 3 ? [im.data[o], im.data[o + 1], im.data[o + 2]] : [im.data[o], im.data[o], im.data[o]];
    if (Math.abs(got[0] - r) > slack || Math.abs(got[1] - g) > slack || Math.abs(got[2] - b) > slack) wrong++;
  }
  return wrong;
}

console.log('A. The reader of pictures');
if (!ok(Boolean(picture), 'the connector has a part that reads pictures for the PDF')) console.log('  (part A needs it and is left out)');
else {
  const { readPicture, pictureKind, isPicture, PictureError, PICTURE_LIMITS } = picture;
  const why = (name, bytes) => { try { readPicture(name, bytes); return 'READ'; } catch (e) { return e instanceof PictureError ? e.message : `STOPPED: ${e.message}`; } };
  {
    const got = ['rgb', 'rgba', 'gray', 'graya', 'indexed', 'rgb16'].map((k) => { const p = readPicture(`${k}.png`, makePng(120, 80, k)); return `${k}:${p.kind}:${p.width}x${p.height}:${p.alpha ? 'see-through' : 'solid'}`; });
    const clear = readPicture('i.png', makePng(120, 80, 'indexed', { clear: true }));
    ok(got.join() === 'rgb:png:120x80:solid,rgba:png:120x80:see-through,gray:png:120x80:solid,graya:png:120x80:see-through,indexed:png:120x80:solid,rgb16:png:120x80:solid' && Boolean(clear.alpha), 'PNG pictures of every usual kind are read: colour, grey, a list of colours, 16 bits, each with and without see-through parts', got.join());
    const a = readPicture('a.jpg', jpg); const g = readPicture('g.jpg', grayJpg);
    ok(a.kind === 'jpeg' && a.width === 240 && a.height === 160 && a.colors === 3 && a.data === jpg && g.colors === 1 && g.width === 120, 'JPEG pictures: size and colours are read from the head, and the picture itself is kept as it is', `${a.width}x${a.height} ${a.colors} | ${g.width} ${g.colors}`);
    const turns = [1, 2, 3, 6, 8, 9].map((o) => readPicture('a.jpg', withTurn(jpg, o)).turn);
    ok(turns.join() === '0,0,180,90,270,0', 'the note a camera leaves on which way up a photograph is: read, and the first such note counts', turns.join());
    // How a turned photograph is put on the page: the PDF writer turns it by the numbers it writes before it.
    const { Pdf } = await part('lib/pdf.js'); const page = new Pdf({});
    const placed = [1, 6, 3, 8].map((o) => { page.page.ops.length = 0; page.image(readPicture('a.jpg', withTurn(jpg, o))); return page.page.ops[0]; });
    ok(/^q [\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im\d+ Do Q$/.test(placed[0]) && /^q 0 -[\d.]+ [\d.]+ 0 /.test(placed[1]) && /^q -[\d.]+ 0 0 -[\d.]+ /.test(placed[2]) && /^q 0 [\d.]+ -[\d.]+ 0 /.test(placed[3]), 'a photograph that says so is turned on the page: a quarter clockwise, upside down, a quarter the other way', placed.join(' | '));
  }
  {
    const table = [['a.gif', GIF, 'GIF'], ['a.heic', Buffer.concat([Buffer.alloc(4), Buffer.from('ftypheic'), Buffer.alloc(20)]), 'HEIC'], ['a.tif', Buffer.from('II*\0 and more bytes here', 'latin1'), 'TIFF'], ['a.webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'), 'WebP'], ['a.bmp', Buffer.from('BM and more bytes here..', 'latin1'), 'BMP'], ['a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'SVG'], ['named.jpg', makePng(8, 8), 'PNG'], ['named.png', jpg, 'JPEG']];
    const kinds = table.map(([n, b]) => pictureKind(n, b));
    const reasons = table.slice(0, 6).map(([n, b]) => why(n, b));
    ok(kinds.every((k, i) => k === table[i][2]) && reasons.every((r, i) => r === `it is a ${table[i][2]} picture; only JPEG and PNG pictures are shown here`) && why('named.jpg', makePng(8, 8)) === 'READ', 'the kind of a picture is told by its content; GIF, HEIC, TIFF, WebP, BMP and SVG are named and not shown', `${kinds.join()} | ${reasons[0]}`);
    ok(isPicture('x.JPG', '') && isPicture('noname', 'image/png') && !isPicture('x.pdf', 'application/pdf') && !isPicture('x.docx', ''), 'which attachments count as pictures is decided from name and type');
  }
  {
    const small = zlib.deflateSync(Buffer.alloc(10 * 31));
    const flood = zlib.deflateSync(Buffer.alloc(300_000_000));
    const cases = [
      ['said to be 60,000 by 60,000', rawPng(header(60000, 60000, 8, 2), small), /larger than the limit/],
      ['said to be 5,000 by 5,000 (25 million points)', rawPng(header(5000, 5000, 8, 2), small), /larger than the limit/],
      ['10 by 10, but unpacking into 300 MB', rawPng(header(10, 10, 8, 2), flood), /cannot be unpacked, or holds more than its size says/],
      ['holding less than its size says', rawPng(header(100, 100, 8, 2), small), /holds less than its size says/],
      ['a line written in a way that does not exist', rawPng(header(10, 10, 8, 2), zlib.deflateSync(Buffer.alloc(10 * 31, 9))), /damaged/],
      ['no size', rawPng(header(0, 10, 8, 2), small), /no size/],
      ['interlaced', makePng(16, 16, 'rgb', { interlaced: 1 }), /interlaced/],
      ['a head that names a kind that does not exist', rawPng(header(10, 10, 8, 5), small), /kind of PNG/],
      ['a list of colours without the list', rawPng(header(10, 10, 8, 3), zlib.deflateSync(Buffer.alloc(110))), /kind of PNG/],
      ['a piece that says it is longer than the file', Buffer.concat([makePng(8, 8).subarray(0, 33), Buffer.from([0x7f, 0xff, 0xff, 0xff]), Buffer.from('IDATxxxx')]), /damaged/],
      ['no picture data at all', Buffer.concat([makePng(8, 8).subarray(0, 33), chunk('IEND', Buffer.alloc(0))]), /damaged/],
      ['a JPEG that does not say how large it is', Buffer.concat([jpg.subarray(0, 20), Buffer.from([0xff, 0xd9])]), /damaged/],
      ['a JPEG said to be 65,535 by 65,535', (() => { const b = Buffer.from(jpg); const at = b.indexOf(Buffer.from([0xff, 0xc0])); b.writeUInt16BE(65535, at + 5); b.writeUInt16BE(65535, at + 7); return b; })(), /larger than the limit/],
      ['a JPEG of a kind a PDF cannot hold', (() => { const b = Buffer.from(jpg); const at = b.indexOf(Buffer.from([0xff, 0xc0])); b[at + 1] = 0xc3; return b; })(), /cannot hold/],
      ['a JPEG whose piece says it is longer than the file', Buffer.concat([jpg.subarray(0, 4), Buffer.from([0xff, 0xff]), jpg.subarray(6, 40)]), /damaged/],
      ['over 12 MB', Buffer.concat([jpg, Buffer.alloc(PICTURE_LIMITS.bytes)]), /larger than 12 MB/],
      ['empty', Buffer.alloc(0), /empty/],
    ];
    const m0 = rssMb(); const t0 = Date.now();
    const got = cases.map(([, b]) => why('x.png', b)); const bad = cases.filter(([, , rx], i) => !rx.test(got[i])).map(([n], i) => `${n}: ${got[cases.findIndex((c) => c[0] === n)]}`);
    ok(bad.length === 0 && Date.now() - t0 < 4000 && rssMb() - m0 < 250, `17 hostile and broken pictures: each is refused with its reason, none is unpacked beyond what its size allows (${Date.now() - t0} ms, the program grew by ${rssMb() - m0} MB)`, bad.join(' | '));
    const index = readPicture('i.png', rawPng(header(4, 2, 8, 3), zlib.deflateSync(Buffer.from([0, 0, 1, 200, 250, 0, 255, 2, 3, 4])), [chunk('PLTE', Buffer.from([10, 20, 30, 40, 50, 60]))]));
    ok(index.kind === 'png' && index.palette.length === 6, 'a picture that points beyond its list of colours is read all the same (a PDF reader shows such a point in the last colour or in black)');
    let odd = 0; let read = 0; let refused = 0; let slowest = 0; const t1 = Date.now();
    for (const [i, base] of [makePng(64, 48, 'rgba'), makePng(64, 48, 'indexed', { clear: true }), makePng(64, 48, 'rgb'), jpg, withTurn(jpg, 6)].entries()) for (const b of damaged(base, 80, 500 + i)) {
      const t = Date.now(); let r; try { r = readPicture('x', b); read++; if (!(r.width > 0 && r.height > 0 && Buffer.isBuffer(r.data))) odd++; } catch (e) { if (e instanceof PictureError) refused++; else odd++; } slowest = Math.max(slowest, Date.now() - t);
    }
    ok(odd === 0 && read + refused === 400 && slowest < 1500, '400 damaged pictures (five good ones, each damaged 80 ways, the same at every run): every one is either read or refused with a reason, and none stops the reader', `${read} read, ${refused} refused, ${odd} odd, the slowest ${slowest} ms, all in ${Date.now() - t1} ms`);
    console.log(`       (${read} read, ${refused} refused with a reason; the slowest took ${slowest} ms)`);
  }
}

console.log('B. Pictures through the connector');
const made = freshStore('t7');
const T = (name, bytes, type, more = {}) => ({ name, bytes, type, ...more });
const logo = makePng(120, 80, 'rgba');
await addWith(made, { id: 8001, subject: 'A logo in the text and a photograph', text: 'Text with a picture inside it and one attached. PICTUREWORD', attachments: [T('logo.png', logo, 'image/png', { inline: true, cid: 'logo8001' }), T('photo.jpg', jpg, 'image/jpeg')] });
await addWith(made, { id: 8002, subject: 'Kinds that are not shown', text: 'See the pictures.', html: '<html><body><p>See the pictures.</p><img src="https://tracker.elsewhere.example/open.gif?id=77"><img alt="x" SRC=\'http://elsewhere.example/banner.png\'><img src="cid:local"></body></html>', attachments: [T('moving.gif', GIF, 'image/gif'), T('sideways.jpg', withTurn(jpg, 6), 'image/jpeg'), T('pixel.png', makePng(1, 1), 'image/png', { inline: true, cid: 'px' }), T('grey.png', makePng(90, 60, 'gray'), 'image/png')] });
await addWith(made, { id: 8003, subject: 'Fifteen pictures', attachments: Array.from({ length: 15 }, (_, i) => T(`p${String(i + 1).padStart(2, '0')}.png`, makePng(20 + i, 20, 'rgb'), 'image/png')) });
await addWith(made, { id: 8004, subject: 'Hostile pictures and a good one', attachments: [T('bomb.png', rawPng(header(10, 10, 8, 2), zlib.deflateSync(Buffer.alloc(300_000_000))), 'image/png'), T('huge.png', rawPng(header(60000, 60000, 8, 2), zlib.deflateSync(Buffer.alloc(40))), 'image/png'), T('broken.jpg', jpg.subarray(0, 30), 'image/jpeg'), T('good.png', makePng(60, 40, 'indexed', { clear: true }), 'image/png')] });
await addWith(made, { id: 8005, subject: 'A picture that is not on this Mac', apart: [0], absent: [0], attachments: [T('far.png', makePng(30, 30), 'image/png')] });
for (const id of [8006, 8007, 8008]) await addWith(made, { id, subject: `Same logo ${id}`, text: `Message ${id} with the logo of the sender.`, date: `2026-07-0${id - 8004}T10:00:00Z`, attachments: [T('logo.png', logo, 'image/png', { inline: true, cid: `logo${id}` })] });
await addWith(made, { id: 8009, subject: 'No pictures at all', text: 'Only text here.', attachments: [] });

const s = await start(made, { MAILFILES_PREFLIGHT_GATE: 'off' });
const out = path.join(made.home, 'Documents');
const file = (folder, rx) => { const dir = path.join(out, folder); let n = ''; try { n = fs.readdirSync(dir).find((x) => rx.test(x)); } catch { n = ''; } return n ? path.join(dir, n) : ''; };
{
  const r = await s.call('mail_export_messages', { ids: [8001, 8002, 8009], format: 'pdf', to: 'Documents', new_folder: 'pictures' });
  const a = await look(file('pictures', /logo in the text.*\.pdf$/));
  ok(a.pictures.length === 2 && /Pictures in this message \(2 shown\)/.test(a.text) && a.text.includes('logo.png') && a.text.includes('shown inside the message, 120 x 80 pixels') && a.text.includes('photo.jpg') && a.text.includes('attached, 240 x 160 pixels') && a.text.includes('PICTUREWORD'), 'the PDF of a message shows the pictures that are inside it, each under its name, with its size and whether it was shown in the text or attached', `${a.pictures.length} pictures | ${a.text.slice(0, 300)}`);
  const png = a.pictures.find((p) => p.width === 120); const photo = a.pictures.find((p) => p.width === 240);
  ok(png && isTestPicture(png) === 0 && photo && isTestPicture(photo, { slack: 14 }) === 0, 'the pictures in the PDF are the pictures that were sent: the PNG point for point, the JPEG as near as a JPEG is', `${png ? isTestPicture(png) : 'no PNG'} wrong points in the PNG, ${photo ? isTestPicture(photo, { slack: 14 }) : 'no JPEG'} in the JPEG`);
  const solid = png ? png.data[((70 * 120) + 100) * png.per + 3] : -1; const full = png ? png.data[((10 * 120) + 20) * png.per + 3] : -1;
  ok(png && png.per === 4 && solid === 90 && full === 255, 'a see-through part of a picture stays see-through in the PDF', `${solid} and ${full}`);
  const b = await look(file('pictures', /Kinds that are not shown.*\.pdf$/));
  ok(b.pictures.length === 2 && /Pictures in this message \(2 shown, 1 not shown\)/.test(b.text) && /moving\.gif: NOT SHOWN, because it is a GIF picture; only JPEG and PNG pictures are shown here\. It is in the \.eml of the message\./.test(b.text.replace(/\s+/g, ' ')) && /1 very small picture \(of the kind used as a spacer, or to see whether a message was opened\) is not shown/.test(b.text.replace(/\s+/g, ' ')), 'a picture of another kind is named with the reason; a picture of one point is counted and not shown', b.text.slice(0, 500));
  ok(/This message also points to 2 pictures on the internet\. They were not loaded and are not shown: nothing is ever loaded from the internet for this document\./.test(b.text.replace(/\s+/g, ' ')), 'pictures a message only points to on the internet are counted and never loaded, and the PDF says so', b.text.slice(-300));
  const side = b.pictures.find((p) => p.width === 240); const grey = b.pictures.find((p) => p.width === 90);
  ok(side && isTestPicture(side, { slack: 14 }) === 0 && grey && isTestPicture(grey, { grey: true }) === 0 && /sideways\.jpg/.test(b.text), 'a photograph that says it is to be turned is kept as it is and turned on the page; a grey picture stays grey', `${side ? isTestPicture(side, { slack: 14 }) : 'no photograph'} wrong points in the photograph, ${grey ? `${isTestPicture(grey, { grey: true })} in the grey picture (${grey.per} values a point)` : 'no grey picture'}`);
  const pdfRaw = (() => { try { return fs.readFileSync(file('pictures', /Kinds that are not shown.*\.pdf$/)).toString('latin1'); } catch { return ''; } })();
  ok(/\/Filter \/DCTDecode/.test(pdfRaw) && pdfRaw.includes(jpg.toString('latin1').slice(200, 600)), 'the JPEG stands in the PDF as the JPEG that was sent (it is not unpacked and packed again)');
  const c = await look(file('pictures', /No pictures at all.*\.pdf$/));
  ok(c.pictures.length === 0 && !/Pictures in this message/.test(c.text), 'a message without pictures gets a PDF as before, with no part on pictures');
  ok(/Pictures inside the messages: 4 shown in the PDF, 1 NOT shown \(named below with the reason; they are in the \.eml\)\. A PDF that holds pictures carries the mark of having come from outside as well\./.test(r) && /pictures in the PDF: 2 shown; NOT shown: moving\.gif \(it is a GIF picture; only JPEG and PNG pictures are shown here\)/.test(r), 'the reply says how many pictures are shown and which are not, with the reason', r.slice(0, 900));
  const marked = made.standIns.marks().flatMap((m) => m.files || m.args || []).map((f) => path.basename(String(f)));
  ok(marked.some((n) => /logo in the text.*\.pdf$/.test(n)) && marked.some((n) => /Kinds that are not shown.*\.pdf$/.test(n)) && !marked.some((n) => /No pictures at all.*\.pdf$/.test(n)), 'a PDF that holds pictures is handed over to be marked as having come from outside; a PDF of text only is not (the decision of 27 November 2026)', marked.join(' | '));
  const list = (() => { try { return fs.readFileSync(file('pictures', /^Export list.*\.csv$/), 'utf8'); } catch { return ''; } })();
  ok(/not shown in the PDF: moving\.gif/.test(list), 'the list of the export notes which pictures are not shown in the PDF');
}
{
  const r = await s.call('mail_export_messages', { ids: [8003, 8004, 8005], format: 'pdf', to: 'Documents', new_folder: 'limits' });
  const a = await look(file('limits', /Fifteen pictures.*\.pdf$/));
  ok(a.pictures.length === 12 && /Pictures in this message \(12 shown, 3 not shown\)/.test(a.text) && /p13\.png: NOT SHOWN, because a message's first 12 pictures are shown/.test(a.text.replace(/\s+/g, ' ')), 'of a message with fifteen pictures the first twelve are shown, and the others are named', `${a.pictures.length} | ${a.text.slice(0, 200)}`);
  const b = await look(file('limits', /Hostile pictures.*\.pdf$/)); const flat = b.text.replace(/\s+/g, ' ');
  ok(b.pictures.length === 1 && isTestPicture(b.pictures[0]) === 0 && /bomb\.png: NOT SHOWN, because it is damaged \(it cannot be unpacked, or holds more than its size says\)/.test(flat) && /huge\.png: NOT SHOWN, because it is larger than the limit \(60000 x 60000 pixels\)/.test(flat) && /broken\.jpg: NOT SHOWN, because it is damaged/.test(flat) && !/could NOT be exported/.test(r), 'hostile and broken pictures are left out and noted in the PDF; they never fail the export, and the good picture beside them is shown', `${b.pictures.length} | ${flat.slice(0, 500)}`);
  const c = await look(file('limits', /not on this Mac.*\.pdf$/));
  ok(c.pictures.length === 0 && /far\.png: NOT SHOWN, because it is not on this Mac/.test(c.text.replace(/\s+/g, ' ')), 'a picture that is not on this Mac is named as such');
}
{
  const r = await s.call('mail_export_messages', { ids: [8006, 8007, 8008, 8001], format: 'pdf', combine_pdf: true, title: 'Logos', to: 'Documents', new_folder: 'combined' });
  const a = await look(file('combined', /^Logos\.pdf$/));
  ok(a.pictures.length === 5 && a.objects === 3 && /it holds 5 pictures/.test(r), 'a combined PDF shows the pictures of every message; a picture that comes again and again (a logo) is kept in the file once', `${a.pictures.length} shown, ${a.objects} picture objects (the logo with its see-through part is two, the photograph one)`);
  const marked = made.standIns.marks().flatMap((m) => m.files || m.args || []).map((f) => path.basename(String(f)));
  ok(marked.includes('Logos.pdf'), 'the combined PDF with pictures is handed over to be marked');
  const before = made.standIns.marks().length;
  const r2 = await s.call('mail_export_messages', { ids: [8001], format: 'pdf', pictures: false, to: 'Documents', new_folder: 'text only' });
  const b = await look(file('text only', /\.pdf$/));
  ok(b.pictures.length === 0 && !/Pictures in this message/.test(b.text) && !/Pictures inside the messages/.test(r2) && made.standIns.marks().length === before && b.text.includes('logo.png'), 'with pictures set to false the PDF holds text only, as before, and is not marked; the list of attachments still names the pictures');
}
await s.stop();

console.log('C. Text that runs from right to left');
const bidi = await part('lib/bidi.js').catch(() => null);
const rev = (w) => [...w].reverse().join('');
const HE = { price: 'המחיר', is: 'הוא', shekels: 'שקלים', until: 'עד', hello: 'שלום', world: 'עולם', doc: 'מסמך' };
const AR = { peace: 'السلام', onYou: 'عليكم', amount: 'المبلغ', book: 'كتاب' };
const LINE = { hebrew: `${HE.price} ${HE.is} 1,250.50 ${HE.shekels}, ${HE.until} 15/03/2026.`, arabic: `${AR.peace} ${AR.onYou}`, arabicAmount: `${AR.amount} 1,250.50 (15/03/2026)`, latinInside: `${HE.doc} Microsoft Word ${HE.hello}`, hebrewInside: `The word ${HE.hello} means peace.` };
if (!ok(Boolean(bidi), 'the connector has a part for text that runs from right to left')) console.log('  (most of part C needs it and is left out)');
else {
  const { levelsOf, visualLine, shapeArabic, hasRtl, LETTER_OF } = bidi;
  const page = (line) => { const cps = shapeArabic([...line].map((c) => c.codePointAt(0))); return visualLine(cps, levelsOf(cps)); };
  {
    const ref = JSON.parse(fs.readFileSync(new URL('./fixtures/bidi/cases.json', import.meta.url), 'utf8')); let depths = 0; let order = 0; let first = '';
    for (const c of ref.cases) { const cps = [...c.s].map((x) => x.codePointAt(0)); if ([...levelsOf(cps).levels].join('') !== c.l) depths++; if (page(c.s) !== c.v) { order++; first ||= c.s; } }
    ok(ref.cases.length === 1200 && depths === 0 && order === 0, `1,200 mixed lines (Hebrew, Arabic, Latin words, numbers, dates, amounts, brackets) come out exactly as the reference program orders and shapes them (${ref.from})`, `${depths} with other depths, ${order} in another order or shape; the first: ${first}`);
    let wrong = 0; for (const [form, letter] of LETTER_OF) if (String.fromCodePoint(form).normalize('NFKC') !== String.fromCodePoint(letter)) wrong++;
    ok(LETTER_OF.size >= 150 && wrong === 0, `the table of Arabic letter shapes (${LETTER_OF.size} shapes) agrees with Unicode: every shape is a shape of the letter it is listed under`, `${wrong} wrong`);
  }
  {
    const want = ['.15/03/2026', rev(HE.until), `,${rev(HE.shekels)}`, '1,250.50', rev(HE.is), rev(HE.price)].join(' ');
    ok(page(LINE.hebrew) === want, 'a Hebrew line with an amount and a date: the words run from right to left, the amount and the date keep their own order', page(LINE.hebrew));
    const a = page(LINE.arabicAmount);
    ok(a.includes('1,250.50') && a.startsWith('(15/03/2026)') && page('رقم ١٢٣ و ٣٫٥').includes('١٢٣') && page('رقم ١٢٣ و ٣٫٥').includes('٣٫٥'), 'an Arabic line with an amount and a date in brackets, and with Arabic digits: the numbers keep their order, the brackets face the right way', a);
    ok(page(LINE.latinInside) === `${rev(HE.hello)} Microsoft Word ${rev(HE.doc)}` && page(LINE.hebrewInside) === `The word ${rev(HE.hello)} means peace.` && page(`${HE.hello} (${HE.world})`) === `(${rev(HE.world)}) ${rev(HE.hello)}`, 'Latin words inside a Hebrew line, a Hebrew word inside an English line, and brackets round a Hebrew word');
    const shaped = shapeArabic([...AR.peace].map((c) => c.codePointAt(0)));
    ok(shaped.map((c) => c.toString(16)).join(' ') === 'fe8d fedf feb4 fefc fee1' && shapeArabic([...AR.peace].map((c) => c.codePointAt(0)), () => false).length === 6, 'Arabic letters are given the shape their place in the word asks for (first, middle, last, alone; lam with alef as one sign); a shape the font lacks is left as the plain letter', shaped.map((c) => c.toString(16)).join(' '));
    const marks = page('שָלוֹם'); // shin with a vowel mark, lamed, vav with a vowel mark, final mem
    ok([...marks].map((c) => c.codePointAt(0).toString(16)).join(' ') === '5dd 5b9 5d5 5dc 5b8 5e9', 'a vowel mark stands before its letter in the order of the page, where the fonts draw it over that letter', [...marks].map((c) => c.codePointAt(0).toString(16)).join(' '));
    ok(!hasRtl('English, Português, 見積書, русский (2026)') && hasRtl(`a ${HE.hello}`) && hasRtl('١'), 'a line without such letters is told at once, and is not touched');
  }
  {
    const t0 = Date.now(); const big = 300_000;
    const lines = [HE.hello.repeat(big / 4), `(${HE.hello}`.repeat(big / 5), `${')'.repeat(big / 2)}${'('.repeat(big / 2)}`.replace(/^/, HE.hello), `ل${'َ'.repeat(big)}ا`, `${AR.peace} 1,2.3-4/5 `.repeat(big / 16), `${'['.repeat(100)}${HE.hello} a 1 ${AR.book}${']'.repeat(100)} `.repeat(1000)];
    let worst = 0; for (const l of lines) { const t = Date.now(); const out = page(l); worst = Math.max(worst, Date.now() - t); if ([...out].length > [...l].length) worst = 1e9; }
    ok(worst < 4000, `lines of 300,000 characters built to be slow (one word without end, brackets never closed, brackets closed before they open, 300,000 marks on one letter): each is ordered in step with its length (the slowest ${worst} ms, all in ${Date.now() - t0} ms)`, `${worst} ms`);
  }
}
{
  // In the PDF writer itself.
  const { Pdf } = await part('lib/pdf.js'); const { pdfFonts } = await part('lib/config.js'); const fonts = pdfFonts();
  const pdf = new Pdf({ regular: fonts.regular, bold: fonts.bold });
  if (!pdf.embedded || pdf.faces.regular.char(0x5e9).g === 0 || pdf.faces.regular.char(0x633).g === 0) console.log('  (this computer has no font with Hebrew and Arabic letters: the checks on the page are left out)');
  else {
    const plain = 'English only: nothing changes here (2026). Português. 見積書';
    ok(pdf.wrap(plain, 400).join('|') === plain, 'a line without such letters is wrapped and drawn exactly as before');
    const place = (text) => { pdf.page.ops.length = 0; pdf.paragraph(text, { size: 10 }); return pdf.page.ops.filter((o) => / Td /.test(o)).map((o) => Number((/ Tf ([\d.]+) [\d.]+ Td /.exec(o) || [0, 0])[1])); };
    const heX = place(`${HE.hello} ${HE.world}`); const enX = place(LINE.hebrewInside);
    ok(heX.length === 1 && heX[0] > 400 && enX[0] === 54, 'a paragraph that runs from right to left stands against the right edge of the page; an English paragraph with a Hebrew word in it stays at the left', `${heX.join(' ')} | ${enX.join(' ')}`);
    const long = Array.from({ length: 60 }, (_, i) => (i === 0 ? HE.price : i === 59 ? HE.world : i % 7 === 3 ? `${1000 + i}` : HE.hello)).join(' ');
    const lines = pdf.wrap(long, 300).map((l) => l.replace('', ''));
    ok(lines.length >= 3 && lines[0].endsWith(rev(HE.price)) && lines[lines.length - 1].startsWith(rev(HE.world)) && lines.every((l) => pdf.faces.regular.width(l, 10) <= 300) && lines.join(' ').includes('1003'), 'a long paragraph is broken into lines in the order it is read: its first word stands at the right end of the first line, its last at the left end of the last, and no line is wider than the page', `${lines.length} lines`);
    const bytes = (() => { const p2 = new Pdf({ regular: fonts.regular, bold: fonts.bold }); p2.paragraph(`${AR.peace} ${AR.onYou}`); return p2.toBuffer().toString('latin1'); })();
    let maps = ''; for (const m of bytes.matchAll(/stream\n([\s\S]*?)\nendstream/g)) { try { maps += zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { /* not a packed piece */ } }
    ok(/<[0-9A-F]{4}> <06270644>/.test(maps) && /<[0-9A-F]{4}> <0633>/.test(maps) && !/<[0-9A-F]{4}> <FE[0-9A-F]{2}>/.test(maps), 'for text copied out of the PDF, a shaped Arabic letter is noted as the letter it is, and the sign for lam with alef as its two letters');
  }
}

console.log('D. Right-to-left text through the connector');
{
  const text = [LINE.hebrew, LINE.arabic, LINE.arabicAmount, LINE.latinInside, LINE.hebrewInside, 'Plain English line with 42.'].join('\n');
  await addWith(made, { id: 8101, subject: `${HE.doc} 77 - Contract`, text, attachments: [] });
  const s2 = await start(made, { MAILFILES_PREFLIGHT_GATE: 'off' });
  const r = await s2.call('mail_export_messages', { ids: [8101], format: 'pdf', to: 'Documents', new_folder: 'rtl' });
  const made2 = file('rtl', /\.pdf$/); const a = made2 ? await look(made2) : { text: '', pictures: [] };
  const fontsHave = !/could not be drawn|no font/i.test(r);
  ok(Boolean(made2) && !/could NOT be exported/.test(r), 'a message in Hebrew and Arabic is exported as a PDF', r.slice(0, 300));
  if (!fontsHave) console.log('  (this computer has no font with these letters: what a reader gets back from the PDF is not judged)');
  else {
    // Another program reads the PDF (the PDF library that reads attachments). It gives back the lines as they
    // were written, which it can only do if they stand on the page in the right order.
    const got = a.text.split('\n').map((l) => l.trim());
    ok(got.includes(LINE.hebrew) && got.includes(LINE.arabic) && got.includes(LINE.hebrewInside) && got.includes(LINE.latinInside) && got.includes('Plain English line with 42.'), 'read back out of the PDF by another program, the Hebrew, Arabic and mixed lines are the lines that were written, amount and date in place', got.slice(0, 12).join(' | '));
  }
  await s2.stop();
}
done();
