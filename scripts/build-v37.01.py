#!/usr/bin/env python3
"""Build a V37.01 TEST candidate from the immutable, verified archive."""
from pathlib import Path
import hashlib, json
ROOT=Path(__file__).resolve().parents[1]
ARCHIVE=ROOT/'archive'/'v37.00.32'
manifest=json.loads((ARCHIVE/'manifest.json').read_text(encoding='utf-8'))
parts=[]
for item in manifest['parts']:
    data=(ARCHIVE/item['path']).read_bytes()
    assert len(data)==item['bytes'],item['path']
    assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==item['git_blob_sha1'],item['path']
    parts.append(data)
source=b''.join(parts)
assert len(source)==manifest['bytes']
assert hashlib.sha256(source).hexdigest()==manifest['sha256']
html=source.decode('utf-8')
def once(old,new):
    global html
    if html.count(old)!=1:
        raise RuntimeError('Unexpected anchor: '+old[:100])
    html=html.replace(old,new,1)
once('data-pokaduel-build="37.00.31"','data-pokaduel-build="37.01"')
once('<title>POKADUEL V37.00.24 — TEST</title>','<title>POKADUEL V37.01 — TEST</title>')
marker=" add('h3','Scénarios automatiques indépendants');"
once(marker," if(window.PD3701)window.PD3701.render(adDialog3700,mpLanguage37008());\n"+marker)
script=(ROOT/'client'/'monetization-v3701.js').read_text(encoding='utf-8')
assert '</script' not in script.lower()
outer='<!doctype html>\n<html lang="fr" data-pokaduel-build="37.01"><head><meta charset="utf-8">'
assert html.startswith(outer)
once(outer,outer+'<script>'+script+'</script>')
out=ROOT/'dist'/'POKADUEL_V37_01_TEST.html'
out.parent.mkdir(exist_ok=True)
data=html.encode('utf-8')
out.write_bytes(data)
(out.parent/'V37.01-manifest.json').write_text(json.dumps({'version':'37.01 TEST','source_sha256':manifest['sha256'],'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'mode':'simulation-only'},indent=2)+'\n',encoding='utf-8')
print(out, len(data), hashlib.sha256(data).hexdigest())
