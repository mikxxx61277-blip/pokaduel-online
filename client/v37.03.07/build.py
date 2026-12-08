#!/usr/bin/env python3
"""Build a version-label-only recovery test client from the validated base."""
import base64, hashlib, re, sys
from pathlib import Path
src, out = map(Path, sys.argv[1:3])
raw = src.read_bytes()
assert hashlib.sha256(raw).hexdigest() == "b4d9fe6b12eac6c10b153dd701a57356eac6928640e8b8bb5052c40ce2b98ff5"
m = re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>', raw)
assert m
inner = base64.b64decode(m[2], validate=True)
assert inner.count(b'37.03.06.1') == 2
out.write_bytes((raw[:m.start(2)] + base64.b64encode(inner.replace(b'37.03.06.1', b'37.03.07')) + raw[m.end(2):]).replace(b'37.03.06.1', b'37.03.07'))
assert hashlib.sha256(out.read_bytes()).hexdigest() == "3b3384ffa1090d6e51a1c8c56541ad57258cb2ca3f49414d800d598a4a7f73fa"
