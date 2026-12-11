#!/usr/bin/env python3
"""Narrow client-only correction. Input is the exact validated stable TEST HTML."""
import base64,hashlib,re,sys
from pathlib import Path
src,out=map(Path,sys.argv[1:3])
raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=="c73e8bb2b7944102b5c671c89b4c5555f7777e431edcbc96b05f1656e6807717"
m=re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>',raw)
assert m
inner=base64.b64decode(m[2],validate=True).decode()
outer=(raw[:m.start(2)]+raw[m.end(2):]).decode()
def once(s,a,b):
    assert s.count(a)==1,(a[:120],s.count(a))
    return s.replace(a,b,1)
inner=once(inner,'COMPTE CONNECTÉ · V34.12I TEST','COMPTE CONNECTÉ · V37.04.01 TEST')
# Add visual state only: the existing actual save/close conditions and buttons remain authoritative.
# Separate indicator from the original status so a delayed result never replaces an error.
inner=once(inner,'<button id="pd3408-exit">','<p id="pd370401-wait" role="status" aria-live="polite" hidden></p><button id="pd3408-exit">')
ui=r"""const pd370401Wait=document.getElementById('pd370401-wait');
let pd370401WaitTimer=0;
const pd370401WaitText={
 fr:['Sauvegarde en cours…','La synchronisation prend plus de temps que prévu. Ne changez pas d’appareil.'],
 en:['Saving progress…','Synchronization is taking longer than expected. Do not switch devices.'],
 de:['Fortschritt wird gespeichert…','Die Synchronisierung dauert länger als erwartet. Gerät nicht wechseln.'],
 es:['Guardando el progreso…','La sincronización tarda más de lo previsto. No cambies de dispositivo.'],
 it:['Salvataggio dei progressi…','La sincronizzazione richiede più tempo del previsto. Non cambiare dispositivo.'],
 pt:['A guardar o progresso…','A sincronização está a demorar mais do que o previsto. Não mude de dispositivo.']};
function pd370401WaitStart(){
 const lang=window.POKADUEL_I18N_V2701?.getLanguage?.()||document.documentElement.lang||'fr';
 const tr=pd370401WaitText[lang]||pd370401WaitText.fr;
 clearTimeout(pd370401WaitTimer);
 pd370401Wait.textContent=tr[0];pd370401Wait.hidden=false;
 pd370401WaitTimer=setTimeout(()=>{if(busy)pd370401Wait.textContent=tr[1]},8000);
}
function pd370401WaitEnd(){clearTimeout(pd370401WaitTimer);pd370401Wait.hidden=true;pd370401Wait.textContent='';}
"""
inner=once(inner,'let confirming=false,busy=false;','let confirming=false,busy=false;\n'+ui)
inner=once(inner,'busy=true;exit.disabled=true;back.disabled=true;status.textContent=', 'busy=true;exit.disabled=true;back.disabled=true;pd370401WaitStart();status.textContent=')
inner=once(inner,'try{await api.finish();}finally{busy=false;update();','try{await api.finish();}finally{busy=false;pd370401WaitEnd();update();')
# Collect field names only, not profile counters or identifying values. Do not weaken the rejection.
guard="if(!b||!b.stats||regresses(b.stats,floor)||regresses(b.stats,lastRemote&&lastRemote.stats)){log('SERVER_REGRESSION_BLOCKED',u.pathname,b);throw Error('TEST_STALE_STATS_SAVE_BLOCKED');}"
extra="""try{const fields=(candidate,reference)=>!reference?[]:!candidate?['missing_stats']:['ai','local','online'].flatMap(m=>(m==='local'?['played','j1Wins','j2Wins']:['played','wins','losses']).filter(k=>(Number(candidate[m]?.[k])||0)<(Number(reference[m]?.[k])||0)).map(k=>m+'.'+k));window.PD370401_REGRESSION={clientVersion:'V37.04.01',at:new Date().toISOString(),floor:fields(b?.stats,floor),remote:fields(b?.stats,lastRemote?.stats)};}catch(_){}"""
inner=once(inner,guard,guard.replace("{log(","{"+extra+"log(",1))
# Retain original engine/diagnostic version; add release label and field names if report anchor is unique.
hits=list(re.finditer(r'\bsoloSyncError\s*:',inner))
if len(hits)==1:
    i=hits[0].start()
    inner=inner[:i]+"clientVersion:'V37.04.01',regressionFields:window.PD370401_REGRESSION||null,"+inner[i:]
    print('Compact diagnostic: release and rejection fields included')
else:
    print('Compact diagnostic anchor ambiguous; field diagnostic available separately')
style=r"""<style id="pd370401-reveal-fit">
/* Only the sequential Solo reveal, not the final result or multiplayer. */
html body #result#result.result.show:has(> .final-reveal-card.final-sequence-v847){
 position:fixed!important; inset:0!important; width:100%!important;
 height:100%!important; height:100dvh!important; max-height:100dvh!important;
 min-height:0!important; transform:none!important; margin:0!important;
 display:flex!important; flex-direction:column!important; align-items:center!important;
 justify-content:flex-start!important; box-sizing:border-box!important;
 padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left))!important;
 overflow:auto!important;
}
html body #result#result.result.show > .final-reveal-card.final-sequence-v847{
 flex:0 1 auto!important; box-sizing:border-box!important; margin:auto 0!important;
 top:auto!important; bottom:auto!important; left:auto!important; right:auto!important;
 position:relative!important; transform:none!important; height:auto!important;
 min-height:0!important; max-height:100%!important; width:100%!important;
 overflow-y:auto!important; padding-top:clamp(10px,2.8vh,22px)!important;
}
#pd370401-wait[hidden]{display:none!important}
#pd370401-wait:not([hidden]){display:flex!important;align-items:center;gap:8px;color:#a7e8c0;margin:6px 0!important;line-height:1.25}
#pd370401-wait:not([hidden])::before{content:'';flex:0 0 14px;width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:pd370401-spin 1s linear infinite}
@keyframes pd370401-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){#pd370401-wait:not([hidden])::before{animation:none}}
</style>"""
# Insert after all existing styles to win equal specificity, without changing global rules.
end=inner.lower().rfind('</body>')
assert end>=0
inner=inner[:end]+style+'\n'+inner[end:]
inner=inner.replace('37.03.07.4','37.04.01')
outer=outer.replace('37.03.07.4','37.04.01')
marker='<script id="pd3408-game-source" type="application/octet-stream">'
assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(inner.encode()).decode(),1).encode()
out.parent.mkdir(parents=True,exist_ok=True)
out.write_bytes(result)
print('Corrective TEST HTML:',out,len(result),hashlib.sha256(result).hexdigest())
