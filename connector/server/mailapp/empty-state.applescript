-- (1.3.0) Before and after deleting a mailbox, by Mail's own scripting: does the place it lies in exist (a mailbox at
-- the path given, or the account itself when the path is empty); how many mailboxes lie directly inside that place
-- (a number only: no name of any other mailbox is read out); and does the mailbox named last exist there, and if so
-- how many messages and how many mailboxes it holds.
-- Arguments: the account's identifier, the number of folders in the path, the path from the top down, then the
-- mailbox's name. Reads only. (The trial's box-state, with the account named by its identifier, the account itself as
-- the place for a mailbox at the top level, and the number of mailboxes in the place in place of their names.)
on run argv
	set accountId to item 1 of argv
	set n to (item 2 of argv) as integer
	set wanted to item (3 + n) of argv
	set out to {}
	with timeout of 15 seconds
		tell application "Mail"
			try
				if n is 0 then
					set mb to account id accountId
				else
					set mb to mailbox (item 3 of argv) of account id accountId
					repeat with i from 4 to (2 + n)
						set mb to mailbox (item i of argv) of mb
					end repeat
				end if
				set placeCount to count of mailboxes of mb
			on error
				return "parent" & tab & "false"
			end try
			set end of out to "parent" & tab & "true"
			set end of out to "in place" & tab & placeCount
			if exists mailbox wanted of mb then
				set wb to mailbox wanted of mb
				set end of out to "box" & tab & "true"
				set end of out to "messages" & tab & (count of messages of wb)
				set end of out to "mailboxes" & tab & (count of mailboxes of wb)
			else
				set end of out to "box" & tab & "false"
			end if
		end tell
	end timeout
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
