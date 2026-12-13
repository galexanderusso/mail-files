// Formatted (HTML) message text turned into plain text for reading, searching and the PDF.
// Nothing is fetched: pictures and anything else a message points to on the internet are left out.

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '', lrm: '', rlm: '',
  copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '\u2014', ndash: '\u2013', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', times: '×', divide: '÷',
  plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³', micro: 'µ', ordf: 'ª', ordm: 'º', iexcl: '¡', iquest: '¿',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ', ccedil: 'ç', egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï', ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø', ugrave: 'ù',
  uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', yuml: 'ÿ', szlig: 'ß', eth: 'ð', thorn: 'þ',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å', AElig: 'Æ', Ccedil: 'Ç', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë',
  Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï', Ntilde: 'Ñ', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö', Oslash: 'Ø', Ugrave: 'Ù',
  Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü', Yacute: 'Ý', ETH: 'Ð', THORN: 'Þ', rarr: '→', larr: '←', uarr: '↑', darr: '↓', check: '✓', minus: '−', prime: '′',
};
export function decodeEntities(s) {
  return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,10});?/g, (all, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '';
      if (n === 160) return ' ';
      return String.fromCodePoint(n);
    }
    return code in NAMED ? NAMED[code] : all;
  });
}

const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'table', 'tr', 'ul', 'ol', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'pre', 'address', 'center', 'form', 'fieldset', 'hr', 'main', 'nav', 'aside', 'figure', 'figcaption', 'tbody', 'thead', 'tfoot', 'caption']);
// Left out whole, with everything inside. The first three hold no text for the reader at all, so when one of them is
// never closed the rest of the message is taken to belong to it, as a browser does. The others are left out only
// when they are closed properly.
const SKIP = new Set(['head', 'title', 'style', 'script', 'noscript', 'template', 'svg', 'object', 'iframe', 'select', 'textarea']);
const TO_THE_END = new Set(['title', 'style', 'script']);
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const ALT = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const attr = (tag, rx) => { const m = rx.exec(tag); return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : ''; };
const DEEPEST = 20; // levels of quoting shown

// The text is gone through once, from start to end. Wherever a "<" could begin a tag, the end of that tag is looked
// for; a "<" that begins no tag stays in the text. The looking ahead is counted, and the count is limited to a
// fixed multiple of the size of the text, so that no message, however it is put together, can make the conversion
// take more than time in step with its size. (Up to 1.0.0-rc.1 the tags were found with a pattern that started
// again from every unclosed "<" and took time growing with the square of the size.)
export function htmlToText(html, { maxMs = 0 } = {}) {
  let src = String(html || '');
  if (src.length > 8_000_000) src = src.slice(0, 8_000_000);
  const n = src.length;
  const low = src.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // the same text in small letters, of the same length
  const started = maxMs ? Date.now() : 0;
  let allowance = 12 * n + 100_000; let rounds = 0;
  const lines = [];
  let chunks = []; let hasText = false; // the line being put together
  let quote = 0; let pre = 0; let link = null; let gap = 0; // gap: an empty line owed before the next text
  const lists = []; const none = new Set(); // none: tags known to have no closing tag further on
  const prefix = () => (quote ? '> '.repeat(Math.min(quote, DEEPEST)) : '');
  const put = (t) => { if (gap && lines.length) lines.push(prefix().trimEnd()); lines.push(prefix() + t); gap = 0; };
  const add = (t) => { if (!t) return; chunks.push(t); if (!hasText && /\S/.test(t)) hasText = true; if (link) link.text.push(t); };
  const endLine = () => {
    if (hasText) { const raw = chunks.join(''); const t = pre ? raw.replace(/\s+$/, '') : raw.replace(/[ \t\u00a0]+/g, ' ').trim(); if (t) put(t); }
    chunks = []; hasText = false;
  };
  const preLine = () => { put(chunks.join('').replace(/\s+$/, '')); chunks = []; hasText = false; };
  const block = (space = 0) => { endLine(); gap = Math.max(gap, space); };
  const text = (raw) => {
    const t = decodeEntities(raw);
    if (pre) t.split(/\r?\n/).forEach((p, i) => { if (i) preLine(); add(p); });
    else add(t.replace(/\s+/g, ' '));
  };
  // Where the tag that begins at `lt` ends (the place of its ">"), or -1 when it is no tag. A ">" inside a quoted
  // value does not end it; a quote counts only where a value can begin, after "="; another "<" outside a value
  // means that the first one began no tag.
  const tagEnd = (lt) => {
    let q = 0; let afterEquals = false; let j = lt + 1;
    for (; j < n; j++) {
      const ch = src.charCodeAt(j);
      if (q) { if (ch === q) q = 0; continue; }
      if (ch === 0x3e) { allowance -= j - lt; return j; }
      if (ch === 0x3c) break;
      if ((ch === 0x22 || ch === 0x27) && afterEquals) q = ch;
      if (ch === 0x3d) afterEquals = true; else if (ch !== 0x20 && ch !== 0x09 && ch !== 0x0a && ch !== 0x0d) afterEquals = false;
    }
    allowance -= j - lt;
    return -1;
  };
  let i = 0;
  while (i < n) {
    if (allowance < 0) { text(src.slice(i)); break; } // (cannot happen with the rules above; kept as the last safeguard)
    if (maxMs && (++rounds & 255) === 0 && Date.now() - started > maxMs) break;
    const lt = src.indexOf('<', i);
    if (lt < 0) { text(src.slice(i)); break; }
    if (lt > i) text(src.slice(i, lt));
    const c = src.charCodeAt(lt + 1);
    if (c === 0x21 || c === 0x3f) { // comments, declarations and processing marks: left out
      let close = -1; let len = 1;
      if (src.startsWith('<!--', lt)) { close = src.indexOf('-->', lt + 4); len = 3; if (close < 0) break; } // never closed: hides the rest
      else if (low.startsWith('<![cdata[', lt)) { close = src.indexOf(']]>', lt + 9); len = 3; if (close < 0) break; }
      else close = tagEnd(lt);
      if (close < 0) { add('<'); i = lt + 1; } else i = close + len;
      continue;
    }
    const closing = c === 0x2f;
    const nameAt = lt + (closing ? 2 : 1);
    const first = low.charCodeAt(nameAt);
    const end = first >= 0x61 && first <= 0x7a ? tagEnd(lt) : -1;
    if (end < 0) { add('<'); i = lt + 1; continue; } // a "<" that begins no tag is text
    let k = nameAt + 1;
    while (k < end) { const ch = low.charCodeAt(k); if ((ch >= 0x61 && ch <= 0x7a) || (ch >= 0x30 && ch <= 0x39) || ch === 0x3a || ch === 0x2d) k++; else break; }
    const name = low.slice(nameAt, k);
    i = end + 1;
    if (SKIP.has(name)) {
      if (closing || src.charCodeAt(end - 1) === 0x2f || none.has(name)) continue;
      let at = low.indexOf(`</${name}`, i);
      if (name === 'head') { const body = low.indexOf('<body', i); if (body >= 0 && (at < 0 || body < at)) { i = body; continue; } } // a head never closed ends where the body begins
      if (at < 0) { if (TO_THE_END.has(name)) break; none.add(name); continue; }
      at = src.indexOf('>', at);
      if (at < 0) break;
      i = at + 1;
      continue;
    }
    if (name === 'br') { if (pre) preLine(); else if (hasText) endLine(); else gap = Math.max(gap, 1); continue; }
    if (name === 'blockquote') { block(0); quote = Math.max(0, quote + (closing ? -1 : 1)); continue; }
    if (name === 'pre') { block(1); pre = Math.max(0, pre + (closing ? -1 : 1)); continue; }
    if (name === 'ul' || name === 'ol') { block(lists.length ? 0 : 1); if (closing) lists.pop(); else lists.push({ ordered: name === 'ol', n: 0 }); continue; }
    if (name === 'li') { block(0); if (!closing) { const l = lists[lists.length - 1]; chunks = [l && l.ordered ? `${++l.n}. ` : '- ']; } continue; }
    if (name === 'td' || name === 'th') { if (closing && hasText) add('   '); continue; }
    if (name === 'tr') { block(0); continue; }
    if (name === 'hr') { block(0); put('----------------------------------------'); continue; }
    if (name === 'a') {
      if (!closing) link = { href: attr(src.slice(lt, end + 1), HREF), text: [] };
      else if (link) {
        const shown = link.text.join('').replace(/\s+/g, ' ').trim(); const href = link.href.trim();
        link = null;
        if (/^(https?:|mailto:)/i.test(href)) {
          const bare = href.replace(/^mailto:/i, '').replace(/\/$/, '');
          if (shown && !shown.replace(/\/$/, '').includes(bare) && !bare.includes(shown.replace(/\/$/, ''))) add(` <${href}>`);
          else if (!shown) add(href);
        }
      }
      continue;
    }
    if (name === 'img') { const alt = attr(src.slice(lt, end + 1), ALT).trim(); if (alt) add(`[${alt}]`); continue; }
    if (BLOCK.has(name)) block(name === 'p' || /^h[1-6]$/.test(name) || name === 'table' ? 1 : 0);
  }
  endLine();
  // No more than one empty line in a row, none at the start or the end.
  const empty = (l) => /^(> )*>?\s*$/.test(l);
  const out = [];
  for (const l of lines) { if (empty(l) && (!out.length || empty(out[out.length - 1]))) continue; out.push(l); }
  while (out.length && empty(out[out.length - 1])) out.pop();
  return out.join('\n');
}
