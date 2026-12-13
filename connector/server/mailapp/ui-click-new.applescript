-- Clicks the menu item named as given (it begins with "New Mailbox"). The click waits for Mail's answer, which
-- comes once Mail's window is up (8.4 s seen in the menu test). The connector runs this script in a program of
-- its own and looks for the window meanwhile.
on run argv
	set itemName to item 1 of argv
	tell application "System Events"
		tell process "Mail"
			click menu item itemName of menu "Mailbox" of menu bar 1
		end tell
	end tell
	return "clicked"
end run
