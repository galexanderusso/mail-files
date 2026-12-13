// The mark the self-check leaves when it has passed on this Mac. It counts only for the same version of the
// connector, the same computer, the same Mail folder and the same version of macOS: after an update of either, the
// connector is back to reading only until the self-check has passed again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const markerFile = (dataDir) => path.join(dataDir, 'preflight-passed.json');

export function preflightMark(dataDir, version, mailFolder) {
  try {
    const m = JSON.parse(fs.readFileSync(markerFile(dataDir), 'utf8'));
    return m && m.version === version && m.mailFolder === mailFolder && m.host === os.hostname() && m.system === os.release() && m.critical_failed === 0 ? m : null;
  } catch { return null; }
}
export function writeMark(dataDir, mark) { fs.writeFileSync(markerFile(dataDir), JSON.stringify({ host: os.hostname(), system: os.release(), ...mark }, null, 1)); }
export function clearMark(dataDir) { fs.rmSync(markerFile(dataDir), { force: true }); }
