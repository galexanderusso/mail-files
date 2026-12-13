-- (1.2.0) Does Mail show these mailboxes inside one mailbox of an account? A question that only reads: whether the
-- mailbox at the path given exists, and for each name given, "true" when Mail shows a mailbox of that name inside it.
-- (The way the trials of 10 December 2026 asked it on iCloud, Google and Exchange.) Changes nothing.
-- Arguments: the account's identifier, how many names the path has, the path, one name each from the top down, then
-- the names to look for.
on run argv
	set accountId to item 1 of argv
	set n to (item 2 of argv) as integer
	set out to {}
	with timeout of 15 seconds
		tell application "Mail"
			set found to true
			try
				set mb to mailbox (item 3 of argv) of account id accountId
				repeat with i from 4 to (2 + n)
					set mb to mailbox (item i of argv) of mb
				end repeat
				if not (exists mb) then set found to false
			on error
				set found to false
			end try
			set end of out to "parent" & tab & found
			repeat with i from (3 + n) to count of argv
				set boxName to item i of argv
				set inside to false
				if found then set inside to exists mailbox boxName of mb
				set end of out to boxName & tab & inside
			end repeat
		end tell
	end timeout
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
