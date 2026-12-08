#!/usr/bin/env python3
"""Restore exact V37.03.03.3 stable TEST client; never deploy."""
import base64, hashlib, pathlib, re, subprocess, sys, tempfile, zlib
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def check(data,digest):
    actual=hashlib.sha256(data).hexdigest()
    if actual!=digest: raise RuntimeError("SHA256 mismatch: "+actual)
subprocess.run([sys.executable,str(ROOT/'archive/v37.03.03.2/restore.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_03_03_2_TEST.html').read_bytes()
check(raw,'34627d3c7134a26bcdf4166af4165dbb03fb818a6feacf70cd156ef6f8211515')
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw)
if not m: raise RuntimeError("Missing embedded client")
parts={'inner':base64.b64decode(m.group(1),validate=True),'outer':raw[:m.start(1)]+raw[m.end(1):]}
for name in parts:
    with tempfile.TemporaryDirectory() as tmp:
        p=pathlib.Path(tmp)
        (p/'part.bin').write_bytes(parts[name])
        patch=zlib.decompress(base64.b64decode((HERE/(name+'.patch.b64')).read_text().strip(),validate=True))
        subprocess.run(['git','apply','--binary','-'],cwd=p,input=patch,check=True)
        parts[name]=(p/'part.bin').read_bytes()
check(parts['inner'],'e28e0d086c902c6e468d048ab5fc5ec27c80c856f7c3c2ecf87c6a3c79b54927')
check(parts['outer'],'f376e30b21ce277219e92f7a42de8f83253ce6ae6ac3e614cb0c8b590eeb5da7')
assert parts['outer'].count(marker)==1
result=parts['outer'].replace(marker,marker+base64.b64encode(parts['inner']),1)
check(result,'1f39199a264ab3376e9cc6f5baa679a33bb038228a87294b89868f4a0f58792f')
assert len(result)==12304423
out=ROOT/'dist/POKADUEL_V37_03_03_3_TEST.html'
out.write_bytes(result)
print('Verified exact stable TEST client:',out)
