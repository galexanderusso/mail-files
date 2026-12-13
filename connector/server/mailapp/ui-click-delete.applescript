-- (1.3.0) Clicks the item of Mail's menu "Mailbox" named as given, which must begin with "Delete Mailbox", and
-- nothing else. Mail then asks itself, in a sheet that names the mailbox selected. The click waits for Mail's answer;
-- the connector runs this script in a program of its own and looks for Mail's question meanwhile. The body is the
-- trial's click-delete, unchanged.
on run argv
	set itemName to item 1 of argv
	if itemName does not start with "Delete Mailbox" then return "refused: not the item Delete Mailbox"
	tell application "System Events"
		tell process "Mail"
			click menu item itemName of menu "Mailbox" of menu bar 1
		end tell
	end tell
	return "clicked"
end run
