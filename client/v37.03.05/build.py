from pathlib import Path
import base64, hashlib, re, sys, subprocess, tempfile
root=Path(__file__).resolve().parent
src=Path(sys.argv[1]);out=Path(sys.argv[2]);raw=src.read_bytes()
assert hashlib.sha256(raw).hexdigest()=='ad0289459a79cab3c9fda5c6a1c26be751c29f695835b6c464480ca252ee7bc2'
marker=b'<script id="pd3408-game-source" type="application/octet-stream">'
m=re.search(re.escape(marker)+rb'([A-Za-z0-9+/=]+)</script>',raw);assert m
js=(root/'identity.js').read_text();css=(root/'identity.css').read_text()
parts={'inner':base64.b64decode(m[1]).decode(),'outer':(raw[:m.start(1)]+raw[m.end(1):]).decode()}
def once(s,a,b):
 assert s.count(a)==1,(a[:120],s.count(a));return s.replace(a,b,1)
for kind,s in parts.items():
 p=s.index('const history=installHistory370303');a=s.index('async function rpc(action,peer=null,alias=null)',p-2500)
 old=s[a:p];new=old.replace("action==='history'?'pd_social_history_v370304':'pd_social_v370301'","action==='history'?'pd_social_history_v370304':action==='identity'?'pd_identity_v370305':'pd_social_v370301'").replace("action==='history'?alias:","(action==='history'||action==='identity')?alias:")
 assert new!=old;s=s[:a]+new+s[p:]
 lang="()=>window.POKADUEL_I18N_V2701?.getLanguage()||document.documentElement.lang" if kind=='inner' else 'mpLanguage37008'
 user='user' if kind=='inner' else '()=>userId'
 insertion=js+'\n const identity370305=installIdentity370305({lang:'+lang+',user:'+user+",valid,rpc:(a,v)=>rpc('identity',null,{p_action:a,p_alias:v??null}),redraw:()=>{const scroll=dialog.querySelector('.pdSocialBody')?.scrollTop||0;render();const body=dialog.querySelector('.pdSocialBody');if(body)body.scrollTop=scroll;},refreshFriends:load});\n "
 s=once(s,'const history=installHistory370303',insertion+'const history=installHistory370303')
 s=once(s,"presence.panel(body);sectionFor3703033('friend');","presence.panel(body);sectionFor3703033('friend');identity370305.render(body);")
 s=once(s,'presence.arm();render();void load();void presence.pulse();','presence.arm();render();void load();void presence.pulse();void identity370305.refresh(true);')
 if kind=='inner':
  # Display-only fallback: never alter reward persistence or saved account data.
  s=once(s,"const clean=pd3723AvatarName(typeof confirmed==='string'?confirmed:value),visible=!!clean;","const clean=pd3723AvatarName((typeof confirmed==='string'?confirmed:value)||window.PD370305Name?.()||''),visible=!!clean;")
  s=once(s,'<div class="pd-lives-home-v2685" id="pdLivesHomeV2685"','<p data-pd370305-account-name data-pd3710-ignore hidden></p><div class="pd-lives-home-v2685" id="pdLivesHomeV2685"')
  s=s.replace('V37.03.04 · COMPTE TEST','V37.03.05 · COMPTE TEST')
  s=once(s,'<title>POKADUEL V37.00.23 — TEST</title>','<title>POKADUEL V37.03.05 — TEST</title>')
 else:
  s=once(s,'avatarName(){try{const r=JSON.parse','avatarName(){if(!userId)return \'\';const live=window.PD370305Name?.();if(typeof live===\'string\')return pd3723AvatarName(live);try{const r=JSON.parse')
  s=once(s,'<p id="account"></p>','<p id="account"></p><p data-pd370305-account-name data-pd3710-ignore hidden></p>')
  s=once(s,'<div id="alphaJoinPanel">','<p data-pd370305-account-name data-pd3710-ignore hidden></p><div id="alphaJoinPanel">')
  s=s.replace('V37.03.04','V37.03.05')
 s=s.replace('</head>','<style id="pdIdentity370305CSS">'+css+'</style></head>',1)
 parts[kind]=s
 # Check the script containing the actual new integration, not merely the new module.
 scripts=re.findall(r'<script\b[^>]*>(.*?)</script\s*>',s,re.S|re.I)
 target=[x for x in scripts if 'const identity370305=installIdentity370305' in x];assert len(target)==1
 with tempfile.NamedTemporaryFile(suffix='.js',mode='w',encoding='utf-8') as f:
  f.write(target[0]);f.flush();subprocess.run(['node','--check',f.name],check=True)
outer=parts['outer'].encode();assert outer.count(marker)==1
result=outer.replace(marker,marker+base64.b64encode(parts['inner'].encode()),1);out.write_bytes(result)
print(len(result),hashlib.sha256(result).hexdigest(),out)
