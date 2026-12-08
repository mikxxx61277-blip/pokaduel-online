from pathlib import Path
import re,json
from playwright.sync_api import sync_playwright
D=Path(__file__).parent
formats=[(320,568),(360,640),(390,844),(412,915),(568,320),(640,360),(711,320),(780,360),(844,390),(915,412),(768,1024),(1024,768),(1280,720),(1366,768),(1920,1080)]
langs=['fr','en','de','es','it','pt']
summary=dict(total=50,wins=28,losses=22,unknown=0,recent=list('WWLWLLWWLW'),current_result='W',current_length=2,best_win=5,columns_won=138,columns_lost=112,scored=50,perfect=4,abandon_won=1,abandon_lost=2,forfeit_won=3,forfeit_lost=4,elo_gain=102,elo_loss=-30,elo_net=72,elo_count=21)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 total=0
 for kind in ['inner','outer']:
  t=(D/(kind+'-new.html')).read_text();styles='\n'.join(m[0] for m in re.finditer(r'<style\b[^>]*>.*?</style>',t,re.S) if 'pdSocial370301' in m[0]);js=(D/(kind+'-history.js')).read_text()
  page=browser.new_page(viewport={'width':711,'height':320});errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.route('**/*',lambda r:r.abort());page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#0d101a;color:#eee;font:16px Arial,sans-serif;}button{font:inherit;border:1px solid #6c8499;border-radius:8px;color:#eee;background:#183345;padding:8px}</style>'+styles+'<dialog id="pdSocial370301"><header class="pdSocialHead">AMIS</header><div class="pdSocialBody"></div></dialog><script>'+js+'\nconst summary='+json.dumps(summary)+''';let lang='fr',modeCalls=[];const d=document.querySelector('dialog'),host=d.querySelector('.pdSocialBody');const redraw=()=>{host.replaceChildren();h.render(host)};const h=installHistory370303({lang:()=>lang,valid:()=>true,busy:()=>false,redraw,history:async(a,p,m,o)=>{modeCalls.push([a,m,o]);return a==='list'?{total:1,items:[{id:'p',alias:'JOUEUR-EXEMPLE',count:50,wins:28,losses:22,relation:'friend'}]}:{total:50,items:[{mode:'private',won:true,cause:'normal',my_columns:3,other_columns:2,date:'2026-12-07'}],more:true,summary:m==='private'?{...summary,elo_gain:null,elo_loss:null,elo_net:null,elo_count:0}:summary};},request:async()=>{},refreshFriends:async()=>{}});window.setLang=v=>{lang=v;redraw()};d.showModal();redraw();</script>''',wait_until='domcontentloaded');page.locator('.pdHistoryToggle').click();page.locator('.pdHistoryRow button').first.click();page.locator('.pdH2H370304').wait_for();
  for w,h in formats:
   page.set_viewport_size({'width':w,'height':h})
   for lang in langs:
    page.evaluate('v=>setLang(v)',lang)
    info=page.evaluate('''()=>{let p=document.querySelector('.pdH2H370304'),body=document.querySelector('.pdSocialBody');return {width:p.clientWidth,overflow:p.scrollWidth>p.clientWidth+2||body.scrollWidth>body.clientWidth+2,tiles:p.querySelectorAll('.pdH2HRecent span').length,rows:p.querySelectorAll('.pdH2HMetric').length,bad:p.textContent.includes('undefined')||p.textContent.includes('NaN')}}''')
    assert info['width']>0 and not info['overflow'] and info['tiles']==10 and info['rows']==12 and not info['bad'],(kind,w,h,lang,info)
    total+=1
  page.locator('.pdHistoryControls button').nth(1).click();page.locator('.pdH2H370304').wait_for();assert page.locator('.pdH2HMetric').nth(10).inner_text().endswith('—');assert page.evaluate('modeCalls.at(-1)[1]')=='private';page.locator('.pdHistoryControls button').nth(2).click();page.locator('.pdH2H370304').wait_for();assert page.evaluate('modeCalls.at(-1)[1]')=='ranked';assert '+72' in page.locator('.pdH2HMetric').nth(10).inner_text();assert not errors,errors
  page.close();print(kind,'90 layouts and mode filters OK',flush=True)
 print('Total layouts',total,flush=True);browser.close()
