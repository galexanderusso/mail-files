// Asks the connector's own settings part what it takes the store for, and prints the answer. Run as a program of
// its own, because the answer depends on the HOME setting the program is started with.
// It opens nothing: the settings part only works out where folders are.   (SERVER names the connector under test)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const c = await import(pathToFileURL(path.join(path.dirname(process.env.SERVER), 'lib', 'config.js')).href);
const names = ['MAILFILES_CONFIRM_CMD', 'MAILFILES_MAIL_CMD', 'MAILFILES_MAIL_PAUSE_MS', 'MAILFILES_PREFLIGHT_GATE', 'MAILFILES_HOME_DIR', 'MAILFILES_ACCOUNTS_DB', 'MAILFILES_MARK_CMD'];
process.stdout.write(JSON.stringify({ real: c.onRealStore(), honoured: names.filter((n) => c.testSetting(n) !== ''), ignored: c.ignoredTestSettings(), accounts: c.accountsFile(), mail: c.mailFolder() }));
