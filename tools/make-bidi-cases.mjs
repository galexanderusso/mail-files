// Makes tests/fixtures/bidi/cases.json: mixed lines of Hebrew, Arabic, Latin words, numbers and signs, each with
// the order and the depths that the reference program gives it (GNU FriBidi, which follows the Unicode rules for
// text that runs in two directions). Suite 7 holds the connector's own ordering against it.
//   node tools/make-bidi-cases.mjs /path/to/fribidi
// It needs that program, which is not on every computer; the file it writes is kept with the tests.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tool = process.argv[2]; if (!tool) { console.error('usage: node tools/make-bidi-cases.mjs /path/to/fribidi'); process.exit(2); }
const N = 1200; let x = 20261127;
const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
const pick = (a) => a[rnd(a.length)];
const HE = ['שלום', 'עולם', 'המחיר', 'שקלים', 'חוזה', 'בתאריך', 'ב', 'ל', 'מכתב', 'עורך', 'דין'];
const AR = ['السلام', 'عليكم', 'العقد', 'بتاريخ', 'المبلغ', 'شكرا', 'لا', 'الأول', 'إلى', 'محمد', 'في', 'ولا', 'للأسف', 'الآن', 'هذا', 'پارسی', 'گفت'];
const LA = ['Microsoft', 'Word', 'the', 'contract', 'Ltd', 'a', 'PDF', 'email', 'Mr'];
const NUM = ['15/03/2026', '1,250.50', '-5', '50%', '$100', '€20', '+972-3-5551234', '10:30', '3.5', '2026', '7', '12-14', '1.000,00', '#44', '5+3', '100$', '٣٫٥', '١٢٣', '٢٠٢٦/٠٣/١٥'];
const PUN = [', ', '. ', ': ', '! ', '? ', ' - ', ' (', ') ', ' [', '] ', ' "', '" ', '/', ' @ ', ' & ', ' ', ' ', ' ', ' ', '; ', '...', ' <', '> ', '-', ' {', '} '];
const lines = [];
for (let i = 0; i < N; i++) {
  const mode = rnd(5); let s = ''; const k = 2 + rnd(9);
  for (let j = 0; j < k; j++) {
    const r = rnd(10);
    s += mode === 0 ? pick(r < 6 ? HE : r < 8 ? NUM : LA) : mode === 1 ? pick(r < 6 ? AR : r < 8 ? NUM : LA) : mode === 2 ? pick(r < 6 ? LA : r < 8 ? HE : NUM) : mode === 3 ? pick(r < 4 ? HE : r < 7 ? AR : r < 9 ? NUM : LA) : pick(r < 5 ? NUM : r < 8 ? AR : HE);
    s += pick(PUN);
  }
  lines.push(s.trim());
}
const scratch = path.join(PROJECT, 'work', 'bidi-corpus.txt'); fs.mkdirSync(path.dirname(scratch), { recursive: true }); fs.writeFileSync(scratch, `${lines.join('\n')}\n`);
const r = spawnSync(tool, ['--nopad', '--nobreak', '--levels', scratch], { encoding: 'utf8', maxBuffer: 1 << 28 });
const out = (r.stdout || '').split('\n'); const version = (spawnSync(tool, ['--version'], { encoding: 'utf8' }).stdout || '').split('\n')[0];
if (out.length < N * 2) { console.error('the reference program gave no answer'); process.exit(1); }
const cases = lines.map((s, i) => ({ s, v: out[i * 2].replace(/﻿/g, ''), l: out[i * 2 + 1].trim().split(' ').join('') }));
fs.writeFileSync(path.join(PROJECT, 'tests', 'fixtures', 'bidi', 'cases.json'), `${JSON.stringify({ from: version, made: 'node tools/make-bidi-cases.mjs', note: 'v: the line in the order of the page (lam with alef as one sign; the place holder the program leaves for the second letter taken out). l: how deep each character of s lies.', cases })}\n`);
console.log(`${cases.length} lines, ordered by ${version}`);
