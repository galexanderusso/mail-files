-- (1.2.0) Makes one mailbox inside a mailbox of an iCloud or Google account, by Mail's own scripting, giving Mail the
-- name with its path: the form that made every trial folder inside its parent on both on 10 December 2026 (and on
-- 30 November). The form "at" the parent was refused by Mail. Not used on Exchange: there a mailbox made by Mail's
-- scripting never reaches the server (findings 18 and 19).
-- Arguments: the account's identifier, the parent's path (its names joined by "/"), the new name.
on run argv
	set accountId to item 1 of argv
	set parentPath to item 2 of argv
	set newName to item 3 of argv
	with timeout of 30 seconds
		tell application "Mail"
			make new mailbox with properties {name:(parentPath & "/" & newName)} at account id accountId
		end tell
	end timeout
	return "done"
end run
