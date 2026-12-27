// The credentials of the accounts, in the Mac's Keychain only (1.4.0, decided on 12 December 2026):
// an app password for an iCloud or a Google account, the renewal token of the Microsoft sign-in for Exchange. This
// part starts /usr/bin/security and nothing else. The secret is written to its standard input (`security -i`), never
// onto a command line, where any program could see it in the list of running programs.
// `security -i` takes one line of at most about 4,000 characters, and when a line is too long it repeats part of it in
// its error (seen on 12 December 2026 on a made-up keychain, point 7 of the check). So a secret is kept in parts of at most
// PART characters, each its own item ("<account> 1/3", ...), and nothing that `security` says is ever passed on: every
// failure becomes a fixed sentence here.
// Any program running under the user's account can read these items with `security`, without a question from macOS;
// that was accepted knowingly (README, Known limits). Nothing else of Mail Files reads the Keychain.
import { execFile } from 'node:child_process';
import { testSetting, onRealStore } from './config.js';

const SECURITY = '/usr/bin/security';
const SERVICE = 'Mail Files';
const PART = 3000;
const STAND_IN = (() => { try { const v = testSetting('MAILFILES_KEYCHAIN_CMD'); return v ? JSON.parse(v) : null; } catch { return null; } })();
export class KeychainFailed extends Error {}

// What may stand in a secret or an account name: no quote, no backslash, no blank, no line end, so that nothing can
// break out of the one line given to `security`.
const SAFE_SECRET = /^[A-Za-z0-9._~*!+/=:-]+$/;
const SAFE_ACCOUNT = /^[A-Za-z0-9._%+@-]+$/;

function run(args, input = null) {
  // Off the real store (the suites, a made-up store) the real Keychain is never used: without its stand-in, nothing is
  // run (seen on 12 December 2026, when a trial without the stand-in reached a real Keychain).
  const use = STAND_IN || (onRealStore() ? [SECURITY] : null);
  if (!use) return Promise.resolve({ code: -2, out: '' });
  const [cmd, ...first] = use;
  return new Promise((resolve) => {
    const child = execFile(cmd, [...first, ...args], { timeout: 15_000, encoding: 'utf8', maxBuffer: 64 * 1024, killSignal: 'SIGKILL' }, (err, stdout) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout || '') }));
    // (1.4.0-rc.2, point 6) If `security` ends before it reads, the error on its input is let go: the result is judged
    // by its exit code and by reading back.
    if (input !== null) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}
// The account's own item holds the secret, or, for a long one, "#parts n" (a form no secret can have: "#" and the blank
// are not allowed in one), and the parts lie in the items "<account> 1/n" to "<account> n/n". (1.4.0-rc.2, point 5) A
// second set of parts, "<account> 1/n b" to "<account> n/n b", named by "#parts n b": a new secret is written into the
// set not in use, and the account's own item is switched to it last, so that the one kept before stays whole until then.
const partName = (account, i, n, set = '') => `${account} ${i}/${n}${set}`;
const PARTS = /^#parts ([2-9])( b)?$/;
const find = async (name) => { const r = await run(['find-generic-password', '-s', SERVICE, '-a', name, '-w']); return r.code === 0 ? r.out.replace(/\n$/, '') : null; };

const add = (name, value) => `add-generic-password -s "${SERVICE}" -a "${name}" -w "${value}" -U\n`;
const removeParts = async (account, n, set) => { for (let i = 1; i <= n; i++) await run(['delete-generic-password', '-s', SERVICE, '-a', partName(account, i, n, set)]); };

export async function setSecret(account, secret) {
  if (!SAFE_ACCOUNT.test(account)) throw new KeychainFailed('That account name cannot be kept in the Keychain.');
  if (!SAFE_SECRET.test(secret)) throw new KeychainFailed('That secret holds characters Mail Files does not keep.');
  const parts = []; for (let i = 0; i < secret.length; i += PART) parts.push(secret.slice(i, i + PART));
  if (parts.length > 9) throw new KeychainFailed('That secret is too long to keep.');
  const before = await find(account); const was = before === null ? null : PARTS.exec(before);
  const old = before === null ? null : await getSecret(account);
  const failed = async () => {
    const now = await getSecret(account);
    if (old !== null && now === old) return new KeychainFailed('The Keychain did not keep the new one; the one kept before is unchanged.');
    await removeSecret(account);
    return new KeychainFailed('The Keychain did not keep it (nothing was kept).');
  };
  // 1. A long secret: its parts first, in the set of parts not in use, each read back.
  const set = was && !was[2] ? ' b' : '';
  if (parts.length > 1) {
    const lines = parts.map((p, i) => add(partName(account, i + 1, parts.length, set), p)).join('');
    const r = await run(['-i'], lines);
    let whole = r.code === 0;
    for (let i = 0; whole && i < parts.length; i++) whole = (await find(partName(account, i + 1, parts.length, set))) === parts[i];
    if (!whole) { await removeParts(account, parts.length, set); throw await failed(); }
  }
  // 2. The account's own item switched to it last, and the whole read back.
  { const lines = add(account, parts.length === 1 ? secret : `#parts ${parts.length}${set}`);
    const r = await run(['-i'], lines);
    if (r.code !== 0 || (await getSecret(account)) !== secret) { if (parts.length > 1 && (await find(account)) !== `#parts ${parts.length}${set}`) await removeParts(account, parts.length, set); throw await failed(); } }
  // 3. The parts of the one kept before, no longer named by the account's own item.
  if (was && !(parts.length === Number(was[1]) && set === (was[2] || ''))) await removeParts(account, Number(was[1]), was[2] || '');
}
// The secret, or null when none is kept.
export async function getSecret(account) {
  if (!SAFE_ACCOUNT.test(account)) return null;
  const top = await find(account);
  const m = top === null ? null : PARTS.exec(top);
  if (!m) return top;
  let all = '';
  for (let i = 1, n = Number(m[1]); i <= n; i++) { const p = await find(partName(account, i, n, m[2] || '')); if (p === null) return null; all += p; }
  return all;
}
export async function removeSecret(account) {
  if (!SAFE_ACCOUNT.test(account)) return;
  const top = await find(account);
  const m = top === null ? null : PARTS.exec(top);
  if (m) await removeParts(account, Number(m[1]), m[2] || '');
  if (top !== null) await run(['delete-generic-password', '-s', SERVICE, '-a', account]);
}
