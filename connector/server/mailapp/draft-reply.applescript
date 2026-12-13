-- The mailbox, by the name of its path, in its account (an empty account means "On My Mac").
on theBox(accountId, boxPath)
	tell application "Mail"
		if accountId is "" then return mailbox boxPath
		return mailbox boxPath of account id accountId
	end tell
end theBox

-- The message, by its number in that mailbox, and only if it is the message the connector means. It is asked for
-- directly first; if Mail does not accept that form, by looking for it among the messages of the mailbox.
-- Then Mail's own identifier of the message (its Message-ID) must be the one the connector expects. A message
-- that has none is told by its subject and by the time it was received. On any difference this stops with
-- MAILFILES-NOT-SAME and nothing is done to any message; what Mail gave follows that word (1.1.1).
on theMessage(accountId, boxPath, msgNumber, wantId, wantSubject, secondsAgo)
	set b to my theBox(accountId, boxPath)
	tell application "Mail"
		try
			set m to «class mssg» id msgNumber of b
			get id of m
		on error
			set m to first message of b whose id is msgNumber
		end try
		set gotNum to ""
		try
			set gotNum to id of m
		end try
		set gotId to ""
		try
			set gotId to message id of m
		end try
		if gotId is missing value then set gotId to ""
		set gotSubject to subject of m
		if gotSubject is missing value then set gotSubject to ""
		set gotAge to (current date) - (date received of m)
	end tell
	-- (1.1.1, finding 26) When Mail's answer for the Message-ID differs, the message's own header is read: the message
	-- is the one meant only if that header holds the expected Message-ID, letter for letter. The script says so on
	-- its second channel, and the connector writes it into its log.
	considering case
		set differs to (wantId is not "" and (my bare(gotId)) is not (my bare(wantId)))
	end considering
	if differs then
		set fromHeader to my headerId(m)
		considering case
			set headerSays to (fromHeader is not "" and (my bare(fromHeader)) is (my bare(wantId)))
		end considering
		if headerSays then
			log "MAILFILES-SAME-BY-HEADER" & tab & gotId
			set gotId to fromHeader
		end if
	end if
	if not (my sameMessage(gotId, gotSubject, gotAge, wantId, wantSubject, secondsAgo)) then error "MAILFILES-NOT-SAME" & my gave(gotNum, gotId, gotSubject, gotAge) number 9001
	return m
end theMessage

-- Is what Mail holds (identifier, subject, seconds since it was received) the message that is expected?
-- With an expected identifier: the identifiers must be the same, letter for letter. Without one: the subject must
-- be the same, letter for letter, and the time of receipt within two minutes.
on sameMessage(gotId, gotSubject, gotAge, wantId, wantSubject, secondsAgo)
	considering case
		if wantId is not "" then return ((my bare(gotId)) is (my bare(wantId)))
		if (gotSubject as text) is not wantSubject then return false
	end considering
	set drift to gotAge - secondsAgo
	if drift < 0 then set drift to -drift
	return (drift is less than or equal to 120)
end sameMessage

-- An identifier without the angle brackets some programs put around it.
on bare(t)
	set t to t as text
	if (length of t) > 1 and t starts with "<" then set t to text 2 thru -1 of t
	if (length of t) > 1 and t ends with ">" then set t to text 1 thru -2 of t
	return t
end bare

-- (1.1.1) What Mail gave, put after the word of a refusal, so that the connector can write both sides into its log:
-- the number Mail gives the message it found, its Message-ID, its subject, and the seconds since it was received.
-- It only reports: the comparison above is not changed by it.
on gave(gotNum, gotId, gotSubject, gotAge)
	return tab & gotNum & tab & gotId & tab & gotSubject & tab & gotAge
end gave

-- (1.1.1, finding 26) The Message-ID written in the message's own header, as Mail holds it. For some forwards written
-- in Outlook, Mail answers the Message-ID of the forwarded message, while the header and Mail's index hold the
-- forward's. "" when Mail gives no header. Reads only: the header Mail already has, not the source.
on headerId(m)
	set headText to ""
	try
		tell application "Mail" to set headText to all headers of m
	end try
	if headText is missing value then return ""
	return my idFromHeader(headText as text)
end headerId

-- The value of the one line named Message-ID in a header (with the next line when the value is folded onto it), or
-- "" when there is not exactly one such line. Asks nothing of Mail.
on idFromHeader(headText)
	set headLines to paragraphs of headText
	set found to {}
	repeat with k from 1 to count of headLines
		set oneLine to (item k of headLines) as text
		if oneLine starts with "message-id:" then
			set oneValue to ""
			if (length of oneLine) > 11 then set oneValue to text 12 thru -1 of oneLine
			if (my trimmed(oneValue)) is "" and k < (count of headLines) then set oneValue to (item (k + 1) of headLines) as text
			set end of found to my trimmed(oneValue)
		end if
	end repeat
	if (count of found) is not 1 then return ""
	return item 1 of found
end idFromHeader

-- A text without the blanks and tabs at its two ends.
on trimmed(t)
	set t to t as text
	repeat while t starts with " " or t starts with tab
		if (length of t) is 1 then return ""
		set t to text 2 thru -1 of t
	end repeat
	repeat while t ends with " " or t ends with tab
		if (length of t) is 1 then return ""
		set t to text 1 thru -2 of t
	end repeat
	return t
end trimmed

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

-- A reply to a message, as a draft left in Drafts. Mail makes the reply (so that it stays in the thread and goes
-- to the right people); the text, with the original quoted below it, is the one given here. Nothing is sent.
-- Arguments: account, mailbox, number, expected Message-ID, expected subject, seconds since it was received,
-- then "all" or "one", file holding the text, typeface, size, then the entries.
on run argv
	set bodyText to read (POSIX file (item 8 of argv)) as «class utf8»
	set entries to {}
	if (count of argv) > 10 then set entries to items 11 thru -1 of argv
	with timeout of 90 seconds
		set orig to my theMessage(item 1 of argv, item 2 of argv, (item 3 of argv) as integer, item 4 of argv, item 5 of argv, (item 6 of argv) as number)
		tell application "Mail"
			if (item 7 of argv) is "all" then
				set m to reply orig opening window false with reply to all
			else
				set m to reply orig opening window false without reply to all
			end if
			set content of m to bodyText
		end tell
		set notes to my fill(m, entries, item 9 of argv, (item 10 of argv) as integer)
		tell application "Mail"
			save m
			set n to id of m
			set s to subject of m
		end tell
	end timeout
	return "draft" & tab & n & tab & notes & tab & s
end run
