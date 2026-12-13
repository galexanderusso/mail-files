-- (1.2.0) Selects one mailbox of an account in Mail's one main window, by Mail's own scripting, so that Mail's
-- "New Mailbox" opens with Location set to it (the sidebar route of the trial connector 0.0.3, 10 December 2026: for
-- a folder inside a folder on an Exchange account). Then reads the selection back: how many mailboxes are selected,
-- and for the first its name, its account's name and identifier, and the class and name of each container above it.
-- Changes the selection only. Arguments: the account's identifier, then the mailbox's path, one name each, from the
-- top down.
on run argv
	set accountId to item 1 of argv
	set out to {}
	with timeout of 15 seconds
		tell application "Mail"
			if (count of message viewers) is not 1 then return "message viewers" & tab & (count of message viewers)
			set mb to mailbox (item 2 of argv) of account id accountId
			repeat with i from 3 to count of argv
				set mb to mailbox (item i of argv) of mb
			end repeat
			set selected mailboxes of message viewer 1 to {mb}
			delay 0.3
			set sel to selected mailboxes of message viewer 1
			set end of out to "selected" & tab & (count of sel)
			if (count of sel) > 0 then
				set m to item 1 of sel
				set end of out to "name" & tab & (name of m)
				try
					set end of out to "account" & tab & (name of account of m)
				on error e
					set end of out to "account" & tab & "(could not be read: " & e & ")"
				end try
				try
					set end of out to "account id" & tab & (id of account of m)
				on error e
					set end of out to "account id" & tab & "(could not be read: " & e & ")"
				end try
				set c to m
				repeat 8 times
					try
						set c to container of c
						if c is missing value then exit repeat
						set end of out to "container" & tab & ((class of c) as text) & tab & (name of c)
					on error
						exit repeat
					end try
				end repeat
			end if
		end tell
	end timeout
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
