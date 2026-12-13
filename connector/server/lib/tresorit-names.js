// Names that nothing new inside Tresorit may be given, and the comparison used for the folders named in the
// settings. This is the same rule as in the Tresorit Files connector (its lib/paths.js, version 1.5): one list, in
// this one place. A check of the project holds it against the list of Tresorit Files when that project is on the
// same Mac, so that the two cannot drift apart.
//  - Tresorit does not sync them: the lists "Junk files" and "Ignored files" of its page "Files excluded from sync"
//    (as read for Tresorit Files on 23 November 2026): desktop.ini, Thumbs.db, .DS_Store, Icon\r, ~$*, .~*, ._*,
//    *.tmp, *.onetmp, *.kate-swp, and .tresorit, .VolumeIcon.icns, System Volume Information, $RECYCLE.BIN, *.lnk,
//    *.crdownload, *.part_*. A file saved under such a name would stay on this Mac only.
//  - Or Tresorit Files leaves them out of its lists and searches: system clutter, and names that begin with a dot.
// Judged whatever the capitals.
export const SKIP_EXACT = ['.ds_store', 'desktop.ini', 'thumbs.db', 'icon\r', '.localized'];
export const UNSYNCED_EXACT = ['desktop.ini', 'thumbs.db', '.ds_store', 'icon\r', '.tresorit', '.volumeicon.icns', 'system volume information', '$recycle.bin'];
export const UNSYNCED_FORM = /^~\$|^\.~|^\._|\.tmp$|\.onetmp$|\.kate-swp$|\.lnk$|\.crdownload$|\.part_/;

const isJunkName = (name) => SKIP_EXACT.includes(name.toLowerCase()) || name.startsWith('._') || /^\.tresorit/i.test(name) || name.startsWith('~$');

// The reason in words why a name cannot be used for something new inside Tresorit, or '' when it can.
export function unusableNameReason(name) {
  const n = String(name).toLowerCase();
  if (UNSYNCED_EXACT.includes(n) || UNSYNCED_FORM.test(n)) return 'Tresorit does not sync anything with such a name (it treats it as a temporary or system file), so it would stay on this Mac only and never reach the cloud or your other devices';
  if (isJunkName(String(name)) || n.startsWith('.')) return 'Tresorit Files leaves names like this out of its lists and searches (hidden and system files), so it could not be found again';
  return '';
}

// The comparison for the folders named in the settings: capitals and accents make no difference, and neither do
// the pairs of spellings that a Mac's disk treats as one name ("ß" and "ss", the joined "ﬁ" and "fi", and so on).
export function foldPlace(s) {
  let f = String(s).normalize('NFD');
  for (let i = 0; i < 4; i++) {
    const n = f.toUpperCase().toLowerCase().normalize('NFD');
    if (n === f) break;
    f = n;
  }
  return f.replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ');
}
