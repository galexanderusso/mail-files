-- Creates a mailbox in an account (an empty account means "On My Mac").
-- Arguments: account, name of the mailbox (with its path, for example Clients/Smith).
on run argv
	set accountId to item 1 of argv
	set boxName to item 2 of argv
	with timeout of 30 seconds
		tell application "Mail"
			if accountId is "" then
				make new mailbox with properties {name:boxName}
			else
				tell account id accountId to make new mailbox with properties {name:boxName}
			end if
		end tell
	end timeout
	return "done"
end run
