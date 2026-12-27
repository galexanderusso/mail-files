// Where exported messages and saved attachments may be put, and the names they are given. The connector writes
// only into folders the user could reach in Finder: never into Mail's own folder, the Library, hidden folders,
// applications, its own data folder or the working folder of another connector.
// Tresorit (revision 3 of the brief, 27 November 2026): a folder inside a tresor, under "Tresors" in the home
// folder, is a place like any other, with guards of its own: never the top level beside the tresors, never a
// folder that the settings close to Mail Files, never over a file, and no name that Tresorit does not sync. The
// other view of Tresorit, under Library/CloudStorage, stays closed. All of this is decided here and nowhere else.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { UserError } from './errors.js';
import { open } from './private.js';
import { unusableNameReason, foldPlace } from './tresorit-names.js';

const fold = (p) => p.normalize('NFC').toLowerCase();
const under = (p, base) => { const a = fold(p); const b = fold(base); return a === b || a.startsWith(b + path.sep); };
const realOf = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
// (1.4.0-rc.4) The working folders of the connectors, by their usual names in the home folder: they hold logs, indexes and
// settings, and nothing is saved into them. (A file may still be attached from one: the transfer folder of Tresorit Files.)
const CONNECTOR_FOLDERS = ['TresoritConnector', 'MacFilesConnector', 'MailFilesConnector', 'LedgerFilesConnector', 'RustDataSearch'];
const PACKAGE = /\.(app|photoslibrary|musiclibrary|tvlibrary|imovielibrary|aplibrary|lrcat|lrdata|keychain|keychain-db|agilekeychain|opvault|kdbx|mbox)$/i;

// Where a path really leads, whether or not it exists yet: links are followed in the part that exists.
function whereItLeads(norm) {
  let cur = norm; const rest = [];
  for (;;) {
    const r = realOf(cur);
    if (r) return rest.length ? path.join(r, ...rest.reverse()) : r;
    const up = path.dirname(cur);
    if (up === cur) return norm;
    rest.push(path.basename(cur)); cur = up;
  }
}

// `tresorit`: the other views of Tresorit on this Mac (under Library/CloudStorage), which stay closed.
// `closed`: folders inside Tresorit that are closed to Mail Files, as paths that begin with the name of the tresor.
// (1.5.3, point 5) `noted`: the closed folders come from the note of the settings, the setting itself came back empty. `unsure`: why it is not known which
// folders are closed (then nothing goes into Tresorit or comes from it). `used`: called when a place inside Tresorit is allowed.
export function makePlaces({ home, dataDir, mailFolder, tresorit = [], closed = [], noted = false, unsure = '', used = () => {}, volumes = '/Volumes' }) {
  const realHome = realOf(home) || path.normalize(home);
  const real = (p) => realOf(p) || path.normalize(p);
  const tresNamed = path.join(realHome, 'Tresors'); const tres = real(tresNamed); // the tresors lie directly inside it
  const off = [[real(mailFolder), "it is inside Mail's own folder, which the connector never writes to"], [real(dataDir), "it is the connector's own data folder"],
    ...tresorit.map((t) => [real(t), 'it is the other view of Tresorit, under Library/CloudStorage, which the connector does not use. Name the folder as it lies under "Tresors" in your home folder'])];
  const shut = closed.map((c) => String(c || '').split('/').map((x) => foldPlace(x.trim())).filter(Boolean)).filter((c) => c.length);

  // A place inside Tresorit, as a path that begins with the name of the tresor ("Vault/Case 12"), or null.
  const inside = (target) => (under(target, tres) ? target.normalize('NFC').slice(tres.normalize('NFC').length).split(path.sep).filter(Boolean) : null);
  const inTresorit = (target) => Boolean(target) && under(target, tres);
  // Why nothing may be put in (or taken from) a place inside Tresorit, or '' when it may.
  function tresoritReason(target, isFile = false) {
    const rel = inside(target);
    if (rel.length < (isFile ? 2 : 1)) return isFile ? 'it lies at the top level of Tresorit, beside the tresors, and not inside a tresor' : 'it is the top level of Tresorit, beside the tresors, where nothing would be in any tresor. Name a folder inside a tresor';
    if (rel.some((x) => x.startsWith('.'))) return 'it is hidden, or inside a hidden folder';
    if (rel.some((x) => PACKAGE.test(x))) return 'it is an application or the private store of an application';
    const folded = rel.map((x) => foldPlace(x));
    const hit = shut.find((c) => c.length <= folded.length && c.every((x, i) => x === folded[i]));
    if (hit) return `it is inside "${rel.slice(0, hit.length).join('/')}", a folder of Tresorit that is closed to Mail Files (${noted ? 'as noted from the settings of the connector before; the setting has come back empty' : 'in the settings of the connector'})`;
    let isTresor = false; try { isTresor = fs.statSync(path.join(tres, rel[0])).isDirectory(); } catch { isTresor = false; }
    if (!isTresor) return `"${rel[0]}" is not a tresor: nothing is made at the top level of Tresorit, beside the tresors`;
    return '';
  }

  function reason(target, isFile = false) {
    for (const [dir, why] of off) if (under(target, dir)) return why;
    if (inTresorit(target)) { const why = unsure || tresoritReason(target, isFile); if (!why) used(); return why; }
    const root = under(target, realHome) ? realHome : under(target, volumes) ? volumes : null;
    if (!root) return 'it is outside your home folder and external drives';
    const parts = target.normalize('NFC').slice(root.normalize('NFC').length).split(path.sep).filter(Boolean);
    if (parts.some((x) => x.startsWith('.'))) return 'it is hidden, or inside a hidden folder';
    if (parts.some((x) => PACKAGE.test(x))) return 'it is an application or the private store of an application';
    if (root === realHome) {
      const low = parts.map((x) => x.toLowerCase());
      if (low[0] === 'library') {
        const icloudDrive = low[1] === 'mobile documents' && low[2] === 'com~apple~clouddocs';
        const cloudDrive = low[1] === 'cloudstorage' && parts.length >= 3;
        if (!icloudDrive && !cloudDrive) return 'it is in the Library folder, which holds the data of applications';
      }
      if (low[0] === 'applications') return 'it is in an Applications folder';
      const work = isFile ? '' : CONNECTOR_FOLDERS.find((x) => fold(x) === low[0]);
      if (work) return `it is inside "${work}", the working folder of a connector, into which Mail Files saves nothing`;
    } else if (parts.length < 1) return 'a drive has to be named';
    return '';
  }

  // Where to save. `to` names a folder that EXISTS: "Downloads" (the default), "Desktop", a path from the home
  // folder ("Documents/Case 12"), or a full path. It is never made: a place that does not exist is refused, with
  // the nearest folder that does exist, so that a slip in a conversation leaves no stray folders behind.
  // `sub` (new_folder) is the one way to have a new folder made: one level, inside `to`, its name cleaned.
  function folder(to, sub = '') {
    let t = String(to || '').trim();
    if (!t) t = 'Downloads';
    // A place inside Tresorit may be named as the connector itself shows it: "Tresorit: Vault/Case 12".
    const asShown = /^tresorit\s*:\s*(.*)$/i.exec(t); if (asShown) t = `Tresors/${asShown[1].replace(/^\/+/, '')}`;
    const said = t.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
    let p;
    if (t === '~') p = realHome;
    else if (t.startsWith('~/')) p = path.join(realHome, t.slice(2));
    else if (path.isAbsolute(t)) p = t;
    else p = path.join(realHome, t);
    const base = whereItLeads(path.normalize(p));
    const left = leavesTresorit(t, base);
    if (left) throw new UserError(`Nothing can be saved in "${said}": ${left}.`);
    const why = reason(base);
    if (why) throw new UserError(`Nothing can be saved in "${said}": ${why}.`);
    if (fold(base) === fold(realHome)) throw new UserError('Name a folder inside your home folder, for example Downloads, Desktop or Documents/Exports.');
    let isFolder = false; try { isFolder = fs.statSync(base).isDirectory(); } catch { isFolder = false; }
    if (!isFolder) {
      let near = path.dirname(base);
      for (;;) { let ok = false; try { ok = fs.statSync(near).isDirectory(); } catch { ok = false; } if (ok || path.dirname(near) === near) break; near = path.dirname(near); }
      const nearest = fold(near) === fold(realHome) ? 'your home folder' : reason(near) ? 'not one that can be saved in' : show(near);
      throw new UserError(`"${said}" is not a folder that exists. The nearest folder that does exist is ${nearest}. Name a folder that exists as "to" (Downloads, Desktop, Documents, a folder inside them, or a drive). To have a new folder made inside it, give its name as new_folder.`);
    }
    if (!sub) return base;
    const s = cleanName(sub, 120);
    if (!s) throw new UserError('The name of the new folder is empty once the characters a folder name cannot have are taken out.');
    const target = path.join(base, s);
    const whySub = reason(target);
    if (whySub) throw new UserError(`Nothing can be saved in "${said}/${s}": ${whySub}.`);
    // The folder to be made may be there already, as a link that leads out of Tresorit (finding 16 of the check): named
    // inside Tresorit and leading elsewhere, it would be written outside while the reply spoke of the place named.
    if (inTresorit(base)) { const leads = realOf(target); if (leads && !inTresorit(leads)) throw new UserError(`Nothing can be saved in "${said}/${s}": it is named as a place inside Tresorit, but a link of that name leads out of Tresorit.`); }
    if (inTresorit(base)) { const bad = unusableNameReason(s); if (bad) throw new UserError(`"${s}" cannot be used as the name of a new folder in Tresorit: ${bad}. Choose another name.`); }
    return target;
  }

  // A place that is named as lying inside Tresorit but does not lead there: by ".." in its path, or through a link.
  // (Named so and leading elsewhere, it would be written outside Tresorit while the reply spoke of Tresorit.)
  function leavesTresorit(given, leads) {
    const t = String(given || '').trim();
    const raw = t.startsWith('~/') ? `${realHome}/${t.slice(2)}` : path.isAbsolute(t) ? t : `${realHome}/${t}`; // as written, nothing taken out of it
    const namedThere = [tresNamed, tres].some((root) => { const a = fold(raw); const b = fold(root); return a === b || a.startsWith(`${b}/`); });
    if (!namedThere) return '';
    if (raw.split('/').includes('..')) return 'its path uses ".." to step out of the folder it names. Name the folder plainly, without ".."';
    if (!inTresorit(leads)) return 'it is named as a place inside Tresorit, but a link on the way leads out of Tresorit';
    return '';
  }

  // Makes a folder when it is not there yet: one level only, inside a folder that exists. Used for the folder the
  // user asked for by name (new_folder) and for the folders the connector names itself (the attachments beside a
  // message, a folder per message). Every such name has been cleaned: no separators, no control characters.
  function prepare(target) {
    let made = false;
    try { fs.mkdirSync(target); made = true; } catch (e) { if (e.code !== 'EEXIST') throw new UserError(`The folder ${show(target)} could not be made: ${e.code === 'ENOENT' ? 'the folder it should be in does not exist' : e.code || e.message}`); }
    if (made) open(target, true); // a folder the user asked for gets the rights his folders normally get
    const leads = realOf(target);
    // (The same for a folder the connector names itself: inside Tresorit, a link of that name that leads out is refused.)
    if (leads && inTresorit(target) && !inTresorit(leads)) throw new UserError(`Nothing can be saved in ${show(target)}: a link of that name leads out of Tresorit.`);
    const why = leads ? reason(leads) : 'it could not be made';
    if (why) throw new UserError(`Nothing can be saved in ${show(target)}: ${why}.`);
    try { if (!fs.statSync(leads).isDirectory()) throw new Error('not a folder'); } catch { throw new UserError(`Nothing can be saved in ${show(target)}: a file of that name is in the way.`); }
    return leads;
  }
  // How a place is shown in a reply and in the log. A place inside Tresorit is shown as Tresorit Files shows it: by
  // the name of its tresor and the path inside it.
  const show = (p) => (inTresorit(p) ? `Tresorit: ${inside(p).join('/')}` : under(p, realHome) ? `~${p.slice(realHome.length)}` || '~' : p);

  // Inside Tresorit nothing is ever written over a file: Mail Files has no holding area for the version it would
  // replace. A name that is taken there (on disk, or earlier in this run) gets a number. `alsoWith`: endings under
  // which the same name will be used as well (".eml", ".pdf"), all of which must be free.
  function freeName(folder, name, taken, alsoWith = ['']) {
    const there = (n) => alsoWith.some((e) => { try { fs.lstatSync(path.join(folder, `${n}${e}`)); return true; } catch { return false; } });
    for (;;) { const n = freshName(name, taken); if (!there(n)) return n; }
  }
  // A name the connector makes up itself (from a date, a sender and a subject), made fit for Tresorit: what in it
  // would keep Tresorit from syncing the file is taken out. Returns the name, changed or not.
  function fitName(name) {
    let n = String(name);
    for (let i = 0; i < 6 && unusableNameReason(n); i++) n = n.replace(/\.part_/gi, ' part_').replace(/^(~\$|\.~|\._|\.)+/, '').replace(/\.(tmp|onetmp|kate-swp|lnk|crdownload)$/i, ' $1');
    return unusableNameReason(n) ? `file ${n.replace(/^[.~$_]+/, '')}` : n;
  }

  // A file the user names, to be attached to a draft: "report.pdf" (looked for in Downloads), a path from the home
  // folder, or a full path. The same places are off limits as for saving.
  // A file inside a tresor of Tresorit can be attached too (revision 3 of the brief). It is named exactly: as a
  // full path, as it lies under "Tresors", as "Tresorit: Vault/Case 12/Offer.pdf", or in the form Tresorit Files
  // gives, which begins with the name of the tresor ("Vault/Case 12/Offer.pdf"). The connector does not search
  // Tresorit. The file is looked at for its size and never opened, changed, moved or renamed here: Mail reads it.
  // Never from a folder closed to Mail Files, and never from a folder with "IP_quarantine" in its name.
  // How such a folder is told: the letters "ip", then any run of blanks, underscores, hyphens or dots, or none,
  // then "quarantine", whatever the capitals. (A protection for patent material must not hang on one character:
  // "IP Quarantine", "IP-quarantine" and "IPquarantine" count as well.)
  const QUARANTINE = /ip[\s_.\-]*quarantine/i;
  // The folders of that kind the connector sees in Tresorit, for the status: so that the user can tell that the
  // guard has found them. Only the names of folders are read; hidden folders, links, and folders closed to Mail
  // Files are not gone into; at most so many folders, so deep, and for so long. When the count does not cover all
  // of Tresorit, `why` says in words which of the three limits ended it (asked for after the round on rc.9).
  function quarantineFolders({ most = 30000, depth = 10, ms = 3000 } = {}) {
    const found = []; let looked = 0; const until = Date.now() + ms;
    const ended = { folders: false, time: false, depth: false };
    const walk = (dir, level) => {
      let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const p = path.join(dir, e.name);
        if (tresoritReason(p, false)) continue; // closed to Mail Files, or not a place it works in
        if (ended.folders || ended.time) return;
        if (looked >= most) { ended.folders = true; return; }
        if (Date.now() > until) { ended.time = true; return; }
        looked++;
        if (QUARANTINE.test(e.name)) { found.push(inside(p).join('/')); continue; } // (what lies inside it is of no interest here)
        if (level < depth) walk(p, level + 1); else ended.depth = true;
      }
    };
    let tresors = []; try { tresors = fs.readdirSync(tres, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')); } catch { tresors = []; }
    for (const t of tresors) walk(path.join(tres, t.name), 1);
    const why = [ended.folders ? `the count stopped at its limit of ${most.toLocaleString('en-GB')} folders` : '', ended.time ? `the count stopped at its limit of time (${ms / 1000} seconds)` : '', ended.depth ? `folders more than ${depth} levels deep were not gone into` : ''].filter(Boolean).join('; ');
    return { found: found.sort((a, b) => a.localeCompare(b)), looked, complete: !why, why };
  }
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  const isFileAt = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  function file(name) {
    const said = String(name || '').trim();
    if (!said) throw new UserError('An empty file name was given for an attachment.');
    let t = said;
    const asShown = /^tresorit\s*:\s*(.*)$/i.exec(t); if (asShown) t = `Tresors/${asShown[1].replace(/^\/+/, '')}`;
    let p;
    if (t.startsWith('~/')) p = path.join(realHome, t.slice(2));
    else if (path.isAbsolute(t)) p = t;
    else if (!t.includes('/')) p = path.join(realHome, 'Downloads', t);
    else {
      p = path.join(realHome, t);
      // The form Tresorit Files gives: a path that begins with the name of a tresor. Taken so when no such file
      // lies in the home folder and the first name is that of a tresor.
      const inTresor = isDir(path.join(tres, t.split('/')[0]));
      // A name that fits two files, one in the home folder and one in a tresor: neither is taken. (The home file
      // used to win without a word: the wrong file could go into a letter.)
      if (inTresor && isFileAt(p) && isFileAt(path.join(tres, t))) throw new UserError(`"${said}" cannot be attached: two files fit that name, one in the home folder (~/${t}) and one in Tresorit (Tresorit: ${t}). Name the one that is meant exactly, in one of those two forms.`);
      if (!isFileAt(p) && inTresor) { t = `Tresors/${t}`; p = path.join(realHome, t); }
    }
    const target = whereItLeads(path.normalize(p));
    const refuse = (why) => { throw new UserError(`"${said}" cannot be attached: ${why}.`); };
    const left = leavesTresorit(t, target); if (left) refuse(left);
    // Folders with "IP_quarantine" in their name hold patent material before filing. Nothing is ever attached from
    // them, anywhere in Tresorit, whatever the settings say: by the name as given, and by where it leads.
    const named = (() => { const a = fold(path.normalize(p)); return [tresNamed, tres].some((root) => a.startsWith(`${fold(root)}/`)) ? path.normalize(p).split(path.sep) : []; })();
    const quarantined = [...(inside(target) || []).slice(0, -1), ...named.slice(0, -1)].find((x) => QUARANTINE.test(x));
    if (quarantined) refuse(`it lies in "${quarantined}", a folder with "IP_quarantine" in its name. Such folders hold patent material before filing, and the connector never attaches anything from them, whatever its settings say. If you do mean to send this file, attach it by hand in Mail`);
    const why = reason(target, true);
    if (why) refuse(why);
    let st; try { st = fs.statSync(target); } catch { refuse(`there is no such file${said.includes('/') ? '' : ' in Downloads'}${inTresorit(target) ? ' in Tresorit. The connector does not search Tresorit: find the file with the Tresorit Files connector and give its path exactly' : ''}`); }
    if (!st.isFile()) refuse('it is a folder, not a file');
    return { path: target, size: st.size, mtimeMs: st.mtimeMs, name: path.basename(target), tresorit: inTresorit(target) ? inside(target).join('/') : '' };
  }
  return { folder, prepare, show, file, home: realHome, inTresorit, freeName, fitName, unusable: unusableNameReason, closed: closed.slice(), quarantineFolders };
}

// A name a file can have on a Mac: no folder separators, no control characters, accents and non-Latin scripts kept.
export function cleanName(name, maxBytes = 200) {
  let s = String(name ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/:(?=\s)/g, '').replace(/[/\\:]/g, '-').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (Buffer.byteLength(s, 'utf8') > maxBytes) {
    const m = /(\.[A-Za-z0-9]{1,8})$/.exec(s); const ext = m ? m[1] : ''; let stem = ext ? s.slice(0, -ext.length) : s;
    const chars = [...stem];
    while (chars.length && Buffer.byteLength(chars.join('') + ext, 'utf8') > maxBytes) chars.pop();
    s = chars.join('').replace(/[. ]+$/, '') + ext;
  }
  return s;
}
// The name of an attachment as it is saved: only its last part, so that a name such as "../../x" stays in the folder.
export function attachmentFileName(name) {
  const last = String(name ?? '').split(/[/\\]/).filter((x) => x && x !== '.' && x !== '..').pop() || '';
  return cleanName(last, 200) || 'attachment';
}

const two = (n) => String(n).padStart(2, '0');
export const dayStamp = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const minuteStamp = (d) => `${dayStamp(d)} ${two(d.getHours())}${two(d.getMinutes())}`;
// "2026-03-04 1622 Jonas Åberg - RE Draft settlement terms" (a colon cannot be in a file name on a Mac): date, sender, subject, so that a folder sorts itself.
// (`otherDate`: the date the message itself carries, for a message whose date in Mail's index is none.)
export function messageFileName(msg, subject, otherDate = null) {
  const who = cleanName(msg.fromName || msg.fromAddress.split('@')[0] || 'unknown sender', 60);
  const what = cleanName(subject || msg.subject || 'no subject', 110);
  // (The time is the one the lists show, the time received: one time for one message. A message that has none there goes by the time it was sent.)
  const when = [msg.received, msg.sent, otherDate].find((d) => d instanceof Date && !Number.isNaN(d.getTime()));
  return cleanName(`${when ? minuteStamp(when) : 'undated'} ${who} - ${what}`, 190);
}

// A name not yet used in this run: "name.pdf", then "name (2).pdf".
export function freshName(name, taken) {
  const key = (n) => n.normalize('NFC').toLowerCase();
  if (!taken.has(key(name))) { taken.add(key(name)); return name; }
  const m = /^(.*?)(\.[^. ]{1,10})?$/.exec(name);
  for (let i = 2; ; i++) { const n = `${m[1]} (${i})${m[2] || ''}`; if (!taken.has(key(n))) { taken.add(key(n)); return n; } }
}

// Writes a file. An existing file is left alone unless `overwrite` is true. Returns 'saved', 'replaced' or 'exists'.
export function writeFile(file, bytes, overwrite) {
  if (!overwrite) {
    try { fs.writeFileSync(file, bytes, { flag: 'wx' }); open(file); return 'saved'; } catch (e) { if (e.code === 'EEXIST') return 'exists'; throw e; }
  }
  const existed = fs.existsSync(file);
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, bytes, { flag: 'wx' });
  try { fs.renameSync(tmp, file); open(file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  return existed ? 'replaced' : 'saved';
}
