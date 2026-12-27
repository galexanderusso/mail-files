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
export const windowsOpen = () => open.size; // (1.4.0) the catch-up gives way while one is open
process.on('exit', closeWindows);
export const windowAvailable = () => Boolean(STAND_IN) || process.platform === 'darwin';
export const windowIsStandIn = () => Boolean(STAND_IN);

// (1.4.0-rc.4, finding d) A button named "Cancel", and the Escape key, end the script with AppleScript's error -128
// ("User canceled") instead of an answer: that is the user's "no". Any other error stays 'unanswered'.
const saidNo = (err, stderr) => Boolean(err) && !err.killed && /\(-128\)\s*$/.test(String(stderr || ''));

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
    const child = execFile(cmd, args, { timeout: WINDOW_SECONDS * 1000 + (STAND_IN ? 0 : 3000), killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 }, (err, stdout, stderr) => {
      open.delete(w);
      if (signal) signal.removeEventListener('abort', w.stop);
      if (stopped) { resolve('stopped'); return; }
      if (err) { resolve(saidNo(err, stderr) ? 'no' : 'unanswered'); return; }
      const out = String(stdout).replace(/\r?\n$/, '');
      resolve(out === okButton ? 'yes' : out === keepButton ? 'no' : 'unanswered');
    });
    open.add(w);
    if (signal) signal.addEventListener('abort', w.stop, { once: true });
  });
}

// (1.4.0) The window in which the user types an app password (iCloud, Google): the same means as the permission
// window, with a field whose text is hidden as it is typed. Returns { answer: 'yes', secret } or { answer: 'no' |
// 'stopped' | 'unanswered' }. What osascript gives back is the secret: it is never written to the log, to an error or to
// a reply (point 8 of the check of the plan); a failure says only that the window gave nothing usable.
export function askSecretOnMac(message, keepButton, okButton, { signal } = {}) {
  return new Promise((resolve) => {
    let cmd; let args;
    if (STAND_IN) { cmd = STAND_IN[0]; args = [...STAND_IN.slice(1), message, keepButton, okButton, '--secret']; } // used by the tests
    else if (process.platform === 'darwin') {
      cmd = '/usr/bin/osascript';
      args = ['-e', 'on run argv', '-e', 'tell me to activate',
        '-e', `set r to display dialog (item 1 of argv) with title "Mail Files" default answer "" with hidden answer buttons {item 2 of argv, item 3 of argv} default button 2 with icon caution giving up after ${SECRET_SECONDS}`,
        '-e', 'if gave up of r then return "GAVE-UP"', '-e', 'return (button returned of r) & tab & (text returned of r)', '-e', 'end run', message, keepButton, okButton];
    } else { resolve({ answer: 'unanswered' }); return; }
    if (signal && signal.aborted) { resolve({ answer: 'stopped' }); return; }
    let stopped = false;
    const w = { stop: () => { stopped = true; try { child.kill('SIGKILL'); } catch { /* gone already */ } } };
    const child = execFile(cmd, args, { timeout: SECRET_SECONDS * 1000 + (STAND_IN ? 0 : 3000), killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 64 * 1024 }, (err, stdout, stderr) => {
      open.delete(w);
      if (signal) signal.removeEventListener('abort', w.stop);
      if (stopped) { resolve({ answer: 'stopped' }); return; }
      if (err) { resolve({ answer: saidNo(err, stderr) ? 'no' : 'unanswered' }); return; }
      const out = String(stdout).replace(/\r?\n$/, '');
      const tab = out.indexOf('\t');
      const button = tab >= 0 ? out.slice(0, tab) : out;
      if (button === okButton && tab >= 0) resolve({ answer: 'yes', secret: out.slice(tab + 1) });
      else resolve({ answer: button === keepButton ? 'no' : 'unanswered' });
    });
    open.add(w);
    if (signal) signal.addEventListener('abort', w.stop, { once: true });
  });
}
// Typing a password of sixteen letters takes longer than a click: two minutes.
export const SECRET_SECONDS = Number(testSetting('MAILFILES_WINDOW_SECONDS')) || 120;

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
