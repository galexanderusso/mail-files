-- The accounts as Mail itself names them, and whether each is switched on. Changes nothing.
on run argv
	set out to ""
	with timeout of 15 seconds
		tell application "Mail"
			repeat with a in accounts
				set addrs to ""
				try
					set AppleScript's text item delimiters to ","
					set addrs to (email addresses of a) as text
					set AppleScript's text item delimiters to ""
				end try
				set typeName to ""
				try
					set typeName to (account type of a) as text
				end try
				set out to out & (id of a) & tab & (name of a) & tab & (enabled of a) & tab & addrs & tab & typeName & linefeed
			end repeat
		end tell
	end timeout
	return out
end run
