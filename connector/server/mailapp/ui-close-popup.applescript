-- Closes the open Location list without a choice, by the accessibility action AXCancel of the list (an action,
-- not a key).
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
			set p to pop up button 1 of f
			if not (exists menu 1 of p) then return "not open"
			perform action "AXCancel" of menu 1 of p
			delay 0.3
			if exists menu 1 of p then return "still open"
		end tell
	end tell
	return "closed"
end run
