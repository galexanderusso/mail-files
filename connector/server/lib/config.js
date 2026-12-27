// Configuration: where Mail keeps its store on this Mac and where the connector keeps its own files.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export const VERSION = '1.5.3';

// Settings left blank in the extension panel arrive as an unreplaced "${user_config.x}" placeholder.
function clean(v) {
  if (v == null) return '';
  const s = String(v).trim();
  if (!s || s.startsWith('${')) return '';
  return s;
}
function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}
const isOff = (v) => { const s = clean(v).toLowerCase(); return s === 'false' || s === '0' || s === 'no'; };

// The user's true home folder, as the system has it on record for this user. It does not follow the HOME setting
// a program is started with, which can be pointed anywhere. (os.homedir() does follow HOME.)
const TRUE_HOME = (() => { try { return os.userInfo().homedir || os.homedir(); } catch { return os.homedir(); } })();

// Mail's own folder. Normally ~/Library/Mail. It is only ever read.
const REAL_MAIL = path.join(os.homedir(), 'Library', 'Mail'); // where "~/Library/Mail" is for this program
const TRUE_MAIL = path.join(TRUE_HOME, 'Library', 'Mail'); // where it is for the user, whatever HOME says
export function mailFolder() {
  const c = clean(process.env.MAILFILES_MAIL_ROOT);
  return c ? expandHome(c) : REAL_MAIL;
}

// Is the connector working on the user's real mail? Yes, unless another place is named for Mail's folder and that
// place is neither the real folder nor inside it (however it is spelled, and through whatever link). "The real
// folder" is Library/Mail in the user's true home folder, and also Library/Mail in the folder HOME names when
// that is another one: either counts, so that pointing HOME elsewhere cannot make the true store pass for a
// made-up one.
const where = (p) => { let r = path.resolve(p); try { r = fs.realpathSync.native(r); } catch { /* not there: judged as written */ } return r.normalize('NFC').toLowerCase(); };
const inside = (folder, real) => { const a = where(folder); const b = where(real); return a === b || a.startsWith(b + path.sep); };
export function onRealStore() { return inside(mailFolder(), TRUE_MAIL) || inside(mailFolder(), REAL_MAIL); }

// Settings that exist only so that the connector can be tested on made-up mail: a stand-in for the permission
// window, a stand-in for the Mail application, the pause between requests to Mail, the gate of the self-check,
// other places for the home folder and the list of accounts, a stand-in for the tool that marks saved files, and (1.1.1)
// the wait of the catch-up after a slow answer, and (1.4.0) a stand-in for the Keychain, stand-ins for the hosts of
// the network with the certificate they use, and a stand-in for opening the browser for the Microsoft sign-in. On the real store they are IGNORED, whatever they
// are set to: the rules of the connector have no switch that turns them off. (The status report names any that
// are set.) These names are read nowhere else in the program.
const TEST_ONLY = ['MAILFILES_CONFIRM_CMD', 'MAILFILES_MAIL_CMD', 'MAILFILES_MAIL_PAUSE_MS', 'MAILFILES_PREFLIGHT_GATE', 'MAILFILES_HOME_DIR', 'MAILFILES_ACCOUNTS_DB', 'MAILFILES_MARK_CMD', 'MAILFILES_WINDOW_SECONDS', 'MAILFILES_CLICK_SECONDS', 'MAILFILES_REQUEST_SECONDS', 'MAILFILES_SETTLE_SECONDS', 'MAILFILES_CATCHUP_WAIT_SECONDS', 'MAILFILES_KEYCHAIN_CMD', 'MAILFILES_TEST_HOSTS', 'MAILFILES_TEST_CA', 'MAILFILES_OPEN_CMD', 'MAILFILES_SIGNIN_SECONDS'];
export function testSetting(name) {
  if (!TEST_ONLY.includes(name)) throw new Error(`${name} is not a setting for the tests`);
  return onRealStore() ? '' : clean(process.env[name]);
}
export function ignoredTestSettings() { return onRealStore() ? TEST_ONLY.filter((n) => clean(process.env[n])) : []; }

// The user's home folder (where Desktop and Downloads are).
export function homeDir() {
  const c = testSetting('MAILFILES_HOME_DIR');
  return c ? expandHome(c) : os.homedir();
}

// The Mac's list of accounts (names and whether Mail is switched on for them). Only ever read.
// (It belongs to the same home folder as the store: for the user's true store it is the one in his true home.)
export function accountsFile() {
  const c = testSetting('MAILFILES_ACCOUNTS_DB');
  if (c) return expandHome(c);
  return path.join(inside(mailFolder(), TRUE_MAIL) ? TRUE_HOME : os.homedir(), 'Library', 'Accounts', 'Accounts4.sqlite');
}

// Where the access log, the search index and the private copy of Mail's index are kept. On this Mac's own disk.
export function dataDir() {
  const c = clean(process.env.MAILFILES_DATA_DIR);
  return c ? expandHome(c) : path.join(os.homedir(), 'MailFilesConnector');
}

// A setting that is a list, separated by ";" (the accounts and mailboxes of "Do not index": "Work" or "Work/Archive/2019"; the folders in Tresorit
// closed to Mail Files: "Vault/Passwords"). They come from the settings only: the program names none of its own. Three things are told apart:
// filled in, "none", and empty, which a new installation leaves behind (lib/settings.js, 1.5.3).
export function listSetting(raw) {
  const s = clean(raw);
  if (/^none$/i.test(s)) return { state: 'none', list: [] };
  const list = s.split(';').map((x) => x.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
  return { state: list.length ? 'filled' : 'empty', list };
}

export function backgroundIndexEnabled() { return !isOff(process.env.MAILFILES_BACKGROUND_INDEX); }

// Reading the words inside attachments (PDF, Word, Excel, PowerPoint, text) into the search index. On unless set to "no".
export function attachmentsEnabled() { return !isOff(process.env.MAILFILES_ATTACHMENTS); }

// Mail left on disk by an account that is switched off in Mail is ignored unless this is set to "yes".
export function includeSwitchedOff() { const s = clean(process.env.MAILFILES_INCLUDE_OFF).toLowerCase(); return s === 'true' || s === '1' || s === 'yes'; }

// The other views of Tresorit on this Mac, under Library/CloudStorage: Mail Files never uses them. (The tresors
// themselves lie under "Tresors" in the home folder: what may be done there is decided in lib/places.js.)
export function tresoritFolders() {
  const home = homeDir();
  const out = [];
  try { for (const n of fs.readdirSync(path.join(home, 'Library', 'CloudStorage'))) if (/^tresorit/i.test(n)) out.push(path.join(home, 'Library', 'CloudStorage', n)); } catch { /* none */ }
  return out;
}

// Fonts for the PDF, in order of preference: the first is used, the others fill in the characters it lacks.
export function pdfFonts() {
  const raw = clean(process.env.MAILFILES_PDF_FONTS);
  if (raw) { const [regular, bold, ...more] = raw.split(path.delimiter).map((s) => expandHome(s.trim())); return { regular: [regular, ...more].filter(Boolean), bold: [bold || regular].filter(Boolean) }; }
  const mac = '/System/Library/Fonts/Supplemental';
  const linux = '/usr/share/fonts/truetype';
  return {
    regular: [`${mac}/Tahoma.ttf`, `${mac}/Arial Unicode.ttf`, '/Library/Fonts/Arial Unicode.ttf', '/System/Library/Fonts/Apple Symbols.ttf', `${mac}/Arial.ttf`,
      `${linux}/dejavu/DejaVuSans.ttf`, `${linux}/liberation/LiberationSans-Regular.ttf`, `${linux}/noto/NotoSans-Regular.ttf`,
      // (fonts with Chinese, Japanese and Korean that a Linux computer may have)
      `${linux}/droid/DroidSansFallbackFull.ttf`, `${linux}/wqy/wqy-zenhei.ttc`, `${linux}/wqy/wqy-microhei.ttc`, `${linux}/arphic/uming.ttc`],
    bold: [`${mac}/Tahoma Bold.ttf`, `${mac}/Arial Bold.ttf`, `${linux}/dejavu/DejaVuSans-Bold.ttf`, `${linux}/liberation/LiberationSans-Bold.ttf`, `${linux}/noto/NotoSans-Bold.ttf`],
  };
}

export { clean, expandHome };
