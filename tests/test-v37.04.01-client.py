from pathlib import Path
import base64,re,subprocess,tempfile
from playwright.sync_api import sync_playwright
base=Path('dist/POKADUEL_V37_03_07_4_TEST.html')
candidate=Path('dist/POKADUEL_V37_04_01_TEST.html')
def inner(path):
    m=re.search(rb'<script id="pd3408-game-source" type="application/octet-stream">([A-Za-z0-9+/=]+)</script>',path.read_bytes())
    return base64.b64decode(m[1],validate=True).decode()
a,b=inner(base),inner(candidate)
assert 'COMPTE CONNECTÉ · V37.04.01 TEST' in b
assert b.count("throw Error('TEST_STALE_STATS_SAVE_BLOCKED')")==a.count("throw Error('TEST_STALE_STATS_SAVE_BLOCKED')")==1
for marker in ['if(localUnsaved())throw Error(', "const close=await rpc('/session/close')", "await syncApi?.syncForTransfer()", 'await sleep(1200)', 'allColumnsRevealed']:
    assert a.count(marker)==b.count(marker)>0,marker
# Check the actual modified classic inline scripts, not the opaque asset payloads.
def scripts(s):
    return [m[2] for m in re.finditer(r'<script\b([^>]*)>(.*?)</script\s*>',s,re.S|re.I) if not re.search(r'type\s*=\s*["\'](?!text/javascript|application/javascript)',m[1],re.I)]
sa,sb=scripts(a),scripts(b)
assert len(sa)==len(sb)
with tempfile.TemporaryDirectory() as td:
    for i,(before,after) in enumerate(zip(sa,sb)):
        if before!=after:
            p=Path(td)/f'{i}.js';p.write_text(after)
            subprocess.run(['node','--check',str(p)],check=True)
styles='\n'.join(re.findall(r'<style(?:\s[^>]*)?>(.*?)</style>',b,re.S|re.I))
row='<div class="reveal-row"><div class="reveal-col">C1</div><div class="reveal-hand"><span>VOUS</span><b>Couleur à : As</b></div><div class="reveal-hand opponent"><span>LILOU</span><b>Deux paires — 10 et 4</b></div><div class="reveal-winner">VOUS</div></div>'
intro='<div class="reveal-kicker">FIN DE PARTIE</div><div class="reveal-title">RÉVÉLATION DES 5 COLONNES</div><div class="reveal-sub">Chaque duel est révélé dans l’ordre C1 → C5.</div>'
focus='<div class="reveal-title">C3 — VOUS</div><div class="reveal-focus-duel"><div class="focus-hand"><span>VOUS</span><b>COULEUR à : As</b></div><div class="focus-vs">VS</div><div class="focus-hand opponent"><span>LILOU</span><b>Deux paires — 10 et 4</b></div></div>'
score='<div class="reveal-progress-score"><span>VOUS</span><b>3–0</b><span>LILOU</span></div>'
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    page=browser.new_page()
    page.route('**/*',lambda route:route.abort())
    n=0
    for w,h in [(568,320),(711,320),(844,390),(932,430),(1280,720),(1536,691),(1920,1080),(390,844)]:
        page.set_viewport_size({'width':w,'height':h})
        for head in [intro,focus]:
            page.set_content('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+styles+'</style></head><body class="pokaduel-game-live"><div id="result" class="result show"><div class="final-reveal-card final-v619 final-sequence-v847">'+head+score+'<div class="reveal-list">'+row*5+'</div></div></div></body></html>',wait_until='domcontentloaded')
            r=page.evaluate("""()=>{const t=document.querySelector('.reveal-title').getBoundingClientRect(),c=document.querySelector('.final-sequence-v847').getBoundingClientRect(),s=document.querySelector('.final-sequence-v847');return {title:t.height>0&&t.top>=0&&t.bottom<=innerHeight+1,card:c.top>=-1&&c.bottom<=innerHeight+1,rows:s.querySelectorAll('.reveal-row').length,scroll:s.scrollHeight>=s.clientHeight}}""")
            assert r['title'] and r['card'] and r['rows']==5,(w,h,r)
            n+=1
    browser.close()
    print('PASS',n,'isolated real-style reveal layouts (not physical device tests)')
print('PASS preserved save guard, close sequence, reveal timing and syntax')
