-- The accounts as Mail itself names them, whether each is switched on, and the full name set for each. Changes nothing.
-- (1.5.0) Before the full name: whether Mail gave it. Without that, a name Mail failed to give looked like none.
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
				set fullName to ""
				set nameGiven to "not-given"
				try
					set fullName to full name of a
					if fullName is missing value then set fullName to ""
					set nameGiven to "given"
				end try
				set out to out & (id of a) & tab & (name of a) & tab & (enabled of a) & tab & addrs & tab & typeName & tab & nameGiven & tab & fullName & linefeed
			end repeat
		end tell
	end timeout
	return out
end run
