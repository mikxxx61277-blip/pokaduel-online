import base64,hashlib,re,pathlib,subprocess,sys
repo=pathlib.Path(__file__).resolve().parents[1]; root=repo/'dist'; work=repo/'client'; root.mkdir(exist_ok=True)
subprocess.run([sys.executable,str(repo/'archive/v37.03.02.3/restore.py')],check=True)
src=root/'POKADUEL_V37_03_02_3_TEST.html'
raw=src.read_bytes(); assert hashlib.sha256(raw).hexdigest()=='d70b9fd114c659ae8bf409e7013d03abc2dbdcd045e38489d9437a823a3f2e4b'
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'; m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw); assert m
js=(work/'history-v370303.js').read_text(); css=(work/'history-v370303.css').read_text(); assert '</script' not in js.lower()

def modify(s,inner):
 def rep(a,b):
  nonlocal s
  assert s.count(a)==1,(a[:100],s.count(a));s=s.replace(a,b,1)
 if inner:
  rep('function installSocialHome3703011(){',js+'\nfunction installSocialHome3703011(){')
  anchor='https://gakktyuxsmliblhvikej.supabase.co/rest/v1/rpc/pd_social_v370301'
  # Reuse the exact existing auth and request transport, with a separate RPC endpoint for history.
  uid='user()'; lang='()=>window.POKADUEL_I18N_V2701?.getLanguage()||document.documentElement.lang'
  endpoint="'"+anchor+"'"; replacement="('"+anchor+"'.replace(/pd_social_v370301$/,action==='history'?'pd_social_history_v370303':'pd_social_v370301'))"
 else:
  rep('/* V37.03.01 — authenticated social menu, independent of gameplay. */',js+'\n/* V37.03.01 — authenticated social menu, independent of gameplay. */')
  uid='userId'; lang='mpLanguage37008'; endpoint="BASE.replace(/\\/auth\\/v1$/,'')+'/rest/v1/rpc/pd_social_v370301'";replacement="BASE.replace(/\\/auth\\/v1$/,'')+'/rest/v1/rpc/'+(action==='history'?'pd_social_history_v370303':'pd_social_v370301')"
 rep('async function rpc(action,peer=null,alias=null){const uid='+uid, 'async function rpc(action,peer=null,alias=null){const uid='+uid)
 rep(endpoint,replacement)
 rep('body:JSON.stringify({p_action:action,p_peer:peer,p_alias:alias})','body:JSON.stringify(action===\'history\'?alias:{p_action:action,p_peer:peer,p_alias:alias})')
 rep("function reset(){epoch++;busy=false;items=[];found=null;query='';message=null;named=true;owner='';}","const history=installHistory370303({lang:"+lang+",valid,busy:()=>busy,history:(a,p,m,o)=>rpc('history',null,{p_action:a,p_peer:p,p_mode:m,p_offset:o}),request:p=>rpc('request',p),refreshFriends:load,redraw:()=>{const scroll=dialog.scrollTop;render();dialog.scrollTop=scroll;}});\n function reset(){history.reset();epoch++;busy=false;items=[];found=null;query='';message=null;named=true;owner='';}")
 rep("if(!named)node('p',t(27),body);presence.panel(body);","if(!named)node('p',t(27),body);presence.panel(body);history.render(body);")
 if inner:
  rep('<head><meta charset="utf-8">','<head><meta charset="utf-8"><style>'+css+'</style>')
 else:
  rep('<html lang="fr" data-pokaduel-build="37.03.02.3"><head><meta charset="utf-8">','<html lang="fr" data-pokaduel-build="37.03.03"><head><meta charset="utf-8"><style>'+css+'</style>')
  rep('<title>POKADUEL V37.03.02.3 TEST</title>','<title>POKADUEL V37.03.03 TEST</title>')
 return s
inner=modify(base64.b64decode(m[1]).decode(),True).encode(); outer=modify((raw[:m.start(1)]+raw[m.end(1):]).decode(),False).encode(); result=outer.replace(marker,marker+base64.b64encode(inner),1); dest=root/'POKADUEL_V37_03_03_TEST.html';assert hashlib.sha256(result).hexdigest()=='92b30b93303d39a996f583195c8607f20834926675501b61a8156d0a8c5fbd7b'; dest.write_bytes(result); print(dest,len(result),hashlib.sha256(result).hexdigest())
