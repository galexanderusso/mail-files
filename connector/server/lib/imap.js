// IMAP for drafts on iCloud and Google (1.4.0; changed drafts 1.5.0): ten commands, over lib/net.js, and nothing else.
// LOGIN (over TLS only), LIST (the account's own Drafts folder is the one the server marks \Drafts, point 3 of the check;
// none or several marked: asked once more with RETURN (SPECIAL-USE) when CAPABILITY offers that, and then the folder Mail itself
// uses, 1.4.0-rc.5, finding m), APPEND (the draft, with \Draft and \Seen, as a synchronising literal:
// the server's "+" is waited for, point 1 of the check), EXAMINE (read only), UID FETCH with BODY.PEEK[] (the draft read back,
// nothing marked), UID SEARCH HEADER Message-ID (when the server gives no APPENDUID, point 2 of the check), LOGOUT.
// (1.5.0) And two for one purpose, in one function (draftToTrash): SELECT (nothing can be moved out of a folder opened by EXAMINE) and
// UID MOVE (RFC 6851), for ONE message: the old version of a draft, out of Drafts into the Trash, after its new version has been
// placed and read back. Used only where the server offers MOVE. Nothing can be erased with these commands: no other that changes,
// copies, removes or sends anything on the server exists here, and tools/check.mjs refuses STORE, EXPUNGE, DELETE, COPY,
// RENAME, CREATE and the like in this file, and any second place that moves.
import { connectTls } from './net.js';

export const IMAP_COMMANDS = Object.freeze(['LOGIN', 'LIST', 'CAPABILITY', 'APPEND', 'EXAMINE', 'UID FETCH', 'UID SEARCH', 'SELECT', 'UID MOVE', 'LOGOUT']);
// (1.4.0-rc.2, point 4) The largest draft placed by IMAP, as written for the server (files grow by a third in it):
// larger, iCloud and Google are likely to refuse it. To be set from the trial on real mail.
export const IMAP_DRAFT_MOST = 20 * 1024 * 1024;
export class ImapRefused extends Error {}

// An IMAP string: quoted, with " and \ escaped; anything with a line end is refused.
const q = (s) => { const t = String(s); if (/[\r\n\0]/.test(t)) throw new ImapRefused('a value with a line end cannot be sent to the server'); return `"${t.replace(/(["\\])/g, '\\$1')}"`; };

// One session: connect, read the greeting, run `work(session)`, log out. `deadline`: the time by which everything must
// be over; every wait is held to it.
export async function imapSession(host, { user, pass, deadline, what = 'drafts' }, work) {
  const sock = await connectTls(host, 993, { what, timeoutMs: Math.max(1000, Math.min(15_000, deadline - Date.now())) });
  // (1.4.0-rc.2, point 7) The pieces that come in are kept in a list and joined once a line or a literal is whole, not
  // joined to all received before at every piece (a draft of 30 MB read back would be copied many times over).
  let buf = Buffer.alloc(0); const pieces = []; let piecesLength = 0; let waiting = null; let closed = false;
  sock.on('data', (c) => { pieces.push(c); piecesLength += c.length; if (waiting) waiting(); });
  const gather = () => { if (pieces.length) { buf = Buffer.concat([buf, ...pieces]); pieces.length = 0; piecesLength = 0; } };
  sock.on('close', () => { closed = true; if (waiting) waiting(); });
  sock.on('error', () => { closed = true; if (waiting) waiting(); });
  const more = () => new Promise((resolve, reject) => {
    const left = deadline - Date.now();
    if (left <= 0) { reject(new Error(`${host} did not answer in time.`)); return; }
    const t = setTimeout(() => { waiting = null; reject(new Error(`${host} did not answer in time.`)); }, left);
    waiting = () => { clearTimeout(t); waiting = null; resolve(); };
  });
  // One line (without CRLF), or a line with its literal: { line, literal } where the line ends in {n}.
  async function readLine() {
    for (;;) {
      gather();
      const i = buf.indexOf('\r\n');
      if (i >= 0) {
        const line = buf.subarray(0, i).toString('latin1');
        const m = /\{(\d+)\}$/.exec(line);
        if (m) {
          const n = Number(m[1]);
          while (buf.length + piecesLength < i + 2 + n) { if (closed) throw new Error(`${host} closed the connection.`); await more(); }
          gather();
          const literal = buf.subarray(i + 2, i + 2 + n);
          buf = buf.subarray(i + 2 + n);
          const rest = await readLine();
          return { line: `${line.slice(0, -m[0].length)}{}${rest.line}`, literal, more: rest };
        }
        buf = buf.subarray(i + 2);
        return { line };
      }
      if (closed) throw new Error(`${host} closed the connection.`);
      await more();
    }
  }
  let n = 0;
  // A command; returns { untagged: [{line, literal}], status, text }. `literal` (Buffer): sent after the server's "+";
  // `onSent` is told once it has been handed over.
  async function command(text, literal = null, onSent = null) {
    const tag = `M${++n}`;
    if (literal) {
      sock.write(`${tag} ${text} {${literal.length}}\r\n`);
      for (;;) { const r = await readLine(); if (r.line.startsWith('+')) break; if (r.line.startsWith(`${tag} `)) return finish(r.line, []); }
      sock.write(literal); sock.write('\r\n');
      if (onSent) onSent();
    } else sock.write(`${tag} ${text}\r\n`);
    const untagged = [];
    for (;;) {
      const r = await readLine();
      if (r.line.startsWith(`${tag} `)) return finish(r.line, untagged);
      untagged.push(r);
    }
  }
  const finish = (line, untagged) => { const m = /^\S+ (OK|NO|BAD)\s*(.*)$/i.exec(line); return { untagged, status: m ? m[1].toUpperCase() : 'BAD', text: m ? m[2] : line }; };

  try {
    const greet = await readLine();
    if (!/^\* (OK|PREAUTH)/i.test(greet.line)) throw new ImapRefused(`${host} did not greet as an IMAP server.`);
    const login = await command(`LOGIN ${q(user)} ${q(pass)}`);
    // Never the server's own words about a failed login: they could hold what was typed.
    if (login.status !== 'OK') { const e = new ImapRefused(`${host} did not accept the sign-in for ${user}: the password is wrong, or it was revoked.`); e.signIn = true; throw e; }
    const session = {
      // The folders and their marks. Returns [{ name, flags: [..], delimiter }].
      async list(withMarks = false) {
        const r = withMarks ? await command('LIST "" "*" RETURN (SPECIAL-USE)') : await command('LIST "" "*"');
        if (r.status !== 'OK') throw new ImapRefused(`${host} did not list the folders.`);
        return r.untagged.filter((u) => /^\* LIST /i.test(u.line)).map((u) => parseList(u));
      },
      // Whether the server says it can do this (a word of its CAPABILITY line).
      async offers(word) {
        const r = await command('CAPABILITY');
        return r.status === 'OK' && r.untagged.some((u) => /^\* CAPABILITY /i.test(u.line) && u.line.toUpperCase().split(/\s+/).includes(word));
      },
      // The name of the account's Drafts folder on the server. (1.4.0-rc.5, finding m) Not exactly one marked in the plain
      // list: the marks are asked for (RFC 6154), when the server offers that. Still not exactly one: the folder Mail itself
      // uses as Drafts for the account (`ofMail`: the Drafts mailboxes of Mail's index for it), when Mail has exactly one and the server
      // lists it under that very name; `draftsSaid` then says so, for the reply.
      draftsSaid: '',
      async drafts(ofMail = []) { const f = await session.marked('Drafts', ofMail); session.draftsSaid = f.said; return f.name; },
      // (1.5.0) The account's Trash folder, found the same way: { name, said }.
      async trash(ofMail = []) { return session.marked('Trash', ofMail); },
      // The folder the server marks so (`word`: "Drafts", with the mark \Drafts), found as said above: { name, said }.
      async marked(word, ofMail = []) {
        const marked = (list) => list.filter((f) => f.flags.some((x) => x.toLowerCase() === `\\${word.toLowerCase()}`));
        const all = await session.list();
        let d = marked(all);
        if (d.length !== 1 && await session.offers('SPECIAL-USE')) {
          const more = await session.list(true).then(marked, (e) => { if (e instanceof ImapRefused) return []; throw e; });
          if (more.length) d = more;
        }
        if (d.length === 1) return { name: d[0].name, said: '' };
        const says = d.length ? `marks ${d.length} folders as ${word}` : `marks no folder as ${word}`;
        if (ofMail.length !== 1) throw new ImapRefused(`${host} ${says}, and Mail has ${ofMail.length ? `${ofMail.length} ${word} mailboxes for this account (${ofMail.map((x) => `"${x}"`).join(', ')})` : `no ${word} mailbox for this account`}, so Mail Files does not choose one.`);
        const path = (f) => (f.delimiter ? f.name.split(f.delimiter).join('/') : f.name);
        const here = all.filter((f) => path(f) === ofMail[0] && !f.flags.some((x) => /^\\(noselect|nonexistent)$/i.test(x)));
        if (here.length !== 1) throw new ImapRefused(`${host} ${says}, and the folder "${ofMail[0]}" that Mail lists as this account's ${word} is not among the folders it lists, so Mail Files does not choose one.`);
        return { name: here[0].name, said: `the folder "${here[0].name}" that Mail lists as this account's ${word}, because ${host} ${says}` };
      },
      // The draft placed; returns { uid or null, uidValidity or null }. (1.4.0-rc.2, point 1) `onState`
      // is told 'sent' once the draft has been handed to the server and 'taken' once the server has said OK, so that a
      // failure after that is never reported as "not placed".
      async append(folder, bytes, onState = null) {
        const r = await command(`APPEND ${q(folder)} (\\Draft \\Seen)`, bytes, () => onState && onState('sent'));
        if (r.status !== 'OK') { if (onState) onState('refused'); throw new ImapRefused(`${host} did not take the draft (${r.status}).`); }
        if (onState) onState('taken');
        const m = /\[APPENDUID (\d+) (\d+)\]/i.exec(r.text);
        return { uid: m ? Number(m[2]) : null, uidValidity: m ? Number(m[1]) : null };
      },
      async examine(folder) {
        const r = await command(`EXAMINE ${q(folder)}`);
        if (r.status !== 'OK') throw new ImapRefused(`${host} did not open ${folder} for reading.`);
        const v = r.untagged.map((u) => /UIDVALIDITY (\d+)/i.exec(u.line)).find(Boolean);
        return { uidValidity: v ? Number(v[1]) : null };
      },
      // (1.5.0) The one function that moves anything: ONE message, by its UID, out of the account's Drafts folder into its Trash
      // folder, in one step (RFC 6851), so that nothing is erased. For the old version of a draft, after the new one
      // has been placed and read back. The numbers must still be those of the preview (UIDVALIDITY), or nothing is asked.
      async draftToTrash({ drafts, uid, uidValidity, trash }) {
        const r = await command(`SELECT ${q(drafts)}`);
        if (r.status !== 'OK') throw new ImapRefused(`${host} did not open ${drafts}.`);
        const v = r.untagged.map((u) => /UIDVALIDITY (\d+)/i.exec(u.line)).find(Boolean);
        if (!v || Number(v[1]) !== uidValidity) throw new ImapRefused(`${host} has numbered its messages anew since the preview.`);
        const m = await command(`UID MOVE ${Number(uid)} ${q(trash)}`);
        if (m.status !== 'OK') throw new ImapRefused(`${host} did not move it to ${trash} (${m.status}).`);
      },
      async searchMessageId(id) {
        const r = await command(`UID SEARCH HEADER Message-ID ${q(id)}`);
        if (r.status !== 'OK') return [];
        const s = r.untagged.find((u) => /^\* SEARCH/i.test(u.line));
        return s ? s.line.replace(/^\* SEARCH\s*/i, '').split(/\s+/).filter(Boolean).map(Number) : [];
      },
      // The whole message under that UID, read without changing its marks (BODY.PEEK).
      async readBack(uid) {
        const r = await command(`UID FETCH ${Number(uid)} (BODY.PEEK[])`);
        if (r.status !== 'OK') return null;
        const f = r.untagged.find((u) => /^\* \d+ FETCH/i.test(u.line) && u.literal);
        return f ? f.literal : null;
      },
    };
    // (1.4.0-rc.5, finding n) What fails from here on fails after an accepted sign-in: the error says so (`signedIn`).
    try { return await work(session); } catch (e) { e.signedIn = true; throw e; }
  } finally {
    // LOGOUT, and its answer waited for a moment (at most a second), so that the server ends the session itself.
    if (!closed) { try { sock.write(`M${++n} LOGOUT\r\n`); await Promise.race([new Promise((r) => sock.once('close', r)), new Promise((r) => setTimeout(r, 1000))]); } catch { /* closed already */ } }
    sock.destroy();
  }
}

// "* LIST (\HasNoChildren \Drafts) "/" "[Gmail]/Drafts"" (the name may also be an atom, or a literal).
export function parseList(u) {
  const m = /^\* LIST \(([^)]*)\) ("(?:[^"\\]|\\.)*"|NIL) ?(.*)$/i.exec(u.line);
  if (!m) return { name: '', flags: [], delimiter: '' };
  const flags = m[1].split(/\s+/).filter(Boolean);
  const delimiter = m[2] === 'NIL' ? '' : m[2].slice(1, -1).replace(/\\(.)/g, '$1');
  let name = m[3];
  if (name === '{}' && u.literal) name = u.literal.toString('latin1');
  else if (/^".*"$/.test(name)) name = name.slice(1, -1).replace(/\\(.)/g, '$1');
  return { name, flags, delimiter };
}
