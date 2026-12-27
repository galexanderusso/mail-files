# Changes

What changed in each published version, newest first. Every version is on the Releases page of this project,
with its installer and that installer's SHA-256 fingerprint. The full description of each version, the earlier
unpublished ones included, is under the headings "New in" in [connector/README.md](connector/README.md), the
README inside the bundle.

After every update, drafts and changes stay off until the self-check with Mail has passed once more on each Mac.

## 1.5.3

Versions 1.4.0 to 1.5.2 were used by the author and not published. 1.5.3 holds all of them. The main changes since
1.3.1:

- **Drafts on the server (since 1.4.0).** With a credential, which is optional, a new draft, a reply or a forward is
  placed straight into the account's Drafts folder on iCloud, Google or Exchange, as ordinary text instead of Mail's
  "quoted" form. Nothing is ever sent.
- **The network.** 1.3.1 made no network connection. This version makes one only for an account whose credential you
  have set, and only to five hosts, listed in the README. Without a credential it still makes none.
- **Changing a draft (since 1.5.0)** that is there already, for an account with a credential: subject, text, recipients
  and files. After your click on the Mac a new version is placed and the old one goes to the Trash.
- **Larger files in a draft on Exchange (since 1.5.0)**, and other drafts of the same letter are named.
- **Folders on Exchange (since 1.4.0)** are made, renamed and deleted when empty on the server, once you are signed in
  to Microsoft.
- **Attachments that Mail's index does not know (1.5.3)** are found: the connector keeps its own list of the files each
  message holds. Pictures of a signature no longer count as attachments.
- **Settings that come back empty (1.5.3)** after a new installation are noticed: the folders closed to Mail Files stay
  closed, and the status says so.
- **Messages scheduled with Send Later (since 1.4.0)** are left alone.
- Twenty-five tools, from twenty-two. New: `mail_change_draft`, `mail_set_credential`, `mail_forget_credential`.

To update, install 1.5.3 over the old version, without removing it first.

## 1.3.1 (13 December 2026)

The first published version. Versions 1.0.0 to 1.3.0 were used on one Mac and not published; 1.3.1 is 1.3.0 with
three changes and nothing else:

- No folder of Tresorit is closed by the program itself. The folders closed to Mail Files come from the setting
  "Folders in Tresorit closed to Mail Files" only; left empty, or set to "none", it closes no folder. The status
  and the self-check name the closed folders, or say plainly that there are none.
- Neutral texts: the README, the descriptions of the tools and the comments in the program use made-up names in
  their examples.
- A check for it in `tools/check.mjs`.

What 1.3.1 can do, as 1.3.0 could: find, read and gather messages; search words inside messages and attachments;
save attachments; export as .eml and PDF; prepare drafts; mark and flag; move messages and move them to the
Trash; make, rename and delete empty mailboxes. Twenty-two tools in all.
