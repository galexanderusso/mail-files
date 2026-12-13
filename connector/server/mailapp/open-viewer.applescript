-- Opens one main window of Mail (a message viewer), by Mail's own scripting. Used only before a mailbox is made
-- on an Exchange account through Mail's own window "New Mailbox", when Mail has no main window open.
on run argv
	with timeout of 15 seconds
		tell application "Mail"
			make new message viewer
		end tell
	end timeout
	return "opened"
end run
