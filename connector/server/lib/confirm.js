// The connector's own permission window. Moving and deleting messages, and creating a mailbox, happen only after
// a click on the action button of this window, on the Mac itself. A window that is closed, left unanswered for
// its time or that cannot be shown means nothing is done. (A box of the Claude app is never used for this: it
// could be answered from another device.)
// The window and its request share one fate (finding 17 of the tests on real mail). The window waits less than
// the Claude app waits for an answer, so the connector always answers first. A request that is stopped in the app
// closes its window, when the app tells the connector of the stop. (In the Code tab of the desktop app it was seen
// not to: finding 20. The window then stays live to the end of its time, and its text says what to do.) And a
// window does not outlive its connector: it is closed when the connector ends, and the script that shows it gives
// up by itself after the same time.
import { execFile } from 'node:child_process';
import { testSetting } from './config.js';

// (For the tests a stand-in can answer in place of the window. On the real store that setting is ignored.)
const STAND_IN = (() => { try { const v = testSetting('MAILFILES_CONFIRM_CMD'); return v ? JSON.parse(v) : null; } catch { return null; } })();
// How long the window waits, in seconds. (The Claude app was seen to end a request after 60.)
export const WINDOW_SECONDS = Number(testSetting('MAILFILES_WINDOW_SECONDS')) || 45;
const open = new Set(); // the windows on the screen now
export function closeWindows() { for (const w of [...open]) w.stop(); }
process.on('exit', closeWindows);
export const windowAvailable = () => Boolean(STAND_IN) || process.platform === 'darwin';
export const windowIsStandIn = () => Boolean(STAND_IN);

// Returns 'yes' (the action button was pressed), 'no' (the other button), 'stopped' (the request ended while the
// window was open, and the window was closed) or 'unanswered'.
export function askOnMac(message, keepButton, okButton, { signal } = {}) {
  return new Promise((resolve) => {
    let cmd; let args;
    if (STAND_IN) { cmd = STAND_IN[0]; args = [...STAND_IN.slice(1), message, keepButton, okButton]; } // used by the tests
    else if (process.platform === 'darwin') {
      cmd = '/usr/bin/osascript';
      args = ['-e', 'on run argv', '-e', 'tell me to activate',
        '-e', `set r to display dialog (item 1 of argv) with title "Mail Files" buttons {item 2 of argv, item 3 of argv} default button 1 with icon caution giving up after ${WINDOW_SECONDS}`,
        '-e', 'if gave up of r then return "GAVE-UP"', '-e', 'return button returned of r', '-e', 'end run', message, keepButton, okButton];
    } else { resolve('unanswered'); return; }
    if (signal && signal.aborted) { resolve('stopped'); return; }
    let stopped = false;
    const w = { stop: () => { stopped = true; try { child.kill('SIGKILL'); } catch { /* gone already */ } } };
    const child = execFile(cmd, args, { timeout: WINDOW_SECONDS * 1000 + (STAND_IN ? 0 : 3000), killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 }, (err, stdout) => {
      open.delete(w);
      if (signal) signal.removeEventListener('abort', w.stop);
      if (stopped) { resolve('stopped'); return; }
      if (err) { resolve('unanswered'); return; }
      const out = String(stdout).replace(/\r?\n$/, '');
      resolve(out === okButton ? 'yes' : out === keepButton ? 'no' : 'unanswered');
    });
    open.add(w);
    if (signal) signal.addEventListener('abort', w.stop, { once: true });
  });
}

// A reminder on the Mac (rc.12, decided on 29 November 2026: a refusal in the chat had gone unnoticed).
// Shown through the same means as the permission window, with the one button "OK", and gone by itself after the
// same time. It approves nothing and changes nothing, so the request does not wait for it; like the permission
// window, it does not outlive its connector. Returns whether it could be shown.
export function noticeOnMac(message) {
  let cmd; let args;
  if (STAND_IN) { cmd = STAND_IN[0]; args = [...STAND_IN.slice(1), message, 'OK', '']; } // used by the tests
  else if (process.platform === 'darwin') {
    cmd = '/usr/bin/osascript';
    args = ['-e', 'on run argv', '-e', 'tell me to activate',
      '-e', `display dialog (item 1 of argv) with title "Mail Files" buttons {"OK"} default button 1 with icon caution giving up after ${WINDOW_SECONDS}`,
      '-e', 'return "seen"', '-e', 'end run', message];
  } else return false;
  const w = { stop: () => { try { child.kill('SIGKILL'); } catch { /* gone already */ } } };
  const child = execFile(cmd, args, { timeout: WINDOW_SECONDS * 1000 + (STAND_IN ? 0 : 3000), killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 }, () => { open.delete(w); });
  open.add(w);
  return true;
}
