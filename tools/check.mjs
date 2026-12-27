// The project's own checks, in one command (run from the project folder):
//   node tools/check.mjs quick     under a minute; runs by itself before every commit (tools/hooks/pre-commit)
//   node tools/check.mjs full      the quick checks, the self-check and all suites
//   node tools/check.mjs record    writes the reference files again after a change that was decided on purpose
//                                  (tool list and instructions, fingerprint of node_modules, number of checks)
// Option: --connector <folder>  checks another copy of the connector (an unpacked bundle, or a copy broken on
//                               purpose to see that a check can fail).
// Everything runs on made-up stores in scratch folders under work/. The real Mail store, the real data folder, the
// real Mail application and real windows are never used.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const mode = args[0];
const optAt = args.indexOf('--connector');
const CONNECTOR = optAt > 0 ? path.resolve(args[optAt + 1]) : path.join(PROJECT, 'connector');
const OWN = CONNECTOR === path.join(PROJECT, 'connector');
if (!['quick', 'full', 'record'].includes(mode)) { console.error('usage: node tools/check.mjs quick|full|record [--connector <folder>]'); process.exit(2); }
const SERVER_DIR = path.join(CONNECTOR, 'server');
const EXPECT = path.join(PROJECT, 'tools', 'expected');
const BASE = path.join(PROJECT, 'work', mode === 'full' ? 'base' : 'quick-base');
const childEnv = { PATH: process.env.PATH || '', HOME: process.env.HOME || '', TEST_BASE: BASE, SERVER: path.join(SERVER_DIR, 'index.js'), TZ: 'UTC' };
if (process.env.MAILFILES_PDF_FONTS) childEnv.MAILFILES_PDF_FONTS = process.env.MAILFILES_PDF_FONTS; // a tester may name the fonts for the PDF
const node = (a, opts = {}) => spawnSync(process.execPath, a, { cwd: PROJECT, env: childEnv, encoding: 'utf8', maxBuffer: 1 << 27, ...opts });

const results = [];
const say = (ok, name, detail = '') => { results.push({ ok, name, detail }); console.log(`${ok === true ? '  ok   ' : ok === 'note' ? '  note ' : '  FAIL '}${name}${detail ? `\n         ${String(detail).split('\n').join('\n         ')}` : ''}`); };
const ownFiles = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) ownFiles(p, out); else out.push(p); } return out; };
const jsFiles = () => ownFiles(SERVER_DIR).filter((f) => f.endsWith('.js'));
const scripts = () => ownFiles(path.join(SERVER_DIR, 'mailapp')).filter((f) => f.endsWith('.applescript'));
const rel = (f) => path.relative(CONNECTOR, f);
const linesOf = (files, rx, strip = (l) => l) => { const hits = []; for (const f of files) fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (rx.test(strip(l))) hits.push(`${rel(f)} line ${i + 1}: ${l.trim().slice(0, 100)}`); }); return hits; };

// ---- The single checks ------------------------------------------------------------------------------------------
function syntax() {
  const bad = [];
  for (const f of jsFiles()) { const r = node(['--check', f]); if (r.status !== 0) bad.push(`${rel(f)}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || 'does not parse'}`); }
  say(!bad.length, `every program file of the connector can be read by Node (${jsFiles().length} files)`, bad.join('\n'));
}
function loads() {
  // Every part can be loaded on its own: a forgotten import or a name used but never defined shows here.
  const r = node(['--input-type=module', '-e', `const files = ${JSON.stringify(jsFiles().filter((f) => !f.endsWith(`${path.sep}index.js`)).map((f) => pathToFileURL(f).href))}; const bad = []; for (const f of files) { try { await import(f); } catch (e) { bad.push(f.split('/server/')[1] + ': ' + e.message); } } process.stdout.write(JSON.stringify(bad));`], { env: { ...childEnv, NODE_NO_WARNINGS: '1' } });
  let bad = ['could not be tried']; try { bad = JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch { bad = [(r.stderr || 'no answer').slice(0, 300)]; }
  say(!bad.length, 'every part of the connector loads on its own (no forgotten import)', bad.join('\n'));
}
function versions() {
  const a = (fs.readFileSync(path.join(SERVER_DIR, 'lib', 'config.js'), 'utf8').match(/export const VERSION = '([^']+)'/) || [])[1];
  const b = JSON.parse(fs.readFileSync(path.join(CONNECTOR, 'package.json'), 'utf8')).version;
  const c = JSON.parse(fs.readFileSync(path.join(CONNECTOR, 'manifest.json'), 'utf8')).version;
  say(Boolean(a) && a === b && b === c, `the version is the same in its three places (${a})`, a === b && b === c ? '' : `config.js ${a}, package.json ${b}, manifest.json ${c}`);
  // (1.5.3) The README names the version too, in one line of its own: rc.4 of 1.5.2 still named 1.5.1.
  const named = [...fs.readFileSync(path.join(CONNECTOR, 'README.md'), 'utf8').matchAll(/\bThis is version ([0-9][0-9A-Za-z.-]*[0-9A-Za-z])/g)].map((m) => m[1]);
  say(named.length === 1 && named[0] === a, 'the line "This is version" of the README stands there once and names the same version', `config.js ${a}, README.md ${named.length ? named.join(' and ') : 'has no such line'}`);
  return a;
}
function dashes() {
  const files = [...jsFiles(), ...scripts(), path.join(CONNECTOR, 'README.md'), path.join(CONNECTOR, 'manifest.json')].filter((f) => fs.existsSync(f));
  if (OWN) files.push(...ownFiles(path.join(PROJECT, 'tests')).filter((f) => f.endsWith('.mjs')));
  const hits = [];
  for (const f of files) fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (l.includes(String.fromCharCode(0x2014))) hits.push(`${path.relative(PROJECT, f)} line ${i + 1}`); });
  say(!hits.length, 'no long dash in the program, its scripts, the README or the tests', hits.slice(0, 10).join('\n'));
}
// (1.3.1) Nothing in connector/ outside node_modules names who checked or decided, the person the connector was made
// for, his Macs, or a path into a real home folder. The author's name stays only as the author, in LICENSE,
// manifest.json and package.json. Every file is read, the scripts, the samples of the self-check and the README
// included.
const PRIVATE_WORDS = [/Claude Chat/i, /\bChat\b/, /\bowner('s)?\b/i, /Gustavo/i, /Alexander-Russo/i, /\biMac\b/i, /MacBook/i,
  /\/Users\/(?!name\/)[A-Za-z0-9]/];
const AUTHOR_FILES = ['LICENSE', 'manifest.json', 'package.json'];
function privateWords() {
  const files = ownFiles(CONNECTOR).filter((f) => !rel(f).split(path.sep).includes('node_modules'));
  const hits = [];
  for (const f of files) {
    const text = fs.readFileSync(f).toString('latin1'); const r = rel(f);
    text.split('\n').forEach((l, i) => {
      const line = AUTHOR_FILES.includes(r) ? l.replace(/Gustavo Alexander-Russo/g, '') : l;
      const w = PRIVATE_WORDS.find((x) => x.test(line));
      if (w) hits.push(`${r} line ${i + 1} (${w.source}): ${l.trim().slice(0, 90)}`);
    });
  }
  say(!hits.length, `no checker, owner, Mac of his or home folder named in connector/ outside node_modules (${files.length} files; the author only as the author)`, hits.slice(0, 12).join('\n') + (hits.length > 12 ? `\n... and ${hits.length - 12} more` : ''));
}
function network() {
  const rx = /from\s+['"](node:)?(http|https|http2|net|tls|dgram|dns)['"]|require\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns)['"]\s*\)|\bfetch\s*\(|XMLHttpRequest|WebSocket|\bcurl\b|\bdo shell script\b|\bopen location\b/;
  // (One line is allowed to hold such names: the one in the reading thread that takes them away.)
  // (1.4.0, the decision of 12 December 2026, 18:29) Every connection goes through one part, lib/net.js.
  const door = 'server/lib/net.js';
  const hits = linesOf([...jsFiles().filter((f) => rel(f) !== door), ...scripts()], rx).filter((l) => !/^server\/lib\/reader-thread\.js line \d+: const TAKEN_AWAY = \[/.test(l));
  say(!hits.length, "no part of the connector but the one door (lib/net.js), and no script for Mail, names anything that could open a network connection", hits.slice(0, 10).join('\n'));
  // The door names exactly the hosts recorded (five since 1.5.0), with their ports; no other host stands in the code as an address.
  const net = fs.existsSync(path.join(SERVER_DIR, 'lib', 'net.js')) ? fs.readFileSync(path.join(SERVER_DIR, 'lib', 'net.js'), 'utf8') : '';
  const block = /export const HOSTS = Object\.freeze\(\{([^}]*)\}\);/.exec(net);
  const listed = block ? Object.fromEntries([...block[1].matchAll(/'([a-z0-9.-]+)':\s*(\d+)/g)].map((m) => [m[1], Number(m[2])])) : null;
  const want = JSON.parse(fs.readFileSync(path.join(PROJECT, 'tools', 'expected', 'hosts.json'), 'utf8'));
  say(Boolean(listed) && JSON.stringify(listed) === JSON.stringify(want), `lib/net.js connects to the ${Object.keys(want).length} hosts recorded in tools/expected/hosts.json and no other (another one needs a decision, a recording and a commit of its own)`, JSON.stringify(listed));
  // (XML name spaces, "xmlns=...", are names, not addresses: the documents the self-check makes carry them.)
  // (The made-up store and the self-check's own made-up messages carry made-up addresses as text: not looked at.)
  const addr = linesOf(jsFiles().filter((f) => !/^server\/preflight(\.js|\/)/.test(rel(f))), /\b(?:https?|wss?|ftp|imaps?|smtps?):\/\/(?!(?:imap\.mail\.me\.com|imap\.gmail\.com|graph\.microsoft\.com|login\.microsoftonline\.com|outlook\.office365\.com|localhost|127\.0\.0\.1)[:/'"`$])[a-z0-9]/i, (l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '').replace(/xmlns(?::\w+)?=\\?["'][^"'\\]*\\?["']/g, ''));
  say(!addr.length, 'no address of any other host stands in the code of the connector', addr.slice(0, 8).join('\n'));
  // (1.5.0) The fifth host, outlook.office365.com: named in the door only, its address always checked there, asked for in one place, for a
  // larger file of a draft; and its address, which holds an access code, put into no error, reply or log.
  const fifth = [...linesOf(jsFiles().filter((f) => rel(f) !== door), /uploadAddress\(|upload: true|uploadUrl/, (l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, ''))];
  const graphJs = fs.readFileSync(path.join(SERVER_DIR, 'lib', 'graph.js'), 'utf8');
  say(fifth.length === 2 && fifth.every((l) => l.startsWith('server/lib/graph.js')) && /const to = uploadAddress\(s && s\.uploadUrl\);/.test(graphJs) && !/\$\{(?:to|s\.uploadUrl)\b/.test(graphJs) && /if \(upload \|\| u\.hostname === UPLOAD_HOST\) \{[\s\S]{0,200}uploadAddress\(url\);/.test(net) && !/\$\{(?:link|url|u(?:\.(?:pathname|search|href))?)\}`\)/.test(net),
    'the address for a larger file is checked in the door, used in one place only, and named in no error', fifth.join('\n'));
  // The one listener: 127.0.0.1, in the door, and nowhere else.
  const listens = linesOf(jsFiles(), /\.listen\s*\(|createServer\s*\(/, (l) => l.replace(/\/\/.*$/, ''));
  say(listens.length === 2 && listens.every((l) => l.startsWith('server/lib/net.js')) && /server\.listen\(0, '127\.0\.0\.1',/.test(net), 'the connector listens in one place only (the Microsoft sign-in in lib/net.js), on 127.0.0.1', listens.join('\n'));
  // Certificates are always checked: nothing turns the check off.
  const unchecked = linesOf(jsFiles(), /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED|checkServerIdentity\s*:\s*\(\)/);
  say(!unchecked.length && /rejectUnauthorized: true/.test(net), 'the certificate of every server is checked, and nothing in the code turns that off', unchecked.join('\n'));
}
// (1.4.0, the check of 16 December 2026, point 4) What a user reads before installing says what the program does: the
// long description of the manifest, and the README, name every host, the listener and the Keychain, and neither says any
// more that there is no network or that no password is handled.
function networkSaid() {
  const hosts = Object.keys(JSON.parse(fs.readFileSync(path.join(PROJECT, 'tools', 'expected', 'hosts.json'), 'utf8')));
  const texts = { 'the long description in manifest.json': String(JSON.parse(fs.readFileSync(path.join(CONNECTOR, 'manifest.json'), 'utf8')).long_description || ''), 'README.md': fs.readFileSync(path.join(CONNECTOR, 'README.md'), 'utf8') };
  const wrong = [];
  for (const [name, text] of Object.entries(texts)) {
    const flat = text.replace(/\s+/g, ' ');
    for (const x of [...hosts, '127.0.0.1', 'Keychain']) if (!flat.includes(x)) wrong.push(`${name} does not name ${x}`);
    for (const rx of [/(^|[.:] )It makes no network connections?\b/i, /never handles passwords/i]) { const m = rx.exec(flat); if (m) wrong.push(`${name} says "${m[0].replace(/^[.:] /, '')}"`); }
  }
  say(!wrong.length, 'the long description and the README name the network (every host, the listener) and the Keychain, and deny neither', wrong.join('\n'));
}
function otherPrograms() {
  // Only three parts may start another program: the door to Mail, the permission window, and the part that marks
  // saved files as having come from outside.
  // (1.4.0) Two more: the Keychain (lib/keychain.js) and the Microsoft sign-in (lib/signin.js).
  const allowed = new Set(['server/lib/mailapp.js', 'server/lib/confirm.js', 'server/lib/quarantine.js', 'server/lib/keychain.js', 'server/lib/signin.js']);
  const hits = linesOf(jsFiles().filter((f) => !allowed.has(rel(f))), /child_process|\bexecFile(Sync)?\b|\bspawn(Sync)?\s*\(|\bexecSync\s*\(|\bfork\s*\(|osascript/);
  say(!hits.length, 'only the door to Mail (lib/mailapp.js), the permission window (lib/confirm.js), the part that marks saved files (lib/quarantine.js), the Keychain (lib/keychain.js) and the Microsoft sign-in (lib/signin.js) start another program', hits.slice(0, 10).join('\n'));
  const bare = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '')).join('\n') : '');
  const progs = (t) => [...t.matchAll(/['"`](\/[A-Za-z0-9_./-]+)['"`]/g)].map((m) => m[1]).filter((p) => p.startsWith('/usr/') || p.startsWith('/bin/') || p.startsWith('/sbin/') || p.startsWith('/System/') || p.startsWith('/Applications/'));
  const kc = bare(path.join(SERVER_DIR, 'lib', 'keychain.js'));
  say(progs(kc).join() === '/usr/bin/security' && !/osascript|\bsh\b|shell\s*:/.test(kc) && !/run\(\[[^\]]*add-generic-password/.test(kc) && /run\(\['-i'\], lines\)/.test(kc) && /child\.stdin\.end\(input\)/.test(kc),
    "the Keychain part starts /usr/bin/security and nothing else, and gives the secret on its standard input, never on a command line", `programs: ${progs(kc).join(', ')}`);
  // (1.4.0-rc.2, point 6 of the check) A part that writes to another program's standard input also listens for an
  // error on it: if that program ends before reading, the error would otherwise stop the connector.
  const writers = jsFiles().map((f) => ({ f, t: bare(f) })).filter((x) => /\.stdin\.(end|write)\(/.test(x.t));
  const deaf = writers.filter((x) => !/\.stdin\.on\(\s*'error'/.test(x.t)).map((x) => rel(x.f));
  say(!deaf.length, `every part that writes to another program's standard input also handles an error on it (${writers.length} part(s))`, deaf.join(', '));
  const si = bare(path.join(SERVER_DIR, 'lib', 'signin.js'));
  say(progs(si).join() === '/usr/bin/open' && !/osascript|\bsh\b|shell\s*:/.test(si) && /execFile\(cmd, \[\.\.\.first, url\]/.test(si) && /`\$\{base\(reg\)\}\/authorize\?\$\{q\}`/.test(si) && /const base = \(reg\) => `https:\/\/login\.microsoftonline\.com\/\$\{reg\.tenant\}\/oauth2\/v2\.0`;/.test(si) && /GUID\.test\(client\) && GUID\.test\(tenant\)/.test(si),
    'the Microsoft sign-in starts /usr/bin/open and nothing else, with the sign-in address built from fixed parts and two identifiers checked to be identifiers', `programs: ${progs(si).join(', ')}`);
  // The third of them can start one program only, the system's own tool for marks on files, and can only set the one
  // mark and read it back.
  const q = fs.readFileSync(path.join(SERVER_DIR, 'lib', 'quarantine.js'), 'utf8').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const programs = [...q.matchAll(/['"`](\/[A-Za-z0-9_./-]+)['"`]/g)].map((m) => m[1]);
  const flags = [...q.matchAll(/\[\s*'(-[a-z]+)'/g)].map((m) => m[1]).sort().join();
  say(programs.join() === '/usr/bin/xattr' && flags === '-p,-w' && (q.match(/com\.apple\.[a-z]+/g) || []).every((x) => x === 'com.apple.quarantine') && !/osascript|\bsh\b|shell\s*:/.test(q), 'the part that marks saved files starts the system\'s tool for marks and nothing else, and can only set the one mark and read it back', `programs: ${programs.join(', ')}; uses: ${flags}`);
  const tells = linesOf(jsFiles(), /tell application|Apple ?events?\b.*\bsend\b/i).filter((l) => !/lib\/mailapp\.js|lib\/confirm\.js/.test(l));
  say(!tells.length, 'no other part holds anything addressed to the Mail application', tells.slice(0, 5).join('\n'));
}
function readingThread() {
  // Documents are read in a thread beside the connector, so that a document can be stopped from outside. One part
  // starts that thread, and the thread is held to its one purpose.
  const starter = 'server/lib/reader.js'; const thread = 'server/lib/reader-thread.js'; const standIn = 'server/preflight/never-thread.js';
  const code = (f) => fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
  const names = linesOf(jsFiles().filter((f) => ![starter, thread, standIn].includes(rel(f))), /worker_threads|\bnew Worker\b|\bWorker\s*\(/);
  const src = code(path.join(SERVER_DIR, 'lib', 'reader.js'));
  const starts = (src.match(/new Worker\(/g) || []).length;
  say(!names.length && starts === 1 && /new Worker\(thread, \{[^}]*resourceLimits: \{ maxOldGenerationSizeMb: limits\.heapMb\b/.test(src) && /const THREAD = new URL\('\.\/reader-thread\.js', import\.meta\.url\);/.test(src) && /thread = THREAD/.test(src),
    'a thread is started in one place only (lib/reader.js), with its limit on memory, and it runs the one file lib/reader-thread.js', names.concat(starts === 1 ? [] : [`${starts} places in lib/reader.js start a thread`]).slice(0, 8).join('\n'));
  // Another file is put in the thread's place only by the self-check, and only its own stand-in.
  const others = linesOf(jsFiles(), /makeReader\(\s*\{/).filter((l) => !/^server\/preflight\.js line \d+: .*makeReader\(\{ thread: new URL\('\.\/preflight\/never-thread\.js', import\.meta\.url\)/.test(l) && !/^server\/lib\/reader\.js line \d+: export function makeReader\(/.test(l));
  say(!others.length, 'only the self-check puts another file in the place of the reading thread, and only its own stand-in that never answers', others.join('\n'));
  // Everything the thread loads, followed from its own file: none of it may name a part of the system that opens
  // files, starts programs or opens connections. It may load the unpacker, its own readers and the one library.
  const seen = new Set(); const bad = [];
  const follow = (f) => {
    if (seen.has(f)) return; seen.add(f);
    if (!fs.existsSync(f)) { bad.push(`${rel(f)}: not found`); return; }
    const t = code(f);
    for (const m of t.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
      const what = m[1];
      if (what.startsWith('.')) follow(path.resolve(path.dirname(f), what));
      else if (!['node:worker_threads', 'node:zlib', 'unpdf'].includes(what)) bad.push(`${rel(f)}: loads ${what}`);
    }
    if (/\brequire\s*\(|process\.binding|process\.dlopen|\bcreateRequire\b|import\s*\(\s*[^'"\s]/.test(t)) bad.push(`${rel(f)}: loads something by a name that is worked out while it runs`);
    if (/node:(fs|child_process|net|http|https|http2|tls|dgram|dns|os|vm|cluster|inspector)\b/.test(t)) bad.push(`${rel(f)}: names a part that opens files, starts programs or opens connections`);
  };
  follow(path.join(SERVER_DIR, 'lib', 'reader-thread.js'));
  const t = code(path.join(SERVER_DIR, 'lib', 'reader-thread.js'));
  const takes = /const TAKEN_AWAY = \['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Request'\];/.test(t) && t.indexOf('TAKEN_AWAY) {') > 0 && t.indexOf('TAKEN_AWAY) {') < t.indexOf("import('./docs/read.js')");
  say(!bad.length && takes && !/workerData|process\.env|process\.argv/.test([...seen].map(code).join('\n')), `the reading thread and all it loads (${seen.size} files) name nothing that opens files, starts programs or opens connections, and what the runtime offers for connections is taken away before a reader is loaded`, bad.concat(takes ? [] : ['the thread does not take the connection parts away before it loads its readers']).slice(0, 10).join('\n'));
  const never = code(path.join(SERVER_DIR, 'preflight', 'never-thread.js'));
  say(!/import\s*\(|from\s+['"](?!node:worker_threads['"])/.test(never) && /for \(;;\)/.test(never), 'the stand-in thread of the self-check loads nothing and does nothing but never answer');
}
function oneWindowRoutine() {
  // (1.3.0-rc.2, point 4 of the check of 1.3.0-rc.1) Mail's windows are read, and a main window is opened, in one
  // routine only, lib/mailwindows.js, so that every tool that works Mail's windows or menus keeps the same rules and an
  // improvement reaches all of them. No other file names the four scripts for it (the self-check's list of the scripts
  // that are meant to be there excepted).
  const shared = 'server/lib/mailwindows.js';
  const hits = linesOf(jsFiles().filter((f) => rel(f) !== shared), /['"`](visible-windows|draft-windows|open-viewer|ui-windows|ui-delete-windows)['"`]/, (l) => l.replace(/\/\/.*$/, ''))
    .filter((l) => !/^server\/preflight\.js line \d+: const SCRIPTS_MEANT = \[/.test(l));
  const there = fs.existsSync(path.join(SERVER_DIR, 'lib', 'mailwindows.js'));
  say(there && !hits.length, "Mail's windows are read, and a main window opened, only through the one shared routine (lib/mailwindows.js)", [...(there ? [] : ['lib/mailwindows.js is not there']), ...hits].slice(0, 10).join('\n'));
}
function noSending() {
  // (Since rc.11 the scripts whose names begin with "ui-" speak to System Events about Mail's windows, for making a
  // mailbox on an Exchange account through Mail's own window "New Mailbox"; since 1.3.0 also for deleting an empty
  // mailbox through Mail's own menu item "Delete Mailbox…" and Mail's own question after it.)
  const expected = ['accounts', 'check-message', 'draft-new', 'draft-reply', 'draft-windows', 'empty-state', 'fetch-message', 'inside-listed', 'mailbox-listed', 'make-inside', 'make-mailbox', 'move', 'open-viewer', 'probe', 'rename-mailbox', 'rules-naming', 'select-mailbox', 'set-status', 'ui-click-delete', 'ui-click-new', 'ui-click-popup', 'ui-click-popup-number', 'ui-close-popup', 'ui-delete-windows', 'ui-find-question', 'ui-find-window', 'ui-location', 'ui-location-items', 'ui-popup-state', 'ui-press', 'ui-press-delete', 'ui-question-texts', 'ui-set-name', 'ui-switch', 'ui-window-texts', 'ui-windows', 'visible-windows'].sort();
  const names = scripts().map((f) => path.basename(f, '.applescript')).sort();
  say(names.join() === expected.join(), `the scripts for Mail are the ${expected.length} that are meant to be there`, names.join(', '));
  const code = (l) => l.replace(/--.*$/, ''); // what a script does, without its comments
  const send = linesOf(scripts(), /\bsend\b/i);
  say(!send.length, 'no script for Mail holds the word "send", in a command or in a comment', send.join('\n'));
  // (1.3.0) The commands, without the words in quotation marks: a script may name Mail's menu item "Delete Mailbox…"
  // and the button "Delete" of Mail's own question, but no script uses Mail's own command delete, on anything.
  const command = (l) => code(l).replace(/"[^"]*"/g, '""');
  const harm = linesOf(scripts(), /\b(delete|erase|empty|bounce|redirect|synchronize|import Mail mailbox|perform mail action|set deleted status|set junk mail status|quit|activate|launch)\b/i, command);
  say(!harm.length, 'no script for Mail deletes, erases, empties, redirects, or starts or quits Mail, by a command of its own', harm.join('\n'));
  const named = linesOf(scripts(), /"[^"]*\bdelete\b[^"]*"/i, code).filter((l) => !/^server\/mailapp\/(ui-delete-windows|ui-click-delete|ui-press-delete)\.applescript line/.test(l));
  say(!named.length, 'only the three scripts for Mail\'s menu item "Delete Mailbox…" and its question name the word "Delete", in quotation marks', named.join('\n'));
  // A script that takes a message by its number must first make sure it is the message the connector means.
  const unsure = scripts().filter((f) => { const t = fs.readFileSync(f, 'utf8').split('\n').map(code).join('\n'); return /class mssg|first message of/.test(t) && !(/error "MAILFILES-NOT-SAME"/.test(t) && /if not \(my sameMessage\(/.test(t)); }).map(rel);
  say(!unsure.length && scripts().filter((f) => /MAILFILES-NOT-SAME/.test(fs.readFileSync(f, 'utf8'))).length === 5, 'the five scripts that take a message by its number first make sure it is the message the connector means', unsure.join(', '));
  const visible = linesOf(scripts(), /visible\s*:\s*true|opening window true|with opening window|\bmake new (message viewer|window)\b|\bopen (location|window)\b/i, code).filter((l) => !/^server\/mailapp\/open-viewer\.applescript line \d+:\s*make new message viewer$/.test(l));
  say(!visible.length, 'no script for Mail opens a window in Mail, except open-viewer, which opens one main window and does nothing else', visible.join('\n'));
  // Nothing is ever typed into Mail (decided for rc.11): no keystroke and no key code, in any script.
  const typed = linesOf(scripts(), /\bkeystroke\b|\bkey code\b|\bkey down\b/i, code);
  say(!typed.length, 'no script types: no keystroke and no key code', typed.join('\n'));
  // Every click and press is waited for (a click sent without waiting was lost: menu test 0.0.2).
  const unheard = linesOf(scripts(), /ignoring application responses/i, code);
  say(!unheard.length, 'no script sends a click without waiting for its answer', unheard.join('\n'));
  // What the scripts about Mail's windows may press: a menu item, the list "Location" and its item, a button.
  const clicks = linesOf(scripts().filter((f) => path.basename(f).startsWith('ui-')), /\b(click|perform action|set value)\b/i, code).map((l) => l.replace(/^.*?: \s*/, '').trim());
  // (1.3.0) The menu item and the button by its name twice each: once for "New Mailbox", once for deleting.
  const allowedClicks = ['click menu item itemName of menu "Mailbox" of menu bar 1', 'click menu item itemName of menu "Mailbox" of menu bar 1', 'click pop up button 1 of f', 'click mi', 'perform action "AXCancel" of menu 1 of p', 'set value of item 1 of fields to newName', 'click button buttonName of f', 'click button buttonName of f'];
  say(clicks.slice().sort().join('\n') === allowedClicks.slice().sort().join('\n'), 'the scripts about Mail\'s windows press only the menu item, the list "Location" and the account\'s own item in it (by its number, only under its name), the list\'s own "cancel", and a button by its name, and set only the name field', clicks.join('\n'));
  const js = linesOf(jsFiles(), /\b(function|const|let|async)\s+send[A-Z_]?\w*\s*[=(]|\.send\s*\(|\bsendMail\b|smtp|nodemailer/i);
  say(!js.length, 'the program has no function that sends, and names nothing that could', js.slice(0, 5).join('\n'));
  // (1.4.0) No sending of any kind: no SMTP, no Graph /send or sendMail, never the permission Mail.Send. Comments and the
  // words of replies aside, the only place that names Mail.Send is the line of the sign-in that refuses a token with it.
  const nocomment = (l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '');
  const words = (l) => nocomment(l).replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
  // (An address of Graph's that sends is looked for in the strings too: ".../send", "sendMail".)
  const smtp = [...linesOf(jsFiles(), /\b(EHLO|HELO|STARTTLS|MAIL FROM|RCPT TO|AUTH PLAIN)\b|\bport\s*[:=]\s*(25|465|587)\b|\bMail\.Send\b|\bsubmission\b/i, words), ...linesOf(jsFiles(), /[\w}'"`]\/send\b|\bsendMail\b/i, nocomment)]
    .filter((l) => !/^server\/lib\/signin\.js line \d+: if \(\/Mail\\\.Send\/i\.test\(String\(j\.scope/.test(l));
  say(!smtp.length, 'no SMTP of any kind, no Graph /send or sendMail, and the permission Mail.Send is never asked for (the sign-in only refuses a token that has it)', smtp.slice(0, 8).join('\n'));
  const scopes = /export const SCOPES = '([^']*)';/.exec(fs.existsSync(path.join(SERVER_DIR, 'lib', 'signin.js')) ? fs.readFileSync(path.join(SERVER_DIR, 'lib', 'signin.js'), 'utf8') : '');
  say(Boolean(scopes) && scopes[1] === 'offline_access https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/User.Read', 'the Microsoft sign-in asks for Mail.ReadWrite, User.Read and offline_access, and nothing else', scopes ? scopes[1] : 'no SCOPES');
  // IMAP: the ten commands and no other; the draft read back without a mark set (BODY.PEEK). (1.5.0) SELECT and UID MOVE in one place each,
  // in the one function that moves one draft, by its number, into the Trash.
  const im = fs.existsSync(path.join(SERVER_DIR, 'lib', 'imap.js')) ? fs.readFileSync(path.join(SERVER_DIR, 'lib', 'imap.js'), 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n') : '';
  const sent = [...new Set([...im.matchAll(/command\([`'"]([A-Z]+(?: [A-Z]+)?)/g)].map((m) => m[1]))].sort();
  const writes = [...im.matchAll(/sock\.write\(([^)]*)\)/g)].map((m) => m[1].trim()).sort();
  const mover = /async draftToTrash\([\s\S]*?\n {6}\},/.exec(im); const apart = (mover ? im.replace(mover[0], '') : im).replace("'SELECT', 'UID MOVE', ", '');
  const moves = mover && (mover[0].match(/\bSELECT\b/g) || []).length === 1 && (mover[0].match(/\bMOVE\b/g) || []).length === 1 && /command\(`SELECT \$\{q\(drafts\)\}`\)/.test(mover[0]) && /command\(`UID MOVE \$\{Number\(uid\)\} \$\{q\(trash\)\}`\)/.test(mover[0]);
  const forbid = /\b(STORE|EXPUNGE|COPY|RENAME|CREATE|DELETE|SUBSCRIBE|SETACL|IDLE|AUTHENTICATE|CLOSE)\b/.exec(im) || /\b(MOVE|SELECT)\b/.exec(apart);
  const asked = linesOf(jsFiles().filter((f) => rel(f) !== 'server/lib/imap.js'), /draftToTrash\(/);
  say(sent.join() === 'APPEND,CAPABILITY,EXAMINE,LIST,LOGIN,SELECT,UID FETCH,UID MOVE,UID SEARCH' && moves && asked.length <= 1 && writes.join('|') === ["'\\r\\n'", '`${tag} ${text} {${literal.length}}\\r\\n`', '`${tag} ${text}\\r\\n`', '`M${++n} LOGOUT\\r\\n`', 'literal'].sort().join('|') && !forbid && /UID FETCH \$\{Number\(uid\)\} \(BODY\.PEEK\[\]\)/.test(im),
    'IMAP: LOGIN, LIST, CAPABILITY, APPEND, EXAMINE, UID SEARCH, UID FETCH (BODY.PEEK) and LOGOUT; SELECT and UID MOVE in one function only, for one draft into the Trash; nothing that erases, copies or marks what is on the server', `commands: ${sent.join(', ')}; writes: ${writes.join(' | ')}${forbid ? `; names ${forbid[1]}` : ''}`);
  // (1.5.1) Graph and a draft that is there already: no change in place and no file taken out of one any more. A message is moved in one
  // place only, a draft into Deleted Items and nowhere else, after Graph has said it is a draft, and only from core/draftchange.js. The one
  // PATCH of a message sets its recipients and nothing else (the last step of a larger new draft or version).
  const gj = fs.readFileSync(path.join(SERVER_DIR, 'lib', 'graph.js'), 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '')).join('\n');
  const moveAt = [...gj.matchAll(/\/move[`'"]/g)].length; const dest = [...gj.matchAll(/destinationId\s*:\s*([^,}\s]+)/g)].map((m) => m[1]);
  const mover2 = /export async function draftToDeletedItems\([\s\S]*?\n\}\n/.exec(gj);
  const movers = linesOf(jsFiles().filter((f) => rel(f) !== 'server/lib/graph.js'), /\bdraftToDeletedItems\(/, nocomment);
  const outsideMove = linesOf(jsFiles().filter((f) => rel(f) !== 'server/lib/graph.js'), /\/move[`'"/]|destinationId/, nocomment);
  say(moveAt === 1 && dest.join() === "'deleteditems'" && Boolean(mover2) && /\/move`/.test(mover2[0]) && /isDraft !== true\) throw/.test(mover2[0]) && movers.length >= 1 && movers.every((l) => l.startsWith('server/core/draftchange.js')) && !outsideMove.length,
    'Graph: a message is moved in one function only, a draft into Deleted Items and nowhere else, after Graph has said it is a draft, and only from core/draftchange.js', `moves ${moveAt}; to ${dest.join()}; asked from ${movers.join(' | ') || 'nowhere'}${outsideMove.length ? `; outside: ${outsideMove.join(' | ')}` : ''}`);
  const patches = [...gj.matchAll(/^.*'PATCH',\s*`\/messages\/.*$/gm)].map((m) => m[0].trim());
  const erases = [...gj.matchAll(/^.*'DELETE',\s*`\/messages\/.*$/gm)].map((m) => m[0].trim());
  // (1.5.2-rc.3, point 1; allowed on 22 December 2026; since rc.4 in this order) A second change of a message: its subject and nothing else. It is asked in two
  // places only, both in core/draftchange.js, on the draft the job was given (the one just placed): with the mark before the files (setMark), and with the real
  // subject as the last request (setReal). The two steps are made in one place only, together, and only when there is no recipient at all.
  say(patches.length === 2 && /^export async function setRecipients\(address, id, fields, opts\) \{ const json = \{\}; for \(const k of RECIPIENT_FIELDS\) if \(fields\[k\]\) json\[k\] = fields\[k\]; return call\(address, 'PATCH', `\/messages\/\$\{enc\(id\)\}`, \{ \.\.\.opts, json \}\); \}$/.test(patches[0])
    && /^const RECIPIENT_FIELDS = Object\.freeze\(\['toRecipients', 'ccRecipients', 'bccRecipients'\]\);$/m.test(gj) && !erases.length && !/\bchangeDraft\b|\bremoveFile\b/.test(gj),
    'Graph: a draft is not changed in place and no file is taken out of one; of the two changes of a message, one sets its recipients and nothing else', [...patches, ...erases].join('\n'));
  const subjectAsks = linesOf(jsFiles().filter((f) => rel(f) !== 'server/lib/graph.js'), /\bsetSubject\b/, nocomment);
  const steps = linesOf(jsFiles(), /do: '(?:mark|real)'/, nocomment);
  const dc = fs.readFileSync(path.join(SERVER_DIR, 'core', 'draftchange.js'), 'utf8');
  const asksIn = (name) => { const fn = new RegExp(`\\nasync function ${name}\\(job, st, deadline\\) \\{\\n[\\s\\S]*?\\n\\}\\n`).exec(dc); return fn ? [...fn[0].matchAll(/graph\.setSubject\(([^)]*)\)/g)].map((m) => m[1]) : []; };
  const marks = asksIn('setMark'); const reals = asksIn('setReal');
  say(/^export async function setSubject\(address, id, subject, opts\) \{ return call\(address, 'PATCH', `\/messages\/\$\{enc\(id\)\}`, \{ \.\.\.opts, json: \{ subject: String\(subject\) \} \}\); \}$/.test(patches[1] || '')
    && subjectAsks.length === 2 && subjectAsks.every((l) => l.startsWith('server/core/draftchange.js')) && marks.length === 1 && /^job\.address, job\.id, marked, /.test(marks[0]) && reals.length === 1 && /^job\.address, job\.id, st\.subject, /.test(reals[0])
    && steps.length === 1 && steps[0].startsWith('server/core/draftchange.js')
    && /\n  const none = people\.to\.length \+ people\.cc\.length \+ people\.bcc\.length === 0; const real = String\(subject \|\| ''\);\n  return \[\.\.\.\(none \? \[\{ do: 'mark', subject: real \}\] : \[\]\), \.\.\.files, \{ do: 'patch', last: true, fields: recipientFields\(people\) \}, \.\.\.\(none \? \[\{ do: 'real', subject: real \}\] : \[\]\)\];\n/.test(dc),
  'Graph: the other change of a message sets its subject and nothing else; it is asked in two places only, on the draft just placed: the mark before the files, the real subject last of all, and only for a draft placed in parts that has no recipient at all', `${patches[1] || 'no second change'}\nasked: ${subjectAsks.join(' | ') || 'nowhere'}\nthe mark: ${marks.join(' | ') || 'nothing'}\nthe real subject: ${reals.join(' | ') || 'nothing'}\nthe steps made: ${steps.join(' | ') || 'nowhere'}`);
}
function scriptNames() {
  // A script may not use, as a name of its own, a word that AppleScript itself or Mail's dictionary takes for
  // something else: inside the block that speaks to Mail such a word is taken for a property of the thing spoken to,
  // and Mail refuses (finding 14 of the tests on real mail: "kind" and "rest" in the two scripts for drafts). On a
  // Mac every name is tried in AppleScript itself, with no program addressed, and held against Mail's dictionary
  // file. Elsewhere the names are held against the list that was recorded on a Mac.
  const uses = new Map();
  for (const f of scripts()) {
    const t = fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
    const found = [...t.matchAll(/\bset (\w+) to\b/g), ...t.matchAll(/\brepeat with (\w+) /g), ...t.matchAll(/\bon run (\w+)/g)].map((m) => m[1]);
    for (const m of t.matchAll(/^on (\w+)\(([^)]*)\)/gm)) found.push(m[1], ...m[2].split(',').map((x) => x.trim()).filter(Boolean));
    for (const m of t.matchAll(/\bon error (\w+)(?: number (\w+))?/g)) found.push(m[1], ...(m[2] ? [m[2]] : []));
    for (const n of found) uses.set(n, (uses.get(n) || new Set()).add(path.basename(f, '.applescript')));
  }
  const names = [...uses.keys()].sort();
  const where = (n) => `"${n}" (in ${[...uses.get(n)].join(', ')})`;
  const file = path.join(EXPECT, 'script-names.json');
  let recorded = []; try { recorded = JSON.parse(fs.readFileSync(file, 'utf8')).free; } catch { /* none yet */ }
  const runner = '/usr/bin/osascript';
  const onMac = process.platform === 'darwin' && fs.existsSync(runner);
  const bad = [];
  if (onMac) {
    const words = new Set();
    for (const d of ['/System/Applications/Mail.app/Contents/Resources/Mail.sdef', '/System/Library/ScriptingDefinitions/CocoaStandard.sdef']) {
      try { for (const m of fs.readFileSync(d, 'utf8').matchAll(/<(?:property|class|command|parameter|enumerator|record-type|value-type)\b[^>]*?\bname="([^"]+)"/g)) words.add(m[1].toLowerCase()); } catch { /* not there on this system */ }
    }
    // All names in one go first; only if that fails, one by one, to find which.
    const tryNames = (list) => { const r = spawnSync(runner, [...list.flatMap((n) => ['-e', `set ${n} to 1`]), '-e', `return {${list.join(', ')}}`], { encoding: 'utf8', timeout: 60_000 }); return r.status === 0 && (r.stdout || '').trim() === list.map(() => '1').join(', '); };
    const free = [];
    const allFree = names.length > 0 && tryNames(names);
    for (const n of names) {
      if (!allFree && !tryNames([n])) bad.push(`${where(n)}: AppleScript takes it for a word of its own`);
      else if (words.has(n.toLowerCase())) bad.push(`${where(n)}: it is a word of Mail's dictionary`);
      else free.push(n);
    }
    if (mode === 'record' && OWN) fs.writeFileSync(file, `${JSON.stringify({ how: 'each name was tried in AppleScript itself, with no program addressed, and held against the dictionary file of Mail', free }, null, 1)}\n`);
    else for (const n of free) if (!recorded.includes(n)) bad.push(`${where(n)}: free, but not yet in the recorded list (node tools/check.mjs record)`);
  } else for (const n of names) if (!recorded.includes(n)) bad.push(`${where(n)}: not among the names that were found free on a Mac`);
  say(!bad.length && names.length > 0, `no script for Mail uses, as a name of its own, a word that AppleScript or Mail's dictionary takes for something else (${names.length} names, ${onMac ? 'each tried in AppleScript itself on this Mac' : 'held against the list recorded on a Mac'})`, bad.join('\n'));
}
function tresorit() {
  // Where files may be put inside Tresorit, and where a file may be taken from there, is decided in one part,
  // lib/places.js, and nowhere else (revision 3 of the brief). No other part of the program names the folder of
  // the tresors: the tools ask the places. (The self-check names it for its made-up home folder.)
  const code = (f) => fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
  const naming = jsFiles().filter((f) => !['server/lib/places.js', 'server/preflight.js'].includes(rel(f)) && /['"`]Tresors['"`]/.test(code(f))).map(rel); // (the name as a piece of a path in the program; words for the user that mention it are not meant)
  const deciding = jsFiles().filter((f) => rel(f) !== 'server/lib/places.js' && /\b(tresoritReason|leavesTresorit)\b|\binTresorit\s*=|unusableNameReason\s*\(/.test(code(f)) && rel(f) !== 'server/lib/tresorit-names.js').map(rel);
  say(!naming.length && !deciding.length, 'where files may be put into Tresorit, or taken from it, is decided in lib/places.js and nowhere else', [...naming.map((f) => `${f} names the folder of the tresors`), ...deciding.map((f) => `${f} decides for itself`)].join('\n'));
  // The names that Tresorit does not sync: the same list as in Tresorit Files (github.com/galexanderusso/tresorit-files),
  // when a copy of it lies beside this one under the name tresorit-files. Held letter for letter, so that the two
  // cannot drift apart.
  const theirs = path.join(PROJECT, '..', 'tresorit-files', 'connector', 'server', 'lib', 'paths.js');
  const ours = path.join(SERVER_DIR, 'lib', 'tresorit-names.js');
  if (!fs.existsSync(ours)) { say(false, 'the names that Tresorit does not sync are kept as one list in one place (lib/tresorit-names.js)', 'that file is not there'); return; }
  const list = (src, name) => { const m = new RegExp(`${name} = (?:new Set\\()?\\[([^\\]]*)\\]`).exec(src); return m ? m[1].split(',').map((x) => x.trim()).filter(Boolean).join(',') : null; };
  const form = (src) => (/UNSYNCED_FORM = (\/.*\/[a-z]*);/.exec(src) || [])[1] || null;
  const mine = fs.readFileSync(ours, 'utf8');
  if (!fs.existsSync(theirs)) { say(Boolean(list(mine, 'UNSYNCED_EXACT') && form(mine)), 'the names that Tresorit does not sync are kept as one list in one place (not held against Tresorit Files here: no copy of it lies beside this one)'); return; }
  const other = fs.readFileSync(theirs, 'utf8');
  const differ = ['SKIP_EXACT', 'UNSYNCED_EXACT'].filter((n) => !list(mine, n) || list(mine, n) !== list(other, n)).concat(form(mine) && form(mine) === form(other) ? [] : ['UNSYNCED_FORM']);
  say(!differ.length, 'the names that Tresorit does not sync are the same list, letter for letter, as in the copy of Tresorit Files beside this one', differ.map((n) => `${n} differs: here ${n === 'UNSYNCED_FORM' ? form(mine) : list(mine, n)} | there ${n === 'UNSYNCED_FORM' ? form(other) : list(other, n)}`).join('\n'));
}
function testSettings() {
  // The settings that exist for the tests are read in one place only, where they are ignored on the real store.
  const names = ['MAILFILES_CONFIRM_CMD', 'MAILFILES_MAIL_CMD', 'MAILFILES_MAIL_PAUSE_MS', 'MAILFILES_PREFLIGHT_GATE', 'MAILFILES_HOME_DIR', 'MAILFILES_ACCOUNTS_DB', 'MAILFILES_MARK_CMD'];
  const direct = linesOf(jsFiles(), new RegExp(`process\\.env\\.(${names.join('|')})|process\\.env\\[['"](${names.join('|')})`));
  const config = fs.readFileSync(path.join(SERVER_DIR, 'lib', 'config.js'), 'utf8');
  say(!direct.length && names.every((n) => config.includes(`'${n}'`)) && /return onRealStore\(\) \? '' : clean\(process\.env\[name\]\)/.test(config), 'the settings that exist for the tests are read in one place only, and that place ignores them on the real store', direct.join('\n'));
}
function storeNeverWritten() {
  // The parts that know where Mail's store is contain no call that writes, renames or removes there. They write only
  // through names built from the connector's own folders (copyDir, dataDir, the folder asked for).
  const src = fs.readFileSync(path.join(SERVER_DIR, 'lib', 'store.js'), 'utf8') + fs.readFileSync(path.join(SERVER_DIR, 'lib', 'emlx.js'), 'utf8');
  const writes = [...src.matchAll(/fs\.(writeFileSync|appendFileSync|renameSync|rmSync|unlinkSync|mkdirSync|copyFileSync|utimesSync|chmodSync|symlinkSync|truncateSync)\(([^)]*)\)/g)].map((m) => `${m[1]}(${m[2].slice(0, 60)})`);
  const odd = writes.filter((w) => !/copyDir|target|this\.copyDir|\bf\b/.test(w)); // every writing call must name the connector's own copy
  say(!odd.length, `the parts that read Mail's store write nowhere but into the connector's own copy folder (${writes.length} writing calls looked at)`, odd.join('\n'));
  const opens = [...src.matchAll(/openDatabase\(([^)]*)\)/g)].map((m) => m[1]);
  say(opens.every((o) => /^target\b|^file\b/.test(o.trim())), "Mail's index is never opened where it lies: only the private copy is", opens.join(' | '));
}
function modulesPrint() {
  const root = path.join(CONNECTOR, 'node_modules');
  const h = crypto.createHash('sha256'); let n = 0;
  for (const f of ownFiles(root).sort()) { const st = fs.lstatSync(f); h.update(`${path.relative(root, f)}\0${st.isSymbolicLink() ? `link:${fs.readlinkSync(f)}` : crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}\n`); n++; }
  return `${h.digest('hex')}  ${n} files`;
}
function modules() {
  const now = modulesPrint();
  let was = ''; try { was = fs.readFileSync(path.join(EXPECT, 'node_modules.sha256'), 'utf8').trim(); } catch { /* none yet */ }
  say(now === was, 'the bundled libraries (node_modules) are exactly as recorded', now === was ? '' : `recorded: ${was || '(nothing)'}\nnow:      ${now}`);
}
async function toolList(version) {
  // What Claude is told: the tools with their descriptions, and the instructions. Compared word for word.
  for (const [k, v] of Object.entries(childEnv)) process.env[k] = v;
  const { freshStore, start } = await import('../tests/lib/env.mjs');
  const made = freshStore('check-tools');
  let now;
  try {
    const s = await start(made);
    now = { server: s.client.getServerVersion().name, instructions: s.client.getInstructions(), tools: (await s.client.listTools()).tools };
    const told = s.client.getServerVersion().version;
    say(told === version, 'the running connector reports the version of config.js', told === version ? '' : `${told} against ${version}`);
    await s.stop();
  } catch (e) { say(false, 'the connector starts and answers', String(e && e.message || e)); return null; }
  const manifest = JSON.parse(fs.readFileSync(path.join(CONNECTOR, 'manifest.json'), 'utf8')).tools.map((t) => t.name);
  const names = now.tools.map((t) => t.name);
  say(names.join() === manifest.join(), `the connector offers the tools the manifest lists, in the same order (${names.length})`, names.filter((n) => !manifest.includes(n)).concat(manifest.filter((n) => !names.includes(n))).join(', '));
  const file = path.join(EXPECT, 'tool-list.json');
  if (mode === 'record') { fs.writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`); return now; }
  let was = null; try { was = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const diffs = [];
  if (!was) diffs.push('no reference recorded yet (node tools/check.mjs record)');
  else {
    if (was.server !== now.server) diffs.push(`server name: ${now.server}`);
    if (was.instructions !== now.instructions) diffs.push('the instructions sent to Claude differ');
    if (was.tools.map((t) => t.name).join() !== names.join()) diffs.push('the tool names or their order differ');
    for (const t of now.tools) { const o = was.tools.find((x) => x.name === t.name); if (o && JSON.stringify(o) !== JSON.stringify(t)) diffs.push(`${t.name}: title, description, inputs or hints differ`); }
  }
  say(!diffs.length, 'tool names, order, descriptions, inputs and the instructions are word for word as recorded', diffs.join('\n'));
  return now;
}
// (1.5.2-rc.3, point 4) The runner has 90 minutes, not 40: a full run took 2,338 s on the Mac it is built on and 2,404 s in the check
// of rc.2 with other work beside it, where the runner was stopped and the last suite did not report.
function suites(list) {
  const r = node([path.join(PROJECT, 'tests', 'lib', 'run.mjs'), ...list], { timeout: 90 * 60_000 });
  return (r.stdout || '').split('\n').filter((l) => l.startsWith('SUITE'));
}
// (1.4.0-rc.5) Every suite that was asked for must have reported: one whose line did not come back (the runner stopped, the
// disk was full) counts as failed, not as if it had not been asked for.
function judge(list, expected, lines, counts) {
  const heard = new Set(lines.map((l) => (l.match(/^SUITE (\S+): /) || [])[1]));
  for (const name of list) if (!heard.has(name)) say(false, `${name}: did not report`, 'no result came back for this suite: the runner stopped before it, or its line was lost');
  for (const l of lines) {
    const m = l.match(/^SUITE (\S+): (?:(\d+) passed, (\d+) failed|NO RESULT LINE); (.*?); (\d+) s/);
    if (!m) { say(false, l); continue; }
    const [, name, p, f, ended, secs] = m; const total = Number(p || 0) + Number(f || 0);
    counts[name] = total;
    const out = (() => { try { return fs.readFileSync(path.join(BASE, 'results', `${name}.out`), 'utf8'); } catch { return ''; } })();
    const failed = out.split('\n').filter((x) => /^\s*FAIL /.test(x)).map((x) => x.replace(/^\s*FAIL /, '').trim());
    const want = expected.suites[name];
    const ok = p !== undefined && Number(f) === 0 && /^exit 0$/.test(ended) && (mode === 'record' || want === total);
    say(ok, `${name}: ${p ?? '?'} of ${total} passed in ${secs} s`, [want !== undefined && want !== total && mode !== 'record' ? `expected ${want} checks, counted ${total}` : '', want === undefined && mode !== 'record' ? 'no number of checks recorded for this suite' : '', !/^exit 0$/.test(ended) ? ended : '', ...failed.map((x) => `FAILED: ${x.slice(0, 160)}`)].filter(Boolean).join('\n'));
  }
}

// ---- The run ----------------------------------------------------------------------------------------------------
fs.mkdirSync(BASE, { recursive: true });
const lockFile = path.join(BASE, '.check-running');
try { const pid = Number(fs.readFileSync(lockFile, 'utf8')); process.kill(pid, 0); console.error(`Another run of the checks (process ${pid}) is using ${path.relative(PROJECT, BASE)}. Wait for it to end.`); process.exit(2); } catch { /* free */ }
fs.writeFileSync(lockFile, String(process.pid));
process.on('exit', () => { try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ } });

const started = Date.now();
console.log(`${mode === 'full' ? 'Full' : mode === 'quick' ? 'Quick' : 'Recording the reference for the'} checks of ${path.relative(PROJECT, CONNECTOR) || CONNECTOR}`);
let expected = { quick: ['test1', 'test2'], full: ['test1', 'test2', 'test3', 'test4'], suites: {} };
try { expected = JSON.parse(fs.readFileSync(path.join(EXPECT, 'suites.json'), 'utf8')); } catch { /* none yet */ }

syntax();
loads();
const version = versions();
dashes();
privateWords();
network();
networkSaid();
otherPrograms();
readingThread();
oneWindowRoutine();
noSending();
scriptNames();
tresorit();
testSettings();
storeNeverWritten();
if (mode === 'record') { if (!OWN) { console.error("record works on the project's own connector only"); process.exit(2); } fs.mkdirSync(EXPECT, { recursive: true }); fs.writeFileSync(path.join(EXPECT, 'node_modules.sha256'), `${modulesPrint()}\n`); } else modules();
await toolList(version);
const counts = {};
const asked = mode === 'quick' ? expected.quick : expected.full;
judge(asked, expected, suites(asked), counts);
if (mode === 'record') { fs.writeFileSync(path.join(EXPECT, 'suites.json'), `${JSON.stringify({ quick: expected.quick, full: expected.full, suites: counts }, null, 1)}\n`); console.log('Reference files written in tools/expected. Commit them together with the change they belong to.'); }

const failed = results.filter((r) => r.ok === false);
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: PROJECT, encoding: 'utf8' }).stdout.trim();
const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: PROJECT, encoding: 'utf8' }).stdout.trim() !== '';
const verdict = `${failed.length ? 'NOT PASSED' : 'PASSED'}: ${results.filter((r) => r.ok === true).length} in order, ${failed.length} failed; ${Object.values(counts).reduce((a, b) => a + b, 0)} checks in ${Object.keys(counts).length} suite(s); ${Math.round((Date.now() - started) / 1000)} s; version ${version}, after commit ${head || '(none)'}${dirty ? ' with changes not yet committed' : ''}`;
console.log(verdict);
if (mode === 'full') {
  const dir = path.join(PROJECT, 'work', 'check'); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  fs.writeFileSync(path.join(dir, `full-${stamp}${OWN ? '' : '-other-copy'}.txt`), `${[verdict, '', ...results.map((r) => `${r.ok === true ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? `\n     ${r.detail}` : ''}`)].join('\n')}\n`);
}
process.exit(failed.length ? 1 : 0);
