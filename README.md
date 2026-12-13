# Mail Files: a connector between Claude and the mail that Apple Mail keeps on your Mac

Lets Claude work with your e-mail as Apple Mail has stored it on your Mac: find messages by sender, recipient,
subject, date and by words inside them and inside their attachments, read messages and threads, gather a whole
correspondence, save attachments, export messages as .eml or PDF, prepare drafts, mark and flag, move messages,
and make, rename and delete empty mailboxes, with your click on the Mac for every change that moves, deletes,
makes or renames.

**It cannot send mail.** There is no function for it in the program. A draft is left in Mail's Drafts for you to
read and send yourself.

Nothing is sent anywhere by this connector. It opens no network connection of any kind and never handles a
password. It reads Mail's files on your Mac and asks the Mail application for drafts and changes, one small
request at a time.

This is an unofficial project. It is not made, endorsed or supported by Apple. "Mail" and "macOS" are trademarks
of Apple Inc.

## What you need

- A Mac with Apple Mail, set up with your accounts. The connector is offered for macOS only.
- The Claude desktop app.
- Full Disk Access for Claude (step 3 below): macOS protects Mail's folder, and the connector cannot read it
  otherwise.
- For making a mailbox on an Exchange account and for deleting a mailbox, the switch "Claude Helper (Plugin)"
  under System Settings, Privacy & Security, Device Control and Data Access. Nothing else needs it; while it is on,
  every local connector can press buttons in other programs' windows, so it is best kept off otherwise.

## Install

1. Download `mail-files-1.3.1.mcpb` from the Releases page of this project. The release gives the file's
   SHA-256 fingerprint; on a Mac, `shasum -a 256` followed by the file shows it.
2. In Mail's settings, set each account to download all attachments, and wait until Mail has finished
   downloading.
3. Give Claude Full Disk Access: System Settings > Privacy & Security > Full Disk Access. Quit and reopen Claude.
4. Double-click the file, or in the Claude desktop app go to Settings > Extensions > Advanced settings >
   Install Extension and choose the file. The settings can be left as they are; see "Settings" below.
5. Run the two self-checks (next section).

After installing, start a new chat: chats that were open during the install keep the old list of tools.

## First use: the two self-checks

- Ask Claude to "run the Mail Files self-check". It tries every function on made-up messages in a scratch folder
  and then looks at the real store, read only. It does not contact Mail. Searching by words starts after it has
  passed.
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

The search index holds the text of your mail. The connector closes its data folder to everyone but your own user
of the Mac, and the self-check confirms that.

## The safety rules

- It cannot send mail, and none of its requests to Mail is a request to send.
- It never writes to Mail's own store. It works from a private copy of Mail's index in its own data folder.
- Moving messages, moving them to the Trash, and making, renaming or deleting a mailbox need your approval every
  time: Claude shows a preview, and after your yes in the chat a window opens on the Mac. Only a click on its
  action button changes anything. A window left unanswered for 45 seconds changes nothing.
- It never erases a message: deleting one moves it to the Trash of the account, and the Trash is never emptied.
  The one thing it deletes for good is an empty mailbox, on your click.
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
- Drafts are kept by Mail in its "quoted" form, and begin with an empty line. The reply after every draft says
  what to do before sending.
- A moved message gets a new number. Messages are moved within their own account.
- On an Exchange account Mail Files does not rename a mailbox; it gives the folder's identifier on the server.
- The full list is under "Known limits of this build" and "Limits" in [connector/README.md](connector/README.md).

## What was tested, and what was not

Tested, for version 1.3.1:

- The full set of checks on the unpacked bundle: 1,114 checks in 10 suites, none failed. All of them run on
  made-up mail stores in scratch folders, with stand-ins for the Mail application and the permission window.
- Installed in the Claude app on one Mac with Apple silicon: the self-check passed (74 of 74), and the self-check
  with Mail passed (77 of 77).

Tested on real mail for 1.3.0, on that Mac, and not repeated for 1.3.1 (its changes are in the settings and the
texts): making mailboxes and deleting empty ones on an Exchange account and on iCloud, with and without a main
window of Mail open.

Not tested:

- Other Macs and other versions of macOS. The self-check with Mail has also passed on a second Mac, for 1.1.2.
- Macs with Intel processors.
- A reply to all with other people in copy.
- Drafts as they arrive in classic Outlook on Windows.
- No system-call trace was made: that no network connection is attempted rests on the program itself, which
  contains no network code, and on a check that looks for any.

## What is in this repository

- `connector/`: the program, laid out exactly as the bundle. `connector/node_modules` holds the bundled
  libraries. Do not run `npm install` there.
- `tests/`: the ten suites and their made-up documents and pictures. They build made-up mail stores under
  `work/` and never touch your own mail, data folder or Mail application.
- `tools/check.mjs`: runs the checks. `tools/see-checks-fail.mjs`: puts faults into a copy of the connector on
  purpose, to show that the checks notice them. `tools/expected/`: what the checks compare against.
  `tools/make-icon.py`, `tools/make-bidi-cases.mjs`, `tools/escape-specials.py`: helpers that made the icon, the
  test cases for right-to-left text and the escapes in the program files.

## Checking and building it yourself

From the top folder, on a Mac, with Node 22.13 or newer:

    node tools/check.mjs quick     under a minute: the structure checks and two suites
    node tools/check.mjs full      the structure checks, the self-check and all suites (about 20 minutes)

One check compares the list of names that Tresorit does not sync with the one in
[Tresorit Files](https://github.com/galexanderusso/tresorit-files), when a copy of that project lies beside this
one under the name `tresorit-files`.

The bundle is a plain zip of `connector/`:

    cd connector
    zip -q -r -X ../mail-files-1.3.1.mcpb .

Unpacked, the result holds the same files with the same contents as the released file. (The two zip files
themselves differ, because a zip records the time each file was packed.)

## A known fault in this version's README

In [connector/README.md](connector/README.md), the table under "Settings" is broken by a paragraph after its
first row, so the rows that follow show as plain text. The settings are listed correctly above. The next version
corrects it; the bundle's README is kept here exactly as released.

## Support

Extensively tested. Provided as it is, without warranty. For questions or problems, open an issue in this
project; they are answered as time allows.

## Licence

MIT: see the file `LICENSE`. The libraries bundled with the connector keep their own licences: see
`THIRD-PARTY-NOTICES.md`.
