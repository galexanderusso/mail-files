-- (1.3.0) Waits up to the number of seconds given for Mail's question after "Delete Mailbox", in either form: a sheet
-- on a window of Mail (as seen in the trial), or a window of Mail that is not a standard window (a dialog). Returns
-- "sheet" or "window" and the number of the window, or "none". (The connector has made sure before the click that
-- neither was there.) Reads only. The body is the trial's find-question, unchanged.
on run argv
	set limitSeconds to (item 1 of argv) as number
	set t0 to current date
	tell application "System Events"
		tell process "Mail"
			repeat
				repeat with i from 1 to count of windows
					set w to window i
					if (count of sheets of w) > 0 then return "sheet" & tab & i
					set kindText to ""
					try
						set kindText to (subrole of w) as text
					end try
					if kindText is not "AXStandardWindow" then return "window" & tab & i
				end repeat
				if ((current date) - t0) > limitSeconds then exit repeat
				delay 0.2
			end repeat
		end tell
	end tell
	return "none"
end run
