# Changes

What changed in each published version, newest first. Every version is on the Releases page of this project,
with its installer and that installer's SHA-256 fingerprint. The full description of each version, the earlier
unpublished ones included, is under the headings "New in" in [connector/README.md](connector/README.md), the
README inside the bundle.

After every update, drafts and changes stay off until the self-check with Mail has passed once more on each Mac.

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
