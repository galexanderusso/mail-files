// Going through a piece of XML once, from start to end: for every tag that opens or closes, and for every stretch
// of text between tags, the caller is told. No pattern is used that could start again from the same place, so the
// time taken grows in step with the size, whatever the XML holds.
// on.open(name, tag)   a tag opens (name without its prefix; tag: what stands between < and >)
// on.close(name)       a tag closes (also called for a tag that opens and closes in one)
// on.text(raw)         text between tags, as written (entities not yet turned into characters)
// on.done()            asked now and then: true ends the walk early (enough text has been taken)
export function walk(xml, on) {
  const n = xml.length; let i = 0; let rounds = 0;
  while (i < n) {
    if ((++rounds & 1023) === 0 && on.done && on.done()) return;
    const lt = xml.indexOf('<', i);
    if (lt < 0) { on.text(xml.slice(i)); return; }
    if (lt > i) on.text(xml.slice(i, lt));
    const c = xml.charCodeAt(lt + 1);
    if (c === 0x21) { // comment, CDATA or declaration
      if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); if (e < 0) return; i = e + 3; continue; }
      if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt + 9); if (e < 0) return; on.text(xml.slice(lt + 9, e).replace(/&/g, '&amp;')); i = e + 3; continue; }
    }
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) return;
    i = gt + 1;
    if (c === 0x21 || c === 0x3f) continue;
    const closing = c === 0x2f;
    let a = lt + (closing ? 2 : 1); let b = a;
    while (b < gt) { const ch = xml.charCodeAt(b); if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d || ch === 0x2f) break; b++; }
    for (let k = b - 1; k >= a; k--) if (xml.charCodeAt(k) === 0x3a) { a = k + 1; break; } // the name without its prefix (looked for inside the name only)
    const name = xml.slice(a, b);
    if (closing) on.close(name);
    else { on.open(name, xml.slice(lt + 1, gt)); if (xml.charCodeAt(gt - 1) === 0x2f) on.close(name); }
  }
}

// The value of an attribute in a tag as given to on.open, or ''.
export function attribute(tag, name) {
  let at = 0;
  for (;;) {
    at = tag.indexOf(name, at);
    if (at < 0) return '';
    const before = tag.charCodeAt(at - 1); let k = at + name.length;
    if ((before === 0x20 || before === 0x09 || before === 0x0a || before === 0x0d || before === 0x3a) && tag.charCodeAt(k) === 0x3d) {
      const q = tag[k + 1];
      if (q === '"' || q === "'") { const e = tag.indexOf(q, k + 2); return e < 0 ? '' : tag.slice(k + 2, e); }
      return '';
    }
    at = k;
  }
}
