-- (1.2.0) With the list "Location" of "New Mailbox" open, writes down every item of it: its number, its name (none
-- for a separator), and whether it is enabled. Reads only: the list is opened and closed by other scripts. (The way
-- the trial connector read it on 10 December 2026: the list holds one section for each place, "On My Mac" and each
-- account, separated by separators; a section begins with the place, then its mailboxes at the top level.)
-- The form is given as two arguments: "window" and N for Mail's window N, or "sheet" and N for the sheet on
-- Mail's window N.
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set out to {}
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			set p to pop up button 1 of f
			if not (exists menu 1 of p) then return "list not open"
			set k to 0
			repeat with mi in menu items of menu 1 of p
				set k to k + 1
				set nm to ""
				try
					set nm to (name of mi) as text
				end try
				if nm is "missing value" then set nm to ""
				set onOff to "no"
				try
					if enabled of mi then set onOff to "yes"
				end try
				set end of out to "item" & tab & k & tab & nm & tab & onOff
			end repeat
		end tell
	end tell
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
