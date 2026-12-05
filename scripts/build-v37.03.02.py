from pathlib import Path
import base64,re,hashlib,subprocess,sys, tempfile
repo=Path(__file__).resolve().parents[1];root=repo/'dist';subprocess.run([sys.executable,str(repo/'archive/v37.03.01.1/restore.py')],check=True);source=root/'POKADUEL_V37_03_01_1_TEST.html';raw=source.read_bytes();assert hashlib.sha256(raw).hexdigest()=='5a556339b2730c986c18e6024ee20e2824f7cf5006d77886be241e37bc5d2b53'
m=re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)(</script>)',raw);assert m
inner=base64.b64decode(m[2]).decode();outer=(raw[:m.start(2)]+raw[m.end(2):]).decode();mod=(repo/'client/presence-v370302.js').read_text()
css='''
html body #pdSocial370301 .pdPresence370302{font-weight:700;color:#9daab6;line-height:1.35;overflow-wrap:anywhere;}
html body #pdSocial370301 .pdPresence370302::before{content:'●';display:inline-block;margin-right:5px;}
html body #pdSocial370301 .pdPresence370302[data-state="ready"]{color:#70e1a3!important;}
html body #pdSocial370301 .pdPresence370302[data-state="busy"]{color:#ffcb78!important;}
html body #pdSocial370301 .pdPresence370302[data-state="dnd"]{color:#eab0c4!important;}
html body #pdSocial370301 .pdInvitePanel370302{border:1px solid #536e80;border-radius:8px;padding:8px;margin:6px 0 10px;overflow-wrap:anywhere;}
html body #pdSocial370301 .pdInvitePanel370302 label{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:.9em;max-width:100%;min-width:0;}
html body #pdSocial370301 .pdInvitePanel370302 input[type="checkbox"]{width:18px!important;min-width:18px!important;height:18px!important;margin:0!important;flex:none;}
html body #pdInviteToast370302[hidden]{display:none!important;}
html body #pdInviteToast370302:not([hidden]){display:block!important;position:fixed!important;top:8px!important;left:50%!important;transform:translateX(-50%)!important;width:max-content!important;max-width:70vw!important;height:auto!important;min-height:36px!important;z-index:2147483645!important;padding:8px 12px!important;background:#143d46!important;border:2px solid #70e1a3!important;border-radius:10px!important;color:white!important;font:700 clamp(12px,2.4vw,16px)/1.3 system-ui,sans-serif!important;white-space:normal!important;overflow-wrap:anywhere!important;touch-action:manipulation!important;}
'''
# The dedicated menu is the only UI touched. Preserve existing source outside its block.
def patch_menu(src,inside):
 marker='/* V37.03.01.1 — authenticated social menu in the actual Solo home. */' if inside else '/* V37.03.01 — authenticated social menu, independent of gameplay. */'
 a=src.index(marker); b=src.index('window.POKADUEL_TEST_ISOLATION_V3365=true;',a) if inside else src.index('\n</script>\n<script type="text/plain" id="privateRenderer">',a)
 old=src[a:b];s=old
 s=s.replace("if(p.state==='friend'){act('remove',15,33);act('block',16,34);}","if(p.state==='friend'){presence.friend(info,actions,p);act('remove',15,33);act('block',16,34);}",1)
 s=s.replace("if(!named)node('p',t(27),body);","if(!named)node('p',t(27),body);presence.panel(body);",1)
 s=s.replace("dialog.showModal();render();void load();","dialog.showModal();presence.arm();render();void load();void presence.pulse();",1)
 if inside:
  # Native storage methods already used by the original safe Solo -> lobby transition.
  conf="""const presence=installPresence370302({kind:'inner',lang:()=>window.POKADUEL_I18N_V2701?.getLanguage()||document.documentElement.lang,user,token:()=>authSession.ensure(),fetch:nativeFetch,url:'https://gakktyuxsmliblhvikej.supabase.co/rest/v1/rpc/pd_social_duel_v370302',key:'sb_publishable_JpaCISipn-i1tR_ICuUsEg_vqCxm5V-',read:k=>get.call(sessionStorage,k),write:(k,v)=>set.call(sessionStorage,k,v),dialog,buttons:()=>[button],title:()=>t(0),empty:()=>t(10),open,uiBusy:()=>busy,redraw:()=>{const scroll=dialog.querySelector('.pdSocialBody')?.scrollTop||0;render();const body=dialog.querySelector('.pdSocialBody');if(body)body.scrollTop=scroll;},remembered:()=>authSession.remembered(),notifySafe:()=>!!user()&&!activeTransferGame()&&document.getElementById('homeHero')?.classList.contains('show')&&!document.querySelector('dialog[open]:not(#pdSocial370301)'),state:()=>!user()||document.hidden?'away':!authSession.remembered()||activeTransferGame()||!document.getElementById('homeHero')?.classList.contains('show')||document.querySelector('dialog[open]:not(#pdSocial370301)')?'busy':'ready',canRoute:()=>!!user()&&!document.hidden&&authSession.remembered()&&!activeTransferGame()&&document.getElementById('homeHero')?.classList.contains('show')&&!document.querySelector('dialog[open]:not(#pdSocial370301)'),route:async()=>await window.PD3412H_RETURN('lobby')});
"""
  s=s.replace("window.addEventListener('pokaduel:languagechange',()=>{button.textContent=t(0);if(valid())render();});",conf+"window.addEventListener('pokaduel:languagechange',()=>{presence.updateButtons();if(valid())render();});",1)
 else:
  # Reuse the existing authenticated lobby API; never leave an existing duel or a ranked queue.
  conf="""let socialRoomFor370302='',socialRoomCode370302='';
 const socialState370302=()=>!userId||document.hidden?'away':busy||alphaRoom||rankQueue3600||(alphaBusy&&alphaAction3602!=='status')||(!alphaActive&&el('success').hidden)||document.querySelector('dialog[open]:not(#pdSocial370301)')?'busy':'ready';
 const socialRouteAllowed370302=i=>!!userId&&!document.hidden&&!busy&&!rankQueue3600&&!document.querySelector('dialog[open]:not(#pdSocial370301)')&&(!alphaRoom||(alphaRoom.code===socialRoomCode370302&&socialRoomFor370302===i.id&&!alphaRoom.game&&!alphaRoom.ranked)||(i.direction==='in'&&i.code&&alphaRoom.code===i.code&&!alphaRoom.game&&!alphaRoom.ranked));
 const presence=installPresence370302({kind:'outer',lang:mpLanguage37008,user:()=>userId,token:()=>renew(),fetch:authFetch,url:BASE.replace(/\\/auth\\/v1$/,'')+'/rest/v1/rpc/pd_social_duel_v370302',key:KEY,read:k=>rawGet.call(sessionStorage,k),write:(k,v)=>rawSet.call(sessionStorage,k,v),dialog,buttons:()=>buttons,title:()=>t(0),empty:()=>t(10),open,uiBusy:()=>busy,redraw:()=>{const scroll=dialog.scrollTop;render();dialog.scrollTop=scroll;},notifySafe:()=>!!userId&&!alphaRoom?.game&&!rankQueue3600&&(!el('success').hidden||alphaActive)&&!document.querySelector('dialog[open]:not(#pdSocial370301)'),state:socialState370302,canRoute:socialRouteAllowed370302,route:async(i,rpc)=>{
   if(!socialRouteAllowed370302(i))return false;
   const uid=userId;if(!alphaActive){if(el('success').hidden)return false;el('alphaOpen').click();}
   await lobbyStatusWait37006();if(alphaBusy||uid!==userId||!alphaActive)return false;
   if(!await alphaCall('status')||uid!==userId||!socialRouteAllowed370302(i))return false;
   if(i.direction==='out'&&i.state==='accepted'){
     if(!alphaRoom){if(!await alphaCall('create')||uid!==userId||!alphaRoom||alphaRoom.ranked||alphaRoom.game)return false;socialRoomFor370302=i.id;socialRoomCode370302=alphaRoom.code;}
     if(socialRoomFor370302!==i.id||alphaRoom.code!==socialRoomCode370302||!(/^[A-Z0-9]{10}$/.test(alphaRoom.code)))return false;
     await rpc('publish',{p_invite:i.id,p_code:alphaRoom.code});return 'published';
   }
   if(i.direction==='in'&&i.state==='room'&&/^[A-Z0-9]{10}$/.test(i.code||'')){
     if(!alphaRoom){if(!await alphaCall('join',{code:i.code})||uid!==userId||alphaRoom?.code!==i.code||alphaRoom.ranked)return false;}
     if(alphaRoom.code!==i.code)return false;await rpc('joined',{p_invite:i.id});return 'joined';
   }return false;
 }});
"""
  s=s.replace("langSelect37008.addEventListener('change',()=>{for(const b of buttons)b.textContent=t(0);if(valid())render();});",conf+"langSelect37008.addEventListener('change',()=>{presence.updateButtons();if(valid())render();});",1)
  s=s.replace("for(const b of buttons)if(b.textContent!==t(0))b.textContent=t(0);","presence.updateButtons();",1)
 assert s!=old and 'presence.friend' in s and 'presence.panel' in s and 'const presence=installPresence370302' in s
 return src[:a]+mod+'\n'+s+src[b:]
inner=patch_menu(inner,True);outer=patch_menu(outer,False)
inner=inner.replace('</head>','<style id="pdPresence370302-css">'+css+'</style></head>',1)
outer=outer.replace('</head>','<style id="pdPresence370302-css">'+css+'</style></head>',1)
outer=outer.replace('data-pokaduel-build="37.03.01.1"','data-pokaduel-build="37.03.02"',1).replace('<title>POKADUEL V37.03.01.1 TEST</title>','<title>POKADUEL V37.03.02 TEST</title>',1)
# Check the scripts actually changed, not only the inserted helper.
for name,s in [('inner',inner),('outer',outer)]:
 scripts=re.findall(r'<script(?:\s[^>]*)?>(.*?)</script>',s,re.S)
 found=[x for x in scripts if 'function installPresence370302(ctx)' in x];assert len(found)==1,(name,len(found))
 with tempfile.TemporaryDirectory() as tmp:
  p=Path(tmp)/('pd370302_'+name+'.js');p.write_text(found[0]);subprocess.run(['node','--check',str(p)],check=True)
marker=m[1].decode();assert outer.count(marker)==1
out=outer.replace(marker,marker+base64.b64encode(inner.encode()).decode(),1).encode();target=root/'POKADUEL_V37_03_02_TEST.html';assert hashlib.sha256(out).hexdigest()=='0868fef07b23fe82cfcba8ad963a0a0a3b6597222e76cd9599938596a0452f4f';target.write_bytes(out)
print(target,len(out),hashlib.sha256(out).hexdigest())
