-- Waits up to the number of seconds given for Mail's "New Mailbox", in either of its forms: a window of Mail that
-- holds the text "Enter name for new" (or whose title is "New Mailbox"), or a sheet on a window of Mail that holds
-- that text. Returns "window" or "sheet" and the number of the window. (The connector has made sure before the
-- click that neither was there.)
on run argv
	set limitSeconds to (item 1 of argv) as number
	set t0 to current date
	tell application "System Events"
		tell process "Mail"
			repeat
				repeat with i from 1 to count of windows
					set w to window i
					set marked to false
					try
						if ((name of w) as text) is "New Mailbox" then set marked to true
					end try
					if not marked then
						repeat with t in static texts of w
							set tv to ""
							try
								set tv to (value of t) as text
							end try
							if tv contains "Enter name for new" then
								set marked to true
								exit repeat
							end if
						end repeat
					end if
					if marked then return "window" & tab & i
					repeat with s in sheets of w
						repeat with t in static texts of s
							set tv to ""
							try
								set tv to (value of t) as text
							end try
							if tv contains "Enter name for new" then return "sheet" & tab & i
						end repeat
					end repeat
				end repeat
				if ((current date) - t0) > limitSeconds then exit repeat
				delay 0.2
			end repeat
		end tell
	end tell
	return "none"
end run
