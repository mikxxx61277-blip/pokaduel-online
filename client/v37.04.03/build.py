#!/usr/bin/env python3
"""V37.04.03 TEST: correct the Master counter at its actual render source, no data writes."""
import base64, hashlib, re, sys
from pathlib import Path
BASE_SHA='ae225bf0776b6b6f6fcd8bfa1c971d6cd1fcae3cd73b72638bbd6f1fc565ccdd'
MARKER=b'<script id="pd3408-game-source" type="application/octet-stream">'
def once(s,a,b):
    assert s.count(a)==1,(a[:120],s.count(a))
    return s.replace(a,b,1)
def build(raw):
    assert hashlib.sha256(raw).hexdigest()==BASE_SHA,'Unexpected base'
    m=re.search(re.escape(MARKER)+rb'([A-Za-z0-9+/=]+)</script>',raw);assert m
    inner=base64.b64decode(m[1],validate=True).decode();outer=(raw[:m.start(1)]+raw[m.end(1):]).decode()
    inner=once(inner,'  var x=engine.unlocked();\n  var section=document.createElement(\'section\');', '''  var x=engine.unlocked();
  var masterIds=Array.from(new Set(engine.defs.filter(d=>d&&d[0]&&d[0]!=='master').map(d=>d[0])));
  var masterCount=masterIds.filter(id=>!!x.out[id]).length;
  var section=document.createElement('section');''')
    old="<div class=\"state\">'+(d[0]==='chameleon'&&x.v.chameleonDetail?"
    new="<div class=\"state\">'+(d[0]==='master'?(ok?'DÉBLOQUÉ · ':'')+masterCount+' / '+masterIds.length:d[0]==='chameleon'&&x.v.chameleonDetail?"
    inner=once(inner,old,new)
    for name in ['refreshMaster','refreshMasterV2841']:
        start=inner.index('function '+name+'(){');end=inner.index('\n}\n',start)+3
        code=inner[start:end]
        code=once(code,"document.querySelectorAll('#pdPrestigeV2810 .card,#pdPrestigeRealV2814 .ach')", "document.querySelectorAll('#pdPrestigeV2810 .card')")
        inner=inner[:start]+code+inner[end:]
    pattern=r'(<script id="pd-v3213-real-success-master">).*?(</script>)'
    matches=list(re.finditer(pattern,inner,re.S));assert len(matches)==1
    inner=re.sub(pattern,lambda m:m[1]+"\n/* V37.04.03: master count is rendered at source; no competing DOM observer. */\nwindow.POKADUEL_V3213={realSuccessMasterCount:true,zoomUnchanged:true,gameplayUnchanged:true,noStoredDataChanges:true,sourceRenderer:true};\n"+m[2],inner,count=1,flags=re.S)
    inner=inner.replace('37.04.02','37.04.03');outer=outer.replace('37.04.02','37.04.03')
    marker=MARKER.decode();assert outer.count(marker)==1
    return outer.replace(marker,marker+base64.b64encode(inner.encode()).decode(),1).encode()
if __name__=='__main__':
    src,out=map(Path,sys.argv[1:3]); data=build(src.read_bytes())
    assert hashlib.sha256(data).hexdigest()=='9b892989b73a4e97187705ead8bb497f5b7da3dbecfe0bf6eb21f47c3dd79a31'
    out.write_bytes(data); print(out,len(data),hashlib.sha256(data).hexdigest())
