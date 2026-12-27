// Reading a stored e-mail message: its headers, its parts, and the text and attachments inside them.
// Works on the bytes of the message as they are on disk. Nothing here opens a file or a connection.

const LF = 0x0a;
const CR = 0x0d;

// ---------------------------------------------------------------------------------------------------------------
// Character sets
// ---------------------------------------------------------------------------------------------------------------
const CHARSET_ALIASES = {
  'ks_c_5601-1987': 'euc-kr', 'ks_c_5601': 'euc-kr', 'cp949': 'euc-kr', 'cp1252': 'windows-1252', 'cp1250': 'windows-1250', 'cp1251': 'windows-1251',
  'cp1253': 'windows-1253', 'cp1254': 'windows-1254', 'cp1255': 'windows-1255', 'cp1256': 'windows-1256', 'cp1257': 'windows-1257', 'cp1258': 'windows-1258',
  'cp932': 'shift_jis', 'ms932': 'shift_jis', 'x-sjis': 'shift_jis', 'gb2312': 'gbk', 'x-gbk': 'gbk', 'cp936': 'gbk', 'x-mac-roman': 'macintosh',
  'iso-8859-8-i': 'iso-8859-8', 'ansi_x3.4-1968': 'windows-1252', 'us-ascii': 'windows-1252', 'ascii': 'windows-1252', 'latin1': 'windows-1252',
  'iso-8859-1': 'windows-1252', 'iso8859-1': 'windows-1252', 'iso_8859-1': 'windows-1252', 'utf8': 'utf-8', 'unicode-1-1-utf-8': 'utf-8', '': 'utf-8',
};
const decoders = new Map();
function decoderFor(label) {
  let name = String(label || '').trim().toLowerCase().replace(/^["']|["']$/g, '');
  if (name in CHARSET_ALIASES) name = CHARSET_ALIASES[name];
  if (decoders.has(name)) return decoders.get(name);
  let d = null;
  try { d = new TextDecoder(name); } catch { d = null; }
  decoders.set(name, d);
  return d;
}
function isUtf8(buf) {
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return true; } catch { return false; }
}
// UTF-7 (RFC 2152) is not known to the runtime; old Outlook messages still carry it now and then.
function decodeUtf7(buf) {
  const s = buf.toString('latin1');
  return s.replace(/\+([A-Za-z0-9+/]*)-?/g, (all, b64) => {
    if (b64 === '') return '+';
    const bytes = Buffer.from(b64, 'base64');
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  });
}
// Bytes to text in the named character set. An unknown or wrong name never throws: the bytes are then read as
// UTF-8 when they are valid UTF-8, otherwise as Western European (Windows-1252).
export function decodeBytes(buf, charset) {
  const name = String(charset || '').trim().toLowerCase();
  if (name === 'utf-7' || name === 'unicode-1-1-utf-7') return decodeUtf7(buf);
  const d = decoderFor(name);
  if (d && !(d.encoding === 'windows-1252' && isUtf8(buf) && buf.some((b) => b > 0x7f))) {
    const out = d.decode(buf);
    // A message that says UTF-8 but holds something else: fall back rather than show replacement marks throughout.
    if (d.encoding !== 'utf-8' || !out.includes('\ufffd') || isUtf8(buf)) return out;
  }
  return isUtf8(buf) ? new TextDecoder('utf-8').decode(buf) : new TextDecoder('windows-1252').decode(buf);
}

// ---------------------------------------------------------------------------------------------------------------
// Transfer encodings
// ---------------------------------------------------------------------------------------------------------------
export function decodeQuotedPrintable(buf, { header = false } = {}) {
  const out = Buffer.allocUnsafe(buf.length);
  let n = 0;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 0x3d /* = */) {
      const a = buf[i + 1]; const b = buf[i + 2];
      if (a === LF) { i += 1; continue; } // soft line break
      if (a === CR && b === LF) { i += 2; continue; }
      const hex = (x) => (x >= 0x30 && x <= 0x39 ? x - 0x30 : x >= 0x41 && x <= 0x46 ? x - 0x37 : x >= 0x61 && x <= 0x66 ? x - 0x57 : -1);
      const h = hex(a); const l = hex(b);
      if (h >= 0 && l >= 0) { out[n++] = (h << 4) | l; i += 2; continue; }
      out[n++] = c; // a stray "=": kept as it is
    } else if (header && c === 0x5f /* _ */) out[n++] = 0x20;
    else out[n++] = c;
  }
  return out.subarray(0, n);
}
export function decodeBase64(buf) {
  return Buffer.from(buf.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
}
// The body of a part as bytes, with its transfer encoding undone.
export function decodeBody(raw, encoding) {
  const e = String(encoding || '').trim().toLowerCase();
  if (e === 'base64') return decodeBase64(raw);
  if (e === 'quoted-printable') return decodeQuotedPrintable(raw);
  return raw;
}
// Bytes to base64 in lines of 76 characters, as a mail program writes an attachment.
export function encodeBase64Lines(buf, eol = '\n') {
  const b64 = buf.toString('base64');
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  return lines.join(eol) + (lines.length ? eol : '');
}
export function encodeQuotedPrintable(buf, eol = '\n') {
  let out = ''; let line = '';
  const push = (tok) => { if (line.length + tok.length > 75) { out += line + '=' + eol; line = ''; } line += tok; };
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === CR && buf[i + 1] === LF) { out += line + eol; line = ''; i++; continue; }
    if (c === LF) { out += line + eol; line = ''; continue; }
    const endsLine = i + 1 >= buf.length || buf[i + 1] === LF || (buf[i + 1] === CR && buf[i + 2] === LF);
    if ((c >= 33 && c <= 126 && c !== 0x3d) || ((c === 0x20 || c === 0x09) && !endsLine)) push(String.fromCharCode(c));
    else push('=' + c.toString(16).toUpperCase().padStart(2, '0'));
  }
  return out + line;
}

// ---------------------------------------------------------------------------------------------------------------
// Headers
// ---------------------------------------------------------------------------------------------------------------
// Words written as =?charset?B?...?= or =?charset?Q?...?= in a header, turned into text. `s` holds one character
// per byte (latin1), so bytes above 127 written straight into a header are still recognisable afterwards.
export function decodeWords(s) {
  if (s == null) return '';
  let str = String(s);
  if (str.includes('=?')) {
    const rx = /=\?([^?*\s]+)(?:\*[^?\s]*)?\?([bBqQ])\?([^?\s]*)\?=/g;
    const tokens = []; let last = 0; let m;
    while ((m = rx.exec(str))) {
      if (m.index > last) tokens.push({ text: str.slice(last, m.index) });
      const bytes = m[2].toLowerCase() === 'b' ? Buffer.from(m[3], 'base64') : decodeQuotedPrintable(Buffer.from(m[3], 'latin1'), { header: true });
      tokens.push({ charset: m[1].toLowerCase(), bytes });
      last = m.index + m[0].length;
    }
    if (last < str.length) tokens.push({ text: str.slice(last) });
    // Blank space between two encoded words is not part of the text, and a character may be split across them.
    const merged = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.text !== undefined) {
        const between = merged.length && merged[merged.length - 1].bytes && tokens[i + 1] && tokens[i + 1].bytes && /^\s*$/.test(t.text);
        if (!between) merged.push({ text: rawToText(t.text) });
        continue;
      }
      const prev = merged[merged.length - 1];
      if (prev && prev.bytes && prev.charset === t.charset) prev.bytes = Buffer.concat([prev.bytes, t.bytes]);
      else merged.push({ charset: t.charset, bytes: t.bytes });
    }
    str = merged.map((t) => (t.text !== undefined ? t.text : decodeBytes(t.bytes, t.charset))).join('');
    return str;
  }
  return rawToText(str);
}
// Header text that was written without any encoding: read as UTF-8 when it is, otherwise as Western European.
function rawToText(latin1) {
  if (!/[\x80-\xff]/.test(latin1)) return latin1;
  return decodeBytes(Buffer.from(latin1, 'latin1'), 'utf-8');
}

// Splits the header block into fields. Returns [{ name, value }] with folded lines joined; `value` is latin1.
function parseHeaderBlock(block) {
  const out = [];
  const lines = block.split(/\r?\n/);
  let cur = null;
  for (const line of lines) {
    if (line === '') continue;
    if ((line[0] === ' ' || line[0] === '\t') && cur) { cur.value += ' ' + line.replace(/^[ \t]+/, ''); continue; }
    const at = line.indexOf(':');
    if (at <= 0) { cur = null; continue; } // not a header line (for example the "From " line of an old mailbox file)
    cur = { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    out.push(cur);
  }
  return out;
}

const ENCODED_WORDS = /=\?[^?*\s]+(?:\*[^?\s]*)?\?[bq]\?[^?\s]*\?=/gi; // (as decodeWords takes them)
const wordsIn = (s) => (s.match(ENCODED_WORDS) || []).length;
// "text/plain; charset=utf-8; name*=utf-8''caf%C3%A9.txt" -> { value: 'text/plain', params: { charset, name } }
export function parseParams(raw) {
  const s = String(raw || '');
  const params = {};
  let i = 0;
  const first = s.indexOf(';');
  const value = (first < 0 ? s : s.slice(0, first)).trim();
  if (first < 0) return { value, params };
  i = first + 1;
  const pieces = {}; // name -> [{ n, text, extended }]
  while (i < s.length) {
    while (i < s.length && /[\s;]/.test(s[i])) i++;
    let j = i;
    while (j < s.length && s[j] !== '=' && s[j] !== ';') j++;
    const name = s.slice(i, j).trim().toLowerCase();
    if (j >= s.length || s[j] === ';') { i = j + 1; continue; }
    j++;
    while (j < s.length && (s[j] === ' ' || s[j] === '\t')) j++;
    let val = '';
    if (s[j] === '"') {
      j++;
      while (j < s.length && s[j] !== '"') { if (s[j] === '\\' && j + 1 < s.length) j++; val += s[j]; j++; }
      j++;
    } else {
      const k = j;
      while (j < s.length && s[j] !== ';') j++;
      val = s.slice(k, j).trim();
    }
    i = j;
    if (!name) continue;
    const m = name.match(/^([^*]+)(?:\*(\d+))?(\*)?$/);
    if (m && (m[2] !== undefined || m[3])) (pieces[m[1]] ||= []).push({ n: Number(m[2] || 0), text: val, extended: Boolean(m[3]) });
    else if (!(name in params)) params[name] = decodeWords(val);
  }
  for (const [name, list] of Object.entries(pieces)) {
    list.sort((a, b) => a.n - b.n);
    let charset = ''; const runs = []; // (pieces of one kind that follow each other are joined first: some programs cut within a percent sign and its two digits)
    list.forEach((p, idx) => {
      let t = p.text;
      if (p.extended && idx === 0) { const q = t.match(/^([^']*)'[^']*'(.*)$/s); if (q && !q[1].includes('=?')) { charset = q[1]; t = q[2]; } }
      const last = runs[runs.length - 1]; if (last && last.extended === p.extended) last.text += t; else runs.push({ extended: p.extended, text: t });
    });
    const undone = runs.map((r) => (r.extended ? r.text.replace(/%([0-9A-Fa-f]{2})/g, (a, h) => String.fromCharCode(parseInt(h, 16))) : r.text)).join(''); // (one character per byte)
    // (1.5.3, point 2) Some programs cut a name into pieces, or write it as "filename*=", and put encoded words ("=?utf-8?B?...?=") in it. When the
    // pieces hold such words, they are decoded, once the pieces are joined: a word may be cut in the middle.
    // (1.5.3-rc.2, point 2) Other programs write the words themselves with percent signs and a character set before them, as in
    // "filename*0*=us-ascii''%3D%3FUTF%2D8%3FQ%3F...": so the percent signs are undone first, whatever character set is stated, and a name that then
    // holds a whole encoded word is decoded. (Words written plainly, with no character set stated, keep a percent sign of their own.) A name
    // without such a word stays letter for letter in the character set it states.
    const plain = charset ? '' : list.map((p) => p.text).join('').replace(/^''/, ''); const n = wordsIn(undone);
    if (n || wordsIn(plain)) params[name] = decodeWords(wordsIn(plain) >= n ? plain : undone.replace(/^''/, ''));
    else params[name] = decodeBytes(Buffer.from(undone, 'latin1'), charset || 'utf-8'); // the plain form wins only when there is no extended one
  }
  return { value, params };
}

// "Ana Souza <ana@example.com>, "Lee, Kim" <kim@example.org>" -> [{ name, address }]
export function parseAddresses(raw) {
  const s = String(raw || '');
  const out = [];
  let name = ''; let addr = ''; let inAngle = false; let depth = 0; let quoted = false; let comment = '';
  const flush = () => {
    let n = name.trim(); let a = addr.trim();
    if (!a && /@/.test(n) && !/\s/.test(n)) { a = n; n = ''; }
    if (!a && !n) { name = ''; addr = ''; comment = ''; return; }
    if (!a) { const m = n.match(/^(.*?)([^\s<>"]+@[^\s<>"]+)$/); if (m) { n = m[1].trim(); a = m[2]; } }
    n = decodeWords(n).replace(/^["']+|["']+$/g, '').replace(/\s+/g, ' ').trim();
    if (!n && comment.trim()) n = decodeWords(comment.trim());
    out.push({ name: n, address: a.replace(/^mailto:/i, '').trim() });
    name = ''; addr = ''; comment = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '\\' && i + 1 < s.length) { name += s[++i]; } else if (c === '"') quoted = false; else name += c; continue; }
    if (depth > 0) { if (c === '(') depth++; else if (c === ')') depth--; if (depth > 0) comment += c; continue; }
    if (inAngle) { if (c === '>') inAngle = false; else addr += c; continue; }
    if (c === '"') { quoted = true; continue; }
    if (c === '(') { depth = 1; continue; }
    if (c === '<') { inAngle = true; continue; }
    if (c === ',' || c === ';') { flush(); continue; }
    if (c === ':' && !/@/.test(name)) { name = ''; continue; } // the name of a group of addresses
    name += c;
  }
  flush();
  return out.filter((a) => a.address || a.name);
}

// ---------------------------------------------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------------------------------------------
function findHeaderEnd(buf, from, to) {
  // Returns [end of the header block, start of the body]. A message may begin with an empty line (no headers).
  if (buf[from] === LF) return [from, from + 1];
  if (buf[from] === CR && buf[from + 1] === LF) return [from, from + 2];
  for (let i = from; i < to; i++) {
    if (buf[i] !== LF) continue;
    if (buf[i + 1] === LF) return [i + 1, i + 2];
    if (buf[i + 1] === CR && buf[i + 2] === LF) return [i + 1, i + 3];
  }
  return [to, to];
}

function makePart(buf, start, end, number) {
  const [headerEnd, bodyStart] = findHeaderEnd(buf, start, end);
  const fields = parseHeaderBlock(buf.toString('latin1', start, headerEnd));
  const get = (name) => { const f = fields.find((x) => x.name.toLowerCase() === name); return f ? f.value : ''; };
  const ct = parseParams(get('content-type') || 'text/plain');
  const cd = parseParams(get('content-disposition'));
  const [type, subtype] = (ct.value.toLowerCase().includes('/') ? ct.value.toLowerCase() : 'text/plain').split('/').map((x) => x.trim());
  const part = {
    number, start, headerEnd, bodyStart: Math.min(bodyStart, end), end, fields,
    type, subtype: subtype || '', mime: `${type}/${subtype || ''}`,
    params: ct.params, disposition: cd.value.toLowerCase(), dispositionParams: cd.params,
    encoding: get('content-transfer-encoding').toLowerCase().trim(),
    contentId: get('content-id').replace(/^<|>$/g, ''),
    appleLength: get('x-apple-content-length') === '' ? null : Number(get('x-apple-content-length')),
    parts: [],
  };
  part.filename = (cd.params.filename || ct.params.name || '').trim();
  return part;
}

function splitMultipart(buf, part, depthLeft) {
  const boundary = part.params.boundary;
  if (!boundary || depthLeft <= 0) return;
  const mark = Buffer.from('--' + boundary, 'latin1');
  const cuts = []; // { at: start of the delimiter line (before its line break), next: first byte after the delimiter line, closing }
  let pos = part.bodyStart;
  while (pos < part.end) {
    const at = buf.indexOf(mark, pos);
    if (at < 0 || at >= part.end) break;
    const lineStart = at === part.bodyStart || buf[at - 1] === LF;
    let after = at + mark.length;
    const closing = buf[after] === 0x2d && buf[after + 1] === 0x2d;
    if (closing) after += 2;
    let k = after;
    while (k < part.end && (buf[k] === 0x20 || buf[k] === 0x09)) k++;
    const lineEnds = k >= part.end || buf[k] === LF || (buf[k] === CR && buf[k + 1] === LF);
    if (!lineStart || !lineEnds) { pos = at + 1; continue; }
    let before = at; // the line break before the delimiter belongs to the delimiter
    if (before > part.bodyStart && buf[before - 1] === LF) { before--; if (before > part.bodyStart && buf[before - 1] === CR) before--; }
    const next = k >= part.end ? part.end : buf[k] === LF ? k + 1 : k + 2;
    cuts.push({ at: before, next, closing });
    if (closing) break;
    pos = next;
  }
  for (let i = 0; i < cuts.length; i++) {
    if (cuts[i].closing) break;
    const start = cuts[i].next;
    const end = i + 1 < cuts.length ? Math.max(start, cuts[i + 1].at) : part.end; // no closing line: the part runs to the end
    const number = part.number === '' ? String(part.parts.length + 1) : `${part.number}.${part.parts.length + 1}`;
    const child = makePart(buf, start, end, number);
    part.parts.push(child);
    if (child.type === 'multipart') splitMultipart(buf, child, depthLeft - 1);
  }
}

// The whole message as a tree of parts. The numbering is that of mail servers: the parts of the message are
// 1, 2, 3; the parts inside part 2 are 2.1, 2.2. A message that is not in parts is part 1.
export function parseMessage(buf) {
  const root = makePart(buf, 0, buf.length, '');
  if (root.type === 'multipart') splitMultipart(buf, root, 40);
  else root.number = '1';
  return root;
}

export function header(part, name) {
  const f = part.fields.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return f ? f.value : '';
}
export function headerText(part, name) { return decodeWords(header(part, name)).replace(/\s+/g, ' ').trim(); }
export function headerAll(part, name) { return part.fields.filter((x) => x.name.toLowerCase() === name.toLowerCase()).map((x) => x.value); }

export function leaves(part, out = []) {
  if (part.parts.length) for (const p of part.parts) leaves(p, out);
  else out.push(part);
  return out;
}

export function rawBody(buf, part) { return buf.subarray(part.bodyStart, part.end); }
export function partBytes(buf, part) { return decodeBody(rawBody(buf, part), part.encoding); }
export function partText(buf, part) { return decodeBytes(partBytes(buf, part), part.params.charset || 'utf-8'); }

// Is this part a file that came with the message (and not the text of the message itself)?
export function isAttachment(part) {
  if (part.type === 'multipart') return false;
  if (part.disposition === 'attachment') return true;
  if (part.filename) return true;
  if (part.type === 'text' && (part.subtype === 'plain' || part.subtype === 'html' || part.subtype === 'enriched' || part.subtype === 'calendar')) return part.subtype === 'calendar' && Boolean(part.filename);
  if (part.type === 'message' && part.subtype === 'delivery-status') return false;
  return true; // a picture, a document or anything else that is not text
}

const EXT_BY_TYPE = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/tiff': 'tiff', 'image/heic': 'heic', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
  'application/pdf': 'pdf', 'text/calendar': 'ics', 'text/vcard': 'vcf', 'text/x-vcard': 'vcf', 'message/rfc822': 'eml', 'application/zip': 'zip', 'text/csv': 'csv',
  'application/msword': 'doc', 'application/vnd.ms-excel': 'xls', 'application/vnd.ms-powerpoint': 'ppt', 'application/rtf': 'rtf', 'text/rtf': 'rtf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/pkcs7-signature': 'p7s', 'application/x-pkcs7-signature': 'p7s', 'application/pgp-signature': 'asc', 'application/ics': 'ics',
};
// The name an attachment is saved under when the message gives it none.
export function attachmentName(part) {
  if (part.filename) return part.filename;
  const ext = EXT_BY_TYPE[part.mime] || (part.subtype && /^[a-z0-9]{1,5}$/.test(part.subtype) ? part.subtype : 'bin');
  return `part ${part.number || '1'}.${ext}`;
}

// The parts that make up what the reader sees: the plain text, the formatted (HTML) text and the attachments.
export function describe(root) {
  const all = leaves(root);
  const attachments = all.filter(isAttachment);
  const texts = all.filter((p) => !attachments.includes(p) && p.type === 'text');
  return {
    plain: texts.filter((p) => p.subtype === 'plain'),
    html: texts.filter((p) => p.subtype === 'html'),
    attachments,
  };
}
