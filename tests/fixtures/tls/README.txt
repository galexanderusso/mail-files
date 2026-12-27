Made-up certificates and keys for the stand-in servers of the suites (1.4.0). They protect nothing and open nothing:
the connector trusts them only when the test setting MAILFILES_TEST_CA names them, which it ignores on the real store.
servers.crt names the five hosts of lib/net.js and localhost, so that the stand-ins pass the same check of the name as
the real servers; wrong.crt names another host, for the check that such a certificate is refused.
Made on 12 December 2026 with OpenSSL 3.6.3 (valid for 20 years), servers.crt again on 17 December 2026 with the same key,
for the fifth host (1.5.0), and on 18 December 2026 with the same key, for the fifth host as it is now (1.5.0-rc.2):
  openssl req -x509 -newkey rsa:2048 -nodes -keyout servers.key -out servers.crt -days 7300 \
    -subj "/CN=Mail Files test servers (made up)" \
    -addext "subjectAltName=DNS:imap.mail.me.com,DNS:imap.gmail.com,DNS:graph.microsoft.com,DNS:login.microsoftonline.com,DNS:outlook.office365.com,DNS:localhost" \
    -addext "basicConstraints=critical,CA:TRUE"
  (wrong.crt the same, with "DNS:other.example")
