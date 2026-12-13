-- (1.3.0) The texts and the names of the buttons of Mail's question after "Delete Mailbox": the sheet on window N
-- ("sheet" N) or window N itself ("window" N). Texts directly in it and in its groups. Reads only. The body is the
-- trial's question-texts, unchanged.
on run argv
	set formKind to item 1 of argv
	set w to (item 2 of argv) as integer
	set out to {}
	tell application "System Events"
		tell process "Mail"
			if formKind is "sheet" then
				if not (exists sheet 1 of window w) then return "no window"
				set f to sheet 1 of window w
			else
				if not (exists window w) then return "no window"
				set f to window w
			end if
			repeat with t in static texts of f
				try
					set end of out to "text" & tab & ((value of t) as text)
				end try
			end repeat
			repeat with g in groups of f
				repeat with t in static texts of g
					try
						set end of out to "text" & tab & ((value of t) as text)
					end try
				end repeat
			end repeat
			repeat with b in buttons of f
				try
					set end of out to "button" & tab & ((name of b) as text)
				end try
			end repeat
		end tell
	end tell
	set AppleScript's text item delimiters to linefeed
	return out as text
end run
