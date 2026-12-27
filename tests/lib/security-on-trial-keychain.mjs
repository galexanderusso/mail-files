// For one check on a Mac only (1.4.0): hands every command on to the system's /usr/bin/security, aimed at a made-up
// keychain file (TRIAL_KEYCHAIN, under work/) instead of the user's own Keychain. Lines given on standard input (the
// form "security -i" reads) get the file's name added at their end, as other commands do as their last argument.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const K = process.env.TRIAL_KEYCHAIN;
if (!K || !/\/work\//.test(K)) { process.stderr.write('no made-up keychain under work/\n'); process.exit(2); }
const args = process.argv.slice(2);
let r;
if (args[0] === '-i') {
  const lines = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean).map((l) => `${l} "${K}"`).join('\n') + '\n';
  r = spawnSync('/usr/bin/security', ['-i'], { input: lines, encoding: 'utf8' });
} else r = spawnSync('/usr/bin/security', [...args, K], { encoding: 'utf8' });
process.stdout.write(r.stdout || '');
process.exit(r.status === null ? 1 : r.status);
