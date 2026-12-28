<img src="connector/icon.png" width="96" alt="Mail Files icon">

# Mail Files: a connector between Claude and the mail that Apple Mail keeps on your Mac

Lets Claude work with your e-mail as Apple Mail has stored it on your Mac: find messages by sender, recipient,
subject, date and by words inside them and inside their attachments, read messages and threads, gather a whole
correspondence, save attachments, export messages as .eml or PDF, prepare drafts and change them, mark and flag, move
messages, and make, rename and delete empty mailboxes. Changing a draft, moving, making, renaming and deleting need
your click on the Mac each time.

**It cannot send mail.** There is no function for it in the program. A draft is left in Drafts for you to read and
send yourself.

**What goes over the network.** As installed, nothing: the connector reads Mail's files on your Mac and asks the Mail
application for drafts and changes, one small request at a time. If you set a credential for an account (see
"Credentials" below; it is optional), the connector signs in to that account's own server to place drafts there and,
on Exchange, to make, rename and delete folders. It then connects to these five hosts and no other, encrypted and with
the certificate checked:

| Host | For |
| --- | --- |
| `imap.mail.me.com` | drafts on iCloud |
| `imap.gmail.com` | drafts on Google |
| `graph.microsoft.com`, `login.microsoftonline.com` | drafts and folders on Exchange, and the sign-in |
| `outlook.office365.com` | larger files of a draft on Exchange |

At the moment of the Microsoft sign-in the connector also listens on 127.0.0.1, on the Mac itself, for the one answer
from your browser.

Nothing is sent to the author of this project or to anyone else.

This is an unofficial project. It is not made, endorsed or supported by Apple, Google or Microsoft. "Mail" and
"macOS" are trademarks of Apple Inc.

## What you need

- A Mac with Apple Mail, set up with your accounts. The connector is offered for macOS only.
- The Claude desktop app.
- Full Disk Access for Claude (step 3 below): macOS protects Mail's folder, and the connector cannot read it
  otherwise.
- For making a mailbox on an Exchange account that is not signed in to Microsoft in Mail Files, and for deleting a
  mailbox through Mail, the switch "Claude Helper (Plugin)" under System Settings, Privacy & Security, Device Control
  and Data Access. Nothing else needs it; while it is on, every local connector can press buttons in other programs'
  windows, so it is best kept off otherwise.

## Install

1. Download `mail-files-1.5.3.mcpb` from the Releases page of this project. The release gives the file's
   SHA-256 fingerprint; on a Mac, `shasum -a 256` followed by the file shows it.
2. In Mail's settings, set each account to download all attachments, and wait until Mail has finished
   downloading.
3. Give Claude Full Disk Access: System Settings > Privacy & Security > Full Disk Access. Quit and reopen Claude.
4. Double-click the file, or in the Claude desktop app go to Settings > Extensions > Advanced settings >
   Install Extension and choose the file. The settings can be left as they are; see "Settings" below.
5. Run the two self-checks (next section).

After installing, start a new chat: chats that were open during the install keep the old list of tools.

**To update**, install the new version over the old one; do not remove the old one first, or the settings come back
empty. Copy your settings before, and look at them after. After the first update to 1.5.3, look at the line "Closed to
Mail Files" in the status.

## First use: the two self-checks

- Ask Claude to "run the Mail Files self-check". It tries every function on made-up messages in a scratch folder
  and then looks at the real store, read only. It does not contact Mail. Searching by words starts after it has
  passed. For an account whose credential is set it signs in to that server once, reading only.
- With Mail open, ask Claude to "run the Mail Files self-check with Mail". macOS asks once whether Claude may
  control Mail: allow it. The check asks Mail a few questions and changes nothing. Drafts and changes are
  switched on only when it has passed.

After an update of the connector or of macOS, drafts and changes are switched off again until the self-check with
Mail has passed anew.

## Settings

| Setting | What it does |
| --- | --- |
| Connector data folder | Where the access log, the search index and the private copy of Mail's index are kept. Default: `MailFilesConnector` in your home folder. It must be on the Mac's own disk, not in iCloud or another synced folder. |
| Do not index | Accounts and mailboxes that are never read into the search index and never searched, separated by semicolons, for example `Old Account; Work/Archive/2019`. On a Google account a label counts as a mailbox. Empty by default. |
| Read messages in the background for fast search | On by default. Starts after the self-check has passed. |
| Also read the words inside attachments | On by default. Switched off, the words of attachments are taken out of the search index again. |
| Also cover accounts that are switched off in Mail | Off by default: mail left on the Mac by such an account is ignored. |
| Folders in Tresorit closed to Mail Files | Folders inside Tresorit in which Mail Files saves nothing and from which it attaches nothing, separated by semicolons, each beginning with its tresor, for example `Vault/Passwords; Archive tresor`. Empty by default: no folder is closed. |
| Microsoft sign-in: the app ID | For an Exchange account: the Application (client) ID of an app that your organisation registers with Microsoft. Empty by default; drafts and folders on Exchange then go through Mail. |
| Microsoft sign-in: the organisation ID | The Directory (tenant) ID from the same registration. Empty by default. |

The search index holds the text of your mail. The connector closes its data folder to everyone but your own user
of the Mac, and the self-check confirms that.

If a new installation brings the settings back empty, Mail Files says so first in the status, keeps the folders in
Tresorit closed and keeps the "Do not index" list, until you fill them in again. Write `none` where you mean a setting
to be empty.

## Credentials (optional)

Without a credential a draft is made by Mail itself, which keeps such text in its "quoted" form: another mail program may
show it indented. With a credential the connector writes the draft as ordinary text and places it in the account's
Drafts folder on the server, and it can also change a draft that is there already.

- **iCloud and Google**: ask Claude to set the credential. A window opens on the Mac in which you type an app password,
  made at account.apple.com or myaccount.google.com. Never type a password in the chat.
- **Exchange**: you sign in to Microsoft in your browser. This needs an app that your organisation registers with
  Microsoft, and its two identifiers in the settings. The permissions asked for are `Mail.ReadWrite`, `User.Read` and
  `offline_access` (which keeps the sign-in alive), never `Mail.Send`.

Credentials are kept in the Keychain of the Mac only: the app password of an iCloud or Google account, or, for
Exchange, the token that renews the Microsoft sign-in. Take note: any program running under your user account can
read them there. An app password opens the whole mailbox and could be used to send mail. The Microsoft token gives
access to read and change the mail of that account. Revoke an app password where you made it when you no longer need
it. Asking Claude to forget a credential removes it from the Keychain, after your click on the Mac.

## The safety rules

- It cannot send mail, and none of its requests to Mail or to a server is a request to send.
- It never writes to Mail's own store. It works from a private copy of Mail's index in its own data folder.
- Changing a draft, moving messages, moving them to the Trash, and making, renaming or deleting a mailbox need your
  approval every time: Claude shows a preview, and after your yes in the chat a window opens on the Mac. Only a click on its
  action button changes anything. A window left unanswered for 45 seconds changes nothing.
- It never erases a message: deleting one moves it to the Trash of the account, and the Trash is never emptied. A
  changed draft is a new version; the old one goes to the Trash. The one thing it deletes for good is an empty
  mailbox, on your click.
- Messages scheduled with Send Later are left alone: read, but never moved, marked or deleted.
- Every connection to a server is in the access log.
- It never starts Mail and never types into Mail.
- Attached documents are read in a separate thread that is given the document's bytes and nothing else. A
  document that takes longer than 20 seconds, or more memory than its limit, is stopped.
- Saved attachments, exported .eml files and PDFs that hold pictures carry the macOS mark for files that came
  from outside.
- Every search, read, save, export, draft, change and refusal is written to an access log on the Mac. The text of
  a message is never in the log.

The README inside the bundle, [connector/README.md](connector/README.md), describes each tool, rule and limit in
full, with what changed in every version.

## Limits

- No text recognition: words inside scanned PDFs and pictures are not found. Nor are words inside the older Office
  formats (.doc, .xls, .ppt), archives and documents closed with a password.
- A message or attachment that Mail has not downloaded is asked of Mail first; if it does not arrive in time, it
  is reported as "not on this Mac", never passed over.
- A draft made through Mail, for an account without a credential, is kept by Mail in its "quoted" form and begins with
  an empty line. The reply after every draft says what to do before sending.
- After a change of a draft, send it only once Mail shows the new version. The reply says whether it does.
- A moved message gets a new number. Messages are moved within their own account.
- On an Exchange account that is not signed in to Microsoft in Mail Files, it does not rename a mailbox; it gives the
  folder's identifier on the server.
- The full list is under "Known limits of this build" and "Limits" in [connector/README.md](connector/README.md).

## What was tested, and what was not

Tested, for version 1.5.3:

- The full set of checks on the unpacked bundle: 1,659 checks in 13 suites, none failed. All of them run on made-up
  mail stores in scratch folders, with stand-ins for the Mail application, the windows, the Keychain and the servers.
  Five of them go back to version 1.5.2, which is not published: without it they are named as not run, and the checks in
  this repository count 1,654.
- Installed in the Claude app on two Macs with Apple silicon and macOS 27.3: the self-check and the self-check with
  Mail passed on both.

Tested on real mail, with made-up letters, on one Mac, for the version named and not repeated since:

- drafts placed on iCloud, Google and Exchange and sent from Mail by hand (1.4.0);
- drafts changed on iCloud, Google and Exchange, and files of up to about 20 MB in a draft on Exchange (1.5.0, 1.5.1);
- folders made on Exchange inside new folders, and a message moved into a new one (1.5.2);
- the connector's own list of attachments, and settings that came back empty after a new installation (1.5.3).

Not tested:

- Macs with Intel processors, and versions of macOS other than those on the two Macs.
- A reply to all with other people in copy.
- Drafts as they arrive in classic Outlook on Windows.
- The points listed as "Not seen on real mail" under each version in [connector/README.md](connector/README.md).
- No system-call trace was made: that no host but the five is contacted rests on the program itself, where one part
  opens every connection, and on a check that holds that part to the list.

## What is in this repository

- `connector/`: the program, laid out exactly as the bundle. `connector/node_modules` holds the bundled
  libraries. Do not run `npm install` there.
- `tests/`: the thirteen suites and their made-up documents and pictures. They build made-up mail stores under
  `work/` and never touch your own mail, data folder, Keychain or Mail application, nor a real server. The keys and
  certificates in `tests/fixtures/tls/` are made up for the stand-in servers; they protect nothing and open nothing.
- `tools/check.mjs`: runs the checks. `tools/see-checks-fail.mjs`: puts faults into a copy of the connector on
  purpose, to show that the checks notice them. `tools/expected/`: what the checks compare against.
  `tools/make-icon.py`, `tools/make-bidi-cases.mjs`, `tools/escape-specials.py`: helpers that made the icon, the
  test cases for right-to-left text and the escapes in the program files.

## Checking and building it yourself

From the top folder, on a Mac, with Node 22.13 or newer:

    node tools/check.mjs quick     under a minute: the structure checks and two suites
    node tools/check.mjs full      the structure checks, the self-check and all suites (about 45 minutes)

One check compares the list of names that Tresorit does not sync with the one in
[Tresorit Files](https://github.com/galexanderusso/tresorit-files), when a copy of that project lies beside this
one under the name `tresorit-files`.

The bundle is a plain zip of `connector/`:

    cd connector
    zip -q -r -X ../mail-files-1.5.3.mcpb .

Unpacked, the result holds the same files with the same contents as the released file. (The two zip files
themselves differ, because a zip records the time each file was packed.)

## A known fault in this version's README

In [connector/README.md](connector/README.md), the table under "Settings" is broken by a paragraph after its
first row, so the rows that follow show as plain text. The settings are listed correctly above. The bundle's README is
kept here exactly as released.

## Support

Extensively tested. Provided as it is, without warranty. For questions or problems, open an issue in this
project; they are answered as time allows.

## Licence

MIT: see the file `LICENSE`. The libraries bundled with the connector keep their own licences: see
`THIRD-PARTY-NOTICES.md`.
