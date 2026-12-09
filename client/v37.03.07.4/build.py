#!/usr/bin/env python3
"""Rebuild exact release HTML from prior verified artifact. No account data."""
import base64,gzip,hashlib,json,re,sys
from pathlib import Path
src,out=map(Path,sys.argv[1:3])
raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=="b3e0c2b9fe20f5e46aad1deadadbf0c9b210fb25728680a4de0a4aaffb9cca76"
encoded=(Path(__file__).parent/"delta.b64").read_text().strip()
assert hashlib.sha256(encoded.encode()).hexdigest()=="9a70e23d25085f0e2aa1f6c712c3c20b10c646d2ccbdfa6c4988e4989708a037"
m=re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>',raw)
assert m
lines=base64.b64decode(m[2],validate=True).decode("utf-8").splitlines(keepends=True)
for i,j,new in reversed(json.loads(gzip.decompress(base64.b64decode(encoded,validate=True)))): lines[i:j]=[new]
result=(raw[:m.start(2)]+base64.b64encode("".join(lines).encode())+raw[m.end(2):]).replace(b"37.03.07.3",b"37.03.07.4")
assert hashlib.sha256(result).hexdigest()=="c73e8bb2b7944102b5c671c89b4c5555f7777e431edcbc96b05f1656e6807717"
out.write_bytes(result)
