// The one door to the Mail application. Everything that creates a draft or changes a message goes through here,
// as single small requests: one at a time (also across several copies of the connector), with a pause between
// them and a short time limit. Mail is never started by the connector, a request is never repeated, and the
// first failure ends the series. There is no request that sends mail: none of the scripts in ../mailapp holds one.
// The scripts whose names begin with "ui-" speak to System Events about Mail's windows, for one purpose only:
// making a mailbox on an Exchange account through Mail's own window "New Mailbox" (rc.11). They read a window or
// press one named thing in it; none of them types.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UserError } from './errors.js';
import { testSetting } from './config.js';
import { stamp } from './log.js';

const SCRIPTS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'mailapp');
// (For the tests a stand-in can take the place of Mail, and the pause can be shortened. On the real store both
// settings are ignored.)
const STAND_IN = (() => { try { const v = testSetting('MAILFILES_MAIL_CMD'); return v ? JSON.parse(v) : null; } catch { return null; } })();
const PAUSE_MS = Number(testSetting('MAILFILES_MAIL_PAUSE_MS')) || 400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, timeout) => new Promise((resolve) => { execFile(cmd, args, { timeout, encoding: 'utf8', maxBuffer: 1024 * 1024, killSignal: 'SIGKILL' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') })); });

export class MailBusy extends UserError {}
export class NotSame extends UserError {}
// macOS has not allowed this program to read and press other programs' windows.
export class SwitchOff extends UserError {}
export const SWITCH_OFF = 'Making folders on the Exchange account needs Claude Helper (Plugin) switched on under Privacy & Security > Device Control and Data Access. It is off. Nothing was done.';
// How long a click or a press in Mail's window may take before its own program is stopped. (For the tests it can
// be shortened; on the real store that setting is ignored.)
export const CLICK_SECONDS = Number(testSetting('MAILFILES_CLICK_SECONDS')) || 20;
// (Set only by the tests: then the click on "New Mailbox" has that time too, instead of the time left to wait.)
export const CLICK_SET = Number(testSetting('MAILFILES_CLICK_SECONDS')) || 0;

// What the scripts are given to find a message and to make sure of it: account, mailbox and number, and then what
// the connector knows of the message itself: its Message-ID, its subject, and how many seconds ago it was received.
// The script compares these with what Mail holds under that number and does nothing when they differ.
export function messageTarget(m) {
  const box = m.mailbox;
  // (The subject is the one the index holds, letter for letter, not the form made tidy for the lists: the script
  // compares it with Mail's own, and Mail keeps two blanks in a row where the lists show one.)
  return [box.account.local ? '' : box.account.id, box.path, m.id, m.messageId || '', m.subjectAsStored ?? m.subject ?? '', m.received ? Math.round((Date.now() - m.received.getTime()) / 1000) : 0];
}
// (1.5.0) Not everything that writes goes through Mail any more: the sentence speaks of this request only, and names what does not.
export const NOT_OPEN = 'Mail is not open, and this goes through Mail, so Mail has to be open. Reading and searching work without it, and so do drafts of an account whose credential is set, and folders on an Exchange account signed in to Microsoft.';
export const SCRIPT_FOLDER = SCRIPTS;

// A series of requests, one after the other. The first failure ends it: what was done stays done, the rest is
// not attempted, and the caller is told how far it got.
export async function runSeries(items, each, log) {
  const done = [];
  for (const item of items) {
    try { done.push({ item, result: await each(item) }); } catch (e) {
      if (log) log('ERROR', 'mail request', `stopped after ${done.length} of ${items.length}: ${e.message}`);
      return { done, failed: item, error: e, left: items.length - done.length - 1 };
    }
  }
  return { done, failed: null, error: null, left: 0 };
}

// What Mail (or macOS) said when a request failed, in plain words.
function explain(res, seconds, args = [], script = '') {
  const text = `${res.stderr} ${res.err && res.err.message ? res.err.message : ''}`;
  if (res.err && (res.err.killed || res.err.signal === 'SIGKILL' || /-1712|timed out/i.test(text))) {
    const busy = `Mail did not answer within ${seconds} seconds. It is busy (for example downloading, or rebuilding its mailboxes) or not responding.`;
    // The small opening question changes nothing. Any other request may still be carried out by Mail once it comes
    // round to it, although the connector has stopped waiting: the user is told to look before asking again.
    if (script === 'probe') return new MailBusy(`${busy} Nothing was asked of it that could change anything. Try again when Mail is at rest.`);
    const e = new MailBusy(`${busy} Nothing further was asked of it. Mail may still carry out the request it did not answer. Look in Mail before asking again.`);
    e.maybeDone = true;
    return e;
  }
  // (For the scripts that speak to System Events about Mail's windows: macOS refuses them while the switch for
  // Claude Helper (Plugin) is off, in words that name assistive access. Told by those words, not by the number
  // -1719 alone, which System Events also gives for a window that is no longer there.)
  if (/^ui-/.test(script) && /-25211\b|assistive access/i.test(text)) return new SwitchOff(SWITCH_OFF);
  if (/^ui-/.test(script) && /-1743|not authori[sz]ed to send Apple events/i.test(text)) return new UserError('macOS has not allowed Claude to control System Events, which Mail Files needs for Mail\'s window "New Mailbox". Allow it in System Settings, Privacy & Security, Automation: switch on "System Events" under Claude. Nothing was done.');
  if (/-1743|not authori[sz]ed to send Apple events/i.test(text)) return new UserError('macOS has not allowed Claude to control Mail. Allow it in System Settings, Privacy & Security, Automation: switch on "Mail" under Claude. Then try again.');
  if (/MAILFILES-NOT-SAME/.test(text)) return Object.assign(new NotSame(`Under the number ${args[2]}, Mail keeps another message than the one the connector means (its Message-ID, or its subject and the time it was received, differ). Nothing was changed. This can happen when Mail has numbered its messages anew, after rebuilding a mailbox for example. Search for the message again; if it happens again, run the self-check with Mail.`), { gave: gaveOf(text) });
  if (/-600\b|isn.t running|not running/i.test(text)) return new UserError(NOT_OPEN);
  if (/^ui-/.test(script)) return new UserError(`System Events could not do a step in Mail's window: ${clean(text) || 'no reason given'}`);
  if (/-1728|-1719|Can.t get (message|«class mssg»)/i.test(text)) return new UserError('Mail does not know this message under its number in that mailbox. It may have been moved or deleted a moment ago. Search for it again.');
  if (/Can.t get (mailbox|account)/i.test(text)) return new UserError(`Mail does not know that mailbox or account under the name the connector has for it. (${clean(text)})`);
  return new UserError(`Mail refused the request: ${clean(text) || 'no reason given'}`);
}
// (1.1.1, point 3 of the check) What Mail gave, as the scripts put it after the word of a refusal: the number Mail gives
// the message it found, its Message-ID, its subject, and the seconds since it was received. null when a script did
// not say (an older one). Only for the log: the comparison was made in the script and is not made again here.
function gaveOf(text) {
  const m = /MAILFILES-NOT-SAME\t([^\n]*?) \(9001\)/.exec(text);
  if (!m) return null;
  const f = m[1].split('\t');
  if (f.length < 4) return null;
  return { num: f[0], id: f[1], subject: f.slice(2, -1).join('\t'), age: Number(f[f.length - 1]) };
}
// Both sides of such a refusal, for the access log: what the connector expected, from the arguments it handed the
// script (account, mailbox, number, Message-ID, subject, seconds since it was received), and what Mail gave.
export function bothSides(script, args, gave, where = (a, p) => p) {
  const when = (seconds) => (Number.isFinite(seconds) ? stamp(new Date(Date.now() - seconds * 1000)) : 'not known');
  const expected = `Message-ID ${args[3] || '(none)'}, subject "${args[4] || ''}", received ${when(Number(args[5]))}`;
  const given = gave ? `number ${gave.num || '(none)'}, Message-ID ${gave.id || '(none)'}, subject "${gave.subject}", received ${when(gave.age)}` : 'not said by the script';
  return `${script} in ${where(args[0], args[1])}; expected: ${expected}; Mail gave: ${given}`;
}
// (1.1.1, finding 26) A message the script took because its own header holds the expected Message-ID, although Mail
// answered another for it (a fault of Mail's for some forwards written in Outlook): for the access log. null when
// the script did not say so.
export function takenByHeader(script, args, stderr, where = (a, p) => p) {
  const m = /MAILFILES-SAME-BY-HEADER\t([^\n]*)/.exec(String(stderr || ''));
  if (!m) return null;
  return `${script} in ${where(args[0], args[1])}; Mail answered Message-ID ${m[1].trim() || '(none)'}, but the message's own header holds ${args[3] || '(none)'}, the one expected, so it was taken as this message (finding 26)`;
}
// (What the system's script runner prints begins with the path of the script and a position in it: left out.)
const clean = (t) => String(t).replace(/Command failed:[\s\S]*$/, '').replace(/^[\s\S]*?execution error:\s*/i, '').replace(/^.*\.applescript:(\d+:\d+:)?\s*/gm, '').replace(/\s+/g, ' ').trim().slice(0, 300);

// where: (account, mailbox path) -> how the mailbox is named in the log; the path alone when not given.
export function makeMailApp({ dataDir, log, where }) {
  const lockFile = path.join(dataDir, 'mail-request.lock');
  let queue = Promise.resolve(); let last = 0; let requests = 0;

  // Is Mail open? Asked of the system, not of Mail: asking Mail would start it.
  async function isRunning() {
    if (STAND_IN) { const r = await run(STAND_IN[0], [...STAND_IN.slice(1), 'running'], 5000); return !r.err && r.stdout.trim() === 'yes'; }
    if (process.platform !== 'darwin') return false;
    const r = await run('/usr/bin/pgrep', ['-x', 'Mail'], 5000);
    return !r.err && /\d/.test(r.stdout);
  }

  // One copy of the connector at a time talks to Mail.
  async function takeLock() {
    fs.mkdirSync(dataDir, { recursive: true });
    const until = Date.now() + 30_000;
    for (;;) {
      try { fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' }); return; } catch (e) { if (e.code !== 'EEXIST') throw e; }
      let pid = 0; let age = 0;
      try { pid = Number(fs.readFileSync(lockFile, 'utf8')); age = Date.now() - fs.statSync(lockFile).mtimeMs; } catch { continue; }
      let alive = true; try { if (pid) process.kill(pid, 0); } catch (e) { alive = e.code === 'EPERM'; }
      if ((pid && !alive) || age > 180_000 || (!pid && age > 5000)) { try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ } continue; }
      if (Date.now() > until) throw new MailBusy('Another Claude window has been asking Mail for something for half a minute. This request was not made. Try again in a moment.');
      await sleep(150);
    }
  }
  const releaseLock = () => { try { if (Number(fs.readFileSync(lockFile, 'utf8')) === process.pid) fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ } };
  process.on('exit', releaseLock);

  // One request: a script of ../mailapp with its arguments. Returns what Mail answered, as lines.
  function request(script, args = [], { seconds = 20 } = {}) {
    const turn = queue.then(async () => {
      await takeLock();
      try {
        const wait = last + PAUSE_MS - Date.now();
        if (wait > 0) await sleep(wait);
        const file = path.join(SCRIPTS, `${script}.applescript`);
        const res = STAND_IN ? await run(STAND_IN[0], [...STAND_IN.slice(1), file, ...args.map(String)], seconds * 1000 + 2000) : await run('/usr/bin/osascript', [file, ...args.map(String)], seconds * 1000 + 2000);
        last = Date.now(); requests++;
        if (res.err) {
          const e = explain(res, seconds, args, script);
          if (e instanceof NotSame && log) log('NOT SAME', `#${args[2]}`, bothSides(script, args, e.gave, where));
          throw e;
        }
        const taken = log ? takenByHeader(script, args, res.stderr, where) : null;
        if (taken) log('SAME BY HEADER', `#${args[2]}`, taken);
        return res.stdout.replace(/\r?\n$/, '').split('\n');
      } finally { releaseLock(); }
    });
    queue = turn.then(() => {}, () => {});
    return turn;
  }

  // Before a draft or a change: Mail must be open and must answer a small question quickly. Otherwise nothing is asked.
  async function ready() {
    if (!STAND_IN && process.platform !== 'darwin') throw new UserError('Drafts and changes need the Mail application, which exists on a Mac only.');
    if (!(await isRunning())) throw new UserError(NOT_OPEN);
    const [line] = await request('probe', [], { seconds: 8 });
    const [ok, accounts, busy] = String(line || '').split('\t');
    if (ok !== 'ok') throw new UserError(`Mail gave an answer the connector does not understand (${clean(line)}). Nothing was asked of it.`);
    // (How much background work Mail has under way: a number, or null when Mail does not say. Mail on macOS 27.2
    // does not: finding 13 of the tests on real mail.)
    const told = /^\d+$/.test(String(busy || '').trim());
    return { accounts: Number(accounts), background: told ? Number(busy) : null };
  }

  const series = (items, each) => runSeries(items, each, log);

  // A click or a press in Mail's window "New Mailbox": its own program, beside the one-at-a-time queue, with its own
  // time limit, and not waited for by the step that starts it. That step watches Mail's window through the queue
  // meanwhile, and must wait for this program to end before anything else is pressed (a click sent without waiting
  // for its answer was seen to be lost: menu test 0.0.2). `done` brings what it answered, or that it was stopped
  // after its time.
  function beside(script, args = [], seconds = CLICK_SECONDS) {
    const job = { started: Date.now(), ended: false };
    const file = path.join(SCRIPTS, `${script}.applescript`);
    job.done = new Promise((resolve) => {
      const [cmd, all] = STAND_IN ? [STAND_IN[0], [...STAND_IN.slice(1), file, ...args.map(String)]] : ['/usr/bin/osascript', [file, ...args.map(String)]];
      execFile(cmd, all, { timeout: seconds * 1000, encoding: 'utf8', maxBuffer: 1024 * 1024, killSignal: 'SIGKILL' }, (err, stdout, stderr) => {
        job.ended = true; requests++;
        const res = { err, stdout: String(stdout || ''), stderr: String(stderr || '') };
        const killed = Boolean(err && (err.killed || err.signal === 'SIGKILL'));
        resolve({ ok: !err, out: res.stdout.replace(/\r?\n$/, ''), killed, error: err && !killed ? explain(res, seconds, args, script) : null, ms: Date.now() - job.started });
      });
    });
    return job;
  }

  // Whether the switch for Claude Helper (Plugin) under Privacy & Security reads ON for this program: one harmless
  // question to System Events, which reads nothing of any window. 'on', 'off', or what kept it from being known.
  async function switchState() {
    if (!STAND_IN && process.platform !== 'darwin') return 'not known: this is not a Mac';
    try { const [line] = await request('ui-switch', [], { seconds: 8 }); return line === 'on' || line === 'off' ? line : `not known: System Events answered "${clean(line)}"`; } catch (e) { return e instanceof SwitchOff ? 'off' : `not known: ${e.message}`; }
  }

  return { isRunning, ready, request, series, beside, switchState, standIn: Boolean(STAND_IN), count: () => requests, pauseMs: PAUSE_MS };
}
