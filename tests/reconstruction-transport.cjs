'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const WebSocket=require('ws');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const sockets=[];
let child;
function socket(url){
  const ws=new WebSocket(url,{handshakeTimeout:8000,followRedirects:false});
  sockets.push(ws);
  const messages=[];
  ws.on('message',raw=>messages.push(JSON.parse(raw.toString())));
  ws.on('error',()=>{});
  return {ws,messages,async ready(){if(ws.readyState!==WebSocket.OPEN)await once(ws,'open');},
    send(obj){ws.send(JSON.stringify(obj));},
    async wait(predicate,label){
      const end=Date.now()+10000;
      while(Date.now()<end){
        const i=messages.findIndex(predicate);
        if(i>=0)return messages.splice(i,1)[0];
        if(ws.readyState===WebSocket.CLOSED)throw Error(label+' socket closed');
        await delay(30);
      }
      throw Error(label+' timeout');
    }};
}
async function realtime(){
  const env=Object.fromEntries(fs.readFileSync(path.join(process.env.RUNNER_TEMP,'pokaduel-local.env'),'utf8').split(/\r?\n/).filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^["']|["']$/g,'')]}));
  const u=new URL(env.API_URL);
  assert(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash,'Only disposable loopback allowed');
  const key=env.ANON_KEY;
  assert(key&&key.split('.').length===3,'Disposable legacy anon JWT required');
  u.protocol='ws:';u.pathname='/realtime/v1/websocket';u.searchParams.set('apikey',key);u.searchParams.set('vsn','1.0.0');
  const topic='realtime:ci-'+crypto.randomUUID();
  const a=socket(u.href),b=socket(u.href);
  await Promise.all([a.ready(),b.ready()]);
  for(const [client,ref] of [[a,'1'],[b,'2']]){
    client.send({topic,event:'phx_join',ref,join_ref:ref,payload:{config:{broadcast:{ack:true,self:false},presence:{key:'ci-'+ref},postgres_changes:[],private:false},access_token:key}});
    const reply=await client.wait(m=>m.event==='phx_reply'&&m.ref===ref,'Realtime join');
    assert.equal(reply.payload.status,'ok','Realtime join rejected');
  }
  console.log('REALTIME_TWO_CLIENTS_JOIN_OK');
  const marker=crypto.randomUUID();
  a.send({topic,event:'broadcast',ref:'3',join_ref:'1',payload:{type:'broadcast',event:'ci_probe',payload:{marker}}});
  const ack=await a.wait(m=>m.event==='phx_reply'&&m.ref==='3','Realtime broadcast ack');
  assert.equal(ack.payload.status,'ok');
  const received=await b.wait(m=>m.event==='broadcast'&&m.topic===topic&&m.payload?.event==='ci_probe','Realtime receiver');
  assert.equal(received.payload.payload.marker,marker);
  b.send({topic:'phoenix',event:'heartbeat',ref:'4',payload:{}});
  const beat=await b.wait(m=>m.event==='phx_reply'&&m.ref==='4','Realtime heartbeat');
  assert.equal(beat.payload.status,'ok');
  console.log('REALTIME_BROADCAST_ACK_RECEIVE_HEARTBEAT_OK');
  a.ws.terminate();b.ws.terminate();
}
async function game(){
  // No Supabase credentials or URLs for this legacy transport smoke test.
  // The original account project guard remains intact.
  const port=19473, base='http://127.0.0.1:'+port;
  const env={PATH:process.env.PATH,HOME:process.env.HOME,PORT:String(port),SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',POKADUEL_ECONOMY_SECRET:'ci-disposable-only'};
  child=spawn(process.execPath,['bootstrap.js'],{cwd:path.join(__dirname,'..'),env,stdio:'ignore'});
  let health;
  for(let i=0;i<80;i++){
    if(child.exitCode!==null)throw Error('POKADUEL startup exited');
    try{const r=await fetch(base+'/health',{redirect:'error',signal:AbortSignal.timeout(1000)});if(r.ok){health=await r.json();break;}}catch{}
    await delay(100);
  }
  assert(health&&health.ok===true&&health.app==='POKADUEL');
  assert.equal(health.multiplayerTurnSeconds,45);
  assert.equal(health.accountSoloTest,false);
  console.log('POKADUEL_REAL_BOOTSTRAP_HEALTH_GUARD_OK');
  const url='ws://127.0.0.1:'+port;
  const a=socket(url),b=socket(url),c=socket(url);
  await Promise.all([a.ready(),b.ready(),c.ready()]);
  const send=(s,id,type,extra={})=>s.send({protocol:'pokaduel-v1',clientId:id,type,...extra});
  send(a,'ci-host','create_room');
  const room=(await a.wait(m=>m.type==='created','Create private room')).room;
  assert.match(room,/^[A-Z0-9]{6}$/);
  send(b,'ci-guest','join_room',{room});
  const joined=await b.wait(m=>m.type==='joined','Guest join');
  assert.equal(joined.room,room);assert.equal(joined.role,'guest');
  assert.equal((await a.wait(m=>m.type==='peer_joined','Host peer')).peerId,'ci-guest');
  assert.equal((await b.wait(m=>m.type==='peer_joined','Guest peer')).peerId,'ci-host');
  send(c,'ci-third','join_room',{room});
  const refused=await c.wait(m=>m.type==='error','Third client refusal');
  assert.match(refused.message,/complet/i);
  const state={ended:false,ciMarker:crypto.randomUUID()};
  send(a,'ci-host','game_state',{state});
  const relayed=await b.wait(m=>m.type==='game_state','State relay');
  assert.deepEqual(relayed.state,state);assert.equal(relayed.room,room);
  // A positive round trip proves that the receiving client is still connected.
  // The third client must not see the room state.
  await delay(300);
  assert(!c.messages.some(m=>m.type==='game_state'&&m.state?.ciMarker===state.ciMarker));
  send(b,'ci-guest','leave_room');
  assert.equal((await a.wait(m=>m.type==='peer_left','Guest departure')).room,room);
  console.log('POKADUEL_PRIVATE_ROOM_TWO_PLAYERS_FULL_REFUSAL_RELAY_LEAVE_OK');
}
(async()=>{
  const watchdog=setTimeout(()=>{if(child)child.kill();for(const s of sockets)s.terminate();console.error('Integration watchdog timeout');process.exit(1)},60000);
  try{await realtime();await game();console.log('REALTIME_AND_POKADUEL_TRANSPORT_OK');}
  finally{clearTimeout(watchdog);for(const s of sockets)s.terminate();if(child&&child.exitCode===null){child.kill();await once(child,'exit');}}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
