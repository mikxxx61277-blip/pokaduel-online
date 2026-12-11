// Exercise the real read-only economy endpoint with synthetic data; never contact a live service.
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{Readable}=require('node:stream');
let handler;
const calls=[],logs=[];
const http={createServer(fn){handler=fn;return {}}};
const baseline={ai:{played:42,wins:30,losses:12},playerState:{serverEconomy:{lives:4,regenAnchor:Date.now(),language:'fr',dailyDate:new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),updatedAt:Date.now()}}};
const before=JSON.stringify(baseline);
const mock=async(url,opt={})=>{
 calls.push({url,method:opt.method});
 assert.match(url,/\/rest\/v1\/player_stats_profiles\?/);
 assert.equal(opt.method,'GET');
 return new Response(JSON.stringify([{baseline_json:baseline,updated_at:new Date().toISOString()}]),{status:200});
};
const ctx={require:n=>n==='http'?http:n==='crypto'?crypto:n==='./server.js'?http.createServer(()=>{}):(()=>{throw Error(n)})(),process:{env:{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-fixture-only'},hrtime:process.hrtime},Buffer,console:{...console,info:(...args)=>logs.push(args)},fetch:mock,AbortSignal,setInterval:()=>({unref(){}}),setTimeout,clearTimeout,URL};
vm.runInNewContext(fs.readFileSync('bootstrap.js','utf8'),ctx);
function post(){return new Promise((resolve,reject)=>{
 const req=Readable.from([Buffer.from(JSON.stringify({syncCode:'SYNTHETIC-CODE-0001'}))]);req.url='/economy/state';req.method='POST';req.headers={};
 const res={headers:{},setHeader(k,v){this.headers[k]=v},writeHead(s,h){this.status=s;Object.assign(this.headers,h)},end(raw){resolve({status:this.status,headers:this.headers,body:JSON.parse(raw)})}};
 Promise.resolve(handler(req,res)).catch(reject);
});}
(async()=>{
 const r=await post();assert.equal(r.status,200);assert.equal(r.body.ok,true);assert.equal(r.body.economy.lives,4);assert.equal(r.body.result.type,'state');
 assert.match(r.headers['Server-Timing'],/^profile-lock;dur=\d+\.\d, profile-load;dur=\d+\.\d, economy;dur=\d+\.\d$/);
 assert.equal(calls.length,1);assert.equal(JSON.stringify(baseline),before);
 assert.equal(logs.length,1);assert.equal(logs[0][0],'[ECONOMY_STATE_TIMING]');
 const timing=JSON.parse(logs[0][1]);assert.deepEqual(Object.keys(timing).sort(),['loadMs','lockMs','totalMs']);for(const n of Object.values(timing))assert.ok(Number.isFinite(n)&&n>=0);
 console.log('PASS economy state read only; response preserved; timings contain no identifiers');
})().catch(e=>{console.error(e);process.exitCode=1;});
