// The mark that macOS knows a file by when it came from outside (its name in macOS is "quarantine"). Mail and Safari
// put it on what they save, and because of it macOS asks before a saved program, installer or script is opened.
// The connector puts the same mark on the attachments and .eml files it saves.
// The runtime has no call of its own for this, so the system's own tool is started: /usr/bin/xattr, and nothing
// else. This is the third and last part that starts another program (after the door to Mail and the permission
// window). It can set this one mark on files named to it, and read it back. It cannot take a mark off.
import { execFile } from 'node:child_process';
import { testSetting } from './config.js';

const TOOL = '/usr/bin/xattr';
const MARK = 'com.apple.quarantine';
// (For the tests a stand-in can take the place of the tool. On the real store that setting is ignored.)
const STAND_IN = (() => { try { const v = testSetting('MAILFILES_MARK_CMD'); return v ? JSON.parse(v) : null; } catch { return null; } })();
const run = (args) => new Promise((resolve) => {
  const [cmd, first] = STAND_IN ? [STAND_IN[0], STAND_IN.slice(1)] : [TOOL, []];
  execFile(cmd, [...first, ...args], { timeout: 10_000, encoding: 'utf8', maxBuffer: 256 * 1024, killSignal: 'SIGKILL' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

export function makeMarker() {
  const available = Boolean(STAND_IN) || process.platform === 'darwin';
  // Marks the files (full names of files the connector has just written). Returns how many were marked, and why
  // not when it could not be done. A failure here never undoes a save: the caller says that the files are unmarked.
  async function mark(files) {
    if (!files.length) return { marked: 0, problem: '' };
    if (!available) return { marked: 0, problem: 'this computer is not a Mac' };
    // The form macOS uses: what kind of mark, the time in seconds as a hexadecimal number, and who set it.
    const value = `0081;${Math.floor(Date.now() / 1000).toString(16).padStart(8, '0')};Mail Files;`;
    let marked = 0;
    for (let i = 0; i < files.length; i += 200) {
      const part = files.slice(i, i + 200);
      const r = await run(['-w', MARK, value, ...part]);
      if (r.err) return { marked, problem: (r.stderr || r.err.message || 'the tool failed').replace(/\s+/g, ' ').trim().slice(0, 160) };
      marked += part.length;
    }
    return { marked, problem: '' };
  }
  // The mark a file carries, or '' when it carries none (used by the self-check).
  async function read(file) { const r = await run(['-p', MARK, file]); return r.err ? '' : r.stdout.trim(); }
  return { mark, read, available, standIn: Boolean(STAND_IN), tool: TOOL };
}
