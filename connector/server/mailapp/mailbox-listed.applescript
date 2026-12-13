-- Does Mail show these mailboxes of one account? A question that only reads: for each name given, "true" when Mail
-- shows a mailbox of that name in the account, "false" when it does not. Changes nothing.
-- (1.1.0, finding 23: a folder deleted on the Exchange server leaves its entry in Mail's index, but Mail no longer
-- shows it; a mailbox made on this Mac only is shown by Mail. Seen so on 30 November 2026.)
-- Arguments: the account's identifier, then one or more mailbox names (with their path).
on run argv
	set accountId to item 1 of argv
	set out to ""
	with timeout of 15 seconds
		tell application "Mail"
			set acct to account id accountId
			repeat with i from 2 to count of argv
				set boxName to item i of argv
				set out to out & boxName & tab & ((exists mailbox boxName of acct) as text) & linefeed
			end repeat
		end tell
	end timeout
	return out
end run
