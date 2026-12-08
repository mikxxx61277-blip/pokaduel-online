#!/usr/bin/env python3
"""Restore exact V37.03.03.2 stable TEST client; never deploy."""
import base64, hashlib, pathlib, re, subprocess, sys, tempfile, zlib
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def check(data,digest):
    actual=hashlib.sha256(data).hexdigest()
    if actual!=digest: raise RuntimeError("SHA256 mismatch: "+actual)
subprocess.run([sys.executable,str(ROOT/'scripts/build-v37.03.03.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_03_03_TEST.html').read_bytes()
check(raw,'92b30b93303d39a996f583195c8607f20834926675501b61a8156d0a8c5fbd7b')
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
check(parts['inner'],'c7925891cd50ff8bda95ec7b234c16227edfbf7a601800c8313dab71f35b441e')
check(parts['outer'],'d444e7cbe545a12af9392c9e4d7fefe7ffa42cac26611ad83c60cfae426e8ff6')
assert parts['outer'].count(marker)==1
result=parts['outer'].replace(marker,marker+base64.b64encode(parts['inner']),1)
check(result,'34627d3c7134a26bcdf4166af4165dbb03fb818a6feacf70cd156ef6f8211515')
assert len(result)==12298806
out=ROOT/'dist/POKADUEL_V37_03_03_2_TEST.html'
out.write_bytes(result)
print('Verified exact stable TEST client:',out)
