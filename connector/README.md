# Mail Files

A connector between Claude and the mail that Apple Mail has stored on this Mac.

This is version 1.5.3.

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
  read and send yourself. The text is set in Tahoma 15, and no signature is added. For an account whose credential
  is set (see "Credentials" below), Mail Files writes the draft itself and places it on the account's server, as
  ordinary text. For any other account the draft is made by Mail's scripting, and Mail keeps such text in its
  "quoted" form: see "Drafts and Mail's quoted form" below before you send one. When another draft of the same conversation, or with the
  same subject, lies in Drafts, the reply names it first, with its kind (a reply, a forward or new), and Claude asks you whether
  both are meant: a reply and a forward of one message are two letters.
- **Changes a draft that is there already** (since 1.5.0), instead of making a second one: the subject, your text, the
  recipients, the files. What is not named stays, and a reply stays in its thread. For an account whose credential is set.
  Claude shows you first what would change and what would stay. Then a window opens on the Mac, on every account (on
  Exchange too since 1.5.1): after your click a new version is placed in Drafts and read back, and only then the old one is
  moved to the Trash (on Exchange to Deleted Items), where you can take it back. The old one is only moved, never erased. If the
  new version does not come back as it should, Mail Files moves that one to the Trash (on Exchange to Deleted Items) instead, and
  the old draft stays as it was (since 1.5.2); on iCloud, whose server cannot move a message in one step, both drafts stay, as in
  1.5.1. A
  draft that is open in a window of Mail is refused until you close it; it may then have been saved anew, with a new number. When that
  window shows the subject with "(draft)" after it, though the draft has its real subject by now, close it WITHOUT saving: Mail may
  hold it there without its files. Then see that the draft still holds them.
  After every change the reply says first whether Mail shows the new version yet, and whether it still lists the old one: send
  the draft from Mail only once Mail shows the new version, and never the old one.
- **Marks** messages as read or unread and sets or clears their flag.
- **Moves** messages to another mailbox, or to the Trash. Only after you have approved it in a window on the
  Mac. A message counts as moved only when the connector has seen it in its new place: the first message of a
  request is moved alone and made sure of before the others. If a message is then seen in neither place, the
  reply begins with a warning that says where to look for it.
- **Makes new mailboxes**, one or up to 10 at once, at the top level of a mail account or inside a mailbox of it,
  after your approval in a window on the Mac: on iCloud and Google accounts by Mail's own scripting; on other IMAP
  accounts the same, at the top level only. On an Exchange account signed in to Microsoft in Mail Files (see
  "Credentials" below) it is made on the server, through Microsoft Graph: Mail is not asked, "created" is said when the
  server has answered with the new folder, and Mail shows it after its next look at the server. On an Exchange
  account that is not signed in it is made through Mail's own "New Mailbox", which the
  connector fills in and confirms (see "The switch Claude Helper (Plugin)" below). On that way, for a mailbox inside a
  mailbox, the connector first selects that mailbox in Mail's sidebar, so that "New Mailbox" opens with it as
  the place. Mail shows "New Mailbox" as a window of its own while it is in the background, and as a sheet on its
  main window while it is in front; the connector works with either. A mailbox that Mail's scripting makes on an
  Exchange account exists on the Mac only and never reaches the server, so that way is never used there. Through Mail it says
  "created" only when Mail shows the mailbox: on Exchange when Mail's index holds the server's identifier for it,
  inside a mailbox on iCloud and Google when Mail's scripting shows it there. Several are made one after another,
  in alphabetical order, each before the mailboxes inside it, and the first that fails stops the rest. Through Mail's "New Mailbox" only about four or five fit in one request: Claude goes on with
  the rest in the next request, without a new window. A mailbox "On My Mac", or inside a mailbox on another IMAP
  account, you make by hand in Mail (menu Mailbox, New Mailbox). On an Exchange account nothing is moved into a mailbox the server
  does not have; the status of the connector names such mailboxes.
- **Renames a mailbox** of an iCloud or Google account, or at the top level of another IMAP account, by Mail's
  scripting, after your approval in a
  window on the Mac, and says "renamed" only when Mail's index shows the same mailbox under the new name. The
  preview says how many of Mail's rules name the mailbox. On an Exchange account signed in to Microsoft in Mail
  Files it renames the folder on the server, through Microsoft Graph, after the same approval; Mail shows the new name
  after its next look at the server. On an Exchange account that is not signed in it renames nothing: it gives
  the folder's identifier on the server, with which Claude can rename it through the Microsoft 365 connector.
  `mail_mailbox_server_id` gives that identifier too, and only reads.
- **Deletes an empty mailbox** (since 1.3.0), one or up to 10 at once, deepest first, on an iCloud, Google or
  Exchange account, after your approval in a window on the Mac. Only a mailbox that holds no message and no other
  mailbox at that moment, by Mail's index and by Mail's own scripting (or, through Microsoft Graph, by the server); never a standard mailbox (Inbox, Sent,
  Drafts, Trash, Junk, Archive, Google's own and their kin), never one inside Trash, Junk, Drafts or Outbox, never
  "On My Mac", not on another IMAP account. **It cannot be undone.** On an Exchange account the folder is deleted on
  the server too and does not go to Deleted Items. On an Exchange account signed in to Microsoft in Mail Files it is
  deleted on the server, through Microsoft Graph, without Mail, and "deleted" is said only when the server no longer finds
  it. On every other account it goes through Mail. Mail's scripting refuses to delete a mailbox, so the connector
  selects it in Mail's sidebar by Mail's scripting, reads the selection back (twice, the second time just before
  the click), uses Mail's own menu item "Delete Mailbox...", and presses "Delete" in Mail's own question only when
  that question names the mailbox in full; otherwise "Cancel". It says "deleted" only when Mail no longer shows the
  mailbox, and on Exchange only when Mail's index has lost it too. On either way the preview says how many of Mail's rules name
  the mailbox. A mailbox that still holds messages is refused: move them first, if you want that.
- **The window is yours.** An assistant that can control the screen never answers it, also when asked to.

## What it never does

- **It cannot send mail.** There is no function for it in the program, and none of the requests it makes to
  Mail or to a server is a request to send.
- **It never writes to Mail's own store.** It reads Mail's files and works from a private copy of Mail's index
  that it keeps in its own data folder. It takes no lock on Mail's files.
- **It never erases a message.** Deleting a message means moving it to the Trash of the account. A message
  already in the Trash is left alone, and the Trash is never emptied. It deletes for good only one thing, after your
  click: an empty mailbox (above), never one that holds a message or another mailbox. (Since 1.5.1 a file you take out of
  a draft on Exchange is no longer erased: it stays in the old version of the draft, in Deleted Items.)
- **It leaves messages scheduled with Send Later alone** (since 1.4.0). Mail keeps them in a mailbox of its own. Nothing is
  moved out of it, into it or from it to the Trash, no message in it is marked or flagged, nothing is made inside it, and
  it is never renamed or deleted. Mail is asked nothing about a message in it. No other mailbox at the top level of an account
  is given its name. Its messages can be read: name the mailbox "Send Later" in a search; otherwise searches leave it out, as they leave out
  Drafts. To cancel or change a scheduled message, open Send Later in Mail and do it there by hand.
- **It connects to five hosts and nothing else** (four since 1.4.0, the fifth since 1.5.0), over TLS with the certificate
  checked: `imap.mail.me.com` and `imap.gmail.com` (port 993) for drafts on iCloud and Google, `graph.microsoft.com` and
  `login.microsoftonline.com` (port 443) for drafts and folders on Exchange, and `outlook.office365.com` (port 443) for the
  larger files of a draft on Exchange, which Microsoft takes there; and, for the one moment of the Microsoft sign-in,
  it listens on 127.0.0.1 for one answer. Only for an account whose credential you have set; everything else stays on
  this Mac. Every connection is in the access log. No SMTP of any kind, no Graph `/send`, and the Microsoft
  permission asked for is `Mail.ReadWrite`, never `Mail.Send`.
- **A password is typed only into its own window on the Mac**, never into the chat, and kept only in the Mac's
  Keychain (see "Credentials" below).
  It asks the operating system once who the user is, to find the user's true home folder. That is a
  look-up on this computer and not a network connection.
- **It never starts Mail.** What goes through Mail needs Mail to be open; reading does not, and neither does what
  goes straight to a server ("The two halves" below says which is which). It opens a window of Mail for one purpose
  only: a main window, when none is open, before it makes a folder on an Exchange account or deletes an empty
  mailbox through Mail's own menu.
- **It never brings Mail to the front** and never raises or arranges Mail's windows. (Mail may come to the front
  by itself when "New Mailbox" opens, or when it asks whether to delete a mailbox.)
- **It never types into Mail.** No keystroke, no key code. In Mail's "New Mailbox" it sets the name as
  the value of the name field, and presses only the menu item, the list "Location" and its one item, and "OK"
  or "Cancel". For deleting an empty mailbox it presses only the menu item "Delete Mailbox..." and "Delete" or
  "Cancel" in Mail's own question.
- **It starts no program but five, each for one purpose:** the system's script runner for requests to Mail
  (and, for making a folder on an Exchange account and for deleting an empty mailbox, to System Events about
  Mail's windows), the same for its own permission window and the password window, the system's `xattr` tool to
  mark saved files as having come from outside, the system's `security` tool for the Keychain (the secret given on
  its standard input, never on a command line), and `open` for the Microsoft sign-in page, with an address built
  from fixed parts.
- **It lets no attached document hold it up.** Documents come from strangers. Each one is read in a separate
  thread of the connector's own program, which is given the bytes of the document and nothing else: no file,
  no folder, no way to start a program or open a connection. The connector stops that thread from outside when
  a document takes longer than 20 seconds or more memory than its limit, notes the document once as "could not
  be read", and goes on with the next one.

## The two halves

| Half | How it works | Used for | Needs Mail open |
| --- | --- | --- | --- |
| Reading | Reads Mail's message files and a private copy of Mail's index | Finding, reading, attachments, export | No |
| Acting, through Mail | Asks the Mail application, one small request at a time | Marks, move, move to Trash, on every account; new, renamed and deleted mailboxes, and drafts, where the next line does not apply | Yes |
| Acting, on the server (since 1.4.0) | Signs in to the account's own server with the credential you have set, over TLS | Drafts on iCloud, Google and Exchange, made and changed (since 1.5.0); new, renamed and deleted folders on Exchange | No; but changing a draft on iCloud needs it, since the old version goes to the Trash through Mail |

Reading asks Mail for one thing: to bring down a message it has not downloaded yet, when Mail is open (see "Limits").
Both ways of acting are switched on by the self-check with Mail, which needs Mail open once for each version.

Mail is asked one thing at a time, with a pause between requests and a short time limit. If Mail or a server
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
- Changing a draft that is there already (since 1.5.0): Claude first shows what would change and what would stay. The
  window on the Mac opens after your yes, every time and on every account (on Exchange too since 1.5.1), before anything is
  placed.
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
  (since 1.3.0) to delete an empty mailbox, through Mail's own menu item "Delete Mailbox...". An Exchange
  account signed in to Microsoft in Mail Files needs it for neither: its folders are made and deleted on the server.
  On iCloud and Google it is needed for deleting a mailbox only.
  Nothing else in Mail Files needs it.
- **Keep it off** except while folders are being made or mailboxes deleted in one of those ways. While it reads on, the status
  of the connector and every permission window carry the line: "Claude Helper (Plugin) is switched on:
  programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data
  Access when you are not making folders on the Exchange account or deleting mailboxes." Mail Files finds that out by one harmless
  question to System Events, which reads nothing of any window. When that question gets no answer, the status
  and the windows say that it may be on.
- While it is off, making a folder on an Exchange account that is not signed in says: "Making folders on the Exchange account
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
   made-up messages in a scratch folder and then looks at the real store. It does not contact Mail. For an
   account whose credential is set it signs in to that server once, reading only.
4. With Mail open, ask Claude to run the self-check with Mail (`mail_preflight` with `with_mail`). macOS asks
   once whether Claude may control Mail: allow it. The check asks Mail a few questions and changes nothing.
   Only when it has passed are drafts and changes switched on.

**To update, install the new version over the one that is there. Do not remove the old one first.** Removed and installed
anew, the connector comes with empty settings. Installed over, it keeps them, as far as was seen. But when the file is of the same
version or an older one, the Claude app was seen to remove the installed one first, and the settings came back empty. So copy the
settings before every installation, and look at them after it.

Should settings come back empty all the same, Mail Files says so (since 1.5.3). It notes what is filled in for four settings in
its data folder (`settings-noted.json`, for your user of the Mac only): the folders in Tresorit closed to Mail Files, the list "Do
not index", and the two Microsoft identifiers. The note holds no password and nothing else of a sign-in. When one of them is empty
although it was filled in before:

- the status and both self-checks say it first, and so does every reply that saves into Tresorit or attaches from it while the
  closed folders are empty: THE CLOSED FOLDERS CAME BACK EMPTY, with their names;
- the folders stay closed, and "Do not index" goes on as it was, until you fill the setting in again. If you mean it to be empty,
  write `none` there;
- the two identifiers are shown, so that you can copy them into the settings. Mail Files does not use them from the note. If you
  do not want the Microsoft sign-in any more, write `none` for them: Mail Files keeps that as your answer and says nothing more,
  also when the setting is empty later, until an identifier is filled in again.

A note that is there but cannot be read is not guessed at: until the settings are filled in or say `none`, nothing is saved into
Tresorit or attached from it, and nothing new is read into the search index. The line in the access log at each start says which
settings are filled in, and how many folders are closed now and were before.

The note is there only once 1.5.3 has run with the settings filled in. So after the first update to 1.5.3, look at the line "Closed
to Mail Files" in the status. Whoever goes back to 1.5.2 or older must fill in the closed folders at once: those versions do not
know the note, and until then no folder is closed.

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
| Do not index | Accounts and mailboxes that are never read into the search index and never searched. Empty by default; `none` means that nothing is kept out. On a Google account a label is a mailbox: a message that carries a label on this list is left out too, wherever it lies (since 1.1.0). |
| Read messages in the background for fast search | On by default. Starts after the self-check has passed. |
| Also read the words inside attachments | On by default. Switched off, the words of attachments are taken out of the search index again, and a search by words says that attachments were not searched. |
| Also cover accounts that are switched off in Mail | Off by default: mail left on disk by such an account is ignored. |
| Microsoft sign-in: the app ID | Since 1.4.0, for an Exchange account: the Application (client) ID of the app "Mail Files" that your organisation registers. Empty by default; then drafts and folders on Exchange go by Mail as in 1.3.0. |
| Microsoft sign-in: the organisation ID | Since 1.4.0: the Directory (tenant) ID of your organisation, from the same registration. Empty by default. |

## Known limits of this build

What is known, and what this build does not repair:

- **App passwords in the Keychain (1.4.0).** The app password of an iCloud or a Google account is kept in the
  Keychain of this Mac. Any program running under your account can read it there with `security`, without a
  question from macOS. Such a password opens the whole mailbox and could be used to send mail. The status shows
  the date each was set: revoke it at account.apple.com or myaccount.google.com when it is no longer needed.
- **A folder deleted on Exchange is not in Deleted Items (1.4.0).** A trial on real mail showed it, through Microsoft
  Graph as through Mail's menu. Do not count on getting it back.
- **A draft placed on the server leaves Drafts when Mail sends it:** so it was in the trials on iCloud, Google and Exchange.
  (With rc.3, before such drafts carried the two marks Mail puts on its own, some stayed.) If one is still listed in Drafts
  after it has been sent, delete it there by hand, so that it is not sent twice.
- **The sender's name on a draft (1.4.0)** is the full name set in Mail for the account, as it was at the last self-check with
  Mail. It is set in Mail, under Settings, Accounts, the account, Account Information, Email Address. After a change there, run
  the self-check with Mail again. The status shows the name of each account.
- **Drafts on the server are seen by Mail at its next look** (1.4.0): a draft placed in Drafts on the server appears
  in Mail when Mail next checks that account. The reply says whether Mail's index had it already.
- **Larger files in a draft on Exchange (1.5.0):** Microsoft Graph takes about 4 MB for a whole draft at once, about 2 MB of
  files. A larger draft is made in parts: the letter first, without its recipients, then the files one after another, and the
  recipients last, so that a half-finished draft cannot go out. A draft that has no recipient at all carries "(draft)" in its subject
  while its files go up, and gets its real subject last (1.5.2), because Mail was seen to keep its first copy of such a draft, without
  the files, until it saw another subject. For that Mail Files may wait up to 30 seconds, and only while Mail is open. What does not
  fit in the time of one request goes on in the next. A file that does not go up in the whole time of a request on your connection is left out, and the reply says so.
  Microsoft takes up to 150 MB, but an Exchange account may by default send 35 MB and receive 36 MB, and files
  grow by a third on the way: above 25 MB the reply warns.
- **Changing a draft (1.5.0)** works on the account's server only. Without the credential Mail Files says what to do instead.
  It finds your own text by the place where the quote or the forwarded message begins. Where that cannot be told
  for certain the text is not changed (the rest can be), and formatting, pictures or a signature in the text that is replaced are lost; the
  preview says so. On iCloud and Google, where the server does not move a message in one step, the old version goes to the Trash
  through Mail, which then has to be open. An open draft is recognised by the title of its window. A draft without a
  subject cannot be recognised so: it is refused while Mail shows any window other than its main windows (minimised or on
  another desktop included), until you close them.
- **Changing a draft on Exchange (1.5.1)** reads the old version whole, as the server keeps it, and places a new version
  beside it; so it is done for drafts whose files come to 25 MB at most. A larger one is refused for a change: make it
  again, and move the old one to the Trash. Just before the old one is moved, Mail Files looks at it once more: if it was
  changed meanwhile (in Outlook, say), it is left where it is, and the reply names both. A reply whose subject is changed
  may be counted by Exchange to a conversation of its own; the reply says so. Nothing of the old one is erased: it lies
  in Deleted Items until you empty it there yourself.
- **Mail saves a draft anew when it has been open** (1.5.0), also when nothing in it was changed: it then has a new number.
  That was seen when its window was opened as well as when it was closed. A change you make by hand in Mail is saved as a new
  message too, so Mail Files sees it as another draft, not as a change of the same one. Search for the draft again after it was
  open in Mail.
- **Mail shows the new version of a draft after its next look at the server** (1.5.1). Until then it shows the old one.
  The reply says so in its first lines, and says when Mail lists the old one still. Send a changed draft only once Mail
  shows the new version (Mailbox > Synchronize asks Mail to look). In 1.5.0 a draft on Exchange was changed in place, and
  Mail did not show a change of its text at all, also not after Synchronize and not after Mail was opened again; that is
  why a change is a new version there too since 1.5.1.
- **Other drafts of the same conversation or subject** are what Mail's index holds at that moment: a draft Mail has not seen yet is
  not named. Their kind is read from the subject ("Re:", "Fwd:" and their kin).
- **The Exchange route needs the organisation** to register the app; without it drafts and folders on the Exchange
  account take the 1.3.0 route through Mail.

- **Drafts made by Mail's scripting are in Mail's quoted form** (an account without its credential; see "Drafts and Mail's quoted form" below). A letter sent from such a
  draft was looked at in Gmail in the browser and in Outlook: in both the text is not indented, has no bar at
  the left, and nothing is folded away. It has not been seen in classic Outlook on Windows. From the iCloud
  and the Google account the plain-text part of the letter still begins every line with ">".
- **A draft made by Mail's scripting begins with an empty line.** Mail puts an empty line above the text a program hands it, as part of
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
  addresses of one person, and one's own addresses are left out of a reply to all (by Mail, or by Mail Files in a
  draft it places on the server). Read the recipients
  of such a draft before you send it.
- **A mailbox Mail made on this Mac only, on an Exchange account, can make Mail crash** when Account Info is
  opened in Mail (finding 21). The status of the connector names such mailboxes: remove them by hand in Mail at
  once, and do not open Account Info while one exists.
- **A new mailbox on a Google account** reaches Gmail at once, but Mail's index on this Mac was seen to show it
  only after Mail had been quit and opened again. Let Mail finish its look at the server first, then quit it and open
  it again: once, done too quickly, was not enough. The reply then says "Created at Google", and Mail Files can
  use the mailbox after that. Mail Files never quits or starts Mail.
- **A draft on a Google account is listed twice** for a while, once in Drafts and once in "All Mail" (small
  finding f). Just after it is made it may be in "All Mail" only: it can be changed once Mail shows it in Drafts.
- **A moved message is listed twice** for a while on an Exchange account, in Mail's index, in its old and its
  new place (small finding g). The connector counts a message as moved when it has seen it in its new place.
- **On an Exchange account not signed in to Microsoft in Mail Files, Mail Files does not rename a mailbox.** It gives the folder's identifier on the
  server, for any folder, also one inside another, and Claude renames it through the Microsoft 365 connector;
  Mail shows the new name after its next sync with the server, a minute or two later. Until then Mail Files
  finds the folder under its old name or by its identifier, and says so when it is asked for by the new one.
- **A folder deleted on the Exchange server stays in Mail's index** (small finding 23). Mail no longer shows it,
  and neither Mailbox > Synchronise nor quitting Mail removes it from the index. Since 1.1.0 the self-check with
  Mail asks Mail which such entries it still shows, and the status tells them apart from mailboxes made on this
  Mac only; nothing is moved into either. Since 1.1.2 the same is asked on iCloud, Google and other IMAP
  accounts, for at most 20 mailboxes of each account, the shorter paths first, so a further entry of that kind may
  go unseen; a mailbox under one that Mail does not show counts as left too, without asking. Until it is known to
  be harmless, do not open Account Info in Mail while such an entry is in the index. A folder deleted through Microsoft
  Graph (1.4.0) can leave such an entry too; Mail Files remembers it with its date, does not use it, and the status names it
  as "deleted by Mail Files on ..., left in Mail's index".
- **The time for filling in "New Mailbox"** (15 seconds kept free; the route through Mail's windows only) rests on the trials; the access log keeps,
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
- Any request to Mail about a message (a mark, a move, a reply or a forward made by Mail's scripting) makes Mail download it, if it was
  not on this Mac. That was seen on 30 November 2026; read marks stayed as they were.
- Some senders' systems write a Message-ID with text after its closing ">" (seen on a message of April 2022).
  Mail's scripting then answers only the part inside the brackets. Mail Files compares it with the message's own
  header and takes it as the same message, as it should (finding 26).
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
- Whether a message has an attachment (since 1.5.3): Mail Files looks at the message itself and keeps a list of its own, because
  Mail's index leaves some files out and counts pictures inside the text, such as a logo in a signature. Pictures shown inside the
  text (also one marked "inline" whose file name the text gives between angle brackets, `<logo.png>`), the proof of a signed message and an invitation without a file name do not count as attachments. The list is filled in the
  background and during searches. It decides also when an attachment of the message is not on this Mac: the message still names it
  (since 1.5.3). For a message not looked at yet, or not on this Mac at all, Mail's index decides, and the reply says so. Mailboxes on the list "Do not index" are not in the list either. A search by the name of a file finds pictures inside the
  text too.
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

## Credentials (since 1.4.0)

With a credential set for an account, Mail Files places a draft straight into that account's Drafts folder on the
server, written by Mail Files itself: ordinary text at quote level 0, Tahoma 15, no empty first line, no signature.
Mail is not asked, and Mail's "quoted" form (finding 15) does not arise. Nothing is ever sent.

- **iCloud and Google:** an app password. `mail_set_credential` opens a window on the Mac in which you type it; the
  text is hidden as you type. Mail Files signs in with it once and reads the name of the Drafts folder, writing
  nothing, and keeps it only if that works. For iCloud make an app-specific password at account.apple.com; for
  Google an app password at myaccount.google.com/apppasswords (it needs 2-Step Verification). Three wrong tries end
  the request; anything else that fails ends it at once, and the reply says whether the password was accepted. At iCloud Mail Files signs in with the part of your address before the "@", and with the full address if
  that is not taken; the reply says which it was. The Drafts folder is the one the server marks as that. Where the server
  marks none, or several, Mail Files takes the mailbox "Drafts" that Mail has for the account, if there is exactly one and the
  server lists it under the same name, and the reply says so.
- **The sender of a draft** is the account's address with the full name set in Mail for that account. Where Mail has none, the
  address stands alone, and the reply says so. A name found in older mail is never used.
- **Exchange:** the Microsoft sign-in, in your browser, with the app "Mail Files" that your organisation registers.
  Its two identifiers go into the connector's settings. The permissions asked for are `Mail.ReadWrite`, `User.Read`
  and `offline_access`, never `Mail.Send`. The renewal token is kept in the Keychain. With it, drafts are made
  through Microsoft Graph (written by Mail Files itself, as on iCloud and Google), and folders are made, renamed
  and deleted when empty on the server.
- `mail_forget_credential` removes it from the Keychain, after a click in the window on the Mac; drafts then go by
  Mail's scripting again. To make it useless everywhere, revoke it where it was made.
- Without a credential, everything works as in 1.3.0.

## The access log

Every search, read, save, export, draft, mark, move, delete, preview and refusal is written to the access log
in the data folder, with the time, the message numbers and the subjects. The text of a message is never in
the log.

## Drafts and Mail's quoted form

This section is about drafts made by Mail's scripting: those of an account whose credential is not set. A draft that Mail
Files places on the server itself is ordinary text and has none of this (see "Credentials" above).

A draft made by Mail's scripting is not in every way a draft you have written by hand.

- **What Mail does.** On current versions of macOS, Mail keeps text that a program hands it in its "quoted"
  form: inside a block marked as a quotation, with the look of a quotation switched off. It sends the letter
  so. This is how Mail treats text from any program that makes a draft for it. The connector cannot go round
  it through Mail: every way of handing Mail the text that opens no window was tried on real mail, and all end the same.
- **What the reader of your letter sees.** In Apple Mail the letter looks like ordinary text. In the
  plain-text version that Mail sends along, every line begins with ">". Some mail servers write that version
  anew on the way out (this was seen with an Exchange account); others do not. A mail program that does not
  honour the formatting may show the text indented.
- **What the connector does about it.** After saving a draft it reads the draft back, and its reply says what
  Mail had saved when it looked: whether the recipients, the files and the text are all there, and whether
  the text is in the "quoted" form. If something is missing it says so first. Mail saves a draft again by
  itself after a few minutes, so the reply speaks of the draft as it was at that moment.
- **For a letter that must arrive clean:** set the credential of the account, so that the draft goes on the server; or use the draft for its wording, and paste the text into a new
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
  its tresor. The program itself closes no folder: with `none`, or when the setting was never filled
  in, no folder is closed. When it comes back empty after it was filled in, the folders stay closed (see "Setting it up on a
  Mac"). The status and the self-check name the closed folders, or say plainly that there are none.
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
- **The file is not touched.** It is not changed, moved or renamed. Mail, or Mail Files for a draft on the server, reads
  it and puts a copy into the draft.
- **What is never attached:** anything from a folder that is closed to Mail Files in the settings; anything
  from a folder with "IP_quarantine" in its name, anywhere in Tresorit and whatever the settings say (such
  folders hold patent material before filing); a folder; a hidden file; and a file that a link leads to
  outside the tresor. A file from an "IP_quarantine" folder you can attach by hand in Mail if you mean to.
  The name counts in any spelling: "IP quarantine", "IP-quarantine" and "IPquarantine" are such folders too.
  The status of the connector says how many such folders it sees in Tresorit, and names them.
- **A limit:** at most 10 files and 25 MB from Tresorit in one draft. Beyond that nothing is attached and no
  draft is made. A draft placed on the server of iCloud or Google has a lower limit: 20 MB for the
  whole draft as written, in which files grow by about a third. On Exchange see "Larger files" under the known limits.
- **Before you send:** the reply lists every file taken from Tresorit with its place and its size, so that a
  wrong file of a similar name is seen. And the connector reads its own draft back and says whether Mail, or the
  server, kept all the files.
- **The log.** Each file is written to the access log of Mail Files as an ATTACH line with its place. This is
  the log of Mail Files; the log of Tresorit Files does not see it.

## New in 1.5.3

- **Attachments that Mail's index does not know.** Mail's index leaves out some files, for example a PDF that a mail program marked
  "inline", and counts pictures inside the text as attachments. Mail Files now keeps its own list of the files each message holds,
  read from the messages themselves, and a search for messages with an attachment goes by it, also when the attachment itself is not
  on this Mac. Mail's index decides only for a message that is not on this Mac at all, could not be read, or was not looked at yet;
  the reply says so. The list is filled in the background after the self-check, and the status shows how far it has got. The search
  index is not built anew, and no document is read again.
- **Pictures of a signature** no longer count as attachments, also when the text gives them only by their file name, such as
  `<logo.png>`. The lists show the files first, and the pictures inside the text after them as a number.
- **Names of attachments** that some mail programs cut into pieces, encode once more or write with percent signs are shown and found as
  they read. When an attachment is asked for by a name that none has, the reply says so and names what the message holds.
- **A draft that is open in Mail while its larger file goes up** ("... (draft)" in its subject) counts as open and is not changed. When the
  server holds its real subject already, the reply says to close that window WITHOUT saving, and to see that the draft still holds its
  files before anything is done with it.
- **Settings that come back empty** no longer open what was closed. What is filled in is noted; the folders in Tresorit closed to Mail
  Files and the list "Do not index" go on as noted, the status, the self-check and the replies about Tresorit say so first, and the two
  Microsoft identifiers are shown, to be copied. Write `none` to mean an empty setting. See "Setting it up on a Mac".
- **The status** gives the two apart: the messages that lack an attachment, and the messages that are not on this Mac.

Going back to 1.5.2 is possible: it works on the same data folder, and nothing is read again there or on the way forward. The closed
folders must then be filled in at once.

Seen on real mail, on one Mac: the list filled and used, the files and signatures it is meant to tell apart, the names of two messages,
the refusal of a draft open under its marked subject, the status, and the closed folders and the two identifiers after a new installation
with empty settings.
**Not seen on real mail:** the button "Don't Save" (Mail closed the window of such a draft without asking, and the draft kept its file);
the list "Do not index" coming back empty; `none` in a setting; an attachment asked for by a name that none has.

## New in 1.5.2

It is 1.5.2-rc.4 after its trials on real mail, unchanged but for the version. The sections on the four test builds below say more on
each point.

- **A new folder is used at once on Exchange.** A folder Mail Files made through Microsoft Graph can hold new folders, and take
  messages, before Mail lists it. Several folders are made in alphabetical order, on every kind of account.
- **A false "TWO DRAFTS ARE THERE NOW" on Exchange is mended,** a fault of 1.5.1, and a new version of a draft that does not come back
  as it should is moved away by Mail Files itself, so that the old one is left as it was. On iCloud both stay, as before.
- **The reply says whether Mail holds the files of a draft on Exchange yet.** Until it does, do not send that draft from Mail, and do
  not open and save it there: Mail may send or save it without the file.
- **A larger draft on Exchange without a recipient** reaches Mail with its file. Its subject carries "(draft)" while the file goes up,
  and gets its real subject last.
- **The sizes** of a file taken out of a draft on Exchange, and of a picture inside its text, are those of the files themselves.
- **The self-check** says when the settings came through a new installation empty.

What the trials showed, all with made-up letters, files and folders on one Mac: folders inside new folders and a move into a new one;
a file taken out of a draft; a draft saved anew by Mail and then changed; and, for a reply without a recipient with a file of 7 MB, the
file and the real subject in Mail's copy within seconds of being made, of being changed, and of Mail being opened again.
**Not seen on real mail:** a new version that fails its check; Mail open and not showing "(draft)" within the 30 seconds; a forward without
a recipient, or several larger files in such a draft; whether Mail would really send a draft without a file it does not hold; 1.5.2 on a
second Mac.

## New in 1.5.2-rc.4

A test build, not for daily use. What the trials of rc.3 on real mail found, and what was decided after them.

- **A larger draft on Exchange that has no recipient, in another order.** rc.3 changed the subject of such a draft for a moment, after
  its files, and put it back at once. In the trial Mail did not notice that, and kept its first copy without the file: Mail takes such a
  draft again only when it sees a subject other than the one it holds. Now the draft is placed with its real subject; straight
  after that " (draft)" is added to the subject; then the files go up; then the real subject is set, as the last request. Before that last
  request Mail Files looks at Mail's own copy of the draft. If Mail shows the marked subject, or holds the files already, or is not open,
  the real subject is set at once. If Mail is open and shows neither yet, Mail Files looks again every two seconds, for 30 seconds at most, and
  then sets the real subject in any case. If one request does not have the time for it, the next one goes on, and the 30 seconds count over both.
- **What the reply says.** When Mail showed the mark: what it says for every other draft. When the 30 seconds ran out: that Mail may keep
  its first copy, without the files; that the draft is not to be sent from Mail nor saved there; and that it is best given its recipient
  with mail_change_draft, which places a new version that Mail does take. When Mail was not open: that Mail Files could not see what Mail holds, and
  to look at it once Mail is open. The access log says which of the three it was, and how many seconds were waited.
- **The mark left on a draft.** While such a draft is not finished, its subject carries "(draft)", and the reply says so. The last request
  is made a second time if it fails. If the real subject could not be set at all, the reply says so first, in capitals, and gives both subjects. A
  change of a draft whose new version keeps the mark is not made, and the old draft stays.
- A draft with a recipient is made as before: its subject is never touched, and nothing is waited for.

Not seen on real mail yet as built. That Mail takes the file of such a draft once it has seen the mark was seen on 22 December 2026 on two made-up
drafts, with the subject changed by other means than this build.

## New in 1.5.2-rc.3

A test build, not for daily use. What the trials of rc.2 on real mail found, and what was decided after them.

- **A larger draft on Exchange that has no recipient.** In the trials Mail kept its first copy of such a draft, without its
  large file, however long one waited. The cause was found: Mail takes a draft again when its recipients are set, which is the
  last step of a larger draft, and a draft without a recipient has none to set. Now, when a draft or a new version of one is
  placed in parts and has no recipient at all, Mail Files changes its subject for a moment and puts it back at once: it adds
  " (draft)" to the subject, and then sets the real subject again. In a trial on real mail on 22 December 2026, with the subject
  changed by other means than this build, Mail then took the draft again with its file within two minutes, and nothing was
  left on the draft. The reply and the access log say when this was done. If the subject could not be put back, the reply says
  so first, in capitals, gives both subjects, and says to correct it before the draft is sent; a change of a draft whose new
  version keeps the changed subject is not made, and the old draft stays. A draft with a recipient is made as before, and its
  subject is never touched. This is a second kind of change Mail Files may make to a message on Exchange, beside setting the
  recipients: the subject alone, twice, on the draft it has just placed, and a check holds the code to that.
- **A draft whose file Mail does not hold yet is not to be sent from Mail either.** The warning "MAIL DOES NOT HOLD ITS FILE ON THIS
  MAC YET" now also says: do not send this draft from Mail until it does. The preview of a change and the line for a draft Mail
  does not show yet say the same. Whether Mail would send such a draft without its file was not tried. The warning adds that Mail
  usually has the file within a minute or two.
- **Empty settings after a new installation.** A new installation can come with empty settings, also when the connector was on
  this Mac before. "Setting it up on a Mac" says which settings to look at, and the self-check says SETTINGS TO FILL IN AGAIN in
  one line under its result when an Exchange account was signed in before and one of the two Microsoft identifiers is missing.

Not seen on real mail yet as built.

## New in 1.5.2-rc.2

A test build, not for daily use. What the trials of rc.1 on real mail found, and what was decided after them.

- **Whether Mail holds the files of a draft on Exchange.** In the trials Mail on this Mac held a draft made by Mail Files without its
  large file for a while, though the server held it; a draft that Mail saved anew at that time was saved without the file, on the
  server too. Now, after a draft with files is made or changed on Exchange, the reply says beside "Mail shows it" whether Mail's copy on
  this Mac holds each file yet, read from that copy only (Mail is asked nothing). When it does not, the reply says so plainly: do not open
  and save the draft in Mail until it does; change it through Mail Files instead. The preview of a change says the same.
- **A new version that does not come back as it should** is moved away for the whole change, also when it was placed in an earlier
  request of it.
- **On iCloud** both drafts stay in that case, as in 1.5.1, because its server cannot move a message in one step. This page and the
  description of the tool now say so.
- **After a folder is made through Microsoft Graph** the reply says that a move into it can be asked for at once.
- **A picture inside the text of a draft on Exchange** is held against its own size, as the files are, and the reply gives its own size.
- **A move into a folder Mail lists late** (after a wait, or while the window was open): when what is left of the request is too
  little for the move, Claude goes on with a token, without a new window, instead of starting a move that cannot end in time.

Not seen on real mail yet.

## New in 1.5.2-rc.1

A test build, not for daily use. A folder Mail Files has just made on an Exchange account is used at once, before Mail lists it.

- **A folder inside a new folder:** a folder Mail Files made through Microsoft Graph in the last 30 minutes can be the place of new
  ones at once. Mail Files keeps a short record of the folders it made (account, place, the identifier the server gave) in its own
  data folder, and asks the server for the folder by that identifier first: it must still have its name and its place, or nothing is
  made. In one request too: "Outer" and "Outer/Inner", the outer one first.
- **A move into a new folder:** the preview comes at once and says that Mail does not list the folder yet. After your click in the
  window on the Mac, Mail Files waits for Mail to list it, looking every few seconds within the time of the request, and then moves the
  messages through Mail as before, each one seen in its new place. If Mail has not listed it by then, nothing is moved yet and Claude
  goes on with a token, without a new window. Nothing is moved through Graph.
- **Several folders are made in alphabetical order,** capitals aside, each before the folders inside it, whatever the order they were
  named in, on every kind of account. The preview lists them in that order.
- **The size of a file taken out of a draft on Exchange** is the size of the file itself, read from the draft as the server holds it,
  not the larger figure the server gives.
- **A false "TWO DRAFTS ARE THERE NOW" on Exchange is mended** (a fault of 1.5.1): when a draft that Mail had saved anew itself was
  changed, the new version was refused at its read-back although nothing was missing, because a file kept from the old version was
  held against the server's count for it there, not against its own size. Now its own size is the measure, with the same margin as
  for a new draft.
- **A new version that does not come back as it should** is moved by Mail Files itself to Deleted Items (on Google to the Trash),
  where it can be taken back, so that one draft is left, as it was. The preview says so beforehand, and the reply begins
  "THE CHANGE WAS NOT MADE". This holds for the whole change, also when the new version was placed in an earlier request of it.
  Both drafts stay, as in 1.5.1, when the old one has changed meanwhile, when the move does not work, and on iCloud, whose server
  cannot move a message in one step.

Not seen on real mail yet.

## New in 1.5.1

It is 1.5.1-rc.1 after its trials on real mail, unchanged but for the version. It mends a fault of 1.5.0 on Exchange: a change of
the text alone of a draft was made in place on the server, and Mail did not show it.

- **A change on Exchange is a new version, as on iCloud and Google:** after your click in the window on the Mac, a new version is
  placed in Drafts and read back, and only then is the old one moved to Deleted Items, where you can take it back. Nothing is
  changed in the old one and nothing is erased.
- **After every change, on every account,** the first lines of the reply say whether Mail shows the new version yet and whether it
  still lists the old one.

What the trials showed, all with made-up letters on one Mac: on Exchange the text alone, the subject with recipients and a file of
3 MB, the text of a reply with its quote, and a draft made by hand in Mail, each shown by Mail at once or within seconds, and the
one sent arrived with the new text; on iCloud the new text within seconds; on Google only after Mailbox > Synchronize, with both
warnings given until then; a draft edited in Outlook on the web after the preview caught, with nothing changed.
**Not seen:** a reply in its thread in Outlook and Gmail after sending; 1.5.1 on a second Mac.

## New in 1.5.1-rc.1

A test build, not for daily use. It mends a fault of 1.5.0 on Exchange: a change of the text alone of a draft was made in place
on the server, and Mail did not show it, also not after Synchronize and not after Mail was opened again.

- **A change on Exchange is a new version, as on iCloud and Google.** The window on the Mac comes first, every time. Then the
  old version is read whole, a new version is placed in Drafts with the two marks of a draft and read back, the old one is
  looked at once more, and only then is it moved to Deleted Items, where you can take it back. The old one is only moved,
  never erased, and nothing is changed in it. A file you take out stays in the old version.
- **After every change, on every account,** Mail Files looks at Mail's own copy. The first lines of the reply say whether Mail
  shows the new version yet and whether it still lists the old one: send the draft from Mail only once Mail shows the new
  version, and never the old one.
- A draft whose files come to more than 25 MB is not changed on Exchange: make it again, and move the old one to the Trash.
- When anything goes wrong between the steps, the old one stays where it is and the reply names both drafts.
- Nothing on Exchange is changed in place any more, and no file is taken out of a draft there. A check refuses code that would.

## New in 1.5.0

It is 1.5.0-rc.2 after its trials on real mail, with one wording. Against 1.4.0, all of 1.5.0 is set out under 1.5.0-rc.1 and
rc.2 below. The main things:

- **Changing a draft** that is there already, instead of making a second one beside it: its subject, its text, its recipients,
  its files. On Exchange in place, after a preview and your yes in the chat; on iCloud and Google as a new version, after your
  click in the window on the Mac, the old one going to the Trash. Nothing is ever sent, and no message is ever erased.
- **Larger files in a draft on Exchange,** sent in pieces to `outlook.office365.com`, a fifth host, for that and nothing else.
- **Other drafts of the same letter** are named with their kind, and Claude asks you whether both are meant.

Changed since rc.2:

- **One wording:** a draft that was open in Mail "may have been saved anew, with a new number: search for it again". Mail was
  seen to save it anew when its window was opened, not only when it was closed.

What the trials showed, all with made-up letters on one Mac: drafts with files of about 3 MB to 20 MB in all placed on Exchange,
the files on the server byte for byte, sent from Mail by hand and arrived; an edit made in Outlook on the web after the preview
caught at your yes, with nothing changed; a draft open in Mail refused; a reply and a forward of one letter, each named by its
kind. In rc.1's trials, drafts were changed on iCloud, Google and Exchange.
**Not seen:** the server's own refusal of a change made in the second between Mail Files's last look and its write; a reply to all
with others in copy; a draft at Google in "All Mail" only; 1.5.0 on a second Mac.

## New in 1.5.0-rc.2

A test build, after the first trials on real mail. Not for installing until it has been checked.

- **Larger files in a draft on Exchange go to `outlook.office365.com`,** where Microsoft gave its upload session in the trial,
  in the place of `outlook.office.com`. Still five hosts, and every rule for the fifth one is the same.
- **Other drafts of the same conversation or subject** are named with their kind (a reply, a forward or new), and Claude asks
  you whether both are meant: a reply and a forward of one message are two letters.
- **A draft without a subject** is refused while Mail shows any window other than its main windows, since its window cannot be
  told by its title.
- **A file left out of a draft on Exchange** is said in the first line of the reply.
- **An address given again without its name** keeps the name the draft has for it.
- **Clearer words:** that Mail saves a draft anew, with a new number, when its window is closed; to send a draft changed on
  Exchange only once Mail shows the whole change; that a draft just made at Google may be in "All Mail" only for a while; what
  stays of a new draft on Exchange; what Mail Files deletes for good; the permission for changing a draft. The status names no
  mailbox of an account that may have been removed from Mail until the self-check with Mail has asked.

**Not seen yet on real mail:** the upload of a larger file in pieces, and everything new in this build.

## New in 1.5.0-rc.1

A test build. Not for installing until it has been checked.

- **A draft that is there already is changed, not made a second time.** A new tool, `mail_change_draft` (twenty-five tools in
  all), changes the subject, your text, the recipients or the files of a draft on an iCloud, Google or Exchange account whose
  credential is set. A preview first, then your yes. On Exchange it stays the same message, and the server is told
  which version was read, so that a draft changed elsewhere in the meantime is left alone. On iCloud and Google a new version is placed and
  read back before the old one goes to the Trash. Nothing is erased but a file you take out of a draft on Exchange, after your click.
- **Another draft of the same letter is named** in the first lines of the reply, whenever a draft is made or changed.
- **Larger files in a draft on Exchange,** up to what Microsoft takes; before, about 2 MB together. For this Mail Files
  connects to a fifth host, `outlook.office365.com`, and to it for nothing else.
- **Five small things:** a folder left in Mail's index after it was deleted is called a left-over and no longer stands in
  the way of a new one of that name (with the Microsoft sign-in); the self-check signs in after Mail has told the kind of each account,
  and names every account it leaves out with the reason; a sender's name Mail did not give is no longer called "none"; and the
  sentence when Mail is closed says which things do not need Mail.
- **The self-check** says for iCloud and Google whether a draft can be changed there: which folder is the Trash, and whether
  the server moves a message in one step.

**Not seen yet:** all of it on real mail. It was tried on made-up mail and stand-in servers only: whether Exchange keeps the
marks of a draft when it is changed, and how the real upload answers, is shown by the first trials.

## New in 1.4.0

It is 1.4.0-rc.5 after its trials on real mail, with one change and two wordings. Against 1.3.1, all of 1.4.0 is set out under
1.4.0-rc.1 to rc.5 below. The main things:

- **Drafts on the server.** With an app password for iCloud or Google, or a Microsoft sign-in for Exchange, a new draft, a reply
  or a forward is placed straight into the account's Drafts folder as ordinary text, not in Mail's "quoted" form. Nothing is
  ever sent. The credentials are kept in the Mac's Keychain only.
- **Folders on Exchange** are made, renamed and deleted when empty through Microsoft Graph, once you are signed in.
- **The network:** four hosts for that and nothing else. Without a credential, drafts and folders go through Mail, as in 1.3.1.

Changed since rc.5:

- **The sender's name** of a draft on the server is the full name set in Mail for the account. Before, it was taken from older
  sent mail, which could carry a name you no longer use. The self-check with Mail asks Mail for it; the status shows it and says
  where it is set.
- **Two wordings:** the reply says "the folder "Drafts" that Mail lists as this account's Drafts" where the server marks none,
  and one quiet line says what becomes of a draft when it is sent.

What the trials showed, all with made-up letters and mailboxes on one Mac: drafts placed on iCloud, Google and Exchange, sent
from Mail by hand, and gone from Drafts; an empty mailbox made and deleted through Mail on iCloud and on Google. On Google the
new mailbox showed in Mail's index only after Mail had been quit and opened again, as before.
**Not seen:** the change of the sender's name on real mail; with 1.4.0, a folder on Exchange made or deleted through Mail's own
window, without a Microsoft sign-in; 1.4.0 on a second Mac.

## New in 1.4.0-rc.5

A test build. Not for installing until it has been checked. It puts right what the trials of rc.4 on real mail found.

- **At iCloud the Drafts folder is found.** iCloud accepted the password, but its list of folders did not say which one is
  for drafts, so nothing was kept. Mail Files now asks the server for these marks where it offers them, and otherwise takes the
  "Drafts" mailbox Mail itself has for the account. The reply, the access log and the self-check say so.
- **The password is asked for again only when it was refused** or not in the right form. Anything else that fails ends the request
  with one window, and the reply says whether the password was accepted. A reason that comes back is named once.
- **A draft on Exchange that the server does not hold as a draft** is called out at the top of the reply.
- **A reply or a forward on Exchange** no longer looks for its original on the server first. The draft is written from the message
  on this Mac, so that look could only refuse.

## New in 1.4.0-rc.4

A test build. Not for installing until it has been checked. It puts right what the trials of rc.3 on real mail found.

- **Drafts on the server carry the two marks Mail puts on its own drafts,** so that Mail takes them away once they are sent.
  Whether that is enough is shown by the first trials. The reply says to look in Drafts after sending.
- **On Exchange every draft is written by Mail Files itself,** as on iCloud and Google, and placed whole: a new one, a
  reply, a reply to all and a forward alike. It carries its sender, which was missing before. All files of one draft together
  may now be about 2 MB (before: 3 MB each).
- **The reply names the sender** the server holds ("From: ..."), and says at its top when it is not the account's own address.
- **A reply finds its own original on Exchange:** the one in the folder where Mail shows it. If it is not there, or is
  there more than once, nothing is placed and the reply says how many were found and where.
- **The reply of a reply says where its recipients come from:** "from the original, 2 there; added, 1 there".
- **A subject with "RE:", "FW:" or "Fwd:" at its beginning is found.** Mail keeps these apart, so such a search found nothing.
- **At iCloud** Mail Files signs in with the part of your address before the "@" first, then with the full address.
- **"Cancel" in a window is a "no"**, and is no longer reported as "not answered". A refused sign-in is named in the reply
  also when the next window is then cancelled, and each refused try has its line in the access log.
- **The status** names the four hosts in its last line and says which have been used, and names a folder that Mail Files
  deleted on Exchange as that, with its date. A folder just made there "shows in Mail after its next look at the server".
- **A folder deleted on Exchange** "did not go to Deleted Items; do not count on getting it back".
- **Send Later:** no message in it is marked or flagged, or used as the original of a draft made by Mail (with the account's
  credential set it may be), and no mailbox is given that name at the top level of an account.
- **Nothing is saved into the working folders of the connectors** (TresoritConnector, MacFilesConnector, MailFilesConnector,
  LedgerFilesConnector and RustDataSearch in your home folder).

## New in 1.4.0-rc.3

A test build. Not for installing until it has been checked. It puts right what the check of rc.2 found.

- **The quote of an original with very many pictures is made quickly.** Text built to slow it down, with "<img" repeated
  many thousands of times, could still hold the connector for more than a minute. It now takes well under a second.
- **An original with the Turkish capital letter İ is quoted as it is.** In rc.2 the formatted quote of such a message
  could come out garbled, with pieces of hidden code in it.
- **On Exchange, the place above the quote** into which your text goes is found by a plain search, as fast for text built to
  slow it down.
- **Messages scheduled with Send Later are left alone.** Mail Files moves nothing out of that mailbox, into it or from it to
  the Trash, makes nothing inside it, and never renames or deletes it. To cancel or change a scheduled message, open
  Send Later in Mail and do it there by hand. They can be read: searches leave them out, as they leave out Drafts, unless
  the mailbox "Send Later" is named, and mark them "scheduled". The list of accounts and the status show the mailbox, with
  its count, as "Send Later (scheduled; left alone)".

## New in 1.4.0-rc.2

A test build. Not for installing until it has been checked. It puts right what the check of rc.1 found.

- **A draft placed on the server is never called "NOT placed".** If a step after the server has taken the draft fails
  (reading it back, or on Exchange putting the text or a file into it), the reply says that a draft WAS placed, that it
  has NOT been sent, and to look at it in Mail and delete it by hand if it is not as wanted. When the line breaks before
  the server has answered, the reply says that whether a draft was placed is not known, and to look in Drafts before
  asking again, so that there are not two.
- **The quote of a long formatted original is made quickly.** The way the formatted text of the original is made ready
  for the quote takes time in proportion to its size, also for text built to slow it down. An original whose formatted
  part is larger than 2 MB is quoted from its plain text, and the reply says so.
- **Renaming and deleting a folder through Graph** first check that the folder the server has under that identifier
  has the name and the place that Mail shows. If not, nothing is changed and the reply says why.
- **A draft larger than 20 MB is not handed to iCloud or Google by IMAP.** Nothing is placed or sent, and the reply says
  how to go on (leave out a file, attach it by hand, or forget the credential to go by Mail).
- **The Keychain keeps the old credential** when writing a new one fails, and says so.
- **A reply to all on iCloud** leaves out every address of the account (the same name at icloud.com, me.com and mac.com,
  and the addresses Mail gives for it), as Mail's own reply to all does, and the reply names them.
- **When Microsoft refuses the access token** Mail Files gets a new one once and tries again; if that is refused too,
  the reply says to sign in again.
- **The window for an app password and the window to forget a credential** carry the line on "Claude Helper (Plugin)"
  while it is switched on, as every other window of Mail Files does.
- **Smaller things:** a forward without text of its own begins with the forwarded message, with no empty lines above it;
  reading a large draft back from the server no longer slows down as it grows.

## New in 1.4.0-rc.1

A test build. Not for installing until it has been checked.

- **Drafts on the server.** For an iCloud, Google or Exchange account whose credential is set, a draft is placed
  straight into the account's Drafts folder on the server, written by Mail Files as ordinary text: no "quoted" form, no
  empty first line (finding 15 does not arise there). iCloud and Google by IMAP with an app password, Exchange through
  Microsoft Graph after the Microsoft sign-in. Nothing is ever sent: no SMTP, no Graph `/send`, never `Mail.Send`.
  What the server holds is read back and the reply says so. Mail shows the draft after its next look at the server.
- **Two new tools,** `mail_set_credential` and `mail_forget_credential` (twenty-four tools in all): the password is typed
  into Mail Files' own window on the Mac, or the Microsoft sign-in is done in the browser; it is kept only in the Mac's
  Keychain. See "Credentials" above.
- **Folders on Exchange through Graph** when the account is signed in: made, renamed, and deleted when empty, without
  Mail's windows and without the switch "Claude Helper (Plugin)". Graph's delete is the plain one: Exchange may keep the
  folder as recoverable for a time; the trials show where it goes.
- **Four hosts and nothing else,** through one part of the connector, each connection in the access log.
- **The self-check** signs in once to each account with a credential and reads the name of its Drafts folder, writing
  nothing.
- **Smaller things:** the catch-up of messages not on this Mac waits while a window of Mail Files is open, and stops after
  20 messages in a row that Mail keeps under other numbers; a long series of new mailboxes on iCloud and Google stops in
  time and goes on with a token; the list of accounts marks removed accounts and leftover mailboxes; two replies say
  when Mail Files had opened Mail's main window, and when the request's time ran low.
- **Without a credential, everything works as in 1.3.0.**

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
