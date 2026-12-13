-- The texts and buttons of the window given, for a report when something else has appeared. Reads only.
on run argv
	set w to (item 1 of argv) as integer
	set out to {}
	tell application "System Events"
		tell process "Mail"
			if not (exists window w) then return "no window"
			repeat with t in static texts of window w
				try
					set end of out to "text" & tab & ((value of t) as text)
				end try
			end repeat
			repeat with b in buttons of window w
				try
					set end of out to "button" & tab & ((name of b) as text)
				end try
			end repeat
		end tell
	end tell
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
