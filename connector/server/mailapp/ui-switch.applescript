-- Whether this program may read and press the windows of other programs (macOS Privacy & Security, the switch for
-- "Claude Helper (Plugin)"). One harmless question to System Events: it reads nothing of any window.
on run argv
	tell application "System Events"
		set allowed to UI elements enabled
	end tell
	if allowed then return "on"
	return "off"
end run
