# Backend package
import sys

# Windows consoles default to a legacy code page (e.g. cp1252); a log line with a character like "→"
# would raise UnicodeEncodeError and abort GSI processing mid-way. Never let logging crash the app.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass
