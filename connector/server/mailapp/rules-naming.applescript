-- How many of Mail's rules move or copy messages into the mailbox given. Reads only.
-- Arguments: account, name of the mailbox.
on run argv
	set accountId to item 1 of argv
	set boxName to item 2 of argv
	set hitCount to 0
	with timeout of 15 seconds
		tell application "Mail"
			repeat with r in rules
				set pointsThere to false
				try
					set goal to move message of r
					if goal is not missing value then
						if ((name of goal) as text) is boxName and ((id of account of goal) as text) is accountId then set pointsThere to true
					end if
				end try
				try
					set goal to copy message of r
					if goal is not missing value then
						if ((name of goal) as text) is boxName and ((id of account of goal) as text) is accountId then set pointsThere to true
					end if
				end try
				if pointsThere then set hitCount to hitCount + 1
			end repeat
		end tell
	end timeout
	return hitCount as text
end run
