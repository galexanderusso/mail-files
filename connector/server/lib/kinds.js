// Which saved files call for care: files that can run on the Mac, install something, or hold what does. Told by the
// ending of the name and by the first bytes of the content, so that a program named "invoice.pdf" is still told.
// Nothing here opens or runs anything: it looks at a name and at the bytes it is given.
const ENDINGS = [
  ['a program', ['app', 'exe', 'com', 'scr', 'jar', 'bin', 'dylib', 'kext', 'prefpane', 'saver', 'qlgenerator', 'appimage', 'apk']],
  ['an installer', ['pkg', 'mpkg', 'xip', 'dmg', 'sparseimage', 'sparsebundle', 'cdr', 'toast', 'iso', 'img', 'msi', 'deb', 'rpm']], // installers and disk images
  ['a configuration profile, which can install settings and certificates on the Mac', ['mobileconfig']],
  ['a script', ['command', 'sh', 'zsh', 'bash', 'csh', 'ksh', 'tool', 'scpt', 'scptd', 'applescript', 'workflow', 'action', 'shortcut', 'py', 'pyc', 'pl', 'rb', 'js', 'jse', 'mjs', 'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'bat', 'cmd', 'php', 'terminal', 'hta', 'reg', 'jnlp']],
  ['a shortcut, which can open a place or start a program', ['inetloc', 'webloc', 'url', 'lnk', 'fileloc']],
  ['an archive, which can hold programs', ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'xz', 'txz', 'cab', 'zipx', 'sit', 'sitx']],
  ['an Office file that can carry macros', ['docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'xlsb', 'pptm', 'potm', 'ppsm', 'ppam']],
  ['a web page, which can run scripts in the browser', ['html', 'htm', 'xhtml', 'shtml', 'svg', 'mht', 'mhtml', 'webarchive']],
];
// Documents that are archives inside and are ordinary all the same.
const ORDINARY_INSIDE_ZIP = new Set(['docx', 'xlsx', 'pptx', 'dotx', 'xltx', 'potx', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key', 'epub', 'vsdx', 'kmz', 'ipynb']);

function byContent(b) {
  if (!b || b.length < 4) return '';
  const w = b.readUInt32BE(0);
  if (w === 0xfeedface || w === 0xfeedfacf || w === 0xcefaedfe || w === 0xcffaedfe || w === 0xcafebabe || w === 0xbebafeca) return 'a program';
  if (w === 0x7f454c46) return 'a program'; // for Linux
  if (b[0] === 0x4d && b[1] === 0x5a) return 'a program'; // for Windows
  if (b[0] === 0x23 && b[1] === 0x21) return 'a script'; // begins with #!
  if (b.toString('latin1', 0, 4) === 'xar!') return 'an installer';
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5 || b[2] === 7)) return 'zip';
  return '';
}

// A word for what kind of file it is when it calls for care, or '' when it does not.
export function kindOf(name, bytes) {
  const m = /\.([A-Za-z0-9]{1,12})$/.exec(String(name || '').trim());
  const ending = m ? m[1].toLowerCase() : '';
  const named = (ENDINGS.find(([, list]) => list.includes(ending)) || [''])[0];
  const holds = byContent(bytes);
  if (holds && holds !== 'zip' && holds !== named && !(named === 'a program' || named === 'an installer' || named === 'a script')) return `${holds}, although its name ends in ${ending ? `.${ending}` : 'nothing that says so'}`;
  if (named) return named;
  if (holds === 'zip' && !ORDINARY_INSIDE_ZIP.has(ending)) return `an archive, which can hold programs${ending ? `, although its name ends in .${ending}` : ''}`;
  return holds && holds !== 'zip' ? holds : '';
}
