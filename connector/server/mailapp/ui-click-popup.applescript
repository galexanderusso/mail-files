-- Clicks the Location control (the one pop up button of the form given), which opens its list. The click
-- waits for Mail's answer; the connector runs this script in a program of its own and watches the list meanwhile.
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
			if (count of pop up buttons of f) is not 1 then return "pop up buttons" & tab & (count of pop up buttons of f)
			click pop up button 1 of f
		end tell
	end tell
	return "clicked"
end run
