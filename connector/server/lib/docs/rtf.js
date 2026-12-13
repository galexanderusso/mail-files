// The text of an RTF document, gone through once. The codes that set typefaces, colours and pictures are left
// out; what is left is the text, with its paragraphs. Letters with accents are written in RTF either as a number
// (\u233) or as a byte in the document's code page (\'e9); both are read.
const SKIPPED = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'generator', 'listtable', 'listoverridetable', 'rsidtbl', 'xmlnstbl', 'mmathPr', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'fldinst', 'bkmkstart', 'bkmkend', 'filetbl', 'revtbl', 'pgdsctbl', 'nonshppict', 'shppict']);
const PAGES = { 437: 'ibm437', 850: 'ibm850', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' };

export function rtfText(buf, limit) {
  const s = buf.toString('latin1'); const n = s.length;
  const out = []; let length = 0; let bytes = [];
  let decoder = new TextDecoder('windows-1252');
  const flush = () => { if (bytes.length) { const t = decoder.decode(Uint8Array.from(bytes)); out.push(t); length += t.length; bytes = []; } };
  const put = (t) => { flush(); out.push(t); length += t.length; };
  const stack = []; let skip = false; let after = 1; let pending = 0; // after: how many stand-in characters follow a \u; pending: how many are still to be passed over
  let i = 0;
  while (i < n && length < limit) {
    const c = s[i];
    if (c === '{') { stack.push([skip, after]); i++; continue; }
    if (c === '}') { const top = stack.pop(); if (top) [skip, after] = top; i++; continue; }
    if (c === '\\') {
      const d = s[i + 1];
      if (d === "'") { const v = parseInt(s.substr(i + 2, 2), 16); i += 4; if (pending) { pending--; continue; } if (!skip && Number.isFinite(v)) bytes.push(v); continue; }
      if (d === '\\' || d === '{' || d === '}') { i += 2; if (pending) { pending--; continue; } if (!skip) bytes.push(d.charCodeAt(0)); continue; }
      if (d === '*') { skip = true; i += 2; continue; }
      if (d === '~') { i += 2; if (!skip) put(' '); continue; }
      if (d === '\n' || d === '\r') { i += 2; if (!skip) put('\n'); continue; }
      let j = i + 1;
      while (j < n && j - i < 40) { const k = s.charCodeAt(j); if ((k >= 0x61 && k <= 0x7a) || (k >= 0x41 && k <= 0x5a)) j++; else break; }
      const word = s.slice(i + 1, j);
      if (!word) { i += 2; continue; } // a sign this reader has no use for
      let k = j; if (s[k] === '-') k++;
      while (k < n && k - j < 12 && s.charCodeAt(k) >= 0x30 && s.charCodeAt(k) <= 0x39) k++;
      const num = k > j ? parseInt(s.slice(j, k), 10) : null;
      i = s[k] === ' ' ? k + 1 : k;
      if (word === 'bin' && num > 0) { i += num; continue; } // raw bytes of a picture: passed over
      if (SKIPPED.has(word)) { skip = true; continue; }
      if (skip) continue;
      if (word === 'par' || word === 'line' || word === 'sect' || word === 'page' || word === 'row') put('\n');
      else if (word === 'tab' || word === 'cell') put('\t');
      else if (word === 'u' && num !== null) { put(String.fromCharCode(num < 0 ? num + 65536 : num)); pending = after; } else if (word === 'uc' && num !== null) after = Math.max(0, Math.min(num, 4));
      else if (word === 'ansicpg' && PAGES[num]) { flush(); try { decoder = new TextDecoder(PAGES[num]); } catch { /* kept as it was */ } } else if (word === 'emdash' || word === 'endash') put('-');
      else if (word === 'lquote' || word === 'rquote') put("'");
      else if (word === 'ldblquote' || word === 'rdblquote') put('"');
      else if (word === 'bullet') put('•');
      continue;
    }
    i++;
    if (c === '\r' || c === '\n') continue;
    if (pending) { pending--; continue; }
    if (!skip) bytes.push(c.charCodeAt(0));
  }
  flush();
  return out.join('').slice(0, limit);
}
