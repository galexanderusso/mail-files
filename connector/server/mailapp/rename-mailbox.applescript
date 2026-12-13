-- Renames a mailbox of an account, by Mail's own scripting (iCloud, Google and other IMAP accounts; never an
-- Exchange account). Since 1.1.0 also a mailbox inside a mailbox: the path is followed one name at a time, as in the
-- trials on iCloud and Google of 30 November 2026.
-- Arguments: account, the present name of the mailbox (with its path, for example Clients/Smith), its new name.
on run argv
	set accountId to item 1 of argv
	set oldName to item 2 of argv
	set newName to item 3 of argv
	set AppleScript's text item delimiters to "/"
	set parts to text items of oldName
	set AppleScript's text item delimiters to ""
	with timeout of 30 seconds
		tell application "Mail"
			set mb to mailbox (item 1 of parts) of account id accountId
			repeat with i from 2 to count of parts
				set mb to mailbox (item i of parts) of mb
			end repeat
			set name of mb to newName
		end tell
	end timeout
	return "done"
end run
