// Stand-in for the connector's permission window (MAILFILES_CONFIRM_CMD). The connector calls it with the message,
// the label of the button that keeps things as they are, and the label of the action button. It answers as the file
// named by CONFIRM_ANSWER_FILE says: "yes" presses the action button, "no" the other one; anything else, or no file:
// the window is not answered. "wait": the window stays open and nobody answers it (it notes its own process number,
// so that a test can see whether it is still there). "yes-after-N" (1.3.0-rc.4): "yes", given N seconds after the
// window came, as a person reading it would. Each call is noted in CONFIRM_RECORD_FILE as one line of JSON.
// "cancel" (1.4.0-rc.4): as the real window answers a button named "Cancel": no answer, but the script ended with
// AppleScript's error -128 on standard error; "script-error": ended with another error of AppleScript.
// (1.4.0) Called with a fourth argument "--secret", it is the window with a hidden field: on "yes" it gives the button
// and, after a tab, the next line of CONFIRM_SECRET_FILE (a made-up password; each window takes the next line). The
// record notes that a secret was given, never the secret.
import fs from 'node:fs';
import path from 'node:path';
const [message, keep, action, secretFlag] = process.argv.slice(2);
let secret = '';
if (secretFlag === '--secret') {
  try { const lines = fs.readFileSync(process.env.CONFIRM_SECRET_FILE, 'utf8').split('\n'); secret = lines.shift() || ''; fs.writeFileSync(process.env.CONFIRM_SECRET_FILE, lines.join('\n')); } catch { secret = ''; }
}
let answer = '';
try { answer = fs.readFileSync(process.env.CONFIRM_ANSWER_FILE, 'utf8').trim(); } catch { answer = ''; }
// (1.4.0-rc.4) Several windows in one request: "window-answers.txt" beside the answer file gives one line to each, in turn.
try { const several = path.join(path.dirname(process.env.CONFIRM_ANSWER_FILE), 'window-answers.txt'); const l = fs.readFileSync(several, 'utf8').split('\n').filter(Boolean); if (l.length) { answer = l.shift(); fs.writeFileSync(several, l.join('\n')); } } catch { /* one answer for all */ }
if (process.env.CONFIRM_RECORD_FILE) { try { fs.appendFileSync(process.env.CONFIRM_RECORD_FILE, `${JSON.stringify({ at: Date.now(), message, keep, action, answer, pid: process.pid, ...(secretFlag === '--secret' ? { secretWindow: true } : {}) })}\n`); } catch { /* not noted */ } }
if (answer === 'wait') await new Promise((r) => setTimeout(r, 120_000));
{ const m = /^yes-after-(\d+)$/.exec(answer); if (m) { await new Promise((r) => setTimeout(r, Number(m[1]) * 1000)); answer = 'yes'; } }
if (answer === 'yes') process.stdout.write(secretFlag === '--secret' ? `${action}\t${secret}\n` : `${action}\n`);
else if (answer === 'cancel' || answer === 'script-error') { process.stderr.write(answer === 'cancel' ? '35:250: execution error: User canceled. (-128)\n' : '35:250: execution error: No user interaction allowed. (-1713)\n'); process.exit(1); }
else if (answer === 'no') process.stdout.write(`${keep}\n`);
else process.exit(1);
