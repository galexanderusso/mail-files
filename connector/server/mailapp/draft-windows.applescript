-- The titles of the windows Mail has open, by Mail's own scripting, also those that are minimised or on another desktop:
-- one line each. A draft that is open in a window has its subject as the title. Asked before a draft is changed on the
-- server (1.5.0), since Mail saves an open draft again by itself. Reads only.
-- A window for which Mail does not say whether it shows is listed as open: the guard then refuses rather than misses it.
on run argv
	set titleList to {}
	with timeout of 15 seconds
		tell application "Mail"
			repeat with w in windows
				set isOpen to true
				try
					set isOpen to (visible of w) or (miniaturized of w)
				end try
				if isOpen then set end of titleList to "window" & tab & (name of w)
			end repeat
		end tell
	end timeout
	if titleList is {} then return "none"
	set AppleScript's text item delimiters to linefeed
	return titleList as text
end run
