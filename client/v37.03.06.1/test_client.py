"""Offline synthetic-client check. No real accounts, no external requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
html=Path(sys.argv[1]).read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    p=browser.new_page(viewport={'width':711,'height':320});errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.route('**/*',lambda r:r.abort())
    p.evaluate('''()=>{class MemoryStorage{constructor(){this.m=new Map()}getItem(k){return this.m.get(String(k))??null}setItem(k,v){this.m.set(String(k),String(v))}removeItem(k){this.m.delete(String(k))}clear(){this.m.clear()}key(i){return [...this.m.keys()][i]??null}get length(){return this.m.size}}Object.defineProperty(window,'Storage',{configurable:true,value:MemoryStorage});for(const k of ['localStorage','sessionStorage'])Object.defineProperty(window,k,{configurable:true,value:new MemoryStorage()});}''')
    p.set_content(html,wait_until='domcontentloaded',timeout=20000)
    assert p.locator('#existing').is_visible();p.locator('#existing').click();assert p.locator('#emailStep').is_visible();p.locator('#back').click();assert p.locator('#home').is_visible()
    p.evaluate('''()=>{window.__test={linked:false,enabled:false,confirm:false,posts:[],error:null};userId='00000000-0000-4000-8000-000000000001';accessToken='mock-access';refreshToken='mock-refresh';expiresAt=Date.now()+3600000;window.confirm=()=>__test.confirm;window.fetch=async (url,opt={})=>{url=String(url);let result={ok:true};if(url.endsWith('/health'))result={accountSecurityV3703061:__test.enabled};else if(url.endsWith('/rpc/pd_v3407_profile_preview'))result=__test.linked?{state:'found',ai_played:0,ai_wins:0,ai_losses:0,history_count:0}:{state:'not_linked'};else if(url.endsWith('/account/solo-create')){__test.posts.push({body:JSON.parse(opt.body),auth:opt.headers.Authorization});if(__test.error)return new Response(JSON.stringify({ok:false,error:__test.error}),{status:409});__test.linked=true;result={ok:true,created:true};}return new Response(JSON.stringify(result),{status:200,headers:{'Content-Type':'application/json'}})};for(const x of ['home','emailStep','codeStep','alphaLobby'])el(x).hidden=true;el('success').hidden=false;}''')
    b=p.locator('[data-pd-solo-create-3703061]')
    p.evaluate('preview()');p.wait_for_timeout(100);assert b.count()==0,'disabled server offered creation'
    p.evaluate('__test.enabled=true;preview()');b.wait_for(state='visible');assert b.inner_text()=='Créer mon profil Solo'
    b.click();assert p.evaluate('__test.posts.length')==0,'cancel wrote'
    p.evaluate("__test.confirm=true;__test.error='NAME_REQUIRED'");b.click();p.wait_for_function("__test.posts.length===1 && !busy");assert 'pseudo' in p.locator('#status').inner_text();assert not p.evaluate('__test.linked')
    p.evaluate('__test.error=null');b.click();p.wait_for_function("__test.linked && !busy && !el('launch').hidden");assert b.count()==0
    assert p.evaluate("__test.posts[1].body.confirm==='CREATE_NEW_SOLO' && __test.posts[1].body.language==='fr' && __test.posts[1].auth==='Bearer mock-access'")
    p.evaluate('preview()');assert b.count()==0,'linked profile offered creation'
    # Six languages, seven screen sizes, synthetic not-linked accounts, no writes.
    p.evaluate('__test.linked=false;__test.confirm=false');n=0
    for lang in ['fr','en','de','es','it','pt']:
        p.evaluate("lang=>{rawSet.call(localStorage,'PD37008_LANGUAGE::'+userId,lang)}",lang)
        p.evaluate('preview()');b.wait_for(state='visible');assert b.inner_text()==p.evaluate('pd3703061SoloLang()[0]')
        for w,h in [(320,568),(360,640),(711,320),(844,390),(768,1024),(1280,720),(1920,1080)]:
            p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(15)
            bb=b.bounding_box();assert bb and bb['width']>0 and bb['x']>=-1 and bb['x']+bb['width']<=w+1,(lang,w,bb);n+=1
    assert p.evaluate('__test.posts.length')==2
    print('PASS: 6 flow checks,',n,'language/viewport checks; page errors:',len(errs),errs[:3]);assert not errs
    browser.close()
