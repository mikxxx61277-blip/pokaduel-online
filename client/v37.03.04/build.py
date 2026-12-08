import pathlib, re, base64, hashlib, subprocess, sys
D=pathlib.Path(__file__).resolve().parent
base=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else D.parent/'POKADUEL_V37_03_03_3_TEST.html'
out=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else D.parent/'POKADUEL_V37_03_04_TEST.html'
raw=base.read_bytes();assert hashlib.sha256(raw).hexdigest()=='1f39199a264ab3376e9cc6f5baa679a33bb038228a87294b89868f4a0f58792f'
s=raw.decode(); marker='<script id="pd3408-game-source" type="application/octet-stream">'; m=re.search(re.escape(marker)+r'([A-Za-z0-9+/=]+)</script>',s);assert m
js=(D/'h2h.js').read_text();css=(D/'h2h.css').read_text()
def replace(t,a,b):
 assert t.count(a)==1,(a,t.count(a));return t.replace(a,b,1)
def patch(t):
 t=replace(t,' const tr=i=>(L[ctx.lang()]||L.fr)[i];',' const tr=i=>(L[ctx.lang()]||L.fr)[i];\n'+js)
 t=replace(t,' if(!data.items?.length)add(section,\'p\',tr(peer?16:8));'," if(peer)renderH2H370304(section,data.summary);\n if(!data.items?.length)add(section,'p',tr(peer?16:8));")
 t=replace(t,'button(actions,tr(14),()=>navigate(p,mode,0))','button(actions,ht(21),()=>navigate(p,mode,0))')
 t=replace(t,'pd_social_history_v370303','pd_social_history_v370304')
 t=replace(t,'</style><style id="pd3711-display-css">' if '</style><style id="pd3711-display-css">' in t else '</style><style>#pdSocial370301{','\n'+css+('\n</style><style id="pd3711-display-css">' if '</style><style id="pd3711-display-css">' in t else '\n</style><style>#pdSocial370301{'))
 return t.replace('V37.03.03.3 ·','V37.03.04 ·').replace('V37.03.03.3 TEST','V37.03.04 TEST')
inner=patch(base64.b64decode(m[1]).decode());outer=patch(s[:m.start(1)]+s[m.end(1):]);result=outer.replace(marker,marker+base64.b64encode(inner.encode()).decode(),1).encode();out.write_bytes(result)
for name,t in [('inner',inner),('outer',outer)]:
 a=t.index('function installHistory370303');b=t.index('return {render,reset};',a)+len('return {render,reset};')+2;f=D/(name+'-history.js');f.write_text(t[a:b]);subprocess.run(['node','--check',str(f)],check=True)
 (D/(name+'-new.html')).write_text(t)
print(out,len(result),hashlib.sha256(result).hexdigest())
