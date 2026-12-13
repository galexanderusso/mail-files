-- (1.2.0) Clicks item number N of the open list "Location", and only if its name is exactly the name given, so that a
-- list that has changed meanwhile is not clicked. The click waits for Mail's answer; the connector runs this script in
-- a program of its own and watches the value meanwhile. Used for an account's own item, the first of its section:
-- a folder of the same name further down is never taken for it (finding 2 of the trials of 10 December 2026).
-- The form is given as two arguments: "window" and N for Mail's window N, or "sheet" and N for the sheet on
-- Mail's window N.
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set k to (item 3 of argv) as integer
	set wanted to item 4 of argv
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
			if k > (count of menu items of menu 1 of p) then return "no such item"
			set mi to menu item k of menu 1 of p
			if ((name of mi) as text) is not wanted then return "another name"
			click mi
		end tell
	end tell
	return "clicked"
end run
