#!/usr/bin/env python3
"""Restore the exact validated V37.03.02.2 TEST client. No deployment."""
import base64, hashlib, pathlib, re, subprocess, sys, tempfile, zlib
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def check(data,digest):
    actual=hashlib.sha256(data).hexdigest()
    if actual!=digest: raise RuntimeError("SHA256 mismatch: "+actual)
subprocess.run([sys.executable,str(ROOT/'scripts/build-v37.03.02.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_03_02_TEST.html').read_bytes()
check(raw,'0868fef07b23fe82cfcba8ad963a0a0a3b6597222e76cd9599938596a0452f4f')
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
check(parts['inner'],'4cd7f792cc082fedd9c110f5449edc85e67235661be83c4a248e8bdfc8dc76b1')
check(parts['outer'],'52ea26b131ed396a549dde4f884a8d2ef870e3b7b4b1d3551f10538599cce8ee')
assert parts['outer'].count(marker)==1
result=parts['outer'].replace(marker,marker+base64.b64encode(parts['inner']),1)
check(result,'2e26938fd83fc0b16db6affa8b0f0fe48462044c3ffc7ce3dda557314c5dc61c')
assert len(result)==12254298
out=ROOT/'dist/POKADUEL_V37_03_02_2_TEST.html'
out.write_bytes(result)
print('Verified exact stable TEST client:',out)
