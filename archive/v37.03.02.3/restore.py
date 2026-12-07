#!/usr/bin/env python3
"""Restore exact V37.03.02.3 stable TEST client; never deploy."""
import base64, hashlib, pathlib, re, subprocess, sys, tempfile, zlib
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def check(data,digest):
    actual=hashlib.sha256(data).hexdigest()
    if actual!=digest: raise RuntimeError("SHA256 mismatch: "+actual)
subprocess.run([sys.executable,str(ROOT/'archive/v37.03.02.2/restore.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_03_02_2_TEST.html').read_bytes()
check(raw,'2e26938fd83fc0b16db6affa8b0f0fe48462044c3ffc7ce3dda557314c5dc61c')
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw)
if not m: raise RuntimeError("Missing embedded client")
inner=base64.b64decode(m.group(1),validate=True)
check(inner,'4cd7f792cc082fedd9c110f5449edc85e67235661be83c4a248e8bdfc8dc76b1')
with tempfile.TemporaryDirectory() as tmp:
    p=pathlib.Path(tmp)
    (p/'part.bin').write_bytes(raw[:m.start(1)]+raw[m.end(1):])
    patch=zlib.decompress(base64.b64decode((HERE/'outer.patch.b64').read_text().strip(),validate=True))
    subprocess.run(['git','apply','--binary','-'],cwd=p,input=patch,check=True)
    outer=(p/'part.bin').read_bytes()
check(outer,'ae98f90a451dea1d8832e5c40d76bd8456aa7cc261444ef27eabf90979c57b8b')
assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(inner),1)
check(result,'d70b9fd114c659ae8bf409e7013d03abc2dbdcd045e38489d9437a823a3f2e4b')
assert len(result)==12264424
out=ROOT/'dist/POKADUEL_V37_03_02_3_TEST.html'
out.write_bytes(result)
print('Verified exact stable TEST client:',out)
