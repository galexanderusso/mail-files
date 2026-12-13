-- Sets the value of the one text field of the form given to the name given (nothing is typed), then reads
-- back that value, whether "OK" is enabled, the value of Location and the line of text.
-- The form is given as two arguments: "window" and N for Mail's window N, or "sheet" and N for the sheet on
-- Mail's window N. (Mail shows "New Mailbox" as a window of its own while it is in the background, and as a sheet on
-- its main window while it is in front: the menu test 0.0.8, 29 November 2026.)
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set newName to item 3 of argv
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			set fields to text fields of f
			if (count of fields) is not 1 then return "text fields" & tab & (count of fields)
			set value of item 1 of fields to newName
			delay 0.3
			set readBack to (value of item 1 of fields) as text
			set okOn to "no"
			if exists button "OK" of f then
				if enabled of button "OK" of f then set okOn to "yes"
			else
				set okOn to "no OK button"
			end if
			set locationValue to ""
			if (count of pop up buttons of f) is 1 then set locationValue to (value of pop up button 1 of f) as text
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
	return "text fields" & tab & "1" & linefeed & "name" & tab & readBack & linefeed & "OK enabled" & tab & okOn & linefeed & "location" & tab & locationValue & linefeed & "line" & tab & lineText
end run
