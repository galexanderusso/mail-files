# Security

If you find a security problem in Mail Files, please do not open a public issue.

Report it privately instead: on the page of this project on GitHub, open the "Security" tab and choose
"Report a vulnerability". Only the maintainer sees such a report.

Please say which version you use, what you did and what happened. Reports are answered as time allows.

The connector reads the mail that Apple Mail keeps on the Mac and cannot send mail. It connects to a mail server only
for an account whose credential you have set, and then only to the hosts listed in the README. A report is especially
welcome on anything that would let it send a message, write to Mail's own store, change, move or delete without the
click on the Mac, reach a folder closed to it, let an attached document do more than be read, show a credential, connect
to any other host, or send anything anywhere else.

Only the latest release is supported.
