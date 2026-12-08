from pathlib import Path
from playwright.sync_api import sync_playwright
import re,sys,json
s=Path(sys.argv[1]).read_text();start=s.index('async function rankState3600()');end=s.index('// V37.00 — diagnostic only',start)
code=s[start:end]
mock='''let userId='a',KEY='mock',BASE='https://mock.invalid/auth/v1',delay=false,fail=false,resolveFetch=null;
const renew=async()=> 'mock-token', el=id=>document.getElementById(id);window.privateGameUI={};const mpLanguage37008=()=> 'fr';
async function lifeRequestM(a){if(a!=='rank-state')throw Error('wrong endpoint');return {rank:{rating:1050,alias:'OLD_A',played:7,wins:4,losses:3,placementRemaining:0,history:[]}};}
async function authFetch(url,o){if(!url.endsWith('/rest/v1/rpc/pd_rank_names_v370306')||o.headers.Authorization!=='Bearer mock-token')throw Error('wrong request');if(delay)await new Promise(r=>resolveFetch=r);if(fail)throw Error('network');return {ok:true,json:async()=>({ok:true,alias:'NOUVEAU_A',board:[{position:1,alias:'NOUVEAU_B',rating:1200,played:12},{position:2,alias:'NOUVEAU_A',rating:1050,played:7}]})};}
'''
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage']);p=b.new_page();errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}dialog p{overflow-wrap:anywhere}</style><button id="rankBoard3600">Classement</button>');p.add_script_tag(content=mock+code)
 p.locator('#rankBoard3600').click();p.wait_for_function("document.querySelector('dialog').textContent.includes('NOUVEAU_B')");txt=p.locator('dialog').inner_text();assert 'NOUVEAU_A' in txt and '1050 Elo' in txt and 'OLD_A' not in txt
 sizes=[(320,568),(360,640),(390,844),(412,915),(568,320),(640,360),(711,320),(780,360),(844,390),(915,412),(768,1024),(1024,768),(1280,720),(1366,768),(1920,1080)]
 for w,h in sizes:
  p.set_viewport_size({'width':w,'height':h});r=p.locator('dialog').bounding_box();assert r['x']>=-1 and r['y']>=-1 and r['x']+r['width']<=w+1 and r['y']+r['height']<=h+1,(w,h,r)
 p.evaluate('rankDialog3600.close();fail=true;');p.locator('#rankBoard3600').click();p.wait_for_function("document.querySelector('dialog').textContent.includes('Classement non confirmé')");assert 'OLD_A' not in p.locator('dialog').inner_text()
 p.evaluate('rankDialog3600.close();fail=false;delay=true;');p.locator('#rankBoard3600').click();p.wait_for_function('typeof resolveFetch==="function"');p.evaluate('userId="b";resolveFetch();');p.wait_for_timeout(100);assert 'NOUVEAU_A' not in p.locator('dialog').inner_text();assert not errs,errs
 print('Ranking: 15/15 isolated layout checks; canonical names and Elo, network failure, changed-account protection: 3/3')
 b.close()
