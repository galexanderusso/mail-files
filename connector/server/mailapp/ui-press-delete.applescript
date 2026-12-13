-- (1.3.0) Clicks the button named as given of Mail's question after "Delete Mailbox", and nothing else; the name must
-- be "Delete" or "Cancel". The question is given as "sheet" N (the sheet on Mail's window N) or "window" N. The click
-- waits for Mail's answer; the connector runs this script in a program of its own and watches the question meanwhile.
-- The body is the trial's press, unchanged.
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set buttonName to item 3 of argv
	if buttonName is not "Delete" and buttonName is not "Cancel" then return "refused: not Delete or Cancel"
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			if not (exists button buttonName of f) then return "no button"
			click button buttonName of f
		end tell
	end tell
	return "clicked"
end run
