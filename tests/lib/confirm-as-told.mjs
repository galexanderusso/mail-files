// Stand-in for the connector's permission window (MAILFILES_CONFIRM_CMD). The connector calls it with the message,
// the label of the button that keeps things as they are, and the label of the action button. It answers as the file
// named by CONFIRM_ANSWER_FILE says: "yes" presses the action button, "no" the other one; anything else, or no file:
// the window is not answered. "wait": the window stays open and nobody answers it (it notes its own process number,
// so that a test can see whether it is still there). "yes-after-N" (1.3.0-rc.4): "yes", given N seconds after the
// window came, as a person reading it would. Each call is noted in CONFIRM_RECORD_FILE as one line of JSON.
import fs from 'node:fs';
const [message, keep, action] = process.argv.slice(2);
let answer = '';
try { answer = fs.readFileSync(process.env.CONFIRM_ANSWER_FILE, 'utf8').trim(); } catch { answer = ''; }
if (process.env.CONFIRM_RECORD_FILE) { try { fs.appendFileSync(process.env.CONFIRM_RECORD_FILE, `${JSON.stringify({ at: Date.now(), message, keep, action, answer, pid: process.pid })}\n`); } catch { /* not noted */ } }
if (answer === 'wait') await new Promise((r) => setTimeout(r, 120_000));
{ const m = /^yes-after-(\d+)$/.exec(answer); if (m) { await new Promise((r) => setTimeout(r, Number(m[1]) * 1000)); answer = 'yes'; } }
if (answer === 'yes') process.stdout.write(`${action}\n`);
else if (answer === 'no') process.stdout.write(`${keep}\n`);
else process.exit(1);
