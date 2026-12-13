-- Reads back the value of Location, whether its list is open, and the line of text that says where the mailbox
-- would be made. Reads only.
-- The form is given as two arguments: "window" and N for Mail's window N, or "sheet" and N for the sheet on
-- Mail's window N. (Mail shows "New Mailbox" as a window of its own while it is in the background, and as a sheet on
-- its main window while it is in front: the menu test 0.0.8, 29 November 2026.)
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			set valueNow to ""
			set opened to "no"
			if (count of pop up buttons of f) is 1 then
				set valueNow to (value of pop up button 1 of f) as text
				if exists menu 1 of pop up button 1 of f then set opened to "yes"
			end if
			set lineText to ""
			repeat with t in static texts of f
				set tv to ""
				try
					set tv to (value of t) as text
				end try
				if tv contains "mailbox to be created" then
					set lineText to tv
					exit repeat
				end if
			end repeat
		end tell
	end tell
	return "value" & tab & valueNow & linefeed & "list open" & tab & opened & linefeed & "line" & tab & lineText
end run
