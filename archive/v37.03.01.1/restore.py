#!/usr/bin/env python3
from pathlib import Path
import base64,hashlib,re,subprocess,sys,tempfile,zlib
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def check(data,digest):
    assert hashlib.sha256(data).hexdigest()==digest
subprocess.run([sys.executable,str(ROOT/'scripts/build-v37.03.01.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_03_01_TEST.html').read_bytes()
check(raw,'cdfdbad265f7b5892c21e991e80080d44fe253b3b2bcd39aabb74b8c83fdd92a')
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw)
assert m
with tempfile.TemporaryDirectory() as tmp:
    p=Path(tmp)
    (p/'inner.bin').write_bytes(base64.b64decode(m.group(1),validate=True))
    (p/'outer.bin').write_bytes(raw[:m.start(1)]+raw[m.end(1):])
    for name in ('inner','outer'):
        patch=zlib.decompress(base64.b64decode((HERE/(name+'.patch.b64')).read_text().strip(),validate=True))
        subprocess.run(['git','apply','-p2','-'],cwd=p,input=patch,check=True)
    inner=(p/'inner.bin').read_bytes()
    outer=(p/'outer.bin').read_bytes()
check(inner,'a449cef2ac2d7acbd7ec4c57a310b5964520c2df6a2a58ffcccabe0e71a1386c')
check(outer,'900e68f6a052e0eab5bdb2b46b57684e786b1d9571c7e55db1c5d0a239aeaf3d')
assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(inner),1)
check(result,'5a556339b2730c986c18e6024ee20e2824f7cf5006d77886be241e37bc5d2b53')
assert len(result)==12084867
out=ROOT/'dist/POKADUEL_V37_03_01_1_TEST.html'
out.write_bytes(result)
print('Exact stable client verified:',out)
