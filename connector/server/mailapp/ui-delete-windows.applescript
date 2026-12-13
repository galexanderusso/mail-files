-- (1.3.0) Mail's windows, and the item of Mail's menu "Mailbox" that begins with "Delete Mailbox", for deleting an
-- empty mailbox through Mail's own menu (the route of the trial connector "Mail Files trial delete" 0.0.1, seen to
-- work on iCloud, Google and Exchange on 11 December 2026). Reads only. For each window: its kind (subrole), how many
-- sheets it has, and whether it is minimised. No title of a window is read out: a title can name a mailbox of the
-- user's. The body is the trial's del-windows, unchanged.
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
				set small to "no"
				try
					if value of attribute "AXMinimized" of w then set small to "yes"
				end try
				set end of out to "window" & tab & i & tab & kindText & tab & (count of sheets of w) & tab & small
			end repeat
			set itemName to ""
			set itemOn to "no"
			repeat with mi in menu items of menu "Mailbox" of menu bar 1
				set nm to name of mi
				if nm is not missing value then
					if (nm as text) starts with "Delete Mailbox" then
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
