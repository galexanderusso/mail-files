// Builds a small made-up Mail store in a scratch folder: an index in the layout Mail uses, message files, messages
// stored in parts with their attachments apart, and a list of accounts. The self-check and the tests work on this
// store, never on the real one. Every name and address in it is invented.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDatabase } from '../lib/store.js';
import { encodeBase64Lines, encodeQuotedPrintable } from '../lib/mime.js';
import { makePdf, makeDocx, makeXlsx, makePicture } from './make-docs.js';

const ACC_A = 'A1B2C3D4-1111-4AAA-8AAA-000000000001'; // "Alder Works", IMAP
const ACC_B = 'B1B2C3D4-2222-4BBB-8BBB-000000000002'; // "Personal", Exchange
const ACC_C = 'C1B2C3D4-3333-4CCC-8CCC-000000000003'; // "Old ERP", switched off in Mail
const ME_A = 'g.tester@alderworks.example';
const ME_B = 'g.tester@personal.example';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const day = (iso) => Math.floor(Date.parse(iso) / 1000);

const needsWord = (s) => /[^\x20-\x7e]/.test(s);
const word = (s) => (needsWord(s) ? `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=` : s);
const addr = (a) => (Array.isArray(a) ? `${needsWord(a[0]) ? word(a[0]) : /[,"]/.test(a[0]) ? `"${a[0]}"` : a[0]} <${a[1]}>` : a);
const addrList = (l) => l.map(addr).join(', ');
const rfcDate = (iso) => new Date(iso).toUTCString().replace('GMT', '+0000');

// Real documents among the attachments, each with a word that stands nowhere else in the store, so that the
// self-check can show that words inside attachments are found: a PDF, a Word file, an Excel file, a PDF that Mail
// keeps apart from its message, and a PDF with a page but no text (what a scan is to a reader).
const DOCS = {
  'Settlement draft v2.pdf': makePdf([['Settlement draft, version 2', 'Clause 7: either side may end the agreement with 90 days notice.', 'A word that stands only inside this attachment: GOSHAWK-PDF']]),
  'Engagement letter.docx': makeDocx(['Engagement letter', 'Our fees are charged by the hour. Honor\u00e1rios por hora.', 'A word that stands only inside this attachment: GOSHAWK-WORD']),
  'mitsumori.xlsx': makeXlsx([['Item', 'Quantity', 'Price'], ['Bearing 6204', 40, 3.75], ['GOSHAWK-SHEET', 1, 99]]),
  'Invoice 2026-044.pdf': makePdf([['Invoice 2026-044', 'Amount due: 1,250.00', 'A word that stands only inside this attachment: GOSHAWK-APART']], { pack: true }),
  'scan 0001.pdf': makePdf([{ stream: '0.9 g 50 50 400 600 re f' }]),
  'logo.png': makePicture(48, 32), // a real picture, shown inside its message: it comes into the PDF of that message
};

// A pretend PDF, picture or other file: fixed bytes, different for every name. (Not a real file of its kind: to a
// reader of documents it is a damaged one.)
function fileBytes(name, size = 3000) {
  if (DOCS[name]) return DOCS[name];
  const out = Buffer.alloc(size); let seed = crypto.createHash('md5').update(name).digest();
  for (let i = 0; i < size; i += 16) { seed = crypto.createHash('md5').update(seed).digest(); seed.copy(out, i, 0, Math.min(16, size - i)); }
  const head = /\.pdf$/i.test(name) ? '%PDF-1.4\n' : /\.png$/i.test(name) ? '\x89PNG\r\n\x1a\n' : /\.(xlsx|docx|zip)$/i.test(name) ? 'PK\x03\x04' : '';
  Buffer.from(head, 'latin1').copy(out, 0);
  return out;
}

// One message as it travels: headers and parts. `strip` names the attachments (by position) whose content Mail has
// taken out and keeps apart; those parts keep their headers, gain Mail's own line and have an empty body.
// (An attachment may ask for lines of another length than the connector's own encoder writes: `wrap`.)
export function buildMessage(spec, strip = new Set()) {
  const eol = spec.eol || '\n';
  const lines = [];
  const h = (name, value) => { if (value !== undefined && value !== null && value !== '') lines.push(`${name}: ${value}`); };
  h('From', spec.rawFrom || addr(spec.from));
  h('To', addrList(spec.to || []));
  if (spec.cc && spec.cc.length) h('Cc', addrList(spec.cc));
  h('Subject', spec.rawSubject || word((spec.prefix || '') + spec.subject));
  h('Date', rfcDate(spec.date));
  h('Message-ID', `<${spec.messageId}>`);
  if (spec.inReplyTo) { h('In-Reply-To', `<${spec.inReplyTo}>`); h('References', `<${spec.inReplyTo}>`); }
  h('MIME-Version', '1.0');
  const charset = spec.charset || 'utf-8';
  const textPart = (subtype, text) => {
    const bytes = charset === 'utf-8' ? Buffer.from(text, 'utf8') : Buffer.from(text, 'latin1');
    const plainAscii = !/[^\x00-\x7e]/.test(text) && text.split('\n').every((l) => l.length < 900);
    const enc = spec.textEncoding || (plainAscii ? '7bit' : charset === 'utf-8' && spec.base64Text ? 'base64' : 'quoted-printable');
    const body = enc === '7bit' ? text.replace(/\n/g, eol) : enc === 'base64' ? encodeBase64Lines(bytes, eol).replace(/\r?\n$/, '') : encodeQuotedPrintable(Buffer.from(bytes.toString('latin1').replace(/\n/g, '\r\n'), 'latin1'), eol);
    return { head: [`Content-Type: text/${subtype}; charset=${charset}`, `Content-Transfer-Encoding: ${enc}`], body };
  };
  const attPart = (a, i) => {
    const type = a.type || 'application/octet-stream';
    const nameParam = a.name == null ? '' : a.rfc2231 ? `; name*=utf-8''${encodeURIComponent(a.name)}` : `; name="${word(a.name)}"`;
    const fileParam = a.name == null ? '' : a.rfc2231 ? `; filename*=utf-8''${encodeURIComponent(a.name)}` : `; filename="${word(a.name)}"`;
    const enc = a.encoding || 'base64';
    const head = [`Content-Type: ${type}${nameParam}`, `Content-Disposition: ${a.inline ? 'inline' : 'attachment'}${fileParam}`, `Content-Transfer-Encoding: ${enc}`];
    if (a.cid) head.push(`Content-ID: <${a.cid}>`);
    const encoded = enc === 'base64' && a.wrap ? a.bytes.toString('base64').replace(new RegExp(`(.{${a.wrap}})(?=.)`, 'g'), `$1${eol}`) : enc === 'base64' ? encodeBase64Lines(a.bytes, eol).replace(/\r?\n$/, '') : enc === 'quoted-printable' ? encodeQuotedPrintable(a.bytes, eol) : a.bytes.toString('latin1');
    if (strip.has(i)) { head.push(`X-Apple-Content-Length: ${encoded.length}`); return { head, body: '' }; }
    return { head, body: encoded };
  };
  const multi = (subtype, parts, tag) => {
    const b = `=_${tag}_${crypto.createHash('md5').update(spec.messageId + tag).digest('hex').slice(0, 16)}`;
    const body = parts.map((p) => `--${b}${eol}${p.head.join(eol)}${eol}${eol}${p.body}`).join(eol) + `${eol}--${b}--`;
    return { head: [`Content-Type: multipart/${subtype}; boundary="${b}"`], body };
  };
  const atts = (spec.attachments || []).map(attPart);
  let top;
  if (spec.onlyAttachment) top = atts[0];
  else {
    const texts = [];
    if (spec.text != null) texts.push(textPart('plain', spec.text));
    if (spec.html != null) texts.push(textPart('html', spec.html));
    const bodyPart = texts.length === 2 ? multi('alternative', texts, 'alt') : texts[0];
    top = atts.length ? multi('mixed', [bodyPart, ...atts], 'mix') : bodyPart;
  }
  return Buffer.from(lines.concat(top.head).join(eol) + eol + eol + top.body + eol, 'latin1');
}

// The number Mail gives each part: 1, 2, 3 for the parts of the message, 1.1 and 1.2 inside part 1.
function partNumbers(spec) {
  if (spec.onlyAttachment) return ['1'];
  return (spec.attachments || []).map((a, i) => String(i + 2));
}

function messageSpecs() {
  const marta = ['Marta Lindqvist', 'marta@lindqvist-law.example'];
  const jonas = ['Jonas Åberg', 'jonas.aberg@lindqvist-law.example'];
  const harbour = ['Priya Raman', 'p.raman@harbour-legal.example'];
  const clerk = ['Harbour Legal Clerks', 'clerks@uk.harbour-legal.example'];
  const meA = ['G Tester', ME_A]; const meB = ['G Tester', ME_B];
  const list = [];
  const add = (s) => { list.push(s); return s; };
  // A correspondence with two law firms, across both accounts, sent and received, in two threads.
  add({ id: 101, box: 'A/INBOX', conv: 9001, from: marta, to: [meA], subject: 'Draft settlement terms', date: '2026-03-02T09:15:00Z', messageId: 'm101@lindqvist-law.example', text: 'Dear Mr Tester,\n\nPlease find our first draft of the settlement terms below.\nThe keyword for this message is HERON-ALPHA.\n\nKind regards,\nMarta Lindqvist' });
  add({ id: 102, box: 'A/Sent Messages', conv: 9001, from: meA, to: [marta], cc: [jonas], subject: 'Draft settlement terms', prefix: 'Re: ', date: '2026-03-02T11:40:00Z', messageId: 'm102@alderworks.example', inReplyTo: 'm101@lindqvist-law.example', read: true, text: 'Dear Marta,\n\nThank you. Clause 4 needs a second look: HERON-BRAVO.\n\n> Please find our first draft of the settlement terms below.\n\nG Tester' });
  add({ id: 1204, box: 'A/INBOX', conv: 9001, from: marta, to: [meA], cc: [jonas], subject: 'Draft settlement terms', prefix: 'Re: ', date: '2026-03-03T08:05:00Z', messageId: 'm1204@lindqvist-law.example', inReplyTo: 'm102@alderworks.example', flagged: true, text: 'Revised draft attached. HERON-CHARLIE.', attachments: [{ name: 'Settlement draft v2.pdf', type: 'application/pdf', bytes: fileBytes('Settlement draft v2.pdf', 5200) }] });
  add({ id: 15021, box: 'A/INBOX', conv: 9001, from: jonas, to: [meA], cc: [marta], subject: 'Draft settlement terms', prefix: 'RE: ', date: '2026-03-04T16:22:00Z', messageId: 'm15021@lindqvist-law.example', read: false, partial: [0, 1],
    text: 'Two documents attached, stored apart by Mail. HERON-DELTA.', html: '<html><body><p>Two documents attached, stored apart by Mail. <b>HERON-DELTA</b>.</p><p><img src="cid:logo15021"></p></body></html>',
    attachments: [{ name: 'Relatório ação.pdf', diskName: 'Relatório ação.pdf'.normalize('NFD'), type: 'application/pdf', bytes: fileBytes('Relatorio acao.pdf', 9100) }, { name: 'logo.png', type: 'image/png', inline: true, cid: 'logo15021', bytes: fileBytes('logo.png', 1800) }] });
  add({ id: 201, box: 'B/INBOX', conv: 9002, from: harbour, to: [meB], cc: [clerk], subject: 'Engagement letter', date: '2026-04-10T10:00:00Z', messageId: 'm201@harbour-legal.example', read: true, html: '<html><head><style>p{margin:0}</style></head><body><p>Dear Mr Tester,</p><p>Our engagement letter is <a href="https://harbour-legal.example/letters/77">on our portal</a> &amp; attached. Keyword: OSPREY&#8209;ONE.</p><blockquote><p>Earlier you wrote: &ldquo;please send it&rdquo;</p></blockquote><p>Kind regards,<br>Priya Raman</p></body></html>',
    attachments: [{ name: 'Engagement letter.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: fileBytes('Engagement letter.docx', 4096) }] });
  add({ id: 202, box: 'B/Sent Items', conv: 9002, from: meB, to: [harbour], subject: 'Engagement letter', prefix: 'Re: ', date: '2026-04-11T07:30:00Z', messageId: 'm202@personal.example', inReplyTo: 'm201@harbour-legal.example', read: true, text: 'Signed copy to follow. OSPREY-TWO.' });
  add({ id: 203, box: 'B/INBOX', conv: 9003, from: clerk, to: [meB, meA], subject: 'Invoice 2026-044', date: '2026-05-20T13:00:00Z', messageId: 'm203@uk.harbour-legal.example', text: 'Invoice attached. OSPREY-THREE.', partial: [0], attachments: [{ name: 'Invoice 2026-044.pdf', type: 'application/pdf', bytes: fileBytes('Invoice 2026-044.pdf', 7000) }] });
  // Languages and character sets.
  add({ id: 301, box: 'A/INBOX', conv: 9010, from: ['João Conceição', 'joao@fornecedor.example'], to: [meA], subject: 'Orçamento para a reunião de março', date: '2026-02-11T12:00:00Z', messageId: 'm301@fornecedor.example', charset: 'iso-8859-1', text: 'Olá,\n\nSegue o orçamento revisado. Atenção à cláusula de rescisão.\nPalavra-chave: TUCANO.\n\nAbraço,\nJoão' });
  add({ id: 302, box: 'A/INBOX', conv: 9011, from: ['田中 太郎', 'tanaka@nihon.example'], to: [meA], subject: '見積書の送付について', date: '2026-02-12T03:00:00Z', messageId: 'm302@nihon.example', base64Text: true, text: 'お世話になっております。見積書を添付いたします。\nKeyword: SAKURA.', attachments: [{ name: '見積書 2026.xlsx', rfc2231: true, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: fileBytes('mitsumori.xlsx', 2500) }] });
  add({ id: 303, box: 'A/INBOX', conv: 9012, from: ['Ольга Иванова', 'olga@sever.example'], to: [meA], subject: 'Договор поставки', date: '2026-02-13T06:30:00Z', messageId: 'm303@sever.example', text: 'Добрый день!\nНаправляю договор. Keyword: BEREZA.\nΕυχαριστώ, Ольга' });
  add({ id: 304, box: 'A/INBOX', conv: 9013, rawFrom: Buffer.from('José Peña <jose@raw8bit.example>', 'utf8').toString('latin1'), from: ['José Peña', 'jose@raw8bit.example'], to: [meA], rawSubject: Buffer.from('Año nuevo sin codificar', 'utf8').toString('latin1'), subject: 'Año nuevo sin codificar', date: '2026-01-05T09:00:00Z', messageId: 'm304@raw8bit.example', eol: '\r\n', text: 'Feliz año. Keyword: CONDOR.' });
  // Things that are not on this Mac, or only partly.
  add({ id: 401, box: 'B/INBOX', conv: 9020, from: ['Remote Sender', 'remote@elsewhere.example'], to: [meB], subject: 'Never downloaded', date: '2026-06-01T10:00:00Z', messageId: 'm401@elsewhere.example', noFile: true, text: 'unused', attachments: [{ name: 'far away.pdf', type: 'application/pdf', bytes: fileBytes('far away.pdf') }] });
  add({ id: 402, box: 'B/INBOX', conv: 9021, from: ['Half Here', 'half@elsewhere.example'], to: [meB], subject: 'One attachment missing', date: '2026-06-02T10:00:00Z', messageId: 'm402@elsewhere.example', partial: [0, 1], notOnDisk: [1], text: 'Two attachments, one was never downloaded. Keyword: MAGPIE.', attachments: [{ name: 'present.pdf', type: 'application/pdf', bytes: fileBytes('present.pdf', 2100) }, { name: 'absent.pdf', type: 'application/pdf', bytes: fileBytes('absent.pdf', 2200) }] });
  // Odd shapes.
  add({ id: 501, box: 'A/INBOX', conv: 9030, from: ['Scanner', 'scanner@alderworks.example'], to: [meA], subject: 'Scan from the copier', date: '2026-06-10T10:00:00Z', messageId: 'm501@alderworks.example', onlyAttachment: true, partial: [0], attachments: [{ name: 'scan 0001.pdf', type: 'application/pdf', bytes: fileBytes('scan 0001.pdf', 6400) }] });
  add({ id: 502, box: 'A/INBOX', conv: 9031, from: ['Tricky', 'tricky@elsewhere.example'], to: [meA], subject: 'A name that tries to leave its folder', date: '2026-06-11T10:00:00Z', messageId: 'm502@elsewhere.example', text: 'See attachment.', attachments: [{ name: '../../outside/evil.txt', type: 'text/plain', bytes: Buffer.from('harmless content\n') }, { name: null, type: 'image/png', bytes: fileBytes('nameless.png', 900) }] });
  add({ id: 503, box: 'A/INBOX', conv: 9032, from: ['Off By One', 'count@elsewhere.example'], to: [meA], subject: 'Length on the first line is short', date: '2026-06-12T10:00:00Z', messageId: 'm503@elsewhere.example', shortCount: true, text: 'The file says one byte less than it holds. Keyword: WREN.' });
  add({ id: 504, box: 'A/Clients/Açaí Projekt', conv: 9033, from: ['Lena Köhler', 'lena@acai-projekt.example'], to: [meA], subject: 'Zwischenstand: Größenänderung', date: '2026-07-01T10:00:00Z', messageId: 'm504@acai-projekt.example', text: 'Der Zwischenstand ist beigefügt. Keyword: STORCH.' });
  add({ id: 159566, box: 'A/Archive', conv: 9034, from: marta, to: [meA], subject: 'Old matter closed', date: '2025-11-20T10:00:00Z', messageId: 'm159566@lindqvist-law.example', read: true, text: 'The 2025 matter is closed. Keyword: HERON-ECHO.' });
  // Places that are left out unless asked for.
  add({ id: 601, box: 'A/Deleted Messages', conv: 9040, from: marta, to: [meA], subject: 'Sent by mistake', date: '2026-03-05T10:00:00Z', messageId: 'm601@lindqvist-law.example', text: 'Please ignore. Keyword: HERON-TRASH.' });
  add({ id: 602, box: 'A/Junk', conv: 9041, from: ['Winner', 'prize@spam.example'], to: [meA], subject: 'You have won', date: '2026-03-06T10:00:00Z', messageId: 'm602@spam.example', text: 'Claim now. Keyword: SPAMWORD.' });
  add({ id: 603, box: 'A/Drafts', conv: 9042, from: meA, to: [marta], subject: 'Unfinished reply', date: '2026-03-07T10:00:00Z', messageId: 'm603@alderworks.example', text: 'Dear Marta, ... Keyword: HERON-DRAFT.' });
  add({ id: 604, box: 'A/INBOX', conv: 9043, from: marta, to: [meA], subject: 'Marked as deleted', date: '2026-03-08T10:00:00Z', messageId: 'm604@lindqvist-law.example', deleted: true, text: 'Keyword: HERON-GONE.' });
  add({ id: 701, box: 'C/INBOX', conv: 9050, from: ['ERP Robot', 'robot@old-erp.example'], to: [['G Tester', 'g.tester@old-erp.example']], subject: 'Nightly report', date: '2026-01-15T02:00:00Z', messageId: 'm701@old-erp.example', text: 'Keyword: ERPWORD. From marta@lindqvist-law.example forwarded.' });
  add({ id: 702, box: 'C/INBOX', conv: 9051, from: marta, to: [['G Tester', 'g.tester@old-erp.example']], subject: 'To the switched-off account', date: '2026-01-16T02:00:00Z', messageId: 'm702@lindqvist-law.example', text: 'Keyword: HERON-OFF.' });
  // A crowd of ordinary messages, for counts and for lists that go over several pages.
  for (let i = 0; i < 120; i++) {
    const id = 2000 + i * 37;
    add({ id, box: i % 3 === 0 ? 'B/INBOX' : 'A/INBOX', conv: 20000 + i, from: ['Weekly Digest', 'digest@newsletter.example'], to: [i % 3 === 0 ? meB : meA], subject: `Digest number ${i + 1}`, date: new Date(Date.parse('2026-08-01T06:00:00Z') + i * 3600_000 * 5).toISOString(), messageId: `d${id}@newsletter.example`, read: i % 4 !== 0, text: `Digest ${i + 1}. Filler text about weather and gardens. Keyword: FILLER${i + 1}.` });
  }
  return list;
}

const BOXES = {
  'A/INBOX': `imap://${ACC_A}/INBOX`, 'A/Sent Messages': `imap://${ACC_A}/Sent%20Messages`, 'A/Drafts': `imap://${ACC_A}/Drafts`,
  'A/Deleted Messages': `imap://${ACC_A}/Deleted%20Messages`, 'A/Junk': `imap://${ACC_A}/Junk`, 'A/Archive': `imap://${ACC_A}/Archive`,
  'A/Clients': `imap://${ACC_A}/Clients`, 'A/Clients/Açaí Projekt': `imap://${ACC_A}/Clients/${encodeURIComponent('Açaí Projekt')}`,
  'B/INBOX': `ews://${ACC_B}/INBOX`, 'B/Sent Items': `ews://${ACC_B}/Sent%20Items`, 'B/Deleted Items': `ews://${ACC_B}/Deleted%20Items`, 'B/Junk Email': `ews://${ACC_B}/Junk%20Email`,
  'C/INBOX': `imap://${ACC_C}/INBOX`,
};
const ACCOUNT_OF = { A: ACC_A, B: ACC_B, C: ACC_C };

// layout: 'current' (as on recent macOS), 'older' (read and flagged as bits, dates counted from 2001, other
// column names) or 'unknown' (a table the connector needs is missing).
export function makeStore(base, { layout = 'current', wal = true, accounts = true } = {}) {
  const mailFolder = path.join(base, 'Library', 'Mail');
  const vdir = path.join(mailFolder, 'V10');
  const accountsFile = path.join(base, 'Library', 'Accounts', 'Accounts4.sqlite');
  fs.rmSync(path.join(base, 'Library'), { recursive: true, force: true });
  fs.mkdirSync(path.join(vdir, 'MailData'), { recursive: true });
  fs.mkdirSync(path.join(mailFolder, 'V2', 'MailData'), { recursive: true }); // an empty folder left by an old version
  fs.mkdirSync(path.dirname(accountsFile), { recursive: true });
  const older = layout === 'older';
  const epoch = older ? 978307200 : 0;
  const db = openDatabase(path.join(vdir, 'MailData', 'Envelope Index'));
  db.exec(wal ? 'PRAGMA journal_mode = WAL' : 'PRAGMA journal_mode = DELETE');
  db.exec(`
    CREATE TABLE subjects (ROWID INTEGER PRIMARY KEY, subject TEXT COLLATE RTRIM, normalized_subject TEXT);
    CREATE TABLE addresses (ROWID INTEGER PRIMARY KEY, address TEXT COLLATE NOCASE, comment TEXT, UNIQUE(address, comment));
    CREATE TABLE mailboxes (ROWID INTEGER PRIMARY KEY, url TEXT UNIQUE, total_count INTEGER DEFAULT 0, unread_count INTEGER DEFAULT 0, deleted_count INTEGER DEFAULT 0, source INTEGER);
    CREATE TABLE recipients (ROWID INTEGER PRIMARY KEY, ${older ? 'message_id' : 'message'} INTEGER NOT NULL, address INTEGER NOT NULL, type INTEGER, position INTEGER);
    CREATE TABLE attachments (ROWID INTEGER PRIMARY KEY, ${older ? 'message_id' : 'message'} INTEGER NOT NULL, attachment_id TEXT, name TEXT);
    CREATE TABLE message_global_data (ROWID INTEGER PRIMARY KEY, message_id INTEGER, follow_up_start_date INTEGER, message_id_header TEXT, download_state INTEGER);
    CREATE TABLE summaries (ROWID INTEGER PRIMARY KEY, summary TEXT);
    CREATE TABLE labels (message_id INTEGER NOT NULL, mailbox_id INTEGER NOT NULL, PRIMARY KEY(message_id, mailbox_id)) WITHOUT ROWID;
    CREATE TABLE properties (ROWID INTEGER PRIMARY KEY, key TEXT, value TEXT);
    CREATE TABLE messages (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL DEFAULT 0, global_message_id INTEGER NOT NULL DEFAULT 0, remote_id INTEGER, document_id TEXT,
      sender INTEGER, subject_prefix TEXT, subject INTEGER NOT NULL, summary INTEGER, date_sent INTEGER, date_received INTEGER, mailbox INTEGER NOT NULL, remote_mailbox INTEGER,
      flags INTEGER NOT NULL DEFAULT 0, ${older ? '' : 'read INTEGER NOT NULL DEFAULT 0, flagged INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0,'} size INTEGER NOT NULL DEFAULT 0,
      conversation_id INTEGER NOT NULL DEFAULT 0, date_last_viewed INTEGER, list_id_hash INTEGER, unsubscribe_type INTEGER, searchable_message INTEGER, display_date INTEGER, color TEXT, type INTEGER, flag_color INTEGER, is_urgent INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX messages_mailbox ON messages(mailbox, date_received);
    CREATE INDEX messages_sender ON messages(sender);
    CREATE INDEX recipients_address ON recipients(address);
    CREATE INDEX recipients_message ON recipients(${older ? 'message_id' : 'message'});
  `);
  if (layout === 'unknown') db.exec('DROP TABLE subjects');
  const boxId = new Map();
  const insBox = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
  for (const [key, url] of Object.entries(BOXES)) boxId.set(key, Number(insBox.run(url).lastInsertRowid));
  // For every folder of an Exchange account Mail keeps the server's own identifier of that folder, in a table of
  // its own. (A mailbox that a script made on such an account had no row here: findings 18 and 19 of the tests
  // on real mail.) The older layout is made without the table.
  if (!older && layout !== 'unknown') {
    db.exec('CREATE TABLE ews_folders (ROWID INTEGER PRIMARY KEY, folder_id TEXT, mailbox_id INTEGER, sync_state TEXT)');
    const insFolder = db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)');
    for (const [key, url] of Object.entries(BOXES)) if (url.startsWith('ews://')) insFolder.run(`AAMkAG-made-up-${boxId.get(key)}`, boxId.get(key), 'made-up-sync-state');
  }
  const subjectId = new Map(); const addressId = new Map();
  const subj = (s) => { if (!subjectId.has(s)) subjectId.set(s, layout === 'unknown' ? subjectId.size + 1 : Number(db.prepare('INSERT INTO subjects (subject) VALUES (?)').run(s).lastInsertRowid)); return subjectId.get(s); };
  const adr = (a) => { const k = `${a[1]}\n${a[0]}`; if (!addressId.has(k)) addressId.set(k, Number(db.prepare('INSERT INTO addresses (address, comment) VALUES (?, ?)').run(a[1], a[0]).lastInsertRowid)); return addressId.get(k); };
  const msgTable = older ? 'message_id' : 'message';
  const facts = { messages: [], accounts: { A: ACC_A, B: ACC_B, C: ACC_C }, me: { A: ME_A, B: ME_B } };

  db.exec('BEGIN');
  for (const spec of messageSpecs()) {
    const [accKey, ...boxPath] = spec.box.split('/');
    const full = buildMessage(spec);
    const strip = new Set(spec.partial || []);
    const stored = strip.size ? buildMessage(spec, strip) : full;
    const received = day(spec.date) + 42 - epoch; const sent = day(spec.date) - epoch;
    const flags = (spec.read ? 1 : 0) | (spec.deleted ? 2 : 0) | (spec.flagged ? 16 : 0) | (((spec.attachments || []).length & 63) << 10) | (spec.flagged ? 2 ** 39 : 0);
    const global = Number(db.prepare('INSERT INTO message_global_data (message_id, message_id_header) VALUES (?, ?)').run(BigInt.asIntN(64, BigInt(`0x${sha(spec.messageId).slice(0, 16)}`)), `<${spec.messageId}>`).lastInsertRowid);
    const colsExtra = older ? '' : ', read, flagged, deleted';
    const valsExtra = older ? '' : ', ?, ?, ?';
    const args = [spec.id, BigInt.asIntN(64, BigInt(`0x${sha(spec.messageId).slice(0, 16)}`)), global, adr(spec.from), spec.prefix || '', subj(spec.subject), sent, received, boxId.get(spec.box), flags, full.length, BigInt('7000000000000000000') + BigInt(spec.conv)];
    if (!older) args.push(spec.read ? 1 : 0, spec.flagged ? 1 : 0, spec.deleted ? 1 : 0);
    db.prepare(`INSERT INTO messages (ROWID, message_id, global_message_id, sender, subject_prefix, subject, date_sent, date_received, mailbox, flags, size, conversation_id${colsExtra}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${valsExtra})`).run(...args);
    (spec.to || []).forEach((a, i) => db.prepare(`INSERT INTO recipients (${msgTable}, address, type, position) VALUES (?, ?, 0, ?)`).run(spec.id, adr(a), i));
    (spec.cc || []).forEach((a, i) => db.prepare(`INSERT INTO recipients (${msgTable}, address, type, position) VALUES (?, ?, 1, ?)`).run(spec.id, adr(a), i));
    const numbers = partNumbers(spec);
    (spec.attachments || []).forEach((a, i) => db.prepare(`INSERT INTO attachments (${msgTable}, attachment_id, name) VALUES (?, ?, ?)`).run(spec.id, numbers[i], a.name == null ? 'Mail Attachment.png' : a.name));
    // The files.
    const shard = Math.floor(spec.id / 1000) > 0 ? String(Math.floor(spec.id / 1000)).split('').reverse() : [];
    const data = path.join(vdir, ACCOUNT_OF[accKey], ...boxPath.map((s) => `${s}.mbox`), `5E0D1A7A-0000-4000-8000-${String(boxId.get(spec.box)).padStart(12, '0')}`, 'Data', ...shard);
    if (!spec.noFile) {
      fs.mkdirSync(path.join(data, 'Messages'), { recursive: true });
      const notes = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n\t<key>date-received</key>\n\t<integer>${day(spec.date) + 42}</integer>\n\t<key>flags</key>\n\t<integer>${flags}</integer>\n\t<key>remote-id</key>\n\t<string>${spec.id}</string>\n</dict>\n</plist>\n`;
      const count = stored.length - (spec.shortCount ? 1 : 0);
      fs.writeFileSync(path.join(data, 'Messages', `${spec.id}${strip.size ? '.partial' : ''}.emlx`), Buffer.concat([Buffer.from(`${count}${spec.id % 2 ? '' : '   '}\n`), stored, Buffer.from(notes)]));
      for (const i of strip) {
        if ((spec.notOnDisk || []).includes(i)) continue;
        const a = spec.attachments[i];
        const dir = path.join(data, 'Attachments', String(spec.id), numbers[i]);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, a.diskName || a.name || 'Mail Attachment.png'), a.bytes);
        if (i === 0) fs.writeFileSync(path.join(dir, '.DS_Store'), 'x');
      }
    }
    facts.messages.push({
      id: spec.id, box: spec.box, subject: (spec.prefix || '') + spec.subject, from: spec.from[1], fromName: spec.from[0], date: spec.date, messageId: spec.messageId, conv: spec.conv,
      noFile: Boolean(spec.noFile), partial: strip.size > 0, sha: sha(full), size: full.length, eol: spec.eol || '\n',
      attachments: (spec.attachments || []).map((a, i) => ({ name: a.name, part: numbers[i], sha: sha(a.bytes), size: a.bytes.length, onDisk: !spec.noFile && !(spec.notOnDisk || []).includes(i) })),
    });
  }
  // What Mail itself would show as the size of each mailbox.
  for (const [key, id] of boxId) {
    const mine = facts.messages.filter((m) => m.box === key);
    const specs = messageSpecs().filter((s) => s.box === key);
    db.prepare('UPDATE mailboxes SET total_count = ?, unread_count = ? WHERE ROWID = ?').run(mine.length, specs.filter((s) => !s.read && !s.deleted).length, id);
  }
  db.exec('COMMIT');
  if (!wal) db.exec('PRAGMA wal_checkpoint');
  db.close(); // (in WAL mode the journal is folded in at this point; a test that wants a live journal writes afterwards)

  if (accounts) {
    const adb = openDatabase(accountsFile);
    adb.exec(`
      CREATE TABLE ZACCOUNT (Z_PK INTEGER PRIMARY KEY, ZACTIVE INTEGER, ZPARENTACCOUNT INTEGER, ZACCOUNTTYPE INTEGER, ZIDENTIFIER TEXT, ZACCOUNTDESCRIPTION TEXT, ZUSERNAME TEXT);
      CREATE TABLE ZDATACLASS (Z_PK INTEGER PRIMARY KEY, ZNAME TEXT);
      CREATE TABLE Z_2ENABLEDDATACLASSES (Z_2ENABLEDACCOUNTS INTEGER, Z_4ENABLEDDATACLASSES INTEGER);
      INSERT INTO ZDATACLASS VALUES (1, 'com.apple.Dataclass.Contacts'), (2, 'com.apple.Dataclass.Mail'), (3, 'com.apple.Dataclass.Calendars');
      INSERT INTO ZACCOUNT VALUES (1, 1, NULL, 5, 'PARENT-A', 'Alder Works', '${ME_A}'), (2, 1, 1, 7, '${ACC_A}', NULL, NULL);
      INSERT INTO ZACCOUNT VALUES (3, 1, NULL, 9, '${ACC_B}', 'Personal', '${ME_B}');
      INSERT INTO ZACCOUNT VALUES (4, 1, NULL, 7, '${ACC_C}', 'Old ERP', 'g.tester@old-erp.example');
      INSERT INTO Z_2ENABLEDDATACLASSES VALUES (1, 2), (1, 1), (3, 2), (4, 3);
    `);
    adb.close();
  }
  return { base, mailFolder, vdir, accountsFile, indexFile: path.join(vdir, 'MailData', 'Envelope Index'), facts };
}

// Every file under a folder with its size, time of last change and a fingerprint of its content: taken before and
// after a run to show that nothing in the store was created or changed.
export function fingerprintTree(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out.push(`${path.relative(dir, p)}/`); walk(p); } else { const st = fs.statSync(p, { bigint: true }); out.push(`${path.relative(dir, p)} ${st.size} ${st.mtimeNs} ${sha(fs.readFileSync(p))}`); }
    }
  };
  walk(dir);
  return out;
}
