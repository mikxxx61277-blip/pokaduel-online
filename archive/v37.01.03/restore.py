#!/usr/bin/env python3
"""Restore exact V37.01.03 TEST client; never deploy."""
import base64, hashlib, pathlib, re, subprocess, sys, zlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
HERE=pathlib.Path(__file__).resolve().parent
def verify(data, expected):
    actual=hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise SystemExit("SHA-256 mismatch: "+actual)
def apply_delta(source, name, compressed_sha, target_sha):
    comp=base64.b64decode((HERE/(name+'.delta.b64')).read_text().strip(),validate=True)
    verify(comp,compressed_sha)
    d=zlib.decompress(comp)
    i=0
    def size():
        nonlocal i
        n=shift=0
        while True:
            c=d[i]; i+=1
            n|=(c&127)<<shift
            if not c&128: return n
            shift+=7
    assert size()==len(source)
    target_size=size()
    out=bytearray()
    while i<len(d):
        c=d[i];i+=1
        if c&128:
            offset=n=0
            for bit in range(4):
                if c&(1<<bit): offset|=d[i]<<(8*bit);i+=1
            for bit in range(3):
                if c&(1<<(bit+4)): n|=d[i]<<(8*bit);i+=1
            if n==0: n=65536
            assert offset+n<=len(source)
            out.extend(source[offset:offset+n])
        elif c:
            out.extend(d[i:i+c]);i+=c
        else: raise ValueError('invalid delta')
    assert len(out)==target_size
    verify(out,target_sha)
    return bytes(out)
subprocess.run([sys.executable,str(ROOT/'scripts/build-v37.01.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_01_TEST.html').read_bytes()
verify(raw,'739b5303e92976794bf237967507c7f1d9fda78dc15530e4c5a3fee8539469ba')
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script></body></html>\n',raw)
if not m: raise SystemExit('Missing game source')
outer=apply_delta(raw[:m.start(1)]+raw[m.end(1):],'outer','6312bf9620cca1265ffe902e4d87f204f1a1d780e0fa31f61de933cbe2d44a05','93785c79ae898bf0552fb91928f058d9a6b50316d644cded214738fd85c5c91e')
inner=apply_delta(base64.b64decode(m.group(1),validate=True),'inner','12606c870606cc2bc9e1af71b37522204b37bc72f1895b705c43069e8820f753','f036789adf717205fe290c6c6f902357ccf99a4b9e037b589e51d183702b4722')
assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(inner),1)
verify(result,'58059fc036b5283619e6d26352aa05b4678193126400e0b808e2fdc876e0072a')
assert len(result)==12030960
out=ROOT/'dist/POKADUEL_V37_01_03_TEST.html'
out.write_bytes(result)
print('Verified exact user-validated client:',out)
