// Runs one shaped piece of formatted text through the connector's converter and prints how long it took. It is run
// as a program of its own, so that suite 1 can stop it when it takes too long (a conversion cannot be interrupted
// from inside).   node timed-html.mjs <case> <repeats>      (SERVER names the connector under test)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { htmlToText } = await import(pathToFileURL(path.join(path.dirname(process.env.SERVER), 'lib', 'htmltext.js')).href);
const n = Number(process.argv[3]);
const CASES = {
  'tag never closed': () => '<div '.repeat(n),
  'link never closed': () => '<a href="'.repeat(n),
  'script tag never closed': () => '<script '.repeat(n),
  'comment never closed': () => '<!--'.repeat(n),
  'declaration never closed': () => '<!x '.repeat(n),
  'quotes of two kinds, never closed': () => '<a b="x \' '.repeat(n / 2) + "<i c='y ".repeat(n / 2),
  'a table row of very many cells': () => `<table><tr>${'<td>x</td>'.repeat(n)}</tr></table>`,
  'quotes inside quotes, very deep': () => '<blockquote>x'.repeat(n),
  'lists inside lists, very deep': () => '<ul><li>x'.repeat(n),
  'very many links': () => '<a href="https://example.com/a">b</a> '.repeat(n),
  'very many entities': () => '&amp;&#233;&nosuch;&'.repeat(n),
  'a stray < before every word': () => 'a < b '.repeat(n),
};
const input = CASES[process.argv[2]]();
// (Two times are taken: by the clock, and the time the processor worked on it. The second is what the suite
// judges: on a Mac that is busy with other work the clock runs on while this program waits for its turn.)
const t0 = process.hrtime.bigint(); const c0 = process.cpuUsage();
const out = htmlToText(input);
const c = process.cpuUsage(c0);
process.stdout.write(JSON.stringify({ ms: Number((process.hrtime.bigint() - t0) / 1000000n), cpu: Math.round((c.user + c.system) / 1000), in: input.length, out: out.length }));
