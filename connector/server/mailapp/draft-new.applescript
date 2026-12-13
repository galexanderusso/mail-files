
-- Recipients, typeface and attached files of a draft. Entries are "to:address<tab>name", "cc:...", "bcc:...", "file:/path".
on fill(m, entries, fontName, fontSize)
	set notes to ""
	tell application "Mail"
		tell m
			repeat with e in entries
				set e to e as text
				set AppleScript's text item delimiters to ":"
				set entryKind to text item 1 of e
				set AppleScript's text item delimiters to ""
				set entryRest to text ((length of entryKind) + 2) thru -1 of e
				if entryKind is "to" or entryKind is "cc" or entryKind is "bcc" then
					set AppleScript's text item delimiters to tab
					set addr to text item 1 of entryRest
					set nm to ""
					if (count of text items of entryRest) > 1 then set nm to text item 2 of entryRest
					set AppleScript's text item delimiters to ""
					if entryKind is "to" then
						if nm is "" then
							make new to recipient at end of to recipients with properties {address:addr}
						else
							make new to recipient at end of to recipients with properties {address:addr, name:nm}
						end if
					else if entryKind is "cc" then
						if nm is "" then
							make new cc recipient at end of cc recipients with properties {address:addr}
						else
							make new cc recipient at end of cc recipients with properties {address:addr, name:nm}
						end if
					else
						if nm is "" then
							make new bcc recipient at end of bcc recipients with properties {address:addr}
						else
							make new bcc recipient at end of bcc recipients with properties {address:addr, name:nm}
						end if
					end if
				end if
			end repeat
			-- No signature is added by the connector.
			try
				set message signature to missing value
			on error
				set notes to notes & "signature-not-cleared "
			end try
			try
				set font of content to fontName
				set size of content to fontSize
			on error
				set notes to notes & "font-not-set "
			end try
			repeat with e in entries
				set e to e as text
				if e starts with "file:" then
					set p to text 6 thru -1 of e
					make new attachment with properties {file name:(POSIX file p)} at after the last paragraph of content
				end if
			end repeat
		end tell
	end tell
	-- (1.1.0) Mail takes a file in a moment after it has been handed over: a draft saved at once was seen to lack
	-- some of its files, and once its recipient as well (30 November 2026, on an Exchange account). So the draft is
	-- saved only when Mail holds as many files and recipients as it was handed, or after 15 seconds.
	set wantFiles to 0
	set wantPeople to 0
	repeat with e in entries
		set e to e as text
		if e starts with "file:" then set wantFiles to wantFiles + 1
		if e starts with "to:" or e starts with "cc:" or e starts with "bcc:" then set wantPeople to wantPeople + 1
	end repeat
	if not (my holds(m, wantFiles, wantPeople, 15)) then set notes to notes & "not-held-before-saving "
	return notes
end fill

-- (1.1.0) Does Mail hold, in the message, at least as many attached files and recipients as it was handed? Asked
-- again every 0.3 seconds, for at most the seconds given. Reads only.
on holds(m, wantFiles, wantPeople, secs)
	set waited to 0
	repeat
		set nFiles to -1
		set nPeople to -1
		try
			tell application "Mail"
				set nFiles to count of attachments of content of m
				set nPeople to (count of to recipients of m) + (count of cc recipients of m) + (count of bcc recipients of m)
			end tell
		end try
		if nFiles is greater than or equal to wantFiles and nPeople is greater than or equal to wantPeople then return true
		if waited is greater than or equal to secs then return false
		delay 0.3
		set waited to waited + 0.3
	end repeat
end holds

-- A new draft, left in Drafts. Nothing is sent: this script holds no such request.
-- Arguments: account, from address (or empty), subject, file holding the text, typeface, size, then the entries.
on run argv
	set accountId to item 1 of argv
	set fromAddr to item 2 of argv
	set subj to item 3 of argv
	set bodyText to read (POSIX file (item 4 of argv)) as «class utf8»
	set entries to {}
	if (count of argv) > 6 then set entries to items 7 thru -1 of argv
	with timeout of 90 seconds
		tell application "Mail"
			set acc to account id accountId
			if fromAddr is "" then set fromAddr to item 1 of (get email addresses of acc)
			set fullName to ""
			try
				set fullName to full name of acc
			end try
			if fullName is missing value or fullName is "" then
				set senderText to fromAddr
			else
				set senderText to fullName & " <" & fromAddr & ">"
			end if
			set m to make new outgoing message with properties {subject:subj, content:bodyText, visible:false, sender:senderText}
		end tell
		set notes to my fill(m, entries, item 5 of argv, (item 6 of argv) as integer)
		tell application "Mail"
			save m
			set n to id of m
		end tell
	end timeout
	return "draft" & tab & n & tab & notes
end run
