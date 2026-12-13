// What the connector keeps for itself (the access log, the search index with the text of the mail, the private
// copy of Mail's index, the texts and files handed to Mail) is for this user only: folders 700, files 600.
// Mail's own folder is protected by macOS; these copies in the home folder are not, so the connector closes them
// itself. From the moment this part is loaded, everything the program creates is closed in that way. What the
// user asks to have saved or exported is then given the rights his files normally get (see open()).
import fs from 'node:fs';
import path from 'node:path';

const USER_MASK = process.umask(0o077);

// A file or folder written for the user, outside the data folder: the rights the user's own files get.
export function open(file, isFolder = false) {
  try { fs.chmodSync(file, (isFolder ? 0o777 : 0o666) & ~USER_MASK); } catch { /* left as it is */ }
}

// Everything in the data folder that an earlier version, or a copy of a file, left readable by others is closed.
// Returns how many were changed.
export function closeAll(dataDir) {
  let changed = 0;
  const shut = (p, isFolder) => { try { const want = isFolder ? 0o700 : 0o600; if ((fs.lstatSync(p).mode & 0o777) !== want) { fs.chmodSync(p, want); changed++; } } catch { /* gone in the meantime */ } };
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) { if (e.isSymbolicLink()) continue; const p = path.join(dir, e.name); shut(p, e.isDirectory()); if (e.isDirectory() && depth < 12) walk(p, depth + 1); }
  };
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch { /* reported elsewhere */ }
  shut(dataDir, true); walk(dataDir, 0);
  return changed;
}

// What in the data folder can be read or written by anyone but this user (for the self-check): a list of names.
export function openToOthers(dataDir) {
  const out = [];
  const look = (p) => { try { if (fs.lstatSync(p).mode & 0o077) out.push(path.relative(path.dirname(dataDir), p)); } catch { /* gone */ } };
  const walk = (dir, depth) => { let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of list) { if (e.isSymbolicLink()) continue; const p = path.join(dir, e.name); look(p); if (e.isDirectory() && depth < 12) walk(p, depth + 1); } };
  look(dataDir); walk(dataDir, 0);
  return out;
}
