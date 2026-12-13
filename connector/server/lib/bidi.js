// Text that runs from right to left (Hebrew, Arabic and their kin), for the PDF. A PDF holds its letters in the
// order they stand on the page, from left to right; text is written in the order it is read. This part turns a
// line from the one order into the other, by the rules that are common to all programs that show such text (the
// Unicode Bidirectional Algorithm, UAX 9, without its explicit marks, which the PDF writer takes out before):
//   - a number, a date or an amount inside such a line keeps its own order, and so does a Latin word;
//   - brackets are turned to face the text they hold;
//   - Arabic letters are given the shape their place in the word asks for (first, middle, last, alone).
// Everything here goes through its input a fixed number of times. A line without such letters is never touched.

// Does a text hold a letter or a digit that runs from right to left?
export const hasRtl = (s) => /[\u0590-\u08ffיִ-﷿ﹰ-ﻼ]|[\ud802\ud803\ud83a\ud83b][\udc00-\udfff]/.test(s);

// ---- The kinds of character the rules know -------------------------------------------------------------------
const L = 0; const R = 1; const AL = 2; const EN = 3; const ES = 4; const ET = 5; const AN = 6; const CS = 7; const NSM = 8; const BN = 9; const WS = 10; const ON = 11;
const RANGES = [ // [from, to, kind], in order; what lies between is L
  [0x00, 0x08, BN], [0x09, 0x09, WS], [0x0a, 0x1f, BN], [0x20, 0x20, WS], [0x21, 0x22, ON], [0x23, 0x25, ET], [0x26, 0x2a, ON], [0x2b, 0x2b, ES], [0x2c, 0x2c, CS], [0x2d, 0x2d, ES], [0x2e, 0x2f, CS],
  [0x30, 0x39, EN], [0x3a, 0x3a, CS], [0x3b, 0x40, ON], [0x5b, 0x60, ON], [0x7b, 0x7e, ON], [0x7f, 0x9f, BN], [0xa0, 0xa0, CS], [0xa1, 0xa1, ON], [0xa2, 0xa5, ET], [0xa6, 0xa9, ON], [0xab, 0xac, ON], [0xad, 0xad, BN], [0xae, 0xaf, ON],
  [0xb0, 0xb1, ET], [0xb2, 0xb3, EN], [0xb4, 0xb4, ON], [0xb6, 0xb8, ON], [0xb9, 0xb9, EN], [0xbb, 0xbf, ON], [0xd7, 0xd7, ON], [0xf7, 0xf7, ON], [0x2b9, 0x2ba, ON], [0x2c2, 0x2cf, ON], [0x2d2, 0x2df, ON], [0x2e5, 0x2ed, ON], [0x2ef, 0x2ff, ON],
  [0x300, 0x36f, NSM], [0x374, 0x375, ON], [0x37e, 0x37e, ON], [0x384, 0x385, ON], [0x387, 0x387, ON], [0x3f6, 0x3f6, ON], [0x483, 0x489, NSM], [0x58a, 0x58a, ON], [0x58d, 0x58e, ON], [0x58f, 0x58f, ET],
  [0x590, 0x590, R], [0x591, 0x5bd, NSM], [0x5be, 0x5be, R], [0x5bf, 0x5bf, NSM], [0x5c0, 0x5c0, R], [0x5c1, 0x5c2, NSM], [0x5c3, 0x5c3, R], [0x5c4, 0x5c5, NSM], [0x5c6, 0x5c6, R], [0x5c7, 0x5c7, NSM], [0x5c8, 0x5ff, R],
  [0x600, 0x605, AN], [0x606, 0x607, ON], [0x608, 0x608, AL], [0x609, 0x60a, ET], [0x60b, 0x60b, AL], [0x60c, 0x60c, CS], [0x60d, 0x60d, AL], [0x60e, 0x60f, ON], [0x610, 0x61a, NSM], [0x61b, 0x64a, AL], [0x64b, 0x65f, NSM],
  [0x660, 0x669, AN], [0x66a, 0x66a, ET], [0x66b, 0x66c, AN], [0x66d, 0x66f, AL], [0x670, 0x670, NSM], [0x671, 0x6d5, AL], [0x6d6, 0x6dc, NSM], [0x6dd, 0x6dd, AN], [0x6de, 0x6de, ON], [0x6df, 0x6e4, NSM], [0x6e5, 0x6e6, AL], [0x6e7, 0x6e8, NSM],
  [0x6e9, 0x6e9, ON], [0x6ea, 0x6ed, NSM], [0x6ee, 0x6ef, AL], [0x6f0, 0x6f9, EN], [0x6fa, 0x710, AL], [0x711, 0x711, NSM], [0x712, 0x72f, AL], [0x730, 0x74a, NSM], [0x74b, 0x7a5, AL], [0x7a6, 0x7b0, NSM], [0x7b1, 0x7bf, AL],
  [0x7c0, 0x7ea, R], [0x7eb, 0x7f3, NSM], [0x7f4, 0x7f5, R], [0x7f6, 0x7f9, ON], [0x7fa, 0x815, R], [0x816, 0x819, NSM], [0x81a, 0x81a, R], [0x81b, 0x823, NSM], [0x824, 0x824, R], [0x825, 0x827, NSM], [0x828, 0x828, R], [0x829, 0x82d, NSM], [0x82e, 0x858, R], [0x859, 0x85b, NSM], [0x85c, 0x85f, R],
  [0x860, 0x8d2, AL], [0x8d3, 0x8e1, NSM], [0x8e2, 0x8e2, AN], [0x8e3, 0x8ff, NSM],
  [0x2000, 0x200a, WS], [0x200b, 0x200d, BN], [0x200f, 0x200f, R], [0x2010, 0x2027, ON], [0x2028, 0x2029, WS], [0x202a, 0x202e, BN], [0x202f, 0x202f, CS], [0x2030, 0x2034, ET], [0x2035, 0x2043, ON], [0x2044, 0x2044, CS], [0x2045, 0x205e, ON], [0x205f, 0x205f, WS], [0x2060, 0x206f, BN],
  [0x2070, 0x2070, EN], [0x2074, 0x2079, EN], [0x207a, 0x207b, ES], [0x207c, 0x207e, ON], [0x2080, 0x2089, EN], [0x208a, 0x208b, ES], [0x208c, 0x208e, ON], [0x20a0, 0x20cf, ET], [0x20d0, 0x20f0, NSM],
  [0x2100, 0x2101, ON], [0x2103, 0x2106, ON], [0x2108, 0x2109, ON], [0x2114, 0x2114, ON], [0x2116, 0x2118, ON], [0x211e, 0x2123, ON], [0x2125, 0x2125, ON], [0x2127, 0x2127, ON], [0x2129, 0x2129, ON], [0x212e, 0x212e, ET], [0x213a, 0x213b, ON], [0x2140, 0x2144, ON], [0x214a, 0x214d, ON], [0x2150, 0x215f, ON], [0x2189, 0x2211, ON], [0x2212, 0x2212, ES], [0x2213, 0x2213, ET], [0x2214, 0x2335, ON], [0x237b, 0x2394, ON], [0x2396, 0x2487, ON], [0x2488, 0x249b, EN], [0x24ea, 0x26ab, ON], [0x26ad, 0x27ff, ON], [0x2900, 0x2bff, ON],
  [0x2e00, 0x2e4f, ON], [0x2e80, 0x2fff, ON], [0x3000, 0x3000, WS], [0x3001, 0x3004, ON], [0x3008, 0x3020, ON], [0x302a, 0x302d, NSM], [0x3030, 0x3030, ON], [0x3036, 0x3037, ON], [0x303d, 0x303f, ON], [0x3099, 0x309a, NSM], [0x309b, 0x309c, ON], [0x30a0, 0x30a0, ON], [0x30fb, 0x30fb, ON],
  [0xfb1d, 0xfb1d, R], [0xfb1e, 0xfb1e, NSM], [0xfb1f, 0xfb28, R], [0xfb29, 0xfb29, ES], [0xfb2a, 0xfb4f, R], [0xfb50, 0xfd3d, AL], [0xfd3e, 0xfd3f, ON], [0xfd40, 0xfdfc, AL], [0xfdfd, 0xfdfd, ON], [0xfdfe, 0xfdff, AL],
  [0xfe00, 0xfe0f, NSM], [0xfe10, 0xfe19, ON], [0xfe20, 0xfe2f, NSM], [0xfe30, 0xfe4f, ON], [0xfe50, 0xfe50, CS], [0xfe51, 0xfe51, ON], [0xfe52, 0xfe52, CS], [0xfe54, 0xfe54, ON], [0xfe55, 0xfe55, CS], [0xfe56, 0xfe5e, ON], [0xfe5f, 0xfe5f, ET], [0xfe60, 0xfe61, ON], [0xfe62, 0xfe63, ES], [0xfe64, 0xfe66, ON], [0xfe68, 0xfe68, ON], [0xfe69, 0xfe6a, ET], [0xfe6b, 0xfe6b, ON],
  [0xfe70, 0xfefe, AL], [0xfeff, 0xfeff, BN], [0xff01, 0xff02, ON], [0xff03, 0xff05, ET], [0xff06, 0xff0a, ON], [0xff0b, 0xff0b, ES], [0xff0c, 0xff0c, CS], [0xff0d, 0xff0d, ES], [0xff0e, 0xff0f, CS], [0xff10, 0xff19, EN], [0xff1a, 0xff1a, CS], [0xff1b, 0xff20, ON], [0xff3b, 0xff40, ON], [0xff5b, 0xff65, ON], [0xffe0, 0xffe1, ET], [0xffe2, 0xffe4, ON], [0xffe5, 0xffe6, ET], [0xffe8, 0xffee, ON], [0xfff9, 0xfffd, ON],
  [0x10800, 0x10fff, R], [0x1e800, 0x1edff, R], [0x1ee00, 0x1eeff, AL], [0x1ef00, 0x1efff, R], [0x1f000, 0x1faff, ON],
];
const FIRST = new Uint8Array(0x900); // the kinds of the first 2,304 characters, looked up at once
for (const [a, b, k] of RANGES) for (let c = a; c <= b && c < FIRST.length; c++) FIRST[c] = k;
const LATER = RANGES.filter((r) => r[1] >= FIRST.length);
export function kindOf(cp) {
  if (cp < FIRST.length) return FIRST[cp];
  let lo = 0; let hi = LATER.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const r = LATER[mid]; if (cp < r[0]) hi = mid - 1; else if (cp > r[1]) lo = mid + 1; else return r[2]; }
  return L;
}

// ---- Arabic: the shape of a letter by its place in the word --------------------------------------------------
// For each letter: where its shapes begin among the "presentation forms", and how many it has (1: alone only;
// 2: alone, last; 4: alone, last, first, middle). The main alphabet lies in one row, in the order of the letters.
const SHAPES = new Map(); export const LETTER_OF = new Map();
{
  const counts = [1, 2, 2, 2, 2, 4, 2, 4, 2, 4, 4, 4, 4, 4, 2, 2, 2, 2, 4, 4, 4, 4, 4, 4, 4, 4]; // 0621 to 063A
  let at = 0xfe80;
  counts.forEach((n, i) => { SHAPES.set(0x621 + i, [at, n]); at += n; });
  [4, 4, 4, 4, 4, 4, 4, 2, 2, 4].forEach((n, i) => { SHAPES.set(0x641 + i, [at, n]); at += n; }); // 0641 to 064A
  // Letters of Persian and Urdu.
  for (const [cp, from, n] of [[0x671, 0xfb50, 2], [0x679, 0xfb66, 4], [0x67e, 0xfb56, 4], [0x686, 0xfb7a, 4], [0x688, 0xfb88, 2], [0x691, 0xfb8c, 2], [0x698, 0xfb8a, 2], [0x6a9, 0xfb8e, 4], [0x6af, 0xfb92, 4], [0x6ba, 0xfb9e, 2], [0x6be, 0xfbaa, 4], [0x6c1, 0xfba6, 4], [0x6cc, 0xfbfc, 4], [0x6d2, 0xfbae, 2]]) SHAPES.set(cp, [from, n]);
  for (const [cp, [from, n]] of SHAPES) for (let k = 0; k < n; k++) LETTER_OF.set(from + k, cp);
}
const TATWEEL = 0x640;
const LAM = 0x644; const LAM_ALEF = new Map([[0x622, 0xfef5], [0x623, 0xfef7], [0x625, 0xfef9], [0x627, 0xfefb]]); // lam with alef: one sign
const isMark = (cp) => kindOf(cp) === NSM;
const joinsBoth = (cp) => cp === TATWEEL || (SHAPES.has(cp) && SHAPES.get(cp)[1] === 4);
const joinsBefore = (cp) => cp === TATWEEL || (SHAPES.has(cp) && SHAPES.get(cp)[1] >= 2); // can be joined to the letter before it

// The code points of a line, with every Arabic letter in the shape its place asks for. `has(cp)`: can the font
// draw this shape? A shape the font lacks is left as the plain letter. Marks above and below letters do not part
// the letters they stand between.
export function shapeArabic(cps, has = () => true) {
  const out = []; const n = cps.length;
  const before = (i) => { for (let k = i - 1; k >= 0; k--) if (!isMark(cps[k])) return cps[k]; return 0; };
  const after = (i) => { for (let k = i + 1; k < n; k++) if (!isMark(cps[k])) return k; return -1; };
  for (let i = 0; i < n; i++) {
    const cp = cps[i]; const shape = SHAPES.get(cp);
    if (!shape) { out.push(cp); continue; }
    const prev = before(i); const nextAt = after(i); const next = nextAt < 0 ? 0 : cps[nextAt];
    const toPrev = shape[1] >= 2 && prev !== 0 && joinsBoth(prev);
    if (cp === LAM && LAM_ALEF.has(next) && nextAt === i + 1) { const sign = LAM_ALEF.get(next) + (toPrev ? 1 : 0); if (has(sign)) { out.push(sign); i++; continue; } }
    const toNext = shape[1] === 4 && next !== 0 && joinsBefore(next);
    const which = toPrev && toNext ? 3 : toNext ? 2 : toPrev ? 1 : 0;
    const want = shape[0] + which;
    out.push(has(want) ? want : cp);
  }
  return out;
}

// ---- The order on the page ------------------------------------------------------------------------------------
const PAIRS = new Map([[0x28, 0x29], [0x5b, 0x5d], [0x7b, 0x7d], [0xab, 0xbb], [0x2039, 0x203a], [0x3c, 0x3e]]);
const MIRROR = new Map(); for (const [a, b] of PAIRS) { MIRROR.set(a, b); MIRROR.set(b, a); }
const BRACKETS = new Map([[0x28, 0x29], [0x5b, 0x5d], [0x7b, 0x7d]]); const CLOSERS = new Set(BRACKETS.values());

// For the code points of one paragraph: the direction of the paragraph (0: left to right, 1: right to left) and
// for every character how deep it lies (an even number runs left to right, an odd one right to left).
export function levelsOf(cps) {
  const n = cps.length; const orig = new Uint8Array(n); for (let i = 0; i < n; i++) orig[i] = kindOf(cps[i]);
  let base = 0; for (let i = 0; i < n; i++) { if (orig[i] === L) break; if (orig[i] === R || orig[i] === AL) { base = 1; break; } }
  const t = Uint8Array.from(orig); const dir = base ? R : L;
  // W1: a mark takes the kind of what it stands on. (Characters that are not shown take part as marks do.)
  for (let i = 0, prev = dir; i < n; i++) { if (t[i] === NSM || t[i] === BN) t[i] = prev; else prev = t[i]; }
  // W2: a European number after an Arabic letter is an Arabic number. W3: an Arabic letter is a right-to-left letter.
  for (let i = 0, strong = dir; i < n; i++) { if (t[i] === L || t[i] === R || t[i] === AL) strong = t[i]; else if (t[i] === EN && strong === AL) t[i] = AN; }
  for (let i = 0; i < n; i++) if (t[i] === AL) t[i] = R;
  // W4: one separator between two numbers of a kind belongs to the number.
  for (let i = 1; i < n - 1; i++) { if (t[i] === ES && t[i - 1] === EN && t[i + 1] === EN) t[i] = EN; else if (t[i] === CS && t[i - 1] === t[i + 1] && (t[i - 1] === EN || t[i - 1] === AN)) t[i] = t[i - 1]; }
  // W5: signs such as % and the currency signs beside a European number belong to it.
  for (let i = 0; i < n; i++) {
    if (t[i] !== ET) continue;
    let j = i; while (j < n && t[j] === ET) j++;
    if ((i > 0 && t[i - 1] === EN) || (j < n && t[j] === EN)) for (let k = i; k < j; k++) t[k] = EN;
    i = j - 1;
  }
  // W6: what is left of them is neutral. W7: a European number after a left-to-right letter runs with it.
  for (let i = 0; i < n; i++) if (t[i] === ES || t[i] === ET || t[i] === CS) t[i] = ON;
  for (let i = 0, strong = dir; i < n; i++) { if (t[i] === L || t[i] === R) strong = t[i]; else if (t[i] === EN && strong === L) t[i] = L; }
  // N0: a pair of brackets takes the direction of what it holds, or of what stands before it.
  const strongOf = (k) => (k === L ? L : k === R || k === EN || k === AN ? R : -1);
  const open = [];
  for (let i = 0; i < n && open.length < 64; i++) {
    if (orig[i] !== ON) continue;
    if (BRACKETS.has(cps[i])) { open.push(i); continue; }
    if (!CLOSERS.has(cps[i])) continue;
    let at = -1; for (let k = open.length - 1; k >= 0; k--) if (BRACKETS.get(cps[open[k]]) === cps[i]) { at = k; break; }
    if (at < 0) continue;
    const a = open[at]; open.length = at;
    let same = false; let other = false; for (let k = a + 1; k < i; k++) { const s = strongOf(t[k]); if (s === dir) same = true; else if (s >= 0) other = true; }
    let give = -1;
    if (same) give = dir; else if (other) { let ctx = dir; for (let k = a - 1; k >= 0; k--) { const s = strongOf(t[k]); if (s >= 0) { ctx = s; break; } } give = ctx === dir ? dir : (dir === L ? R : L); }
    if (give >= 0) { t[a] = give; t[i] = give; for (const end of [a, i]) for (let k = end + 1; k < n && orig[k] === NSM; k++) t[k] = give; }
  }
  // N1, N2: what is neutral between two runs of one direction takes it; otherwise the direction of the paragraph.
  const neutral = (k) => k === WS || k === ON || k === BN || k === NSM;
  for (let i = 0; i < n; i++) {
    if (!neutral(t[i])) continue;
    let j = i; while (j < n && neutral(t[j])) j++;
    const lead = i > 0 ? strongOf(t[i - 1]) : dir; const trail = j < n ? strongOf(t[j]) : dir;
    const give = lead === trail && lead >= 0 ? lead : dir;
    for (let k = i; k < j; k++) t[k] = give;
    i = j - 1;
  }
  // I1, I2: how deep each character lies.
  const levels = new Uint8Array(n);
  for (let i = 0; i < n; i++) levels[i] = base === 0 ? (t[i] === R ? 1 : t[i] === AN || t[i] === EN ? 2 : 0) : (t[i] === L || t[i] === EN || t[i] === AN ? 2 : 1);
  return { base, levels, kinds: orig };
}

// One line of a paragraph (its code points from `from` up to `to`) in the order it stands on the page, as a
// string. Blanks at its end take the direction of the paragraph, and brackets that run right to left are turned
// round.
export function visualLine(cps, info, from = 0, to = cps.length) {
  const n = to - from; const lv = info.levels.slice(from, to);
  for (let i = n - 1; i >= 0 && (info.kinds[from + i] === WS || info.kinds[from + i] === BN); i--) lv[i] = info.base;
  const order = Array.from({ length: n }, (_, i) => i);
  let high = 0; let lowOdd = 99; for (let i = 0; i < n; i++) { if (lv[i] > high) high = lv[i]; if ((lv[i] & 1) && lv[i] < lowOdd) lowOdd = lv[i]; }
  for (let level = high; level >= lowOdd; level--) {
    for (let i = 0; i < n; i++) {
      if (lv[order[i]] < level) continue;
      let j = i; while (j < n && lv[order[j]] >= level) j++;
      for (let a = i, b = j - 1; a < b; a++, b--) { const x = order[a]; order[a] = order[b]; order[b] = x; }
      i = j - 1;
    }
  }
  // (A mark above or below a letter of such a run now stands before its letter in the order of the page. It is
  // left there: the fonts draw a mark of these scripts over the letter that follows it on the page.)
  let out = '';
  for (let i = 0; i < n; i++) { const k = order[i]; const cp = cps[from + k]; out += String.fromCodePoint((lv[k] & 1) && MIRROR.has(cp) ? MIRROR.get(cp) : cp); }
  return out;
}
