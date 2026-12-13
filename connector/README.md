# Mail Files

A connector between Claude and the mail that Apple Mail has stored on this Mac.

This is version 1.3.1.

## What it does

- **Finds messages** by sender, recipient, domain, subject, date, attachment and by words inside them, across
  all accounts that are switched on in Mail, sent and received.
- **Finds a message by what stands in its attachment.** The text of attached documents is read into the search
  index too: PDF with text in it, Word, Excel and PowerPoint (.docx, .xlsx, .pptx), plain text, CSV, RTF and
  HTML. A search by words says in which attachment it found them, and says in one line what it does not cover.
- **Reads** a message or a whole thread, and gathers everything exchanged with a list of people or domains in
  date order, with threads kept together.
- **Reads what an attachment says.** The text of one attached document (PDF with text in it, Word, Excel,
  PowerPoint, plain text, CSV, RTF, HTML) is read from the attachment itself and shown in the conversation, in
  pieces when it is long. Nothing is saved anywhere for this. A scan, a picture, a file with a password and
  the older Office formats have no text to give; the reply says which it is.
- **Saves attachments** exactly as they were sent, to Downloads, the Desktop or a folder of yours that exists,
  also a folder inside a tresor of Tresorit. A new folder is made inside it when you ask for one by name.
- **Exports messages** as .eml (with the attachments inside) and as PDF (header block, text, list of
  attachments), one PDF per message or a whole correspondence in one PDF. For a message that Mail holds in one
  file, the .eml is that message exactly as Mail stored it. A message that Mail stores in parts, with its
  attachments kept apart, is put together again by the connector: the attachments are byte for byte the ones
  received, but their lines may be wrapped differently from the original, so such an .eml may not be the
  original byte for byte. The reply and the access log say for every exported message which of the two it is.
- **Prepares drafts**: a new message, a reply or a forward, with files attached, left in Drafts for you to
  read and send yourself. The text is set in Tahoma 15, and no signature is added. But Mail keeps such text
  in its "quoted" form: see "Drafts and Mail's quoted form" below before you send one.
- **Marks** messages as read or unread and sets or clears their flag.
- **Moves** messages to another mailbox, or to the Trash. Only after you have approved it in a window on the
  Mac. A message counts as moved only when the connector has seen it in its new place: the first message of a
  request is moved alone and made sure of before the others. If a message is then seen in neither place, the
  reply begins with a warning that says where to look for it.
- **Makes new mailboxes**, one or up to 10 at once, at the top level of a mail account or inside a mailbox of it,
  after your approval in a window on the Mac: on iCloud and Google accounts by Mail's own scripting; on other IMAP
  accounts the same, at the top level only; on an Exchange account through Mail's own "New Mailbox", which the
  connector fills in and confirms (see "The switch Claude Helper (Plugin)" below). For a mailbox inside a mailbox
  on Exchange the connector first selects that mailbox in Mail's sidebar, so that "New Mailbox" opens with it as
  the place. Mail shows "New Mailbox" as a window of its own while it is in the background, and as a sheet on its
  main window while it is in front; the connector works with either. A mailbox that Mail's scripting makes on an
  Exchange account exists on the Mac only and never reaches the server, so that way is never used there. It says
  "created" only when Mail shows the mailbox: on Exchange when Mail's index holds the server's identifier for it,
  inside a mailbox on iCloud and Google when Mail's scripting shows it there. Several are made one after another,
  and the first that fails stops the rest. On Exchange only about four or five fit in one request: Claude goes on with
  the rest in the next request, without a new window. A mailbox "On My Mac", or inside a mailbox on another IMAP
  account, you make by hand in Mail (menu Mailbox, New Mailbox). On an Exchange account nothing is moved into a mailbox the server
  does not have; the status of the connector names such mailboxes.
- **Renames a mailbox** at the top level of an iCloud, Google or other IMAP account, after your approval in a
  window on the Mac, and says "renamed" only when Mail's index shows the same mailbox under the new name. The
  preview says how many of Mail's rules name the mailbox. On an Exchange account it renames nothing: it gives
  the folder's identifier on the server, with which Claude can rename it through the Microsoft 365 connector.
  `mail_mailbox_server_id` gives that identifier too, and only reads.
- **Deletes an empty mailbox** (since 1.3.0), one or up to 10 at once, deepest first, on an iCloud, Google or
  Exchange account, after your approval in a window on the Mac. Only a mailbox that holds no message and no other
  mailbox, by Mail's index and by Mail's own scripting at that moment; never a standard mailbox (Inbox, Sent,
  Drafts, Trash, Junk, Archive, Google's own and their kin), never one inside Trash, Junk, Drafts or Outbox, never
  "On My Mac", not on another IMAP account. **It cannot be undone.** On an Exchange account the folder is deleted on
  the server too and does not go to Deleted Items. Mail's scripting refuses to delete a mailbox, so the connector
  selects it in Mail's sidebar by Mail's scripting, reads the selection back (twice, the second time just before
  the click), uses Mail's own menu item "Delete Mailbox...", and presses "Delete" in Mail's own question only when
  that question names the mailbox in full; otherwise "Cancel". It says "deleted" only when Mail no longer shows the
  mailbox, and on Exchange only when Mail's index has lost it too. The preview says how many of Mail's rules name
  the mailbox. A mailbox that still holds messages is refused: move them first, if you want that.
- **The window is yours.** An assistant that can control the screen never answers it, also when asked to.

## What it never does

- **It cannot send mail.** There is no function for it in the program, and none of the requests it makes to
  Mail is a request to send.
- **It never writes to Mail's own store.** It reads Mail's files and works from a private copy of Mail's index
  that it keeps in its own data folder. It takes no lock on Mail's files.
- **It never erases a message.** Deleting a message means moving it to the Trash of the account. A message
  already in the Trash is left alone, and the Trash is never emptied. The one thing it deletes for good is an
  empty mailbox, on your click (above); never one that holds a message or another mailbox.
- **It opens no network connection** and never handles a password.
  It asks the operating system once who the user is, to find the user's true home folder. That is a
  look-up on this computer and not a network connection.
- **It never starts Mail.** Drafts and changes need Mail to be open; reading does not. It opens a window of
  Mail for one purpose only: a main window, when none is open, before it makes a folder on an Exchange account.
- **It never brings Mail to the front** and never raises or arranges Mail's windows. (Mail may come to the front
  by itself when "New Mailbox" opens, or when it asks whether to delete a mailbox.)
- **It never types into Mail.** No keystroke, no key code. In Mail's "New Mailbox" it sets the name as
  the value of the name field, and presses only the menu item, the list "Location" and its one item, and "OK"
  or "Cancel". For deleting an empty mailbox it presses only the menu item "Delete Mailbox..." and "Delete" or
  "Cancel" in Mail's own question.
- **It starts no program but three, each for one purpose:** the system's script runner for requests to Mail
  (and, for making a folder on an Exchange account and for deleting an empty mailbox, to System Events about
  Mail's windows), the same for its
  own permission window, and the system's `xattr` tool to mark saved files as having come from outside.
- **It lets no attached document hold it up.** Documents come from strangers. Each one is read in a separate
  thread of the connector's own program, which is given the bytes of the document and nothing else: no file,
  no folder, no way to start a program or open a connection. The connector stops that thread from outside when
  a document takes longer than 20 seconds or more memory than its limit, notes the document once as "could not
  be read", and goes on with the next one.

## The two halves

| Half | How it works | Used for | Needs Mail open |
| --- | --- | --- | --- |
| Reading | Reads Mail's message files and a private copy of Mail's index | Finding, reading, attachments, export | No |
| Acting | Asks the Mail application, one small request at a time | Drafts, marks, move, move to Trash, new, renamed and deleted mailboxes | Yes |

The acting half asks Mail one thing at a time, with a pause between requests and a short time limit. If Mail
does not answer, the connector says so and stops. It does not try again by itself. If a series of changes
fails part-way, it stops at once and reports what was done and what was not.

## Permission

- Moving, moving to the Trash, creating a mailbox, renaming one and deleting an empty one need your approval
  every time. Claude first shows a
  preview: how many messages, their senders and subjects, where from and where to. After your yes in the
  conversation a window opens on the Mac itself. Only a click on its action button changes anything. A window
  that is closed or left unanswered for 45 seconds changes nothing and closes by itself. Claude is then told
  so, and can ask again when you are at the Mac. Stopping a request in the Claude app does not close the
  window: it stays on the screen, and a click in it still counts, until its 45 seconds are over.
- Marking as read and flagging need no window. They are logged.
- At most 50 messages per request for marks, moves and deletes.

## The switch "Claude Helper (Plugin)"

A local connector runs inside the Claude app as "Claude Helper (Plugin)". macOS lets it read and press the
windows of other programs only while that is switched on under System Settings, Privacy & Security, Device
Control and Data Access.

- **What it opens:** while it is on, every local connector, not only this one, can operate other programs'
  windows, the permission windows of Mail Files and of Tresorit Files included. A program could then press
  "Move" or "Create" in such a window itself. Mail Files never presses its own window.
- **Why Mail Files needs it:** to make a folder on an Exchange account, through Mail's own "New Mailbox", and
  (since 1.3.0) to delete an empty mailbox on any account, through Mail's own menu item "Delete Mailbox...".
  Nothing else in Mail Files needs it.
- **Keep it off** except while folders are being made on the Exchange account or mailboxes deleted. While it reads on, the status
  of the connector and every permission window carry the line: "Claude Helper (Plugin) is switched on:
  programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data
  Access when you are not making folders on the Exchange account or deleting mailboxes." Mail Files finds that out by one harmless
  question to System Events, which reads nothing of any window. When that question gets no answer, the status
  and the windows say that it may be on.
- While it is off, making a folder on the Exchange account says: "Making folders on the Exchange account
  needs Claude Helper (Plugin) switched on under Privacy & Security > Device Control and Data Access. It is
  off. Nothing was done." A small window of Mail Files on the Mac says the same, with one button "OK"; it
  approves nothing and closes by itself after 45 seconds. Deleting a mailbox while it is off says the same in
  its own words: "Deleting a mailbox needs Claude Helper (Plugin) switched on ...".
- For that work Mail must show exactly one main window, on the desktop you are on, not minimised. If none is
  open, Mail Files opens one before its permission window (and again after it, if the window has gone meanwhile),
  leaves Mail in the background, and gives the new
  window at least 7 seconds before it clicks "New Mailbox..." (finding 22: a click at once was too soon), or, for
  deleting a mailbox (since 1.3.0-rc.2), before it selects the mailbox.
  Otherwise it says: "Bring Mail's main window to this desktop and ask again." Do not type or click in Mail
  while it works.
- The whole request is kept within the time the Claude app gives one request (55 seconds): Mail Files waits for
  "New Mailbox" only as long as leaves time to fill it in. If too little time is left after your click in the
  permission window, nothing is clicked in Mail and the reply says so: ask again and answer the window soon. A
  "New Mailbox" that comes too late is cancelled by Mail Files, never left open.

## Setting it up on a Mac

1. Wait until Mail has finished downloading and rebuilding. In Mail's settings, set each account to download
   all attachments.
2. Give Claude Full Disk Access: System Settings, Privacy & Security, Full Disk Access. macOS protects Mail's
   folder, so the connector cannot read it otherwise. Quit and reopen Claude afterwards.
3. Install the connector and ask Claude to run the self-check (`mail_preflight`). It tries every function on
   made-up messages in a scratch folder and then looks at the real store. It does not contact Mail.
4. With Mail open, ask Claude to run the self-check with Mail (`mail_preflight` with `with_mail`). macOS asks
   once whether Claude may control Mail: allow it. The check asks Mail a few questions and changes nothing.
   Only when it has passed are drafts and changes switched on.

After an update of the connector or of macOS, drafts and changes are switched off again until the self-check
with Mail has passed anew.

Chats and sessions of Claude that were open while a new build was installed keep the old list of tools, with
their old descriptions, until they are started anew. After installing a build, start a new chat.

## Settings

| Setting | What it does |
| --- | --- |
| Connector data folder | Where the access log, the search index and the private copy of Mail's index are kept. Default: `MailFilesConnector` in your home folder. It must be on this Mac's own disk. |

The search index holds the text of your mail. It lies in the data folder (`MailFilesConnector/index` in your
home folder unless you chose another), outside Mail's own folder, which macOS protects. The connector therefore
closes the data folder and everything in it to everyone but your own user of the Mac, and its self-check
confirms that. Anyone who can use the Mac as you can read it, as they can read your mail.
| Do not index | Accounts and mailboxes that are never read into the search index and never searched. Empty by default. On a Google account a label is a mailbox: a message that carries a label on this list is left out too, wherever it lies (since 1.1.0). |
| Read messages in the background for fast search | On by default. Starts after the self-check has passed. |
| Also read the words inside attachments | On by default. Switched off, the words of attachments are taken out of the search index again, and a search by words says that attachments were not searched. |
| Also cover accounts that are switched off in Mail | Off by default: mail left on disk by such an account is ignored. |

## Known limits of this build

What is known, and what this build does not repair:

- **Drafts are in Mail's quoted form** (see "Drafts and Mail's quoted form" below). A letter sent from such a
  draft was looked at in Gmail in the browser and in Outlook: in both the text is not indented, has no bar at
  the left, and nothing is folded away. It has not been seen in classic Outlook on Windows. From the iCloud
  and the Google account the plain-text part of the letter still begins every line with ">".
- **A draft begins with an empty line.** Mail puts an empty line above the text a program hands it, as part of
  that "quoted" form; Mail Files cannot leave it out. The reply after every draft says so ("First line: EMPTY"):
  delete it in Mail before the draft is sent.
- **Files lost from a draft.** On 30 November 2026 Mail saved two drafts on the Exchange account without some of
  the files it had been handed (and one without its recipient), with no error. Since 1.1.0 a draft is saved only
  when Mail says it holds all of them, and the reply after every draft still reads it back and warns when
  something is missing. Why Mail lost them that morning was not found: it did not happen again in later trials.
- **The stop button of the Claude app and the window.** Stopping a request in the app does not close the
  permission window. The app was seen not to tell the connector of the stop. The window stays live, perhaps
  behind the Claude window, until its 45 seconds are over, and a click on its action button in that time
  still acts. If you have stopped a request, choose the button that keeps things as they are; the last line
  of the window says so. The access log has a line ("CANCEL") for every notice of a cancelled request that
  does reach the connector.
- **A reply to all with other people in copy has not been seen yet.** Every test message so far was between
  addresses of one person, and Mail leaves one's own addresses out of a reply to all. Read the recipients
  of such a draft before you send it.
- **Few Macs tested.** The tests on real mail were made on one Mac; the self-check with Mail has also passed on a
  second Mac (1.1.2). Other Macs and other versions of macOS have not been tested.
- **A mailbox Mail made on this Mac only, on an Exchange account, can make Mail crash** when Account Info is
  opened in Mail (finding 21). The status of the connector names such mailboxes: remove them by hand in Mail at
  once, and do not open Account Info while one exists.
- **A new mailbox on a Google account** reaches Gmail at once, but Mail's index on this Mac was seen to show it
  only after Mail had been quit and opened again. The reply then says "Created at Google", and Mail Files can
  use the mailbox after that. Mail Files never quits or starts Mail.
- **A draft on a Google account is listed twice** for a while, once in Drafts and once in "All Mail" (small
  finding f).
- **A moved message is listed twice** for a while on an Exchange account, in Mail's index, in its old and its
  new place (small finding g). The connector counts a message as moved when it has seen it in its new place.
- **On an Exchange account Mail Files does not rename a mailbox.** It gives the folder's identifier on the
  server, for any folder, also one inside another, and Claude renames it through the Microsoft 365 connector;
  Mail shows the new name after its next sync with the server, a minute or two later. Until then Mail Files
  finds the folder under its old name or by its identifier, and says so when it is asked for by the new one.
- **A folder deleted on the Exchange server stays in Mail's index** (small finding 23). Mail no longer shows it,
  and neither Mailbox > Synchronise nor quitting Mail removes it from the index. Since 1.1.0 the self-check with
  Mail asks Mail which such entries it still shows, and the status tells them apart from mailboxes made on this
  Mac only; nothing is moved into either. Since 1.1.2 the same is asked on iCloud, Google and other IMAP
  accounts, for at most 20 mailboxes of each account, the shorter paths first, so a further entry of that kind may
  go unseen; a mailbox under one that Mail does not show counts as left too, without asking. Until it is known to
  be harmless, do not open Account Info in Mail while such an entry is in the index.
- **The time for filling in "New Mailbox"** (15 seconds kept free) rests on the trials; the access log keeps,
  for every folder made on Exchange, how long the new main window was given, when "New Mailbox" came and in
  which form, and how long the filling took.

To watch: Microsoft is switching off EWS in Exchange Online (off by default since 1 October 2026, the end on
1 April 2027). When Apple moves Mail to Microsoft Graph, the table in which Mail keeps the server's identifier
of each folder, and that identifier itself, may change. The Exchange folder work (making a folder, the guard on
moves, the identifier for renaming) must then be looked at again.

## Limits

- A message or attachment that Mail has not downloaded is asked of Mail first (since 1.1.0), when Mail is open
  and the self-check with Mail has passed for its account. When it is not here within the time of a request,
  it is reported as "not on this Mac", never passed over silently. Bringing a message down took Mail from under
  a second to about 12 seconds in the trials.
- Any request to Mail about a message (a mark, a move, a reply or a forward) makes Mail download it, if it was
  not on this Mac. That was seen on 30 November 2026; read marks stayed as they were.
- The mark on saved files is set in the form macOS uses for a download. Whether macOS 27 treats a file marked
  by the connector exactly as one saved from Mail is confirmed on the Mac during the first tests on real mail.
  If the mark cannot be set, the files are saved all the same and the reply says they are not marked.
- The CAREFUL line goes by a list of kinds of file. A kind that is not on the list gets no line; the mark does
  not depend on that list.
- A message that is moved gets a new number.
- Messages are moved within their own account.
- The PDF is clean and consistent, but it is not Mail's own layout. It shows the text of a message and, after
  the text, the pictures that are inside the message itself: JPEG and PNG, shown in the text or attached. At
  most 12 pictures of one message and 80 in one PDF, each at most 12 MB and 16 million points. A picture of
  another kind (GIF, HEIC, TIFF, WebP, BMP, SVG), a damaged one or one over these limits is named in the PDF
  with the reason and not shown; it is in the .eml. It loads nothing from the internet: pictures a message only
  points to are counted and never loaded.
- A JPEG goes into the PDF as the sender made it. A PDF that holds pictures therefore gets the mark of having
  come from outside, like an .eml. A PDF of text only does not. Letters that no font on the Mac can draw (some emoji) show
  as a small square.
- Text written from right to left (Hebrew, Arabic, Persian, Urdu) is laid out in the PDF by the rules all
  programs share for such text: the words run from right to left, a number, a date, an amount or a Latin word
  inside the line keeps its own order, brackets face the right way, and Arabic letters are joined. A paragraph
  that runs from right to left stands against the right edge. What is simpler than in Mail: joined pairs of
  letters other than lam with alef are not drawn as one sign, and a vowel mark sits where the font puts it,
  which can be a little beside its letter. The connector's ordering was held against a reference program on
  many thousand mixed lines; it has not been read by a person who reads these scripts.
- Text copied out of such a PDF, or searched in it, depends on the program that reads the PDF. The .eml holds
  the text as it was written.
- An .eml of a message that Mail stores in parts is put together again by the connector. Its attachments are
  byte for byte the ones that were sent. The .eml as a whole equals the original only when the sender wrapped
  the attachment's lines as the connector does (76 characters). The export says which messages this concerns.
- Words inside attachments are found for: PDF with text in it, Word, Excel, PowerPoint (.docx, .xlsx, .pptx),
  plain text, CSV, RTF and HTML. NOT for: scanned PDFs and pictures (there is no text recognition), the older
  Office formats (.doc, .xls, .ppt), archives, documents closed with a password, and attachments that are not
  on this Mac. The status report gives the numbers of each.
- All the words asked for must stand in the message, or all of them in one attachment. A search does not put
  half of them from the text together with the other half from an attachment.
- Limits for one attached document: 30 MB, 20 seconds, 300 pages of a PDF, 40 sheets of a workbook, 400 slides,
  400,000 characters of text. Of a longer document the first part is read. A document that could not be read
  is not tried again at later passes.
- Some PDFs in Chinese, Japanese or Korean keep their letters in tables that are not part of the file. The
  connector loads nothing from outside, so the text of such a PDF may come out empty or incomplete.
- After a document has been stopped for taking too much memory, the memory the connector has in use can stay
  high for a while: macOS takes freed memory back when it needs it, not at once.
- Words in languages written without spaces (Chinese, Japanese) are found as whole runs of text, not as parts.

## The access log

Every search, read, save, export, draft, mark, move, delete, preview and refusal is written to the access log
in the data folder, with the time, the message numbers and the subjects. The text of a message is never in
the log.

## Drafts and Mail's quoted form

A draft made by the connector is not in every way a draft you have written by hand.

- **What Mail does.** On current versions of macOS, Mail keeps text that a program hands it in its "quoted"
  form: inside a block marked as a quotation, with the look of a quotation switched off. It sends the letter
  so. This is how Mail treats text from any program that makes a draft for it. The connector cannot go round
  it: every way of handing over the text that opens no window was tried on real mail, and all end the same.
- **What the reader of your letter sees.** In Apple Mail the letter looks like ordinary text. In the
  plain-text version that Mail sends along, every line begins with ">". Some mail servers write that version
  anew on the way out (this was seen with an Exchange account); others do not. A mail program that does not
  honour the formatting may show the text indented.
- **What the connector does about it.** After saving a draft it reads the draft back, and its reply says what
  Mail had saved when it looked: whether the recipients, the files and the text are all there, and whether
  the text is in the "quoted" form. If something is missing it says so first. Mail saves a draft again by
  itself after a few minutes, so the reply speaks of the draft as it was at that moment.
- **For a letter that must arrive clean:** use the draft for its wording, and paste the text into a new
  message in Mail.

## Saving into Tresorit

Attachments and exported messages can be saved straight into a folder inside a tresor, so that no copy is left
in Downloads on the way.

- **Where.** A folder inside one of your tresors, under "Tresors" in your home folder. Name it as it lies there
  ("Tresors/Vault/Case 12") or as "Tresorit: Vault/Case 12". The folder must exist; one new
  folder can be made inside it. Nothing is ever put at the top level, beside the tresors.
- **Nothing is replaced there.** Inside Tresorit a file is never written over another, whatever is asked: Mail
  Files has no holding area for the version it would replace. A name that is taken gets a number, and the
  reply says so.
- **Names that Tresorit does not sync.** Tresorit leaves some names on the Mac and never sends them to the
  cloud (temporary and system files, for example names ending in .tmp or beginning with ~$). An attachment of
  such a name is not saved into Tresorit; the reply names it with the reason, and it can be saved to an
  ordinary folder instead. A name the connector makes up itself is made fit. The rule is the one of Tresorit
  Files.
- **Folders closed to Mail Files.** In the settings: folders inside Tresorit in which Mail Files saves nothing
  and from which it attaches nothing, for example "Vault/Passwords; Archive tresor". Each begins with the name of
  its tresor. The program itself closes no folder: if the setting is empty, no folder is closed. The status and
  the self-check name the closed folders, or say plainly that there are none.
- **Shared tresors.** A file saved in a shared tresor reaches everyone the tresor is shared with. The reply
  says so each time.
- **The mark of having come from outside** is set on files saved into Tresorit as everywhere. It stays on this
  Mac: Tresorit does not carry it to your other devices.
- **The log.** Each such saving is in the access log of Mail Files, with the place inside Tresorit. The log of
  Tresorit Files does not see it.
- **What stays the task of Tresorit Files:** finding, reading, moving and deleting files inside Tresorit. The
  other view of Tresorit, under Library/CloudStorage, is not used by Mail Files.

## Attaching a file from Tresorit

A draft can carry a file that lies inside one of your tresors, without the file being copied out first.

- **Named exactly.** Mail Files does not search Tresorit. Find the file with Tresorit Files and give its path
  as Tresorit Files shows it (beginning with the name of the tresor), or as a full path.
- **The file is not touched.** It is not changed, moved or renamed. Mail reads it and puts a copy into the
  draft.
- **What is never attached:** anything from a folder that is closed to Mail Files in the settings; anything
  from a folder with "IP_quarantine" in its name, anywhere in Tresorit and whatever the settings say (such
  folders hold patent material before filing); a folder; a hidden file; and a file that a link leads to
  outside the tresor. A file from an "IP_quarantine" folder you can attach by hand in Mail if you mean to.
  The name counts in any spelling: "IP quarantine", "IP-quarantine" and "IPquarantine" are such folders too.
  The status of the connector says how many such folders it sees in Tresorit, and names them.
- **A limit:** at most 10 files and 25 MB from Tresorit in one draft. Beyond that nothing is attached and no
  draft is made.
- **Before you send:** the reply lists every file taken from Tresorit with its place and its size, so that a
  wrong file of a similar name is seen. And the connector reads its own draft back and says whether Mail kept
  all the files.
- **The log.** Each file is written to the access log of Mail Files as an ATTACH line with its place. This is
  the log of Mail Files; the log of Tresorit Files does not see it.

## New in 1.3.1

Built on 1.3.0, with three changes and nothing else:

- **No folder of Tresorit is closed by the program itself.** The folders closed to Mail Files come from the setting
  "Folders in Tresorit closed to Mail Files" only. In 1.3.0 an empty setting closed two folders named in the program;
  in 1.3.1 an empty setting (or "none") closes no folder. If you relied on that, put your folders into the setting
  before you update. The status and the self-check name the closed folders, or say plainly that there are none.
- **Neutral texts.** The README, the descriptions of the tools and the comments in the program name no person, no
  Mac, no company and no folder or account of a user; the examples use made-up names. What each comment explains is
  unchanged.
- **A check for it.** The project's checks refuse such names in the connector's files.

## New in 1.3.0

It is 1.3.0-rc.4 with the version changed, and nothing else, after the check of rc.4 and the trials on real
mail of 12 December 2026 on one Mac:

- **Deleting an empty mailbox,** the twenty-second tool, `mail_delete_mailbox`, as set out under 1.3.0-rc.1 to rc.4 below:
  only a mailbox that holds no message and no mailbox, through Mail's own menu item "Delete Mailbox…", with a preview, a
  token, your yes and the connector's own window on the Mac every time. It cannot be undone. Messages are as
  before: deleting a message still moves it to the Trash, and nothing is ever emptied.
- **Mail's main window:** making and deleting a mailbox share one routine for Mail's windows. With no main window, Mail
  Files opens one itself, gives it its time and waits for Mail's menu item, also when the window on the Mac is answered
  slowly.
- **What the trials showed, all on made-up mailboxes:** on the Exchange account and on iCloud, a mailbox made at the top
  level and one inside it, then both deleted in one request, deepest first (on Exchange gone from the server too); a
  mailbox made on the Exchange account with no main window open in Mail; and on iCloud a mailbox deleted with every
  window of Mail closed, in which Mail Files opened a main window, opened it again after the window on the Mac, and
  deleted the mailbox. The self-checks passed on that Mac (74 of 74 without Mail, 77 of 77 with Mail).
- **Not seen:** 1.3.0 on a second Mac; deleting on the Google account with this build (it was seen there with the
  trial connector "Mail Files trial delete" on 11 December 2026).

## New in 1.3.0-rc.4

Built on 1.3.0-rc.3 on 12 December 2026, with the three points of the check of rc.3 and nothing
else. A test build: not for installing until it had been checked.

- **A slow answer in the window on the Mac no longer stops deleting:** in rc.3, when Mail Files had opened Mail's main
  window and the window on the Mac was answered more than about 9 seconds later, deleting stopped with "Mail's windows
  could not be read", nothing clicked. The wait for "Delete Mailbox…" now always looks at Mail's windows once before it
  looks at the time. This is tested with an answer given 14 seconds after the window came.

## New in 1.3.0-rc.3

Built on 1.3.0-rc.2 on 12 December 2026, with points 1 and 2 of the check of rc.2 and nothing
else. A test build: not for installing until it had been checked.

- **After a new main window, deleting waits for the menu item:** when Mail Files has just opened Mail's main window,
  "Delete Mailbox…" is now waited for until Mail enables it, as "New Mailbox…" is when making a mailbox, through the
  same shared routine. If it is not enabled within 12 seconds of opening the window, nothing is clicked and nothing is
  deleted. With a main window already open, nothing changes.
- **The guard for a new main window is tested:** with a main window just opened and too little of the request's time
  left to let it settle and still delete, nothing is selected or clicked, and the reply says that Mail's main window is
  open now, so that asking again works at once.

## New in 1.3.0-rc.2

Built on 1.3.0-rc.1 on 12 December 2026, after the check of rc.1 and the
first look on real mail. A test build: not for installing until it had been checked.

- **No main window open:** deleting a mailbox now opens Mail's main window itself, as making one does since 1.2.0.
  It is opened by Mail's scripting before the window on the Mac and left in the background, the window on the Mac and
  the reply say so, and nothing is selected in it until it has had 7 seconds to settle. Mail's windows are looked at
  again after the window on the Mac, and a main window gone meanwhile is opened again. Every other rule stays: more
  than one main window, a minimised window, one on another desktop, or a sheet or dialog open in Mail are refused as
  before.
- **One routine for Mail's windows:** making and deleting a mailbox now look at Mail's windows, open a main window and
  give it its time through one shared routine, so that an improvement there reaches both. A check refuses a second,
  private copy.
- **The time guards** of deleting are now tested: with too little of the request's time left before the click,
  nothing is clicked; with too little left before "Delete", "Cancel" is pressed in Mail's question.

## New in 1.3.0-rc.1

Built on 1.2.0 as set out after the trial connector "Mail Files trial delete" 0.0.1 (11 December 2026).
A test build: not for installing until it had been checked.

- **Deleting an empty mailbox,** the twenty-second tool, `mail_delete_mailbox`: one, or up to 10 at once, deepest first,
  on iCloud, Google and Exchange accounts. Only a mailbox that holds no message and no mailbox, by Mail's index and by
  Mail's own scripting at the moment it is deleted. Never a standard mailbox or one inside Trash, Junk, Drafts or Outbox,
  never "On My Mac", never an entry left in Mail's index, and on the Exchange account never a mailbox without the
  server's identifier. Preview, token, your yes, and the connector's own window on the Mac, every time.
- **How:** the mailbox is selected in Mail's sidebar by Mail's scripting and read back, once more just before the click;
  Mail's own menu item "Delete Mailbox…" is used; Mail asks with a sheet of its own, and Mail Files presses "Delete" only
  when that question names the mailbox in full, "Cancel" otherwise. Mail's scripting `delete` is never used (Mail
  refuses it). It needs the switch "Claude Helper (Plugin)", on every kind of account.
- **"Deleted"** is said only when Mail no longer shows the mailbox, and on the Exchange account only when Mail's index has
  lost it. On Exchange the folder is deleted on the server for good; it does not go to Deleted Items. It cannot be
  undone, and the preview, the window and the reply say so.
- **Messages** are as before: deleting a message still means moving it to the Trash of its account, and nothing is ever
  emptied.
- **Drafts** are as in 1.2.0. The search for a way round Mail's quoted form (finding 15) was stopped on
  12 December 2026, after the trials showed that Mail puts any text a script hands a message without a window into a
  hidden quote; it stays a known limit of Mail.

## New in 1.2.0

It is 1.2.0-rc.1 with three wordings put right and the version changed, and nothing else, after the check of
rc.1 and the trials on real mail of 11 December 2026 on one Mac:

- **The wordings.** On the Exchange account about four or five mailboxes fit in one request, not two or three. The
  status says that mailboxes are made several at once and inside a mailbox. A mailbox just made on Google, asked for
  before Mail's index holds it, gets the reply "quit Mail, open it again, and then ask again", not "in a few minutes".
- **What the trials showed, all on made-up mailboxes:** on the Exchange account one at the top level, one inside it, one
  inside that, and eleven more in two batches, the second of which went on in the next request without a new window; on
  iCloud two inside a mailbox at once; on Google one at the top level and, after Mail had been quit and opened again,
  two inside it. The self-checks passed on that Mac (74 of 74 without Mail, 77 of 77 with Mail).
- **Not seen:** 1.2.0 on a second Mac; a standard mailbox (Inbox, Sent) as the parent on the Exchange account.

## New in 1.2.0-rc.1

Built from 1.1.2 as set out in the plan for 1.2.0 of 10 December 2026, with the trials of that day
(the trial connector 0.0.2 and 0.0.3). A test build: not for installing until it had been checked.

- **A mailbox inside a mailbox.** `mail_create_mailbox` takes a `parent`: an existing mailbox of the same account
  that Mail shows. Not inside Trash, Junk, Drafts, Outbox or Google's own mailboxes, not inside an entry left in
  Mail's index, and on the Exchange account not inside a mailbox without the server's identifier. The name itself
  still holds no "/". On iCloud and Google Mail's scripting makes it, given the name with its path (trial 2 of
  10 December), and it counts as made only when Mail's scripting shows it inside the parent. On the Exchange
  account the parent is first selected in Mail's sidebar by Mail's scripting and read back, and Mail's own
  "New Mailbox" then opens with it as Location (trials A and B of 0.0.3); the list "Location" is never opened for
  it. On other IMAP accounts a mailbox inside a mailbox is not made: it has not been tried there.
- **Several at once.** Up to 10 names, all in the same place, with one preview, one yes and one window on the Mac.
  Made one after another; the first that fails stops the rest, and what was made stays made. On the Exchange
  account only two or three fit in the time one request is given (about four or five, see 1.2.0): the reply says which were made and gives a
  token with which Claude goes on with the rest of the same names in the next request, within 10 minutes, without
  a new window (decided on 10 December 2026). Nothing else can be made with that token.
- **At the top level on the Exchange account** the account is now told apart from a folder of the same name: the
  list "Location" holds a section for each account, and the account is the first item of its own section. It is
  chosen by its number, only if its name is still the account's; a click that Mail does not take is made once more,
  after the list has been read again, and no more. The line of "New Mailbox" must say "top level".
- **Mail's main window gone while the window on the Mac was open:** one is opened again and given its time, where
  1.1.2 refused. The access log says what each look at Mail's main windows found.
- Renaming on the Exchange account stays with the Microsoft 365 connector.
- **Seen on the real Mail so far, on 10 December 2026, on made-up mailboxes:** the three new scripts that speak to
  Mail itself, each run by hand from outside the connector: the question whether a mailbox is inside another (on
  the Exchange account and on iCloud), a mailbox made inside another on iCloud, and one selected in the sidebar on
  iCloud. **Not seen yet:** the selection script on the Exchange account (its one run there was refused: Mail no
  longer had the folder), and the two new scripts for the list "Location", which can only be run from an
  installed connector.

## New in 1.1.2

The first release for daily use of 1.1.2. It is 1.1.2-rc.2 with the version changed and nothing else, after the
checks of rc.1 and rc.2, the self-checks with Mail on rc.2 on two Macs on 7 December 2026 (77 of 77 on each;
on the second Mac the removed account named as such, and the 287 mailboxes under one mailbox named as not
shown by Mail), and a run of the deliberate faults whose place is in one of the five files that 1.1.2 changed:
140 faults, from 7 December 2026 at 12:20 to 8 December at 03:41, none missed (fault 243 was first marked
unnoticed only because the check it breaks had been renamed; brought up to date, it was seen).

## New in 1.1.2-rc.2

Built from 1.1.2-rc.1 as set out on 7 December 2026, after the check of rc.1 and the self-check
with Mail on a second Mac. A test build: not for installing until it had been checked.

- **A removed account of the Exchange kind** gets no lines about mailboxes the server does not have, and no
  advice about Account Info: Mail has none of its mailboxes.
- **An account removed from Mail and added again.** Mail gives it a new identifier with the same address, and
  the old account's mail can stay in Mail's store beside the new one's. The old one now counts as "removed from
  Mail", read only, and no longer makes the self-check with Mail fail. If Mail lists an account of the same name
  or address that has no mail of its own in the store, the check still fails, and names both.
- **A tree of mailboxes left in Mail's index.** A mailbox under one that Mail does not show counts as left too,
  without asking. After the mailboxes of the samples, the shorter paths are asked first, so that the 20 questions
  reach the top of such a tree. The status names each tree by its top mailbox, with the count of those under it.
  A mailbox that Mail shows never counts as left, and a name that only begins like another counts for nothing.
- **The catch-up and fetching leave those mailboxes out.** Mail cannot bring down what it does not have. The
  count says how many messages not on this Mac were left out, in how many mailboxes, and why; a message there is
  not asked of Mail, and the reply says why.

## New in 1.1.2-rc.1

Built from 1.1.1 as set out on 7 December 2026. A test build: not for
installing until it had been checked.

- **An account removed from Mail whose mail stays in Mail's store.** When an account is removed from Mail, its
  mail can stay on the Mac. Mail Files now knows such an account: Mail does not list it, the Mac's list of
  accounts does not hold it, and Mail lists no other account with the same name or address. It no longer makes
  the self-check with Mail fail. Its mail stays readable and searchable; it is never offered for drafts or
  changes, Mail is asked nothing about it, and the catch-up leaves it out. The status and the self-check report
  give it one line: its name, how many mailboxes it has, one of them as an example, and "in Mail's store only:
  removed from Mail; read only, never changed". Put it on the "do not index" list to hide it. If Mail lists an
  account with the same name or address under another identifier, the check still fails, and names both.
- **Samples only from mailboxes that Mail shows.** The self-check with Mail first asks Mail which of the
  mailboxes it means to try it shows, for every kind of account, and takes its samples only from those. It
  tries up to three mailboxes of each kind. A mailbox that Mail does not show is named in the report; that is
  not a failure. As before, every sample must be the very message, and each account needs at least one.
- **Entries left in Mail's index on iCloud, Google and other IMAP accounts** (finding 23 there too). The
  self-check with Mail asks Mail, for at most 20 mailboxes of each such account, whether it shows them. One that
  Mail does not show is named in the status as "left in Mail's index (Mail does not show it): nothing to do",
  and nothing is ever moved into it.

## New in 1.1.1

The first release for daily use of 1.1.1. It is 1.1.1-rc.1 with the version changed and nothing else, after the
check of rc.1, its run on the real Mail on 1 December 2026 (two forwards from Outlook taken
by their own header, each with a line SAME BY HEADER in the access log), and the run of deliberate faults on rc.1:
282 faults, 280 seen, the two known notes not seen, none missed.

## New in 1.1.1-rc.1

Built from 1.1.0 as set out on 1 December 2026. A test build: not for
installing until it had been checked.

- **A forward that Mail Files could not act on** (finding 26). For some forwards written in Outlook, Mail's
  scripting answers the Message-ID of the message that was forwarded, not the forward's own. Mail Files took that
  for a sign that Mail keeps another message under the number, and refused every mark, move, fetch and reply on
  such a message. Now, when Mail's answer differs, Mail Files reads the Message-ID in the message's own header,
  as Mail holds it, and goes on only if that is the one expected. The check is as strict as before: a message
  whose header holds another Message-ID is still refused. The access log says when a message was taken by its
  header ("SAME BY HEADER").
- **Both sides of a refusal in the access log.** When Mail Files refuses a message because Mail keeps another
  one under its number, the log says what was expected (Message-ID, subject, time received) and what Mail gave.
- **The catch-up with nobody watching.** A message that the check refuses is left untouched and skipped, and the
  catch-up goes on; the status and the log name the skipped messages. After a slow answer from Mail it waits 5
  minutes and asks for that message once more. After three such waits within an hour it stops, and says so.

## New in 1.1.0

The first release for daily use of 1.1. It is 1.1.0-rc.1 with the version changed and nothing else, after the
check of rc.1 and its run on real mail on 30 November 2026, in which every step passed.

## New in 1.1.0-rc.1

Built from 1.0.0 as set out on 29 and 30 November 2026.

- **The hand-over to Rust Data Search.** Rust Data Search, which searches Tresorit and mail together on this
  Mac, reads the search index of Mail Files and nothing else of the mail. Two tables in that index tell it what
  it needs: for each message read, its dates, sender, recipients, mailbox, Message-ID and thread; and every
  mailbox, with whether it is covered, on the "do not index" list, in an account switched off, or a mailbox of
  an Exchange account that the server does not have. Rust Data Search takes in a message only from a covered
  mailbox. The list of mailboxes is written at once when Mail Files starts, and again before every pass, so a
  change of the "do not index" list reaches it at the next restart. An index made by an earlier version gets
  these rows once, from Mail's own index, without reading any message again; the access log says so. The status
  says whether the hand-over is ready.
- **A number that Mail gives to another message.** After Mail builds its index again, a message can get the
  number another message had. Mail Files now compares the Message-ID as well, and reads such a message again.
- **Google labels on the "do not index" list.** A Google account keeps a message in "All Mail" and links it to
  its labels. A message that carries any label on the list is now left out of the search index and of every
  search, wherever it lies. Naming that mailbox itself still shows what is in it.
- **Entries left in Mail's index after a folder was deleted on the Exchange server** (finding 23). Mail keeps
  such an entry in its index but no longer shows it. The self-check with Mail now asks Mail whether it shows
  each mailbox of an Exchange account for which its index holds no identifier of the server, and the status
  tells apart a mailbox made on this Mac only (remove it by hand in Mail) from an entry Mail no longer shows
  (nothing to do).
- **Finding 24.** A mailbox made through the connector and since gone from Mail's index is reported as gone,
  not as one that Mail lists late.
- **What Mail has not downloaded.** Mail keeps some messages on this Mac only in part, or not at all, until they
  are opened. The tools that read a message (reading, a thread, an attachment, saving attachments, export, and
  the original of a reply or a forward) now first ask Mail to bring such a message down, by asking Mail for the
  message's source: nothing in Mail changes, read marks and flags stay as they are, and the reply says so. This
  needs Mail open and the self-check with Mail passed for the account; it is never done for a switched-off
  account or the "do not index" list. When the message is not here within the time of the request, the reply
  says to ask again in a minute. Every such request has a FETCH line in the access log.
- **A new tool, `mail_fetch_missing`.** Called without a token it counts, asking Mail nothing, the messages that
  are not on this Mac or only in part, by account, mailbox and year. With the user's yes it brings them down in
  the background, one at a time, newest first, letting every other request to Mail go first, until it is done;
  it stops at the first sign of trouble, when Mail is closed, when the Claude app closes, or when it is told to
  stop, and does not start again without a new yes. Trash, Junk and Drafts are left out. The status now
  says that its own count of messages not on this Mac is what the search index found when it read them, shows
  the count of now once `mail_fetch_missing` has made it, and how far the catch-up has got. It is the first
  time Mail Files talks to Mail between requests: only after the user's yes, and only to bring messages down.
- **Mailbox names.** Every tool now finds a mailbox by its name the same way: the name as given first; on an
  Exchange account also by the folder's identifier; then, only when exactly one mailbox fits, with blanks at the
  start or end of the name set aside (some names end with a space), and the reply says which name was taken. When
  nothing fits, the reply gives up to five close names instead of the whole list. The list of accounts shows a
  name that ends with a space in quotes, and says so.
- **Renaming on Exchange.** For any folder of an Exchange account, also one inside another folder, Mail Files gives
  the folder's identifier for the Microsoft 365 connector (before, a folder inside a folder was refused). It
  remembers such a rename for an hour, and says plainly when Mail has not caught up with it yet.
- **Renaming inside a mailbox on iCloud and Google** is now allowed, with the same preview, yes and click on the
  Mac, as trials on trial mailboxes showed it works there. On other IMAP accounts it is still refused.
- **Drafts.** Mail was seen to save a draft without some of the files it had been handed, and once without its
  recipient, with no error. The connector now saves a draft only when Mail says it holds every file and recipient
  it was handed (or after 15 seconds), and reads the draft back as before; the reply still warns plainly when
  something is missing. Handing Mail the missing pieces once more was tried on the real Mail and NOT built: on a
  draft Mail has already saved, it keeps only what is handed then, and the files it had are lost.
- **The first line of a draft.** Mail puts an empty line above the text a program hands it. The read-back after a
  draft now says so ("First line: EMPTY"), so that it is deleted before the draft is sent.

## New in 1.0.0

The first release for daily use. It is 1.0.0-rc.12 with the version changed and nothing else, after the
check of rc.12 and its run on real mail on 30 November 2026, in which every step passed.

## New in 1.0.0-rc.12

Built from rc.11 as set out on 29 November 2026, after the run on rc.11 and
finding 22: with Mail's main window closed, rc.11 opened one and clicked "New Mailbox..." at once; "New Mailbox"
came only after Mail Files had stopped waiting, and stayed open until it was cancelled by hand. The menu test
0.0.8 then showed that "New Mailbox" comes in two forms, and at once when the new main window has had a few
seconds.

- **Both forms of "New Mailbox"**: a window of its own (Mail in the background) and a sheet on Mail's main window
  (Mail in front). Every step and every check is the same for both. A sheet already open counts as "New
  Mailbox" open already.
- **Mail's main window before the permission window.** With none open, Mail Files opens one first, leaves Mail
  in the background, and clicks "New Mailbox..." only once the new window has had 7 seconds and the menu item is
  enabled. The permission window and the reply say so.
- **The time of the request kept**: 55 seconds from its start. "New Mailbox" is waited for as long as that
  allows with 15 seconds left for filling it in; one that comes late but in time is filled in with every check;
  one that comes too late is cancelled, never left open.
- **The reminder about the switch** also when it cannot be read (remark 1 of the check of rc.11).
- **A reminder window on the Mac** when making a folder on Exchange is refused because the switch is off (decided on
  29 November 2026).
- The access log keeps the times of each folder made on Exchange.

Not in this build: anything outside the folder work on Exchange and the switch.

## New in 1.0.0-rc.11

Built from rc.10 as set out on 29 November 2026. It rests on the trials of
that night: one mailbox made and renamed on each kind of account, with the server and Mail's index as
witnesses.

- **The kind of each account**, from Mail's own account type, asked at the self-check with Mail, and from
  Mail's index: iCloud, Google, Exchange, other IMAP. The self-check and the status show it.
- **Making a mailbox comes back** (`mail_create_mailbox`), at the top level of a mail account: by Mail's
  scripting on iCloud, Google and other IMAP accounts; on an Exchange account through Mail's own window "New
  Mailbox", as the menu test 0.0.4 did when it made "Mail Files trial K" with the server's identifier in Mail's
  index at once. Every click there is waited for; anything not as expected means "Cancel", stop, and a reply
  that says why. "Created" only when Mail's index shows the mailbox, on Exchange with the server's identifier.
  The first mailbox made on an other IMAP account asks you to look for it once in its webmail.
- **A new tool, `mail_rename_mailbox`**, for iCloud, Google and other IMAP accounts. On an Exchange account it
  gives the identifier for the Microsoft 365 connector instead.
- **A new tool, `mail_mailbox_server_id`**, that only reads: a mailbox's identifier on the Exchange server, in
  the form the Microsoft 365 connector takes, or the plain answer that it has none.
- **No Touch ID** (decided on 29 November 2026). The click in the connector's window stays the approval. Instead, a
  reminder line in the status and in every permission window while "Claude Helper (Plugin)" is switched on.
- **The status** warns beside each mailbox without the server's identifier that it can make Mail crash when
  Account Info is opened.

Not in this build: Touch ID; a second Mac; a reply to all with others in copy; small findings f and g
(described above only).

## New in 1.0.0-rc.10

The last test build before 1.0.0. It holds what the check of rc.9 and the round of tests on rc.9 on
real mail (28 November 2026) asked for, and nothing else. No script for Mail has changed.

- **An identifier of the Exchange server that is made of blanks only does not count.** Blanks are taken off
  first. A mailbox with such an identifier is one the server does not have: nothing is moved into it.
- **The window says how it closes.** Its last line reads: "This window closes by itself after 45 seconds. If
  you have stopped the request in Claude, choose Keep." (In the windows for a move and for a new mailbox the
  line names their own button, "Do not move" and "Do not create".) A request stopped in the Claude app was
  seen not to reach the connector, and its window stayed live to the end of its time. The README and the
  instructions of the connector now say that stopping a request in the app does not close the window.
- **The access log has a line for every notice of a cancelled request** that reaches the connector at all
  ("CANCEL"), with the tool that was running under that number, whatever becomes of the notice. After some
  days of use the log shows whether the app ever sends one.
- **The status says which limit ended the count of quarantine folders** when not all of Tresorit was looked
  through: the number of folders, the time, or the depth.
- **Quotation marks in `subject` work as in `text`**: the words inside them must stand together.
- **The first message of a move has its own line in the log**, written when it has been made sure of in its
  new place and before the others are asked for. The line says so.
- **"Known limits of this build"** is a new section of this README.

Not in this build:

- **A draft on a Google account is shown twice**, once in Drafts and once as "received" in "All Mail" (small
  finding f). The two rows of a made-up draft were looked at in the connector's private copy of Mail's index.
  They share Mail's own number for the letter, but the row in "All Mail" carries no sign of its own that it
  is a draft. A repair would rest on that one sample, and could hide a real letter that you sent to yourself
  while its draft still lay in Drafts. So it is left as it is.
- **`mailto` as a second way of making a draft**: not built, as decided on 28 November 2026.

## New in 1.0.0-rc.9

What the tests of rc.8 on real mail found on 28 November 2026. No script for Mail has changed.

The reason for most of it: on the Exchange account, a mailbox that the connector asked Mail to make existed
on the Mac only. The server never had it. Two made-up messages moved into it left Mail's view, while the
connector said "2 messages moved". On the server they had not moved at all.

Changed:

- **The connector no longer makes a mailbox on a mail account.** It refuses and says to make it by hand in Mail
  (menu Mailbox, New Mailbox). A mailbox made by hand reached the server; one made by a program did not, with
  a single name as well. A mailbox inside a mailbox is refused everywhere. In this build the tool makes no
  mailbox anywhere: "On My Mac" is held back by the older rule that changes are offered only for accounts the
  self-check with Mail has covered.
- **On an Exchange account nothing is moved into a mailbox the server does not have.** Mail keeps, for every
  folder of such an account, the server's own identifier of that folder. A mailbox without one is not on the
  server, whoever made it. A move into it, or a move to the Trash into it, is refused before any preview.
  The status of the connector names such mailboxes: remove them by hand in Mail.
- **A message counts as moved only when the connector has seen it in its new place.** The first message of a
  request is moved alone and must be seen there before the second is asked for. If it is then seen in neither
  place, the reply begins with a warning that names the message and says where it most likely still is on the
  server; the others are not touched. If it is still where it was, the reply says so and stops as well.
- **The permission window waits 45 seconds**, not two minutes, and closes by itself. The Claude app waits a
  minute for an answer; with two minutes the app gave up first and the window stood on the screen with
  nothing behind it. A request that is stopped in the Claude app now closes its window, and a window is closed
  when the connector ends. Before, a click in such a window could still move messages.
- **The window is answered by you.** The instructions of the connector and the three tools with a window now
  say that an assistant that can control the screen never answers it, also when asked to.
- **A new folder that is already there as a link out of Tresorit** is refused, for saving and for exporting.
  Before, the files were written to where the link led, outside Tresorit.
- **Folders with "IP_quarantine" in their name count in any spelling**: also "IP quarantine", "IP-quarantine"
  and "IPquarantine". The status says how many such folders it sees in Tresorit, and names them.
- **A file name that fits two files**, one in the home folder and one in Tresorit, is refused with both places
  named. Before, the one in the home folder was attached without a word.
- **The reply after making a draft** names "To", "Cc" and "Bcc (blind copy)" apart. Before, all stood under "To".

Not in this build:

- A draft on a Google account is still shown twice, once as a draft and once as "received" in "All Mail".
- A reply to all with other people in copy has not been seen on real mail.
- Drafts are still in Mail's "quoted" form (see "Drafts and Mail's quoted form").

## New in 1.0.0-rc.8

What the tests of drafts and changes on real mail found, and three things asked for on 27 November 2026.

New:

- **A tool that reads what an attachment says** (`mail_read_attachment`, the eighteenth). The text of one
  attached document is shown in the conversation, read from the attachment itself. Nothing is saved for it.
  A workbook is shown with each sheet under its name.
- **Saving straight into Tresorit.** Attachments and exports can be saved into a folder inside a tresor. See
  "Saving into Tresorit".
- **Attaching a file from Tresorit** to a draft, without copying it out first. See "Attaching a file from
  Tresorit".

Drafts:

- **Mail keeps the text of such a draft in its "quoted" form and sends it so.** This is how Mail on current
  versions of macOS treats text from a program, and the connector cannot go round it. After saving a draft the
  connector now reads it back, and its reply says what Mail had saved (recipients, files, text) and whether
  the text is in that form. See "Drafts and Mail's quoted form". Until you have seen such a letter in Outlook
  and in Gmail, use these drafts for their wording, not for sending.

Repairs:

- A search in "Drafts", "Trash" or "Junk" now looks into the mailbox of that kind in every account, also where
  it lies inside another mailbox (Google's "[Gmail]/Drafts").
- A draft is called a draft in the lists, not "received".
- A mailbox the connector has just made: Mail lists it only after some minutes. The reply says to try again
  then, and the mailbox is not made twice.
- Where the Mac's list of accounts does not say which accounts are switched on (macOS 27), the connector takes
  it from Mail itself at the self-check with Mail.
- The two lines of the status that disagreed about switched-off accounts now agree.
- An exported file is named by the time the message was received, the time the lists show.
- A message without a Message-ID whose subject holds two blanks in a row can be marked and moved.
- The status counts PDFs without text in two kinds: those whose pages are pictures (scans), and those whose
  text cannot be read as letters. PDFs noted before this version are looked at once more in the background;
  the search index is not built again.

Not changed: no script for Mail differs from rc.7.

## New in 1.0.0-rc.7

One repair after the first draft on real mail.

- **No draft with a recipient could be made.** The two scripts that make drafts used two words as names of
  their own ("kind" and "rest") that the script language of the Mac keeps for itself. Mail was then asked to
  set a "kind" on the new message, and refused. So a new draft and a forward always failed. The two words have
  other names now. Nothing else in the scripts has changed.
- The project's own checks now try every name the scripts use, so that such a word cannot come in again.

Reading, search, attachments and export are as in rc.5. The self-check with Mail is as in rc.6.

## New in 1.0.0-rc.6

One repair after the first tests on real mail.

- **Mail on macOS 27.2 does not say how much background work it has under way.** The connector asked for that
  number together with its small opening question, and Mail's refusal failed the whole question. So the
  self-check with Mail could not pass, and no draft and no change could be made. The opening question now goes
  on without that number when Mail does not give it.
- Because of that, the plainer words when Mail is busy (rc.5) cannot name the background work on such a Mac.
  The reply then says only that Mail did not answer in time.
- The access log now says "passed for reading, NOT passed for Mail" when the part of the self-check that asks
  Mail did not pass.

Reading, search, attachments and export are as in rc.5.

## New in 1.0.0-rc.5

Improvements asked for while Mail was still rebuilding. Nothing in the way the connector talks to
Mail has changed: the eight scripts and the door to Mail are those of rc.4.

- **Words inside attachments.** A search by words also finds a message by what stands in its attached
  document, and names the attachment: PDF with text in it, Word, Excel, PowerPoint, plain text, CSV, RTF, HTML.
  Every search by words says in one line what is not covered (scans and pictures, the older Office formats,
  archives). Each document is read in a separate thread that the connector stops from outside when a document
  takes too long or too much memory. A setting switches the reading off. The search index is built again from
  scratch after the update.
- **A list of its contents with every export.** One line per message: date, people, subject, the files written,
  whether the .eml is the file as Mail stored it, and the fingerprints. As a CSV file beside the messages, and
  as the first pages of a combined PDF. No cell can be read by a spreadsheet as a formula.
- **A fingerprint (SHA-256) for each exported file**, in that list and in the access log.
- **More kinds of file get the CAREFUL line:** configuration profiles, saved web pages, and more installers and
  disk images.
- **The status report and the self-check say what the connector takes up:** memory in use, messages in the
  store, size of the search index.
- **Plainer words when Mail is busy:** when a request runs out of time and Mail had reported background work
  just before, the reply says so and how many pieces of work it reported.
- **Drafts are set in Tahoma 15.**
- **Pictures in the PDF.** The PDF of a message shows the pictures that are inside the message (JPEG and PNG,
  shown in the text or attached), within limits. Other kinds, damaged pictures and pictures over the limits are
  named with the reason. Nothing is loaded from the internet. A PDF that holds pictures is marked as having
  come from outside, like an .eml; a PDF of text only is not.
- **Text from right to left in the PDF.** Hebrew and Arabic are laid out in their right order, with numbers,
  dates and Latin words inside such lines keeping their own order, and Arabic letters joined.

## New in 1.0.0-rc.4

One repair after the third round of checks, and one addition decided then.

- A message whose date in Mail's index is no date (a text, or a number far too large) is read and exported
  like any other. Lists show it with "no date", and the export names its files by the date the message itself
  carries.
- A message that cannot be read no longer costs the others. In a thread, in a list of attachments and in an
  export it is reported in its place, and the rest is done.
- Saved attachments and exported .eml files are given the mark macOS uses for files that came from outside, as
  Mail gives it. macOS then asks before a saved program, installer or script is opened.
- Beside a saved file that is a program, an installer, a script, an archive, an Office file with macros or a
  web page, the reply says CAREFUL and what kind of file it is.

## New in 1.0.0-rc.3

Repairs after the second round of checks. No new function.

- The text of a message can no longer pass itself off as something else. Wherever a reply shows the text of a
  message, that text stands between two lines that carry a marker made afresh for that reply. Subjects, names
  and names of attachments are shown on one line whatever they hold.
- The place to save to must be a folder that exists. A new folder is made only through `new_folder`, one
  level, with its name cleaned. A place that does not exist is refused, with the nearest folder that does.
- The settings that exist for the tests stay ignored on the real mail also when the program is started with
  its home folder pointed elsewhere.

## New in 1.0.0-rc.2

Repairs after the check of 1.0.0-rc.1. No new function.

- A badly formed message can no longer freeze the connector: formatted text is converted in time that grows in
  step with its size.
- Before a message is marked, moved or replied to, Mail's own identifier of it must be the one the connector
  expects. If Mail keeps another message under that number, nothing is done.
- The self-check with Mail tries a message from the inbox, sent mail, the archive and one mailbox of your own
  in each account, and every one must match before drafts and changes are switched on for that account.
- The data folder and everything in it can be read by your own user of the Mac only.
- The settings that exist for the tests do nothing when the connector works on the real mail.
- The export says for every .eml whether it is the file exactly as Mail stored it or was put together from
  parts.
- The self-check no longer fails on a computer that has no font for every script.
- When Mail does not answer a request in time, the reply says that Mail may still carry it out, and to look
  in Mail before asking again.

## Licence

MIT. See `LICENSE`.

The bundle holds the library `unpdf` (MIT), which carries the PDF reader of Mozilla (`pdf.js`, Apache-2.0).
Their licences lie in `node_modules/unpdf`. It is used for one thing: the text of attached PDFs.

This is an unofficial project. It is not made, endorsed or supported by Apple. "Mail" and "macOS" are
trademarks of Apple Inc.
