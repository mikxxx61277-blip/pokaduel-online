#!/usr/bin/env python3
"""Rebuild exact V37.04.02 TEST from the verified V37.04.01 HTML. No deployment."""
import base64,gzip,hashlib,json,re,sys
from pathlib import Path
src,out=map(Path,sys.argv[1:3])
raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=="3914a8e77c910f88f5b40dc795acbc5104ac241fb04ba62d43144cac6299db13", "Expected exact prior TEST client"
encoded=(Path(__file__).parent/"delta.b64").read_text().strip()
assert hashlib.sha256(encoded.encode()).hexdigest()=="d25572ad17aed10b141a3a2af53559dc312594717c470b72ca6293b827305e6c"
m=re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>',raw)
assert m
parts=[base64.b64decode(m[2],validate=True).decode(),(raw[:m.start(2)]+raw[m.end(2):]).decode()]
patch=json.loads(gzip.decompress(base64.b64decode(encoded,validate=True)))
assert len(patch)==2
for i in range(2):
    lines=parts[i].replace("37.04.01","37.04.02").splitlines(keepends=True)
    for a,b,new in reversed(patch[i]): lines[a:b]=[new]
    parts[i]="".join(lines)
marker='<script id="pd3408-game-source" type="application/octet-stream">'
assert parts[1].count(marker)==1
result=parts[1].replace(marker,marker+base64.b64encode(parts[0].encode()).decode(),1).encode()
assert hashlib.sha256(result).hexdigest()=="ae225bf0776b6b6f6fcd8bfa1c971d6cd1fcae3cd73b72638bbd6f1fc565ccdd"
out.parent.mkdir(parents=True,exist_ok=True)
out.write_bytes(result)
print("Verified exact V37.04.02 TEST:",out)
