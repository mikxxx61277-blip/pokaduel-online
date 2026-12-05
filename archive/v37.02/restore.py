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
subprocess.run([sys.executable,str(ROOT/'archive/v37.01.03/restore.py')],check=True)
raw=(ROOT/'dist/POKADUEL_V37_01_03_TEST.html').read_bytes()
verify(raw,'58059fc036b5283619e6d26352aa05b4678193126400e0b808e2fdc876e0072a')
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw)
if not m: raise SystemExit('Missing game source')
outer=apply_delta(raw[:m.start(1)]+raw[m.end(1):],'outer','fbbbe326bf807cf5b96fe0ac95b515d13c6390ee7813cbabb424fd6c1f4a1e28','e5ee51d94a06e403f37c99d87faf96cc38c7c6918932adb868d2ebcd4db91367')
inner=apply_delta(base64.b64decode(m.group(1),validate=True),'inner','fe35b430a3272f38d9b94d9c6ca79ac9aa103c0f5255de66e864eb4bc45aa2b3','8ff88af4b02b2a33ca87d376c8421fb83b9e353b048b896fb02257f20b26f2e9')
assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(inner),1)
verify(result,'23c1bc37806ca66828488de88e7e7e0168f925ea0a73167da10931ebc2f4318d')
assert len(result)==12047826
out=ROOT/'dist/POKADUEL_V37_02_TEST.html'
out.write_bytes(result)
print('Verified exact user-validated client:',out)
