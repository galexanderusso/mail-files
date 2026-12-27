// The stand-in for imap.mail.me.com and imap.gmail.com in the suites (1.4.0): a small IMAP server on 127.0.0.1 over TLS,
// with the made-up certificate of tests/fixtures/tls, made-up accounts and folders. It keeps what was appended, answers
// the seven commands the connector may use, and notes every command (the password masked). Any other command is
// answered BAD and noted as "forbidden", so that a check can see that none was ever tried.
// It can be told to misbehave: mode 'login-no', 'append-no', 'no-drafts', 'two-drafts', 'cut' (closes the line after
// the APPEND literal), 'slow' (answers each command after slowMs), 'no-appenduid', 'lose' (takes the draft and keeps
// nothing), (1.5.0) flags beside the mode: noMove (MOVE is not offered), selectNo, moveFault 'no' (refused), 'stays' (says OK and
// moves nothing), 'vanish' (says OK and the message is in neither folder), 'cut' (moves and closes the line before its answer), appendHolds (a function that
// changes what the server keeps of an appended message), beforeAppend (called before an APPEND is taken), slowMove (milliseconds before the answer to LIST),
// 'special-use' (the plain LIST marks no folder; the marks are given for RETURN (SPECIAL-USE), which CAPABILITY offers),
// 'special-none' (offers that too, and marks none even then), 'login-cut' and 'list-cut' (close the line at LOGIN, at LIST), 'literal-plus' (offers LITERAL+ and does not send "+"), 'examine-no' (takes the draft, then refuses EXAMINE).
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TLS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'fixtures', 'tls');
export const ALLOWED = ['LOGIN', 'LIST', 'APPEND', 'EXAMINE', 'UID', 'LOGOUT', 'CAPABILITY', 'NOOP', 'SELECT'];

// users: { 'g.tester@icloud.example': { pass: 'abcd-efgh-ijkl-mnop', folders: [['INBOX', []], ['Drafts', ['\\Drafts']]] } }
export function startImap({ users, mode = '', slowMs = 0, cert = 'servers' } = {}) {
  const state = { mode, slowMs, users, commands: [], forbidden: [], appended: [], moves: [], logins: 0, uidNext: 101, uidValidity: 777 };
  const server = tls.createServer({ key: fs.readFileSync(path.join(TLS, `${cert}.key`)), cert: fs.readFileSync(path.join(TLS, `${cert}.crt`)) }, (sock) => {
    let buf = Buffer.alloc(0); let user = null; let pending = null; let selected = null; let writable = false;
    const say = (s) => { try { sock.write(`${s}\r\n`); } catch { /* closed */ } };
    say(`* OK [CAPABILITY IMAP4rev1 UIDPLUS${state.mode === 'literal-plus' ? ' LITERAL+' : ''}] made-up IMAP ready`);
    sock.on('error', () => {});
    const later = (fn) => (state.slowMs ? setTimeout(fn, state.slowMs) : fn());
    sock.on('data', (c) => {
      buf = Buffer.concat([buf, c]);
      for (;;) {
        if (pending) {
          if (buf.length < pending.n + 2) return;
          const lit = buf.subarray(0, pending.n); buf = buf.subarray(pending.n + 2);
          const p = pending; pending = null; finishAppend(p, lit); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const line = buf.subarray(0, i).toString('latin1'); buf = buf.subarray(i + 2);
        handle(line);
      }
    });
    const words = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]));
    function handle(line) {
      const [tag, cmdRaw, ...rest] = words(line);
      const cmd = String(cmdRaw || '').toUpperCase();
      state.commands.push(cmd === 'LOGIN' ? `LOGIN ${rest[0]} ***` : line.replace(/\{\d+\+?\}$/, '{…}'));
      if (!ALLOWED.includes(cmd)) { state.forbidden.push(line); say(`${tag} BAD not here`); return; }
      if (cmd === 'LOGIN') {
        state.logins += 1; if (state.mode === 'login-cut') { sock.destroy(); return; }
        const u = state.users[rest[0]];
        later(() => { if (state.mode === 'login-no' || !u || u.pass !== rest[1]) say(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials ${rest[1]}`); else { user = rest[0]; say(`${tag} OK logged in`); } });
        return;
      }
      if (cmd === 'LOGOUT') { say('* BYE'); say(`${tag} OK`); sock.end(); return; }
      if (cmd === 'CAPABILITY' || cmd === 'NOOP') { if (cmd === 'CAPABILITY') say(`* CAPABILITY IMAP4rev1 UIDPLUS${state.noMove ? '' : ' MOVE'}${/^special/.test(state.mode) ? ' SPECIAL-USE LIST-EXTENDED' : ''}`); say(`${tag} OK`); return; }
      if (!user) { say(`${tag} NO not signed in`); return; }
      const u = state.users[user];
      if (cmd === 'LIST') {
        if (state.mode === 'list-cut') { sock.destroy(); return; }
        const asked = / RETURN \(SPECIAL-USE\)$/.test(line);
        if (asked && !/^special/.test(state.mode)) { state.forbidden.push(line); say(`${tag} BAD not offered`); return; }
        later(() => {
          let folders = u.folders;
          if (state.mode === 'no-drafts' || state.mode === 'special-none' || (state.mode === 'special-use' && !asked)) folders = folders.map(([n, f]) => [n, f.filter((x) => x !== '\\Drafts')]);
          if (state.mode === 'two-drafts') folders = [...folders, ['Drafts too', ['\\Drafts']]];
          for (const [n, f] of folders) say(`* LIST (\\HasNoChildren${f.length ? ` ${f.join(' ')}` : ''}) "/" "${n}"`);
          say(`${tag} OK LIST done`);
        });
        return;
      }
      if (cmd === 'APPEND') {
        const m = /\{(\d+)(\+?)\}$/.exec(line);
        if (!m) { say(`${tag} BAD no literal`); return; }
        pending = { tag, folder: rest[0], flags: line.includes('\\Draft') && line.includes('\\Seen'), n: Number(m[1]), plus: m[2] === '+' };
        if (!pending.plus) say('+ Ready for literal data');
        return;
      }
      if (cmd === 'EXAMINE' && state.mode === 'examine-no') { say(`${tag} NO cannot open it now`); return; }
      if (cmd === 'SELECT' && state.selectNo) { say(`${tag} NO not now`); return; }
      if (cmd === 'SELECT') { selected = rest[0]; writable = true; say(`* OK [UIDVALIDITY ${state.uidValidity}] UIDs valid`); say(`${tag} OK [READ-WRITE] SELECT done`); return; }
      if (cmd === 'EXAMINE') { selected = rest[0]; writable = false; say(`* OK [UIDVALIDITY ${state.uidValidity}] UIDs valid`); say(`${tag} OK [READ-ONLY] EXAMINE done`); return; }
      if (cmd === 'UID') {
        const sub = String(rest[0] || '').toUpperCase();
        const here = state.appended.filter((a) => a.user === user && a.folder === selected);
        if (sub === 'SEARCH') {
          const id = rest[rest.length - 1];
          const hits = here.filter((a) => new RegExp(`^Message-ID: ${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r$`, 'mi').test(a.bytes.toString('latin1')));
          say(`* SEARCH${hits.map((a) => ` ${a.uid}`).join('')}`); say(`${tag} OK SEARCH done`); return;
        }
        if (sub === 'FETCH') {
          if (!/BODY\.PEEK\[\]/i.test(line)) { state.forbidden.push(line); say(`${tag} BAD only BODY.PEEK[] here`); return; }
          const a = here.find((x) => x.uid === Number(rest[1]));
          if (a) { sock.write(`* 1 FETCH (UID ${a.uid} BODY[] {${a.bytes.length}}\r\n`); sock.write(a.bytes); sock.write(')\r\n'); }
          say(`${tag} OK FETCH done`); return;
        }
        // (1.5.0) One message moved in one step (RFC 6851): never out of a folder opened by EXAMINE, never several, only when offered.
        if (sub === 'MOVE' && writable && !state.noMove && /^\d+$/.test(rest[1]) && u.folders.some(([n]) => n === rest[2])) {
          const a = here.find((x) => x.uid === Number(rest[1]));
          if (state.moveFault === 'no') { say(`${tag} NO cannot move it now`); return; }
          if (a && state.moveFault !== 'stays') { state.moves.push({ uid: a.uid, from: a.folder, to: state.moveFault === 'vanish' ? '' : rest[2] }); a.folder = state.moveFault === 'vanish' ? '(nowhere)' : rest[2]; a.uid = state.uidNext++; say(`* OK [COPYUID ${state.uidValidity} ${rest[1]} ${a.uid}] moved`); say('* 1 EXPUNGE'); }
          if (state.moveFault === 'cut') { sock.destroy(); return; }
          say(`${tag} OK MOVE done`); return;
        }
        state.forbidden.push(line); say(`${tag} BAD not here`); return;
      }
    }
    function finishAppend(p, lit) {
      if (state.mode === 'cut') { sock.destroy(); return; }
      if (state.mode === 'append-no') { say(`${p.tag} NO [OVERQUOTA] no room`); return; }
      if (state.beforeAppend) state.beforeAppend();
      const uid = state.uidNext++;
      if (state.mode !== 'lose') state.appended.push({ user, folder: p.folder, flags: p.flags, bytes: state.appendHolds ? state.appendHolds(Buffer.from(lit)) : Buffer.from(lit), uid, plus: p.plus });
      later(() => say(state.mode === 'no-appenduid' ? `${p.tag} OK APPEND completed` : `${p.tag} OK [APPENDUID ${state.uidValidity} ${uid}] APPEND completed`));
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, state, close: () => new Promise((r) => server.close(r)) })));
}
