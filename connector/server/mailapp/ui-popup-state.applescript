-- The Location control of the form given (its one pop up button): how many pop up buttons there are, its
-- value, whether its list is open, and how many items of the list have exactly the name given. Reads only.
-- The form is given as two arguments: "window" and N for Mail's window N, or "sheet" and N for the sheet on
-- Mail's window N. (Mail shows "New Mailbox" as a window of its own while it is in the background, and as a sheet on
-- its main window while it is in front: the menu test 0.0.8, 29 November 2026.)
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set accountName to item 3 of argv
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			set pops to pop up buttons of f
			if (count of pops) is not 1 then return "pop up buttons" & tab & (count of pops)
			set p to item 1 of pops
			set valueNow to (value of p) as text
			set opened to "no"
			set matches to 0
			if exists menu 1 of p then
				set opened to "yes"
				repeat with mi in menu items of menu 1 of p
					set nm to name of mi
					if nm is not missing value then
						if (nm as text) is accountName then set matches to matches + 1
					end if
				end repeat
			end if
		end tell
	end tell
	return "pop up buttons" & tab & "1" & linefeed & "value" & tab & valueNow & linefeed & "list open" & tab & opened & linefeed & "exact matches" & tab & matches
end run
