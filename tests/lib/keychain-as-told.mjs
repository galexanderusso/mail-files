// The stand-in for /usr/bin/security in the suites (1.4.0): keeps made-up secrets in a file under work/ (KEYCHAIN_FILE),
// never in a real keychain. It understands what lib/keychain.js asks: "-i" with add-generic-password lines on standard
// input, find-generic-password and delete-generic-password. Each call is noted in KEYCHAIN_CALLS, the secret masked.
// KEYCHAIN_FAIL (a file holding "add", "find" or "all") makes it fail as told.
import fs from 'node:fs';
const FILE = process.env.KEYCHAIN_FILE; const CALLS = process.env.KEYCHAIN_CALLS; const FAIL = process.env.KEYCHAIN_FAIL;
if (!FILE || !/[/\\]work[/\\]|^\/tmp|TEST/i.test(FILE)) { process.stderr.write('no made-up keychain file\n'); process.exit(2); }
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
const save = (k) => fs.writeFileSync(FILE, JSON.stringify(k));
const fail = (() => { try { return fs.readFileSync(FAIL, 'utf8').trim(); } catch { return ''; } })();
const note = (o) => { if (CALLS) fs.appendFileSync(CALLS, `${JSON.stringify(o)}\n`); };
const args = process.argv.slice(2);
const opt = (list, flag) => { const i = list.indexOf(flag); return i >= 0 ? list[i + 1] : undefined; };
const key = (s, a) => `${s}\u0000${a}`;
// The words of one line, as security -i splits them (quoted words kept whole).
const words = (line) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1] : m[2]));
if (args[0] === '-i') {
  const input = fs.readFileSync(0, 'utf8');
  note({ cmd: '-i', lines: input.split('\n').filter(Boolean).map((l) => l.replace(/-w "[^"]*"/, '-w "***"')), argv: args });
  if (fail === 'add' || fail === 'all') process.exit(1);
  const k = load(); let bad = false;
  for (const line of input.split('\n').filter(Boolean)) {
    const w = words(line);
    if (w[0] !== 'add-generic-password' || line.length > 4000) { bad = true; continue; }
    k[key(opt(w, '-s'), opt(w, '-a'))] = opt(w, '-w');
  }
  save(k); process.exit(bad ? 1 : 0);
}
note({ cmd: args[0], service: opt(args, '-s'), account: opt(args, '-a'), argv: args.map((a) => (a === opt(args, '-w') ? '***' : a)) });
if (fail === 'all' || (fail === 'find' && args[0] === 'find-generic-password')) process.exit(1);
const k = load(); const id = key(opt(args, '-s'), opt(args, '-a'));
if (args[0] === 'find-generic-password') { if (!(id in k)) process.exit(44); process.stdout.write(`${k[id]}\n`); process.exit(0); }
if (args[0] === 'delete-generic-password') { if (!(id in k)) process.exit(44); delete k[id]; save(k); process.exit(0); }
process.exit(1);
