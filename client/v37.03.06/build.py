from pathlib import Path
import base64,hashlib,re,sys
src=Path(sys.argv[1]);out=Path(sys.argv[2]);raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=='93456050a56dc25a9269ba8296f77bf2cb0cae573b980904a5bcfabb3a45aea1'
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw);assert m
inner=base64.b64decode(m[1]).decode();outer=(raw[:m.start(1)]+raw[m.end(1):]).decode()
def once(s,a,b):
 assert s.count(a)==1,(a[:120],s.count(a));return s.replace(a,b,1)
# Preserve the existing game engine, accounts, profile persistence, and legacy rank history.
# Only labels and ranking display change. No stale alias fallback if canonical request fails.
fn='''async function rankNames370306(){
 const uid=userId;if(!uid)throw Error('AUTH_REQUIRED');const token=await renew();if(uid!==userId)throw Error('AUTH_REQUIRED');
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
 try{const r=await authFetch(BASE.replace(/\\/auth\\/v1$/,'')+'/rest/v1/rpc/pd_rank_names_v370306',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}',signal:ctl.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});const d=await r.json();if(uid!==userId||!r.ok||d?.ok!==true||!Array.isArray(d.board))throw Error('RANK_NAMES_UNAVAILABLE');return d;}finally{clearTimeout(timer);}
}
'''
outer=once(outer,'const rankDialog3600=document.createElement',fn+'const rankDialog3600=document.createElement')
outer=once(outer,"[rankState3600(),lifeRequestM('rank-board')]","[rankState3600(),rankNames370306()]")
outer=once(outer,"(r.alias||'Joueur')","(b.alias||'—')")
outer=once(outer,"item.position+'. '+item.alias+' — '","item.position+'. '+(item.alias||'—')+' — '")
# Correct stale version metadata (not storage keys).
outer=once(outer,'data-pokaduel-build="37.03.03.3"','data-pokaduel-build="37.03.06"')
outer=outer.replace('V37.03.05 TEST','V37.03.06 TEST')
outer=outer.replace('V37.03.05 · TEST','V37.03.06 · TEST')
outer=outer.replace('V37.03.05 · COMPTE TEST','V37.03.06 · COMPTE TEST')
inner=inner.replace('V37.03.05 — TEST','V37.03.06 — TEST').replace('V37.03.05 · COMPTE TEST','V37.03.06 · COMPTE TEST')
result=outer.encode().replace(marker,marker+base64.b64encode(inner.encode()),1)
out.write_bytes(result);print(len(result),hashlib.sha256(result).hexdigest())
