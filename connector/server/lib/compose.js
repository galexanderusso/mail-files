// The finished message of a draft placed on the server (1.4.0): headers, a plain-text part and a formatted part with
// the same text (Tahoma 15), the attachments, and for a reply the original quoted once. It reads no file and opens no
// connection: it is handed everything and gives back the bytes. It only writes; it never sends. (1.5.0) Also a new version of a
// draft that is there already, from its bytes: changedDraft, below.
// Everything is kept to 7 bits (RFC 2047 words in the headers, quoted-printable text, base64 attachments), so that any
// IMAP server takes it as it is (point 1 of the check of the plan), with CRLF line ends throughout.
import crypto from 'node:crypto';
import { encodeBase64Lines, encodeQuotedPrintable, parseMessage, parseAddresses, describe, partText, header, headerText } from './mime.js';
import { htmlToText } from './htmltext.js';

const EOL = '\r\n';
export const DRAFT_FONT = 'Tahoma';
export const DRAFT_SIZE = 15;

// A header value in RFC 2047 words when it holds anything but plain printable ASCII.
const ascii = (s) => /^[\x20-\x7e]*$/.test(s);
export function encodeWord(s) {
  const text = String(s ?? '');
  if (ascii(text)) return text;
  // Whole characters per word, each word under 75 characters (RFC 2047, 2): about 45 bytes of UTF-8 each.
  const words = []; let chunk = '';
  for (const ch of text) {
    if (Buffer.byteLength(chunk + ch) > 45) { words.push(chunk); chunk = ''; }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join(`${EOL} `);
}
// One person: "Name <address>", the name quoted or encoded as needed. The address is used as given (checked before).
export function person(p) {
  const address = String(p.address || '').trim();
  const name = String(p.name || '').replace(/[\r\n]+/g, ' ').trim();
  if (!name) return address;
  if (!ascii(name)) return `${encodeWord(name)} <${address}>`;
  if (/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]+$/.test(name)) return `${name} <${address}>`;
  return `"${name.replace(/(["\\])/g, '\\$1')}" <${address}>`;
}
const people = (list) => list.map(person).join(`,${EOL} `);

// The date as RFC 5322 writes it, in UTC.
export function mailDate(d = new Date()) {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const two = (n) => String(n).padStart(2, '0');
  return `${day}, ${d.getUTCDate()} ${mon} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`;
}
// A Message-ID of the draft's own, under the domain of the address it is written from.
export function newMessageId(fromAddress) {
  const domain = String(fromAddress || '').split('@')[1] || 'mail-files.invalid';
  return `<${crypto.randomUUID().toUpperCase()}@${domain.replace(/[^A-Za-z0-9.-]/g, '')}>`;
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Plain text as formatted text: each line its own block, an empty line a <br>, in the draft's typeface.
export function textToHtml(text) {
  return String(text).split('\n').map((l) => (l ? `<div>${escapeHtml(l).replace(/ {2}/g, ' &nbsp;')}</div>` : '<div><br></div>')).join('');
}
// What of the original's formatted part goes into the quote: what lies inside its <body>, without scripts, styles of
// the page, forms, or pictures held inside the message (cid:), which are not carried over (as the 1.3.0 route quoted the
// text only). Returns the html and how many pictures were left out.
// (1.4.0-rc.2, point 2) Anyone can write the original's HTML, so it is gone through once, never searched again from
// each opening that has no end: the time grows with its size, not with the square of it. Above QUOTE_HTML_MOST it is
// not used at all: { html: null, tooBig: true }, and the quote is made from the plain text.
export const QUOTE_HTML_MOST = 2 * 1024 * 1024;
const DROP_WHOLE = new Set(['script', 'style', 'head', 'title', 'form', 'iframe', 'object', 'embed']);
const DROP_TAG = new Set(['script', 'style', 'meta', 'link', 'base', 'form', 'input', 'iframe', 'object', 'embed']);
export function quotable(html) {
  const all = String(html || '');
  if (all.length > QUOTE_HTML_MOST) return { html: null, left: 0, tooBig: true };
  const low = all.replace(/[A-Z]+/g, (c) => c.toLowerCase()); // (1.4.0-rc.3) the same text in small letters, of the same length
  // Inside <body>: from the end of the first opening to the last "</body>", each found once.
  let from = 0; let to = all.length;
  const b = low.search(/<body(?![a-z0-9_])/);
  if (b >= 0) { const gt = low.indexOf('>', b); const e = low.lastIndexOf('</body>'); if (gt >= 0 && e > gt) { from = gt + 1; to = e; } }
  // Where each element that goes whole ends ("</script >" and the like), found in one pass, in order.
  const ends = new Map([...DROP_WHOLE].map((n) => [n, []]));
  const endRe = /<\/(script|style|head|title|form|iframe|object|embed)\s*>/g;
  for (let m; (m = endRe.exec(low)) && m.index < to;) ends.get(m[1]).push({ at: m.index, after: m.index + m[0].length });
  const next = new Map([...DROP_WHOLE].map((n) => [n, 0]));
  let out = ''; let i = from; let left = 0; let noMoreGt = false;
  // (1.4.0-rc.3, point 1) The ">" up to which the text behind an "<img" was tested and names no picture of the message: a
  // further "<img" before it lies inside that text, so it names none either and is not tested again.
  let tested = -1;
  const nameRe = /<([a-z][a-z0-9_]*)/y;
  while (i < to) {
    const lt = low.indexOf('<', i);
    if (lt < 0 || lt >= to) { out += all.slice(i, to); break; }
    out += all.slice(i, lt);
    nameRe.lastIndex = lt; const nm = nameRe.exec(low);
    if (!nm) { out += '<'; i = lt + 1; continue; }
    const name = nm[1]; const afterName = lt + nm[0].length;
    if (DROP_WHOLE.has(name)) {
      const list = ends.get(name); let k = next.get(name);
      while (k < list.length && list[k].at < afterName) k += 1;
      next.set(name, k);
      if (k < list.length) { i = list[k].after; continue; }
    }
    if (name === 'img' && lt < tested) { out += '<'; i = lt + 1; continue; }
    if (DROP_TAG.has(name) || name === 'img') {
      const gt = noMoreGt ? -1 : low.indexOf('>', afterName);
      if (gt < 0 || gt >= to) { noMoreGt = true; out += '<'; i = lt + 1; continue; }
      if (name !== 'img') { i = gt + 1; continue; }
      if (/(^|[^a-z0-9_])src\s*=\s*["']?cid:/.test(low.slice(afterName, gt))) { left += 1; out += '[picture]'; i = gt + 1; continue; }
      tested = gt;
    }
    out += '<'; i = lt + 1;
  }
  return { html: out, left };
}
// The original's formatted part for the quote; too large, its plain text instead.
function fromHtml(html, text) {
  const q = html ? quotable(html) : null;
  return q && !q.tooBig ? q : { html: textToHtml(text), left: 0, tooBig: Boolean(q && q.tooBig) };
}
const quoteText = (text) => String(text).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');

// The parts. `crlf` turns any line end into CRLF first.
const crlf = (s) => String(s).replace(/\r\n?|\n/g, EOL);
function textPart(text) {
  return [`Content-Type: text/plain; charset=utf-8`, 'Content-Transfer-Encoding: quoted-printable', '', encodeQuotedPrintable(Buffer.from(crlf(text)), EOL)].join(EOL);
}
function htmlPart(inner) {
  const html = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><div style="font-family: ${DRAFT_FONT}; font-size: ${DRAFT_SIZE}px;">${inner}</div></body></html>`;
  return ['Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', encodeQuotedPrintable(Buffer.from(html), EOL)].join(EOL);
}
const TYPES = { pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html', htm: 'text/html', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', heic: 'image/heic', zip: 'application/zip', eml: 'message/rfc822', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', rtf: 'application/rtf' };
export const typeOf = (name) => TYPES[String(name).toLowerCase().split('.').pop()] || 'application/octet-stream';
// A file name as a parameter: plain when it is plain ASCII, else RFC 2231 (filename*=UTF-8''...), and an RFC 2047 name for
// programs that read only that.
function nameParams(name) {
  const n = String(name).replace(/[\r\n"\\]/g, '_');
  if (ascii(n)) return { type: `; name="${n}"`, disp: `; filename="${n}"` };
  const star = encodeURIComponent(n).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return { type: `; name="${encodeWord(n).replace(/\r\n /g, ' ')}"`, disp: `; filename*=UTF-8''${star}` };
}
function filePart(f) {
  const p = nameParams(f.name);
  return [`Content-Type: ${f.type || typeOf(f.name)}${p.type}`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment${p.disp}`, '', encodeBase64Lines(f.bytes, EOL).replace(/\r\n$/, '')].join(EOL);
}
// (1.4.0-rc.4) The two marks Mail itself puts on a draft it keeps on a server: that it is a draft of Mail's, and an
// identifier made afresh for each draft. Drafts without them were seen to stay in Drafts after Mail had sent them. No other
// line of Mail's own is written, and nothing here names Mail as the program that wrote the message.
export const DRAFT_MARKS = Object.freeze([
  { name: 'X-Uniform-Type-Identifier', value: () => 'com.apple.mail-draft' },
  { name: 'X-Universally-Unique-Identifier', value: () => crypto.randomUUID().toUpperCase() },
]);
const boundary = () => `Mail-Files-${crypto.randomBytes(12).toString('hex')}`;
function multipart(type, parts) {
  const b = boundary();
  return { head: `Content-Type: multipart/${type};${EOL} boundary="${b}"`, body: `${parts.map((p) => `--${b}${EOL}${p}${EOL}`).join('')}--${b}--${EOL}` };
}

// The whole message. m: { from: {name, address}, to, cc, bcc: [{name, address}], subject, text (the user's own text),
// quote: null or { line ("On ..., ... wrote:"), text, html } for a reply, forward: null or { head: [lines], text, html }
// for a forward, files: [{ name, bytes, type }], inReplyTo, references: [ids], messageId, date }.
// Returns { bytes, messageId, picturesLeft, quoteFromText (the original's formatted part was too large to quote) }.
export function composeDraft(m) {
  const messageId = m.messageId || newMessageId(m.from && m.from.address);
  let plain = String(m.text || '').replace(/\r\n?/g, '\n');
  let inner = textToHtml(plain);
  let picturesLeft = 0; let quoteFromText = false;
  if (m.quote) {
    plain = `${plain}\n\n${m.quote.line}\n\n${quoteText(m.quote.text)}\n`;
    const q = fromHtml(m.quote.html, m.quote.text);
    picturesLeft += q.left; if (q.tooBig) quoteFromText = true;
    inner = `${inner}<div><br></div><blockquote type="cite"><div>${escapeHtml(m.quote.line)}</div><br>${q.html}</blockquote>`;
  } else if (m.forward) {
    const head = m.forward.head.join('\n');
    // (1.4.0-rc.2) Without text of its own, the forward begins with the forwarded message, in both parts.
    const own = Boolean(plain.trim());
    if (!own) { plain = ''; inner = ''; }
    plain = `${plain}${own ? '\n\n' : ''}${head}\n\n${m.forward.text}\n`;
    const q = fromHtml(m.forward.html, m.forward.text);
    picturesLeft += q.left; if (q.tooBig) quoteFromText = true;
    inner = `${inner}${own ? '<div><br></div>' : ''}<blockquote type="cite">${textToHtml(head)}<br>${q.html}</blockquote>`;
  }
  const alt = multipart('alternative', [textPart(plain), htmlPart(inner)]);
  const files = m.files || [];
  const top = files.length ? multipart('mixed', [`${alt.head}${EOL}${EOL}${alt.body}`, ...files.map(filePart)]) : alt;
  const head = [
    ...DRAFT_MARKS.map((x) => `${x.name}: ${x.value()}`),
    `Date: ${mailDate(m.date || new Date())}`,
    `From: ${person(m.from)}`,
    ...(m.to && m.to.length ? [`To: ${people(m.to)}`] : []),
    ...(m.cc && m.cc.length ? [`Cc: ${people(m.cc)}`] : []),
    ...(m.bcc && m.bcc.length ? [`Bcc: ${people(m.bcc)}`] : []),
    `Subject: ${encodeWord(String(m.subject || '').replace(/[\r\n]+/g, ' '))}`,
    `Message-ID: ${messageId}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    ...(m.references && m.references.length ? [`References: ${m.references.join(`${EOL} `)}`] : []),
    'MIME-Version: 1.0',
    top.head,
  ];
  const bytes = Buffer.from(`${head.join(EOL)}${EOL}${EOL}${top.body}`, 'latin1');
  return { bytes, messageId, picturesLeft, quoteFromText };
}

// ---- A new version of a draft that is there already (1.5.0) -----------------------------------------------------------
// From the old draft's bytes, as the server gave them. What is not named stays: the parts go over as they are, byte for
// byte; from the old header come the sender, the recipients, the subject, Reply-To, and In-Reply-To and References, so that
// the draft stays in its thread. New are the Message-ID, the date and the marks of a draft (DRAFT_MARKS).
const KEPT = ['from', 'sender', 'reply-to', 'to', 'cc', 'bcc', 'subject', 'in-reply-to', 'references', 'importance', 'priority', 'x-priority', 'x-msmail-priority', 'sensitivity', 'disposition-notification-to', 'thread-topic', 'thread-index'];
// The header of a part as its lines stand in the message: [{ name, raw }], a folded line with the one it belongs to.
function headerLines(raw, part) {
  const out = [];
  for (const l of raw.toString('latin1', part.start, part.headerEnd).split(/\r?\n/)) {
    if (/^[ \t]/.test(l) && out.length) { if (l.trim()) out[out.length - 1].raw += `${EOL}${l}`; continue; }
    const i = l.indexOf(':'); if (i > 0) out.push({ name: l.slice(0, i).trim().toLowerCase(), raw: l });
  }
  return out;
}
const verbatim = (raw, part) => raw.toString('latin1', part.start, part.end);
// "Re:", "Fwd:" and their kin in the languages of the mail programs met with.
const THREAD_WORD = /^\s*(re|fwd?|aw|wg|enc|rv|res|tr|sv|vs|antw)\s*(\[\d{1,3}\])?\s*:\s*/i;
export function bareOfThread(subject) { let s = String(subject || '').trim(); for (let i = 0; i < 20 && THREAD_WORD.test(s); i++) s = s.replace(THREAD_WORD, ''); return s.replace(/\s+/g, ' ').trim(); }
const isThreadSubject = (s) => THREAD_WORD.test(String(s || ''));
// (1.5.0-rc.2, point 3 of the check of rc.1) The kind of a letter by its subject: 'reply', 'forward' or 'new', by its first word of
// that kind. "RV:" is the Spanish forward, "RES:" the Portuguese reply, "TR:" the French forward, "VS:" the Finnish reply.
const FORWARD_WORD = /^(fwd?|wg|enc|rv|tr)$/i;
export function threadKind(subject) { const m = THREAD_WORD.exec(String(subject || '').trim()); return !m ? 'new' : FORWARD_WORD.test(m[1]) ? 'forward' : 'reply'; }

// Where the first <blockquote type="cite"> begins (-1: none). Each "<blockquote" is looked at once, and only so far.
function quoteAt(low, from, to) {
  for (let i = low.indexOf('<blockquote', from); i >= 0 && i < to; i = low.indexOf('<blockquote', i + 11)) {
    const gt = low.slice(i, i + 2000).indexOf('>');
    if (gt > 0 && /\stype\s*=\s*["']?cite/.test(low.slice(i, i + gt))) return i;
  }
  return -1;
}
const small = (s) => s.replace(/[A-Z]+/g, (c) => c.toLowerCase());
function bodyOf(low) {
  const b = low.search(/<body(?![a-z0-9_])/); if (b < 0) return [0, low.length];
  const gt = low.indexOf('>', b); if (gt < 0) return [0, low.length];
  const e = low.lastIndexOf('</body>');
  return [gt + 1, e > gt ? e : low.length];
}
const OPEN = `<div style="font-family: ${DRAFT_FONT}; font-size: ${DRAFT_SIZE}px;">`;
const OURS = new RegExp(`^\\s*<div style="font-family:\\s*["']?${DRAFT_FONT}["']?;\\s*font-size:\\s*${DRAFT_SIZE}px;?\\s*">`, 'i');
const NOT_TOLD = 'where the user\'s own text ends and the earlier message begins cannot be told in this draft';

// The user's own text in a draft's formatted part replaced (the body of the new tool). On a reply it is the text
// above the quote, on a forward the text above the forwarded message, both found by the first <blockquote type="cite">;
// on a new draft it is the whole text. Where that cannot be told, nothing is guessed: { refused: why }.
// Otherwise { html, what: 'all' | 'quote' | 'forward', lost: [what of the old text goes with it], own, rest }.
export function replaceOwnText(html, text, { thread = false } = {}) {
  const all = String(html || ''); const low = small(all); const [from, to] = bodyOf(low);
  const plain = String(text || '').replace(/\r\n?/g, '\n'); const said = Boolean(plain.trim());
  // (Text a program handed to Mail lies inside such a block of its own: there the block is no quotation.)
  const wrapper = low.includes('apple-mail-urlsharewrapperclass');
  const at = wrapper ? -1 : quoteAt(low, from, to);
  const rest = at < 0 ? '' : all.slice(at, to);
  const forward = /^[>\s]*begin forwarded message:/i.test(rest ? htmlToText(rest.slice(0, 20_000)) : '');
  if (at >= 0 && !thread && !forward) return { refused: `it holds a quoted passage although it is neither a reply nor a forward, so ${NOT_TOLD}` };
  if (at < 0 && (thread || /<blockquote|gmail_quote|divrplyfwdmsg|begin forwarded message|-----\s*original message/.test(wrapper ? '' : low))) return { refused: `${thread ? 'it belongs to a thread, but the quoted message is not marked as one in it' : 'it seems to hold an earlier message that is not marked as one'}, so ${NOT_TOLD}` };
  const own = all.slice(from, at < 0 ? to : at);
  const was = small(own.replace(OURS, '')); const lost = [];
  if (/<(?:b|strong|i|em|u|s|font|a|ul|ol|li|table|h[1-6]|pre|code)[\s>]|\sstyle\s*=/.test(was)) lost.push('formatting');
  if (/<img[\s>]/.test(was)) lost.push('pictures');
  if (/<[^<>]{0,400}signature/.test(was)) lost.push('a signature');
  const mine = said ? textToHtml(plain) : '';
  let body;
  if (at < 0) body = `${OPEN}${mine}</div>`;
  else {
    // What stands below the last quotation stays as well; only the ends of blocks that began above it are left out.
    const e = small(rest).lastIndexOf('</blockquote>'); const tail = e < 0 ? '' : rest.slice(e + 13);
    const kept = e >= 0 && !tail.replace(/<\/[a-z]+\s*>|<br[^<>]*>|\s+/gi, '') ? rest.slice(0, e + 13) : rest;
    const above = said ? `${mine}<div><br></div>` : '';
    body = OURS.test(own) ? `${OPEN}${above}${kept}</div>` : `${above ? `${OPEN}${above}</div>` : ''}${kept}`;
  }
  const head = all.slice(0, from).replace(/(<meta[^<>]{0,300}charset\s*=\s*["']?)[\w-]+/i, '$1utf-8');
  return { html: /<body/i.test(head) ? `${head}${body}${all.slice(to)}` : `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>${body}</body></html>`, what: at < 0 ? 'all' : forward ? 'forward' : 'quote', lost, own, rest };
}

// A message with other parts than before: the parts in `gone` left out, everything else as it stands in the message.
function without(raw, part, gone) {
  const inside = (p) => gone.has(p.number) || p.parts.some(inside);
  if (!part.parts.length || !part.parts.some(inside)) return verbatim(raw, part);
  const b = part.params.boundary;
  return `${raw.toString('latin1', part.start, part.headerEnd).replace(/(\r?\n)+$/, '')}${EOL}${EOL}${bodyWithout(raw, part, gone, b)}`;
}
function bodyWithout(raw, part, gone, b) { return `${part.parts.filter((p) => !gone.has(p.number)).map((p) => `--${b}${EOL}${without(raw, p, gone)}${EOL}`).join('')}--${b}--${EOL}`; }

// The new version. `change`: only what is named in it changes: subject; to, cc, bcc (each the whole new list); text (the
// user's own text, see replaceOwnText); remove (the numbers of the parts that hold the files to leave out); add (files:
// [{ name, bytes, type }]). Returns { bytes, messageId, lost, what }, or { refused: why }.
export function changedDraft(raw, change, { messageId = null, date = new Date() } = {}) {
  const root = parseMessage(raw); const d = describe(root); const lines = headerLines(raw, root);
  const gone = new Set(change.remove || []); const add = change.add || [];
  const thread = lines.some((l) => l.name === 'in-reply-to' || l.name === 'references') || isThreadSubject(headerText(root, 'subject'));
  let content; let lost = []; let what = '';
  if (change.text !== undefined) {
    const texts = d.html.map((p) => partText(raw, p));
    if (!texts.length && (thread || d.plain.some((p) => /^>/m.test(partText(raw, p))))) return { refused: `it is plain text without formatting, so ${NOT_TOLD}` };
    // (Mail writes the formatted text in several parts when a file stands in the middle of it: they are read as one.)
    let html = texts[0] || '';
    for (const t of texts.slice(1)) { const [f, e] = bodyOf(small(t)); const [, end] = bodyOf(small(html)); html = `${html.slice(0, end)}${t.slice(f, e)}${html.slice(end)}`; }
    const r = replaceOwnText(html, change.text, { thread });
    if (r.refused) return r;
    lost = r.lost; what = r.what;
    const named = (where, p) => Boolean(p.contentId) && [p.contentId, encodeURIComponent(p.contentId)].some((x) => where.includes(`cid:${x}`));
    const inQuote = d.attachments.filter((p) => !gone.has(p.number) && named(r.rest, p));
    const files = d.attachments.filter((p) => !gone.has(p.number) && !inQuote.includes(p) && !named(r.own, p));
    const own = String(change.text).replace(/\r\n?/g, '\n');
    let plain = own;
    if (r.rest) {
      // The plain-text part keeps its quote as it stands, when the quote's first line is found in it once; else it is made anew from the formatted part.
      const quoted = htmlToText(r.rest, { maxMs: 3000 }); const first = (quoted.split('\n').find((l) => l.replace(/^[>\s]+/, '')) || '').replace(/^[>\s]+/, '').trim();
      const old = d.plain.map((p) => partText(raw, p)).join('\n').replace(/\r\n?/g, '\n').split('\n');
      const hits = old.map((l, i) => (l.replace(/^[>\s]+/, '').trim() === first ? i : -1)).filter((i) => i >= 0);
      plain = `${own.trim() ? `${own}\n\n` : ''}${first && hits.length === 1 ? old.slice(hits[0]).join('\n') : `${quoted}\n`}`;
    }
    const page = ['Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', encodeQuotedPrintable(Buffer.from(r.html), EOL)].join(EOL);
    const whole = (m) => `${m.head}${EOL}${EOL}${m.body}`;
    const alt = multipart('alternative', [textPart(plain), inQuote.length ? whole(multipart('related', [page, ...inQuote.map((p) => verbatim(raw, p))])) : page]);
    content = files.length || add.length ? multipart('mixed', [whole(alt), ...files.map((p) => verbatim(raw, p)), ...add.map(filePart)]) : alt;
  } else {
    if (gone.has(root.number)) return { refused: 'the whole draft is that one file, and nothing would be left of it' };
    const head = lines.filter((l) => l.name.startsWith('content-')).map((l) => l.raw).join(EOL) || 'Content-Type: text/plain';
    const changed = root.parts.length && gone.size ? bodyWithout(raw, root, gone, root.params.boundary) : raw.toString('latin1', root.bodyStart, root.end);
    if (!add.length) content = { head, body: changed };
    else if (root.mime === 'multipart/mixed') content = multipart('mixed', [...root.parts.filter((p) => !gone.has(p.number)).map((p) => without(raw, p, gone)), ...add.map(filePart)]);
    else content = multipart('mixed', [`${head}${EOL}${EOL}${changed}`, ...add.map(filePart)]);
  }
  const address = (parseAddresses(header(root, 'from'))[0] || {}).address;
  const id = messageId || newMessageId(address);
  const fresh = { subject: change.subject === undefined ? null : [`Subject: ${encodeWord(String(change.subject).replace(/[\r\n]+/g, ' '))}`] };
  for (const [k, name] of [['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc']]) fresh[k] = change[k] === undefined ? null : change[k].length ? [`${name}: ${people(change[k])}`] : [];
  const kept = [];
  for (const name of KEPT) kept.push(...(fresh[name] || lines.filter((l) => l.name === name).map((l) => l.raw)));
  const top = [...DRAFT_MARKS.map((x) => `${x.name}: ${x.value()}`), `Date: ${mailDate(date)}`, ...kept, `Message-ID: ${id}`, 'MIME-Version: 1.0', content.head];
  return { bytes: Buffer.from(`${top.join(EOL)}${EOL}${EOL}${content.body}`, 'latin1'), messageId: id, lost, what };
}
