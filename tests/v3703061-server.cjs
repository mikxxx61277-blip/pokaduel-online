// Test actual bootstrap HTTP handler in a VM. All identities and Supabase replies are synthetic.
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{Readable}=require('node:stream');
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
const invite='00000000-0000-4000-8000-000000000004',tokens=['A'.repeat(48),'B'.repeat(48),'C'.repeat(48)],dev=['a'.repeat(32),'b'.repeat(32)], calls=[];
let handler,code;const http={createServer(fn){handler=fn;return {}}};
const mock=async (url,opt={})=>{
 if(url.endsWith('/auth/v1/user')){const i=tokens.indexOf(String(opt.headers.Authorization).slice(7));return new Response(JSON.stringify(i<0?{}:{id:ids[i],email_confirmed_at:'2026-01-01'}),{status:i<0?401:200});}
 const p=JSON.parse(opt.body||'{}');calls.push(p);
 if(url.endsWith('/rpc/pd_invite_room_v3703061')){
  let d={ok:false};if(p.p_action==='bind'&&p.p_actor===ids[0]&&p.p_invite===invite&&p.p_device===dev[0]){code=p.p_code;d={ok:true,receiver:ids[1]};}
  if(p.p_action==='join'&&p.p_actor===ids[1]&&p.p_code===code&&p.p_device===dev[1]&&p.p_invite===invite)d={ok:true,sender:ids[0]};
  return new Response(JSON.stringify(d),{status:200});
 }
 if(url.endsWith('/rpc/pd_create_solo_v3703061'))return new Response(JSON.stringify({ok:true,created:true}),{status:200});
 throw Error('unexpected request '+url);
};
const ctx={require:n=>n==='http'?http:n==='crypto'?crypto:n==='./server.js'?http.createServer(()=>{}):(()=>{throw Error(n)})(),process:{env:{SUPABASE_URL:'https://gakktyuxsmliblhvikej.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-fixture-only'}},Buffer,console,fetch:mock,AbortSignal,setInterval:()=>({unref(){}}),setTimeout,clearTimeout,URL};
vm.runInNewContext(fs.readFileSync('bootstrap.js','utf8'),ctx);
function post(i,body,path='/account/lobby-game'){return new Promise((resolve,reject)=>{const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.url=path;req.method='POST';req.headers={authorization:'Bearer '+(tokens[i]||'Z'.repeat(48))};const res={writeHead(status){this.status=status},end(raw){resolve({status:this.status,...JSON.parse(raw)})}};Promise.resolve(handler(req,res)).catch(reject);});}
(async()=>{
 let r=await post(0,{action:'create',inviteId:invite,inviteDevice:dev[0]});assert.equal(r.ok,true);assert.equal(r.room.code,code);
 r=await post(2,{action:'join',code});assert.equal(r.ok,false);
 r=await post(1,{action:'join',code,inviteId:invite,inviteDevice:dev[0]});assert.equal(r.ok,false);
 r=await post(1,{action:'join',code,inviteId:invite,inviteDevice:dev[1]});assert.equal(r.ok,true);assert.equal(r.room.players.length,2);
 r=await post(0,{action:'status'});assert.equal(r.room.players.length,2);
 r=await post(2,{action:'create'});assert.equal(r.ok,true);assert.notEqual(r.room.code,code);
 r=await post(9,{confirm:'CREATE_NEW_SOLO',language:'fr'},'/account/solo-create');assert.equal(r.status,401);
 let n=calls.length;r=await post(2,{language:'fr'},'/account/solo-create');assert.equal(r.status,400);assert.equal(calls.length,n);
 r=await post(2,{confirm:'CREATE_NEW_SOLO',language:'de',p_actor:ids[0],p_hash:'bad'},'/account/solo-create');assert.equal(r.ok,true);
 const last=calls.at(-1);assert.equal(last.p_actor,ids[2]);assert.match(last.p_hash,/^[a-f0-9]{64}$/);assert.equal(last.p_baseline.ai.played,0);assert.equal(last.p_baseline.playerState.serverEconomy.lives,5);assert.equal(last.p_baseline.playerState.serverEconomy.language,'de');console.log('PASS actual server handler with synthetic auth/database');
})().catch(e=>{console.error(e);process.exitCode=1;});
