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

-- (1.1.0) Asks Mail for one message's source, so that Mail brings down from the server a message it has not
-- downloaded, or not in full. Only the length of the source is returned, never its text. Seen on 30 November 2026:
-- Mail then keeps the whole message on this Mac, attachments included, and its read mark and flag stay as they were.
-- The read mark and the flag are returned as they were before and after, so that the connector can see it so.
-- Nothing is changed by this script.
-- Arguments: account, mailbox, number, expected Message-ID, expected subject, seconds since it was received.
on run argv
	with timeout of 50 seconds
		set m to my theMessage(item 1 of argv, item 2 of argv, (item 3 of argv) as integer, item 4 of argv, item 5 of argv, (item 6 of argv) as number)
		tell application "Mail"
			set readBefore to read status of m
			set flagBefore to flagged status of m
			set src to source of m
			set readAfter to read status of m
			set flagAfter to flagged status of m
		end tell
	end timeout
	set n to count of src
	set src to ""
	return "fetched" & tab & n & tab & readBefore & tab & readAfter & tab & flagBefore & tab & flagAfter
end run
