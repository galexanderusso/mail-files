-- Mail's windows, and the menu item that begins with "New Mailbox". Reads only. For each window: its kind
-- (subrole), whether it holds the text "New Mailbox" or has a sheet that holds it (Mail shows "New Mailbox" as a
-- sheet on its main window while it is in front: the menu test 0.0.8), how many sheets it has, and whether it is minimised. No title of a window is read
-- out: a title can name a mailbox of the user's.
on run argv
	set out to {}
	tell application "System Events"
		tell process "Mail"
			set winCount to count of windows
			set end of out to "windows" & tab & winCount
			repeat with i from 1 to winCount
				set w to window i
				set kindText to ""
				try
					set kindText to (subrole of w) as text
				end try
				set marked to "no"
				try
					if ((name of w) as text) is "New Mailbox" then set marked to "yes"
				end try
				if marked is "no" then
					repeat with t in static texts of w
						set tv to ""
						try
							set tv to (value of t) as text
						end try
						if tv contains "New Mailbox" or tv contains "new local mailbox" or tv contains "Enter name for new" then
							set marked to "yes"
							exit repeat
						end if
					end repeat
				end if
				if marked is "no" then
					repeat with s in sheets of w
						repeat with t in static texts of s
							set tv to ""
							try
								set tv to (value of t) as text
							end try
							if tv contains "Enter name for new" then
								set marked to "yes"
								exit repeat
							end if
						end repeat
						if marked is "yes" then exit repeat
					end repeat
				end if
				set small to "no"
				try
					if value of attribute "AXMinimized" of w then set small to "yes"
				end try
				set end of out to "window" & tab & i & tab & kindText & tab & marked & tab & (count of sheets of w) & tab & small
			end repeat
			set itemName to ""
			set itemOn to "no"
			repeat with mi in menu items of menu "Mailbox" of menu bar 1
				set nm to name of mi
				if nm is not missing value then
					if (nm as text) starts with "New Mailbox" then
						set itemName to nm as text
						if enabled of mi then set itemOn to "yes"
						exit repeat
					end if
				end if
			end repeat
			set end of out to "item" & tab & itemName
			set end of out to "enabled" & tab & itemOn
		end tell
	end tell
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
