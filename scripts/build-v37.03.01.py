#!/usr/bin/env python3
from pathlib import Path
import hashlib, re, subprocess, sys
root=Path(__file__).resolve().parents[1]
def sha(data): return hashlib.sha256(data).hexdigest()
subprocess.run([sys.executable,str(root/'archive/v37.02/restore.py')],check=True)
s=(root/'dist/POKADUEL_V37_02_TEST.html').read_bytes()
assert sha(s)=='23c1bc37806ca66828488de88e7e7e0168f925ea0a73167da10931ebc2f4318d'
js=(root/'client/social-v370301.js').read_bytes()
css=(root/'client/social-v370301.css').read_bytes()
assert sha(js)=='997c29fb7ccc13e5adf7dd97eafdacbc7d044f8a809c539c965a5bd556ccd377'
assert sha(css)=='defc859eff14d36d7c91c3042d192208aceb80724159c9bafb246247af43b3f3'
marker=b'\n</script>\n<script type="text/plain" id="privateRenderer">'
assert s.count(marker)==1 and b'</script' not in js.lower()
s=s.replace(marker,b'\n'+js+marker,1)
outer=b'<html lang="fr" data-pokaduel-build="37.02"><head><meta charset="utf-8">'
assert s.count(outer)==1
s=s.replace(outer,outer.replace(b'37.02',b'37.03.01')+b'<style>'+css+b'</style>',1)
m=re.search(rb'<title>[^<]+</title>',s)
assert m
s=s[:m.start()]+b'<title>POKADUEL V37.03.01 TEST</title>'+s[m.end():]
assert sha(s)=='cdfdbad265f7b5892c21e991e80080d44fe253b3b2bcd39aabb74b8c83fdd92a'
out=root/'dist/POKADUEL_V37_03_01_TEST.html'
out.write_bytes(s)
print(out, len(s),sha(s))
