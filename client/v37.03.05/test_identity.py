from pathlib import Path
from playwright.sync_api import sync_playwright
import re, json
root=Path(__file__).resolve().parent
js=(root/'identity.js').read_text();css=(root/'identity.css').read_text()
screens=[(320,568),(360,640),(390,844),(412,915),(568,320),(640,360),(711,320),(780,360),(844,390),(915,412),(768,1024),(1024,768),(1280,720),(1366,768),(1920,1080)]
langs=['fr','en','de','es','it','pt']
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{font:14px system-ui;background:#111d28;color:white;margin:0}dialog{width:min(94vw,680px);max-width:94vw;max-height:92dvh;overflow:auto;padding:8px}button,input{font:inherit;padding:5px;border-radius:4px}'+css+'</style><p data-pd370305-account-name hidden></p><dialog id="host" open></dialog>')
 page.add_script_tag(content=js)
 page.evaluate('''() => {window.lang='fr';window.uid='a';window.linked=false;window.alias='JOUEUR-ABCDEF12';window.calls=[];window.reject=false; const render=()=>{host.replaceChildren();window.ui.render(host)};window.render=render;window.ui=installIdentity370305({lang:()=>lang,user:()=>uid,valid:()=>!!uid,rpc:async(action,value)=>{calls.push([action,value,uid]);if(action==='claim'){if(reject)throw Error('AVATAR_NAME_TAKEN');alias=value;}return {ok:true,linked,alias}},redraw:render,refreshFriends:async()=>{}});render();}''')
 page.wait_for_function("document.querySelector('.pdIdentity370305 input')!==null")
 count=0
 for linked in [False,True]:
  page.evaluate('(v)=>{linked=v}',linked);page.evaluate('ui.refresh(true)');page.wait_for_function('document.querySelector(".pdIdentity370305 input")===null' if linked else 'document.querySelector(".pdIdentity370305 input")!==null')
  for w,h in screens:
   page.set_viewport_size({'width':w,'height':h})
   for lang in langs:
    page.evaluate('(v)=>{window.lang=v;window.render()}',lang)
    dims=page.evaluate('''()=>{const r=host.querySelector('section'),h=host.getBoundingClientRect(),b=r.getBoundingClientRect();return {w:innerWidth,hw:h.width,bw:b.width,sw:r.scrollWidth,cw:r.clientWidth,controls:[...r.querySelectorAll('button,input')].every(e=>{const x=e.getBoundingClientRect();return x.left>=b.left-1&&x.right<=b.right+1&&x.width>0})}}''')
    assert dims['hw']<=w+1 and dims['sw']<=dims['cw']+2 and dims['controls'],(linked,w,h,lang,dims)
    count+=1
 print('Layout checks:',count)
 page.set_viewport_size({'width':711,'height':320});page.evaluate('linked=false;lang="fr";ui.refresh(true)');page.wait_for_function('!!host.querySelector("input")')
 for lang in langs:
  page.evaluate('(v)=>{window.lang=v;window.reject=true;render()}',lang)
  page.locator('input').fill('NOM-TEST');page.locator('button[type=submit]').click();page.wait_for_function("!!host.querySelector('.pdIdentityError370305')")
  assert page.locator('.pdIdentityError370305').inner_text().strip()
  page.evaluate('reject=false;ui.refresh(true)');page.wait_for_function('!host.querySelector(".pdIdentityError370305")')
 print('Duplicate refusal in six languages: 6/6')
 page.evaluate('lang="fr";render()');page.locator('input').fill('NOM-TEST2');page.locator('button[type=submit]').click();page.wait_for_function('PD370305Name()==="NOM-TEST2"');assert 'NOM-TEST2' in page.locator('[data-pd370305-account-name]').inner_text()
 page.locator('input').fill('');page.locator('button[type=submit]').click();page.wait_for_function("!!host.querySelector('.pdIdentityError370305')");assert page.evaluate('PD370305Name()')=='NOM-TEST2'
 page.evaluate('uid=""');assert page.evaluate('PD370305Name()') is None
 page.wait_for_function('document.querySelector("[data-pd370305-account-name]").hidden');assert not errors,errors
 print('Claim, invalid name, logout separation: 3/3; no page errors')
 browser.close()
