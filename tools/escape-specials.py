# Rewrites characters that are invisible or easily lost (combining accents, no-break spaces, long dashes, the
# replacement mark) as \uXXXX escapes in the connector's program files, so that the source shows what it holds.
#   python3 tools/escape-specials.py            rewrites connector/server/**/*.js in place and lists what changed
import sys, pathlib, unicodedata
root = pathlib.Path(__file__).resolve().parent.parent / 'connector' / 'server'
def special(ch):
    o = ord(ch)
    if ch in '\n\t\r': return False
    if o < 0x20 or o == 0x7f: return True
    if o < 0x80: return False
    cat = unicodedata.category(ch)
    # ('Cn', a character the Unicode tables of this Python do not know yet, is left alone: which those are depends on
    # the version of Python that runs this, and a build must not change because another Python ran it. Seen with
    # U+FDFF in lib/bidi.js: unknown to Python 3.9, a symbol to Python 3.13.)
    return cat in ('Mn', 'Mc', 'Me', 'Cf', 'Cc', 'Zs', 'Zl', 'Zp', 'Co') or o in (0x2013, 0x2014, 0xFFFD)
changed = 0
for f in sorted(root.rglob('*.js')):
    s = f.read_text(encoding='utf-8')
    out = ''.join(('\\u%04x' % ord(c)) if special(c) and ord(c) <= 0xFFFF else c for c in s)
    if out != s:
        f.write_text(out, encoding='utf-8'); changed += 1; print('escaped in', f.relative_to(root))
print(changed, 'file(s) rewritten')
