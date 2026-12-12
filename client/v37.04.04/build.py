#!/usr/bin/env python3
"""Exact V37.04.04 TEST rebuild from the verified V37.04.03 HTML; no deployment."""
import base64,gzip,hashlib,json,re,sys
from pathlib import Path
src,out=map(Path,sys.argv[1:3])
raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=="9b892989b73a4e97187705ead8bb497f5b7da3dbecfe0bf6eb21f47c3dd79a31"
encoded=(Path(__file__).parent/"delta.b64").read_text().strip()
assert hashlib.sha256(encoded.encode()).hexdigest()=="52023aac1410d0807b818008efcdd9a8a8f7b3f1199553432fcbfc91d3911982"
m=re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>',raw)
assert m
parts=[base64.b64decode(m[2],validate=True).decode(),(raw[:m.start(2)]+raw[m.end(2):]).decode()]
patch=json.loads(gzip.decompress(base64.b64decode(encoded,validate=True)))
assert len(patch)==2
for i in range(2):
    lines=parts[i].replace("37.04.03","37.04.04").splitlines(keepends=True)
    for a,b,new in reversed(patch[i]): lines[a:b]=[new]
    parts[i]="".join(lines)
marker=m[1].decode();assert parts[1].count(marker)==1
result=parts[1].replace(marker,marker+base64.b64encode(parts[0].encode()).decode(),1).encode()
assert hashlib.sha256(result).hexdigest()=="e6216c7e7b4b998ddde935c98241128aa8a6e16ea6bfb0340e92f45b459d8440"
out.parent.mkdir(parents=True,exist_ok=True)
out.write_bytes(result)
print("Verified exact V37.04.04 TEST:",out)
