-- Is Mail answering? A small question with a short time limit. Changes nothing.
-- Mail is asked how many accounts it has: an answer to that says that Mail is there and answering. It is also
-- asked how much background work it has under way. Mail on macOS 27.2 does not answer that second question (it
-- gives an error of its own, -10000); the answer then holds a question mark in the place of that number, and the
-- connector goes on without it. Only a Mail that runs out of time on it is still taken as not answering.
on run argv
	set b to "?"
	with timeout of 8 seconds
		tell application "Mail"
			set n to count of accounts
			try
				set b to background activity count
			on error errText number errNum
				if errNum is -1712 then error errText number errNum
				set b to "?"
			end try
		end tell
	end timeout
	return "ok" & tab & n & tab & b
end run
