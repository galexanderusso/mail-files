-- Mail's windows by Mail's own scripting, which also counts windows on other desktops: how many are shown, how many
-- are minimised, and how many of the shown ones are main windows (message viewers). Windows that Mail keeps but
-- does not show are left out. Reads only.
on run argv
	set shownCount to 0
	set smallCount to 0
	set viewerCount to 0
	with timeout of 15 seconds
		tell application "Mail"
			repeat with w in windows
				set isSmall to false
				try
					set isSmall to miniaturized of w
				end try
				if isSmall then
					set smallCount to smallCount + 1
				else if visible of w then
					set shownCount to shownCount + 1
				end if
			end repeat
			repeat with v in message viewers
				try
					set vw to window of v
					if (visible of vw) and not (miniaturized of vw) then set viewerCount to viewerCount + 1
				end try
			end repeat
		end tell
	end timeout
	return (shownCount as text) & tab & (smallCount as text) & tab & (viewerCount as text)
end run
