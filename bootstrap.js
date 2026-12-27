'use strict';
const http=require('http');
const crypto=require('crypto');
const PROFILE_STATE_MAX_BYTES=512*1024, PROFILE_REQUEST_MAX_BYTES=1024*1024;
function profileStateTooLarge(value){return value!=null&&Buffer.byteLength(JSON.stringify(value),'utf8')>PROFILE_STATE_MAX_BYTES;}

const SUPABASE_URL=String(process.env.SUPABASE_URL||'').replace(/\/+$/,'');
const SUPABASE_SERVICE_ROLE_KEY=String(process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
const MAX=5, REGEN=30*60*1000;
const AD_MIN=Math.max(3000,Number(process.env.POKADUEL_AD_MIN_VIEW_MS||15000));
const AD_TTL=10*60*1000;
const SECRET=String(process.env.POKADUEL_ECONOMY_SECRET||SUPABASE_SERVICE_ROLE_KEY||'POKADUEL_DEV_ONLY_CHANGE_ME');
const locks=new Map();
function json(res,status,obj){res.writeHead(status,{'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization,x-pd-instance','cache-control':'no-store'});res.end(JSON.stringify(obj));}
function readJson(req,max=131072){return new Promise((resolve,reject)=>{let n=0,parts=[];req.on('data',c=>{n+=c.length;if(n>max){reject(new Error('BODY_TOO_LARGE'));req.destroy();return}parts.push(c)});req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')||'{}'))}catch(e){reject(new Error('INVALID_JSON'))}});req.on('error',reject)});}
async function sb(path,options={}){if(!SUPABASE_URL||!SUPABASE_SERVICE_ROLE_KEY)throw new Error('SUPABASE_SERVER_NOT_CONFIGURED');const r=await fetch(SUPABASE_URL+'/rest/v1/'+path,{...options,headers:{apikey:SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',...(options.headers||{})}});const txt=await r.text();let data=null;try{data=txt?JSON.parse(txt):null}catch(e){data=txt}if(!r.ok){const rpcError=path==='rpc/pokaduel_consume_life_atomic'&&data&&typeof data.message==='string'&&['NO_LIFE','STATS_PROFILE_NOT_FOUND'].includes(data.message)?data.message:null;const x=new Error(rpcError||'SUPABASE_'+r.status);x.detail=data;throw x}return data;}
function validCode(v){v=String(v||'').trim().toUpperCase();if(!/^[A-Z0-9-]{16,80}$/.test(v))throw new Error('BAD_SYNC_CODE');return v;}
function hash(v){return crypto.createHash('sha256').update(String(v||'')).digest('hex');}
function today(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const m=Object.fromEntries(p.map(x=>[x.type,x.value]));return `${m.year}-${m.month}-${m.day}`;}
function clone(x){return JSON.parse(JSON.stringify(x==null?null:x));}
async function lock(k,fn){const prev=locks.get(k)||Promise.resolve();let release;const mine=new Promise(r=>release=r);locks.set(k,prev.then(()=>mine));await prev;try{return await fn()}finally{release();}}
function freshSharedStats(){
  return{
    ai:{
      played:0,
      wins:0,
      losses:0,
      currentStreak:0,
      bestStreak:0,
      bestWinScore:'—',
      bestMargin:0,

      scoreWins:{
        '5-0':0,
        '4-1':0,
        '3-2':0
      },

      extremeSweeps:0,
      winningStraightFlushCols:0,
      winningQuadCols:0,
      remontadaWins:0,

      byDiff:{
        easy:{p:0,w:0,l:0},
        normal:{p:0,w:0,l:0},
        hard:{p:0,w:0,l:0},
        extreme:{p:0,w:0,l:0}
      }
    },

local:{
  played:0,
  j1Wins:0,
  j2Wins:0
},

online:{
  played:0,
  wins:0,
  losses:0,
  forfeits:0
},

history:[],

    playerState:null
  };
}

function nn(
  v,
  max=1000000
){
  v=Number(v);

  if(
    !Number.isFinite(v)
  ){
    return 0;
  }

  return Math.max(
    0,
    Math.min(
      max,
      Math.floor(v)
    )
  );
}

function normalizeSharedStats(raw){
  const r=
    raw&&
    typeof raw==='object'?
      raw:
      {};

  const a=
    r.ai&&
    typeof r.ai==='object'?
      r.ai:
      {};

  const out=
    freshSharedStats();

  for(const k of [
    'played',
    'wins',
    'losses',
    'currentStreak',
    'bestStreak',
    'bestMargin',
    'extremeSweeps',
    'winningStraightFlushCols',
    'winningQuadCols',
    'remontadaWins'
  ]){
    out.ai[k]=
      nn(a[k]);
  }

  out.ai.bestWinScore=
    String(
      a.bestWinScore||
      '—'
    ).slice(0,16);

  for(const k of [
    '5-0',
    '4-1',
    '3-2'
  ]){
    out.ai.scoreWins[k]=
      nn(
        a.scoreWins&&
        a.scoreWins[k]
      );
  }

  for(const d of [
    'easy',
    'normal',
    'hard',
    'extreme'
  ]){
    const x=
      a.byDiff&&
      a.byDiff[d]||
      {};

    out.ai.byDiff[d]={
      p:nn(x.p),
      w:nn(x.w),
      l:nn(x.l)
    };
  }

  const l=
    r.local&&
    typeof r.local==='object'?
      r.local:
      {};

  out.local={
    played:
      nn(l.played),

    j1Wins:
      nn(l.j1Wins),

    j2Wins:
      nn(l.j2Wins)
  };

const on=
  r.online&&
  typeof r.online==='object'?
    r.online:
    {};

out.online={
  played:
    nn(on.played),

  wins:
    nn(on.wins),

  losses:
    nn(on.losses),

  forfeits:
    nn(on.forfeits)
};


  out.history=
    Array.isArray(r.history)?
      r.history
        .slice(0,20)
        .map(x=>({
          ts:
            Number(
              x&&x.ts
            )||
            Date.now(),

          mode:
  x&&x.mode==='local'?
    'local':
  x&&x.mode==='online'?
    'online':
    'ai',

          diff:
            [
              'easy',
              'normal',
              'hard',
              'extreme'
            ].includes(
              x&&x.diff
            )?
              x.diff:
              undefined,

          result:
            String(
              x&&x.result||
              ''
            ).slice(0,24),

          score:
            String(
              x&&x.score||
              ''
            ).slice(0,16),

          best:
            String(
              x&&x.best||
              ''
            ).slice(0,160)
        })):
      [];
  if(
    r.playerState &&
    typeof r.playerState==='object'
  ){
    try{
      const playerStateText=
        JSON.stringify(
          r.playerState
        );

      // Reads never discard a previously stored profile just because it is large.
      // Bound the client payload and merged state at the write boundary instead.
      out.playerState=JSON.parse(playerStateText);
    }catch(e){}
  }
  return out;
}

function statsWouldRegress(current, next) {
  for (const k of ['played','wins','losses','bestStreak','bestMargin','extremeSweeps','winningStraightFlushCols','winningQuadCols','remontadaWins']) {
    if (next.ai[k] < current.ai[k]) return true;
  }
  for (const d of ['easy','normal','hard','extreme']) {
    for (const k of ['p','w','l']) if (next.ai.byDiff[d][k] < current.ai.byDiff[d][k]) return true;
  }
  for (const k of ['5-0','4-1','3-2']) if (next.ai.scoreWins[k] < current.ai.scoreWins[k]) return true;
  for (const k of ['played','j1Wins','j2Wins']) if (next.local[k] < current.local[k]) return true;
  return false;
}

// Preserve only known cumulative fields; never maximize lives or current streaks.
function preserveProfileProgress(previous, incoming) {
  const obj=v=>v && typeof v==='object' && !Array.isArray(v)?v:{};
  const a=obj(previous), b=obj(incoming);
  const out={...a,...b};
  const max=(x,y)=>Math.max(nn(x),nn(y));
  const union=(x,y)=>[...new Set([...(Array.isArray(x)?x:[]),...(Array.isArray(y)?y:[])].filter(v=>typeof v==='string'))];
  if(a.progression || b.progression){
    const x=obj(a.progression),y=obj(b.progression);
    out.progression={...x,...y,xp:max(x.xp,y.xp),perfectWeeks:{...obj(x.perfectWeeks),...obj(y.perfectWeeks)}};
    for(const k of Object.keys(obj(x.perfectWeeks))) if(x.perfectWeeks[k]===true)out.progression.perfectWeeks[k]=true;
  }
  if(a.dailyHistory || b.dailyHistory){
    const x=obj(a.dailyHistory),y=obj(b.dailyHistory);
    out.dailyHistory={...x,...y,totalStars:max(x.totalStars,y.totalStars)};
    for(const k of ['validatedDays','weeklyRewards','weeklyBonusRewards'])out.dailyHistory[k]=union(x[k],y[k]);
  }
  if(a.regularityDays || b.regularityDays)out.regularityDays=union(a.regularityDays,b.regularityDays);
  if(a.prestigeSync || b.prestigeSync){
    const x=obj(a.prestigeSync),y=obj(b.prestigeSync),p=obj(x.prestige),q=obj(y.prestige);
    const prestige={...p,...q};
    for(const k of ['extremeBest','hardPlusBest','humanDistinctBest','rematchWins','winningHands','royals','comebacks','multiplayerWins','dailyPlayed','dailyWins','dailyBest','perfectNonEasy','totalWins','totalGames','chameleon','overallBest','dominationBest'])prestige[k]=max(p[k],q[k]);
    for(const k of ['uniqueBeaten','uniqueHumanWins','modesWon','difficultiesWon'])prestige[k]=union(p[k],q[k]);
    out.prestigeSync={...x,...y,prestige,days:union(x.days,y.days)};
  }

  if(a.dailyHistoryV3326 || b.dailyHistoryV3326){
    const x=obj(a.dailyHistoryV3326),y=obj(b.dailyHistoryV3326);
    const h={...x,...y};
    for(const k of ['validatedDays','weeklyRewards','weeklyBonusRewards'])h[k]=union(x[k],y[k]).sort();
    h.totalStars=Math.max(max(x.totalStars,y.totalStars),h.validatedDays.length+3*h.weeklyBonusRewards.length);
    h.recoveryV1805=!!(x.recoveryV1805||y.recoveryV1805);
    out.dailyHistoryV3326=h;
  }
  if(a.weeklyEventsV2726 || b.weeklyEventsV2726){
    const x=obj(a.weeklyEventsV2726),y=obj(b.weeklyEventsV2726),monday=max(x.monday,y.monday),events=new Map();
    for(const e of [...(Array.isArray(x.events)?x.events:[]),...(Array.isArray(y.events)?y.events:[])]){
      if(!e||typeof e!=='object'||(monday&&Number(e.ts)<monday))continue;
      const id=String(e.id||[e.ts||0,e.diff||'',e.score||'',e.won?'1':'0'].join('|'));
      if(!events.has(id))events.set(id,e);
    }
    out.weeklyEventsV2726={...x,...y,monday,events:[...events.values()].sort((p,q)=>Number(p.ts)-Number(q.ts)).slice(-300)};
  }
  if(a.dailyChallengesV3326 || b.dailyChallengesV3326){
    const x=obj(a.dailyChallengesV3326),y=obj(b.dailyChallengesV3326);
    const date=[String(x.date||''),String(y.date||'')].sort().pop();
    const p=x.date===date?x:{},q=y.date===date?y:{};
    const tasks=new Map();
    for(const t of [...(Array.isArray(p.tasks)?p.tasks:[]),...(Array.isArray(q.tasks)?q.tasks:[])]){
      if(!t||typeof t!=='object'||t.id==null)continue;
      const old=tasks.get(t.id)||{},goal=Math.max(1,Number(old.goal||t.goal)||1),progress=Math.min(goal,max(old.progress,t.progress));
      tasks.set(t.id,{...t,...old,goal,progress,done:!!(old.done||t.done||progress>=goal)});
    }
    const list=[...tasks.values()];
    out.dailyChallengesV3326={...p,...q,date,tasks:list,validated:!!(p.validated||q.validated||list.filter(t=>t.done).length>=2),rewarded:!!(p.rewarded||q.rewarded),gamesToday:max(p.gamesToday,q.gamesToday),dailyWinsInRow:max(p.dailyWinsInRow,q.dailyWinsInRow),lastGameWon:!!(p.lastGameWon||q.lastGameWon)};
  }
  return Object.keys(out).length?out:null;
}


async function load(h){const rows=await sb('player_stats_profiles?profile_hash=eq.'+encodeURIComponent(h)+'&select=baseline_json,updated_at',{method:'GET'});if(!rows||!rows.length)throw new Error('STATS_PROFILE_NOT_FOUND');const b=rows[0].baseline_json&&typeof rows[0].baseline_json==='object'?clone(rows[0].baseline_json):{};Object.defineProperty(b,'__pdStamp',{value:rows[0].updated_at,enumerable:false});return b;}
async function save(h,b,stamp=b.__pdStamp){if(!stamp)throw new Error('STATS_CONFLICT');const rows=await sb('player_stats_profiles?profile_hash=eq.'+encodeURIComponent(h)+'&updated_at=eq.'+encodeURIComponent(stamp),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({baseline_json:b,updated_at:new Date(Math.max(Date.now(),(Date.parse(stamp)||0)+1)).toISOString()})});if(!Array.isArray(rows)||rows.length!==1)throw new Error('STATS_CONFLICT');}
function fresh(lang='fr'){return{schema:'POKADUEL_ECONOMY_V1',lives:MAX,regenAnchor:Date.now(),language:/^(fr|en|de|es|it|pt)$/.test(lang)?lang:'fr',dailyDate:today(),dailyFreeUsed:false,recentRewardNonces:[],updatedAt:Date.now()};}
function normalize(x){const now=Date.now();x=x&&typeof x==='object'?clone(x):fresh();x.schema='POKADUEL_ECONOMY_V1';x.lives=Math.max(0,Math.min(MAX,Math.floor(Number(x.lives)||0)));x.regenAnchor=Number(x.regenAnchor)||now;x.language=/^(fr|en|de|es|it|pt)$/.test(String(x.language||''))?String(x.language):'fr';x.dailyDate=/^\d{4}-\d{2}-\d{2}$/.test(String(x.dailyDate||''))?String(x.dailyDate):today();x.dailyFreeUsed=!!x.dailyFreeUsed;x.recentRewardNonces=Array.isArray(x.recentRewardNonces)?x.recentRewardNonces.map(String).slice(-20):[];if(x.dailyDate!==today()){x.dailyDate=today();x.dailyFreeUsed=false;x.updatedAt=now}if(x.lives>=MAX){x.lives=MAX;x.regenAnchor=now}else{const add=Math.floor(Math.max(0,now-x.regenAnchor)/REGEN);if(add>0){x.lives=Math.min(MAX,x.lives+add);x.regenAnchor+=add*REGEN;if(x.lives>=MAX)x.regenAnchor=now;x.updatedAt=now}}x.updatedAt=Number(x.updatedAt)||now;return x;}
function economyOf(b){const ps=b.playerState&&typeof b.playerState==='object'?b.playerState:(b.playerState={});if(!ps.serverEconomy){let lang='fr';try{lang=String(ps.accountSync&&ps.accountSync.language&&ps.accountSync.language.value||'fr')}catch(e){}ps.serverEconomy=fresh(lang)}ps.serverEconomy=normalize(ps.serverEconomy);return ps.serverEconomy;}
function publicState(e){e=normalize(e);return{schema:e.schema,lives:e.lives,maxLives:MAX,regenMinutes:30,nextLifeSeconds:e.lives>=MAX?0:Math.max(0,Math.ceil((REGEN-(Date.now()-e.regenAnchor))/1000)),regenAnchor:e.regenAnchor,language:e.language,dailyDate:e.dailyDate,dailyFreeUsed:e.dailyFreeUsed,updatedAt:e.updatedAt,serverNow:Date.now()};}
function status(m){if(m==='ACCOUNT_AUTH_REQUIRED')return 401;if(m==='ACCOUNT_NOT_LINKED'||m==='ACCOUNT_TEST_ONLY')return 403;if(['ACCOUNT_DEVICE_ACTIVE','ACCOUNT_LEASE_EXPIRED','ACCOUNT_STALE_SNAPSHOT'].includes(m))return 409;if(m==='STATS_PROFILE_NOT_FOUND')return 404;if(m==='AD_COOLDOWN'||m==='LIVES_FULL')return 409;if(['NO_LIFE','STATS_CONFLICT','STATS_REGRESSION','PROFILE_STATE_TOO_LARGE'].includes(m))return 409;if(['BAD_AD_RECEIPT','AD_TOO_SHORT','AD_RECEIPT_REPLAY'].includes(m))return 403;if(String(m).startsWith('BAD_'))return 400;return 500;}
async function mutate(req,body,fn){const h=requestProfileHash(req,body);return await lock(h,async()=>{guardAccountWriter(req,h);const b=await load(h),e=economyOf(b),result=await fn(e,b,h);e.updatedAt=Date.now();await save(h,b);return{economy:publicState(e),result};});}
function b64(x){return Buffer.from(x).toString('base64url');}
function sign(p){return crypto.createHmac('sha256',SECRET).update(p).digest('base64url');}
function makeReceipt(h){const p=b64(JSON.stringify({h,iat:Date.now(),exp:Date.now()+AD_TTL,n:crypto.randomBytes(16).toString('hex')}));return p+'.'+sign(p);}
function verifyReceipt(token,h){const [p,s]=String(token||'').split('.');if(!p||!s)throw new Error('BAD_AD_RECEIPT');const expected=sign(p),a=Buffer.from(s),b=Buffer.from(expected);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))throw new Error('BAD_AD_RECEIPT');let d;try{d=JSON.parse(Buffer.from(p,'base64url').toString('utf8'))}catch(e){throw new Error('BAD_AD_RECEIPT')}const now=Date.now();if(d.h!==h||now>Number(d.exp)||now<Number(d.iat))throw new Error('BAD_AD_RECEIPT');if(now-Number(d.iat)<AD_MIN)throw new Error('AD_TOO_SHORT');return d;}
async function handleEconomy(req,res){try{const body=await readJson(req);if(req.url==='/economy/state'){const h=requestProfileHash(req,body);const out=await lock(h,async()=>{if(req.pdAccount)guardAccountWriter(req,h);const b=await load(h);return{economy:publicState(economyOf(b)),result:{type:'state'}}});return json(res,200,{ok:true,...out})}if(req.url==='/economy/consume'){const kind=body.kind==='daily'?'daily':'standard';const h=requestProfileHash(req,body);const started=process.hrtime.bigint();let rpcMs=0;const out=await lock(h,async()=>{guardAccountWriter(req,h);const rpcStart=process.hrtime.bigint();const data=await sb('rpc/pokaduel_consume_life_atomic',{method:'POST',body:JSON.stringify({p_profile_hash:h,p_kind:kind})});rpcMs=Number(process.hrtime.bigint()-rpcStart)/1e6;const e=normalize(data.economy);if(req.pdAccount&&kind==='daily'&&data.result?.allowed===true&&Number(data.result.cost)===0){const lease=activeAccountLease(h);if(lease&&lease.owner===req.pdAccount.owner){if(lease.dailyPermitDay!==today())lease.start35=Date.now();lease.dailyPermitDay=today();}}return{economy:publicState(e),result:data.result}});const totalMs=Number(process.hrtime.bigint()-started)/1e6;console.info('[ECONOMY_CONSUME_TIMING]',JSON.stringify({rpcMs:Math.round(rpcMs),totalMs:Math.round(totalMs),kind,ok:true}));res.setHeader('Server-Timing','supabase;dur='+rpcMs.toFixed(1)+', economy;dur='+totalMs.toFixed(1));return json(res,200,{ok:true,...out})}if(req.url==='/economy/language'){const lang=String(body.language||'');if(!/^(fr|en|de|es|it|pt)$/.test(lang))throw new Error('BAD_LANGUAGE');const out=await mutate(req,body,async e=>{e.language=lang;return{language:lang}});return json(res,200,{ok:true,...out})}if(req.url==='/economy/ad-start'){const h=requestProfileHash(req,body);return await lock(h,async()=>{guardAccountWriter(req,h);const b=await load(h);if(economyOf(b).lives>=MAX)throw Error('LIVES_FULL');if(req.pdAccount?.uid)await reserveReward3804(req.pdAccount.uid);const receiptIdentity=req.pdAccount?hash('ACCOUNT-AD:'+h+':'+req.pdAccount.owner):h;return json(res,200,{ok:true,receipt:makeReceipt(receiptIdentity),minimumViewSeconds:Math.ceil(AD_MIN/1000)})})}if(req.url==='/economy/reward'){const h=requestProfileHash(req,body),r=verifyReceipt(body.receipt,req.pdAccount?hash('ACCOUNT-AD:'+h+':'+req.pdAccount.owner):h);const out=await lock(h,async()=>{guardAccountWriter(req,h);const b=await load(h),e=economyOf(b);if(e.recentRewardNonces.includes(String(r.n)))throw new Error('AD_RECEIPT_REPLAY');e.recentRewardNonces.push(String(r.n));e.recentRewardNonces=e.recentRewardNonces.slice(-20);if(e.lives<MAX)e.lives++;if(e.lives>=MAX)e.regenAnchor=Date.now();e.updatedAt=Date.now();await save(h,b);return{economy:publicState(e),result:{rewarded:true,amount:1}}});return json(res,200,{ok:true,...out})}return json(res,404,{ok:false,error:'NOT_FOUND'})}catch(e){const m=String(e&&e.message||e);return json(res,status(m),{ok:false,error:m,...(m==='AD_COOLDOWN'&&Number.isFinite(e.retryAfterMs)?{retryAfterMs:e.retryAfterMs}:{})})}}
async function recordSoloResult(req,res){
try{
 const p=await readJson(req),h=requestProfileHash(req,p),id=String(p.eventId||''),result=p.result;
 if(!/^[a-f0-9-]{36}$/i.test(id)||!['win','loss','tie'].includes(result))return json(res,400,{ok:false,error:'BAD_RESULT_EVENT'});
 return await lock(h,async()=>{guardAccountWriter(req,h);
 for(let attempt=0;attempt<5;attempt++){
 const b=await load(h),ledger=b.soloResultLedgerV3365||{};
 if(Object.prototype.hasOwnProperty.call(ledger,id))return json(res,ledger[id]===result?200:409,{ok:ledger[id]===result,duplicate:true,stats:b});
 if(Object.keys(ledger).length>=10000)return json(res,409,{ok:false,error:'RESULT_LEDGER_FULL'});
 const a=b.ai||(b.ai={});a.played=nn(a.played)+1;
 if(result==='win'){a.wins=nn(a.wins)+1;a.currentStreak=nn(a.currentStreak)+1;a.bestStreak=Math.max(nn(a.bestStreak),a.currentStreak);}
 else if(result==='loss'){a.losses=nn(a.losses)+1;a.currentStreak=0;}
 else a.ties=nn(a.ties)+1;
 b.soloResultLedgerV3365={...ledger,[id]:result};
 try{await save(h,b);return json(res,200,{ok:true,duplicate:false,stats:b});}catch(e){if(e.message!=='STATS_CONFLICT')throw e;}
 }
 return json(res,409,{ok:false,error:'STATS_CONFLICT'});
 });
}catch(e){return json(res,status(e.message),{ok:false,error:e.message});}
}
async function authoritativeStatsSave(req,res){try{const p=await readJson(req,PROFILE_REQUEST_MAX_BYTES),h=requestProfileHash(req,p);return await lock(h,async()=>{guardAccountWriter(req,h);const cur=await load(h);if(req.pdAccount&&p.expectedRevision!==accountRevision(cur))return json(res,409,{ok:false,error:'ACCOUNT_STALE_SNAPSHOT'});const incoming=p.stats&&typeof p.stats==='object'?clone(p.stats):{};if(profileStateTooLarge(incoming.playerState))throw new Error('PROFILE_STATE_TOO_LARGE');if(statsWouldRegress(normalizeSharedStats(cur),normalizeSharedStats(incoming)))return json(res,409,{ok:false,error:'STATS_REGRESSION',stats:cur});if(cur.soloResultLedgerV3365){return json(res,409,{ok:false,error:'EVENT_PROTOCOL_REQUIRED',stats:cur});}if(cur.online)incoming.online=clone(cur.online);incoming.playerState=preserveProfileProgress(cur.playerState,incoming.playerState);const cps=cur.playerState&&typeof cur.playerState==='object'?cur.playerState:{},ips=incoming.playerState&&typeof incoming.playerState==='object'?incoming.playerState:(incoming.playerState={});ips.serverEconomy=cps.serverEconomy?normalize(cps.serverEconomy):fresh(String(ips.accountSync&&ips.accountSync.language&&ips.accountSync.language.value||'fr'));if(profileStateTooLarge(incoming.playerState))throw new Error('PROFILE_STATE_TOO_LARGE');await save(h,incoming,cur.__pdStamp);return json(res,200,{ok:true,stats:incoming,...(req.pdAccount?{revision:accountRevision(incoming)}:{})})})}catch(e){const m=String(e&&e.message||e);return json(res,status(m),{ok:false,error:m})}}
async function authoritativeStatsInit(req,res){try{const p=await readJson(req,PROFILE_REQUEST_MAX_BYTES),h=requestProfileHash(req,p);return await lock(h,async()=>{guardAccountWriter(req,h);const rows=await sb('player_stats_profiles?profile_hash=eq.'+encodeURIComponent(h)+'&select=profile_hash,baseline_json',{method:'GET'});if(!rows||!rows.length){const b=p.stats&&typeof p.stats==='object'?clone(p.stats):{},ps=b.playerState&&typeof b.playerState==='object'?b.playerState:(b.playerState={});delete ps.serverEconomy;economyOf(b);if(profileStateTooLarge(b.playerState))throw new Error('PROFILE_STATE_TOO_LARGE');await sb('player_stats_profiles',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({profile_hash:h,baseline_json:b})})}const b=await load(h);return json(res,200,{ok:true,stats:b})})}catch(e){const m=String(e&&e.message||e);return json(res,status(m),{ok:false,error:m})}}

/* V34.08.2: acknowledged release and explicit authenticated device transfer, TEST only. */
const ACCOUNT_TEST_URL='https://gakktyuxsmliblhvikej.supabase.co';
const ACCOUNT_PUBLIC_KEY='sb_publishable_JpaCISipn-i1tR_ICuUsEg_vqCxm5V-';
const ACCOUNT_LEASE_MS=180000;
const accountLeases=new Map();
const accountPaths=new Set(['/stats/load','/stats/init','/stats/save','/economy/state','/economy/consume','/economy/language','/economy/ad-start','/economy/reward','/daily-duel/result','/daily-duel/ranking']);
function activeAccountLease(h){const l=accountLeases.get(h);if(l&&l.until>Date.now())return l;if(l)accountLeases.delete(h);return null;}
function guardAccountWriter(req,h){const l=activeAccountLease(h);if(req.pdAccount){if(!l||l.owner!==req.pdAccount.owner)throw Error('ACCOUNT_LEASE_EXPIRED');l.until=Date.now()+ACCOUNT_LEASE_MS;}else if(l)throw Error('ACCOUNT_DEVICE_ACTIVE');}
function requestProfileHash(req,p){return req.pdAccount?req.pdAccount.h:hash(validCode(p.syncCode));}
function accountRevision(b){const x=clone(b);if(x&&x.playerState)delete x.playerState.serverEconomy;function stable(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(stable).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';}return hash(stable(x));}
async function verifyAccount(req,lobbyOnly=false){
 if(SUPABASE_URL!==ACCOUNT_TEST_URL)throw Error('ACCOUNT_TEST_ONLY');
 const bearer=String(req.headers.authorization||'');
 if(!/^Bearer [A-Za-z0-9_.-]{40,8192}$/.test(bearer))throw Error('ACCOUNT_AUTH_REQUIRED');
 const rr=await fetch(ACCOUNT_TEST_URL+'/auth/v1/user',{headers:{apikey:ACCOUNT_PUBLIC_KEY,Authorization:bearer},signal:AbortSignal.timeout(10000)});
 if(rr.status===401||rr.status===403)throw Error('ACCOUNT_AUTH_REQUIRED');if(!rr.ok)throw Error('ACCOUNT_AUTH_UNAVAILABLE');
 const u=await rr.json();if(!u.id||!u.email_confirmed_at||u.is_anonymous||!/^[a-f0-9-]{36}$/i.test(u.id))throw Error('ACCOUNT_AUTH_REQUIRED');
 if(lobbyOnly)return {uid:u.id};
 const link=await sb('pd_account_profile_links?user_id=eq.'+encodeURIComponent(u.id)+'&select=profile_hash');
 if(!Array.isArray(link)||link.length!==1||!/^[a-f0-9]{64}$/.test(link[0].profile_hash))throw Error('ACCOUNT_NOT_LINKED');
 // V34.09: the JWT was verified by Auth /user above. Bind a page instance to the verified session ID, not the rotating access token.
 const instance=req.headers['x-pd-instance'];
 if(instance===undefined)return {uid:u.id,h:link[0].profile_hash,owner:hash(bearer)};
 if(typeof instance!=='string'||!/^[a-f0-9]{32}$/.test(instance))throw Error('ACCOUNT_AUTH_REQUIRED');
 let claims;try{claims=JSON.parse(Buffer.from(bearer.slice(7).split('.')[1],'base64url').toString('utf8'));}catch(_){throw Error('ACCOUNT_AUTH_REQUIRED')}
 if(claims.sub!==u.id||typeof claims.session_id!=='string'||!/^[a-f0-9-]{36}$/i.test(claims.session_id))throw Error('ACCOUNT_AUTH_REQUIRED');
 return {uid:u.id,h:link[0].profile_hash,owner:hash('v3409:'+u.id+':'+claims.session_id+':'+instance)};
}

const PD3705=(()=>{
 'use strict';
 const RULES=Object.freeze({graceGames:0,everyGames:null,randomGames:[3,4,5],modeSwitchExtra:true,interstitialGapMs:480000,rewardGapMs:480000,dailyCap:null,simulationMs:3000});
 const day=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const pick=()=>3+Math.floor(Math.random()*3);
 const fresh=t=>({v:1,nextGap:pick(),lastNormalMode:null,lastTrigger:null,modeSwitchShown:0,day:day(t),normal:0,solo:0,multi:0,forfeits:0,shown:0,today:0,lastShownAt:0,lastShownNormal:0,lastRewardAt:0,rewarded:0,rewardStarts:0,closedAuto:0,closedEarly:0,closedHidden:0,displayErrors:0,checks:0,lastCheck:null,lastEnd:'none',lastPlacement:null,seen:[]});
 const validCount=x=>Number.isSafeInteger(x)&&x>=0;
 function normalize(s,t){
  if(!s||s.v!==1)throw Error('INVALID_AD_STATE');
  for(const k of ['normal','solo','multi','forfeits','shown','today','lastShownNormal','rewarded','rewardStarts','closedAuto','closedEarly','closedHidden','displayErrors','checks'])if(!validCount(s[k]))throw Error('INVALID_AD_STATE');
  if(s.solo+s.multi!==s.normal||s.lastShownNormal>s.normal||s.today>s.shown)throw Error('INVALID_AD_STATE');
  for(const k of ['lastShownAt','lastRewardAt'])if(!Number.isFinite(s[k])||s[k]<0)throw Error('INVALID_AD_STATE');
  if(!Array.isArray(s.seen)||s.seen.some(x=>typeof x!=='string'))throw Error('INVALID_AD_STATE');
  if(![3,4,5].includes(s.nextGap))s.nextGap=pick();
  // Lazy backward-compatible upgrade: no reset or replay of historical impressions.
  if(!['solo','private','ranked','multi'].includes(s.lastNormalMode)){
   const last=s.lastEnd==='normal'?[...s.seen].reverse().find(x=>x.startsWith('e:')):null;
   s.lastNormalMode=last?.startsWith('e:solo:')?'solo':last?.startsWith('e:mp:')?'multi':null;
  }
  if(!validCount(s.modeSwitchShown)||s.modeSwitchShown>s.shown)s.modeSwitchShown=0;
  if(!['MODE_SWITCH','GAME_INTERVAL'].includes(s.lastTrigger))s.lastTrigger=null;
  if(s.day!==day(t)){s.day=day(t);s.today=0;}
  return s;
 }
 const remaining=s=>Math.max(0,s.lastShownNormal+s.nextGap-s.normal);
 // A mode change is eligible only after a newly completed normal duel, never from menu navigation.
 function modeSwitch(s,targetMode){
  if(s.lastEnd!=='normal'||s.normal<=s.lastShownNormal||!['solo','private','ranked'].includes(targetMode))return false;
  const previous=s.lastNormalMode;
  return previous==='multi'?targetMode==='solo':['solo','private','ranked'].includes(previous)&&previous!==targetMode;
 }
 function trigger(s,targetMode){
  if(s.lastEnd!=='normal')return null;
  if(remaining(s)===0)return 'GAME_INTERVAL';
  return modeSwitch(s,targetMode)?'MODE_SWITCH':null;
 }
 function reason(s,t,c={}){
  if(c.safe!==true||c.active||c.searching||c.reveal||c.fireworks||c.rewardBusy||c.hidden||c.noLife||c.daily||c.otherDialog)return 'UNSAFE_TRANSITION';
  if(s.lastEnd!=='normal')return 'NO_NORMAL_END';
  if(!trigger(s,c.targetMode))return 'GAMES_REMAINING';
  if(s.lastShownAt&&t-s.lastShownAt<RULES.interstitialGapMs)return 'INTERSTITIAL_GAP';
  if(s.lastRewardAt&&t-s.lastRewardAt<RULES.rewardGapMs)return 'REWARD_GAP';
  return 'ELIGIBLE';
 }
 function once(s,id){if(!id||s.seen.includes(id))return false;s.seen.push(id);if(s.seen.length>2048)s.seen=s.seen.slice(-2048);return true;}
 function apply(s,t,e){
  if(e.type==='start'&&typeof e.id==='string'&&once(s,'s:'+e.id))s.lastEnd='none';
  if(e.type==='end'&&typeof e.id==='string'&&/^(solo|mp):/.test(e.id)&&once(s,'e:'+e.id)){
   if(e.normal===true){s.normal++;if(e.id.startsWith('solo:')){s.solo++;s.lastNormalMode='solo';}else{s.multi++;s.lastNormalMode=['private','ranked'].includes(e.gameMode)?e.gameMode:'multi';}s.lastEnd='normal';}
   else{s.forfeits++;s.lastEnd='forfeit';}
  }
  if(e.type==='reward-start')s.rewardStarts++;
  if(e.type==='reward'){s.rewarded++;/* Reward clock reserved by the authenticated start endpoint; late telemetry cannot extend it. */}
  if(e.type==='check'){s.checks++;s.lastCheck={at:t,placement:String(e.placement),reason:reason(s,t,e.context),trigger:trigger(s,e.context?.targetMode)};}
  if((e.type==='claim'&&reason(s,t,e.context)==='ELIGIBLE')||e.type==='paired-claim'){
   const why=e.type==='paired-claim'?(e.trigger==='MODE_SWITCH'?'MODE_SWITCH':'GAME_INTERVAL'):trigger(s,e.context?.targetMode);
   s.lastTrigger=why;
   if(why==='MODE_SWITCH')s.modeSwitchShown=(s.modeSwitchShown||0)+1;
   s.shown++;s.today++;s.lastShownAt=t;s.lastShownNormal=s.normal;s.nextGap=pick();s.lastPlacement=String(e.placement);
   s.lastCheck={at:t,placement:s.lastPlacement,reason:'SIMULATED_SHOWN',trigger:why};
  }
  if(e.type==='close'){if(e.reason==='auto')s.closedAuto++;else if(e.reason==='hidden')s.closedHidden++;else s.closedEarly++;}
  if(e.type==='error')s.displayErrors++;
  return s;
 }
 function applyOnce(s,t,e){
  if(!e||typeof e.op!=='string'||!/^([a-f0-9]{32})$/.test(e.op))throw Error('BAD_AD_EVENT');
  if(!once(s,'op:'+e.op))return s;
  return apply(s,t,e);
 }
 return Object.freeze({reason,trigger,modeSwitch,apply,applyOnce,fresh,normalize,remaining,RULES});
})();

/* V37.05.02 TEST only. Separate table, no profile/economy writes. Single Render instance. */
const AD_TABLE_370502='pd_ad_interstitial_v370502';
let adQueue370502=Promise.resolve();
function adLock370502(fn){const run=adQueue370502.then(fn,fn);adQueue370502=run.catch(()=>{});return run;}
function adState370502(s,now){
 const x=PD3705.normalize(s,now);
 if(x.seen.length>2048||x.seen.some(v=>v.length>180)||x.lastShownAt>now||x.lastRewardAt>now)throw Error('BAD_AD_STATE');
 return x;
}
async function adLoad370502(uids){
 const rows=await sb(AD_TABLE_370502+'?uid=in.('+uids.join(',')+')&select=uid,state',{signal:AbortSignal.timeout(6000)});
 return new Map(rows.map(r=>[r.uid,adState370502(r.state,Date.now())]));
}
async function adSave370502(rows){await sb(AD_TABLE_370502+'?on_conflict=uid',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows),signal:AbortSignal.timeout(6000)});}
function adEvent370502(e){
 if(!e||!/^([a-f0-9]{32})$/.test(e.op)||!['start','end','reward-start','reward','check','claim','close','error'].includes(e.type))throw Error('BAD_AD_EVENT');
 const x={type:e.type,op:e.op};
 if(['start','end'].includes(e.type)){if(typeof e.id!=='string'||!/^(solo|mp):[A-Za-z0-9_-]{1,120}$/.test(e.id))throw Error('BAD_AD_GAME');x.id=e.id;x.normal=e.normal===true;if(e.id.startsWith('mp:')&&['private','ranked'].includes(e.gameMode))x.gameMode=e.gameMode;}
 if(e.type==='check'||e.type==='claim'){if(e.placement!=='solo-standard')throw Error('BAD_AD_PLACEMENT');x.placement=e.placement;x.context={safe:e.context?.safe===true};if(e.context?.targetMode==='solo')x.context.targetMode='solo';for(const k of ['active','searching','reveal','fireworks','rewardBusy','hidden','noLife','daily','otherDialog'])x.context[k]=e.context?.[k]===true;}
 if(e.type==='close')x.reason=['auto','hidden','early'].includes(e.reason)?e.reason:'early';
 return x;
}
async function handleAds370502(req,res){
 try{const {uid}=await verifyAccount(req,true),p=await readJson(req,131072);
  if(!Array.isArray(p.events)||p.events.length>128)throw Error('BAD_AD_EVENTS');
  const events=p.events.map(adEvent370502);
  return await adLock370502(async()=>{const now=Date.now(),states=await adLoad370502([uid]);let state=states.get(uid);
   if(!state){try{state=p.seed?adState370502({...p.seed,lastShownAt:Math.min(now,p.seed.lastShownAt),lastRewardAt:Math.min(now,p.seed.lastRewardAt)},now):PD3705.fresh(now);}catch(_){state=PD3705.fresh(now);}}
   for(const e of events)PD3705.applyOnce(state,now,e);
   if(events.length||!states.has(uid))await adSave370502([{uid,state}]);
   return json(res,200,{ok:true,state});
  });
 }catch(e){const m=String(e?.message||e);return json(res,m.startsWith('BAD_')?400:m==='ACCOUNT_AUTH_REQUIRED'?401:m==='ACCOUNT_TEST_ONLY'?403:503,{ok:false,error:'AD_SYNC_UNAVAILABLE'});}
}
function adGaps370502(s,now){return (!s.lastShownAt||now-s.lastShownAt>=PD3705.RULES.interstitialGapMs)&&(!s.lastRewardAt||now-s.lastRewardAt>=PD3705.RULES.rewardGapMs);}
// V38.04: reserve a rewarded ad atomically against the same account-wide clock as interstitials (TEST).
async function reserveReward3804(uid){return adLock370502(async()=>{const now=Date.now(),states=await adLoad370502([uid]),state=states.get(uid)||PD3705.fresh(now);if(!adGaps370502(state,now)){const e=Error('AD_COOLDOWN');e.retryAfterMs=Math.max(0,state.lastShownAt?PD3705.RULES.interstitialGapMs-(now-state.lastShownAt):0,state.lastRewardAt?PD3705.RULES.rewardGapMs-(now-state.lastRewardAt):0);throw e;}state.lastRewardAt=now;await adSave370502([{uid,state}]);});}
async function adPairEligible370502(uids,targetMode=null){return adLock370502(async()=>{
 const states=await adLoad370502(uids),now=Date.now(),a=uids.map(u=>states.get(u));
 if(!a.every(s=>s&&adGaps370502(s,now)))return null;
 const triggers=a.map(s=>PD3705.trigger(s,targetMode));
 if(triggers.includes('GAME_INTERVAL'))return 'GAME_INTERVAL';
 if(triggers.includes('MODE_SWITCH'))return 'MODE_SWITCH';
 return null;
});}
async function adPairClaim370502(uids,id,trigger){return adLock370502(async()=>{const states=await adLoad370502(uids),now=Date.now();if(uids.some(u=>!states.has(u)))throw Error('AD_STATE_MISSING');if(uids.some(u=>!states.get(u).seen.includes('op:'+id)&&!adGaps370502(states.get(u),now)))throw Error('AD_COOLDOWN');const rows=uids.map(uid=>{const state=states.get(uid);if(!state.seen.includes('op:'+id)){PD3705.applyOnce(state,now,{type:'paired-claim',op:id,placement:'multi-synchronized',trigger});PD3705.apply(state,now,{type:'close',reason:'auto'});}return {uid,state};});await adSave370502(rows);});}
function cancelAdPause370502(r){r.adPause=null;r.skipAdOnce=true;r.players.forEach(p=>p.ready=false);}

/* V34.12A private authenticated lobby; NO game, economy or profile writes. Single TEST process only. */
const alphaRooms=new Map(),alphaSeats=new Map(),alphaAttempts=new Map();
const ALPHA_TTL=10*60*1000,ALPHA_PRESENT=25000;
function alphaRemove(room){alphaRooms.delete(room.code);for(const p of room.players)if(alphaSeats.get(p.uid)===room.code)alphaSeats.delete(p.uid);}
function alphaPrune(now){for(const room of alphaRooms.values())if(room.expires<=now)alphaRemove(room);for(const [uid,a] of alphaAttempts)if(a.until<=now)alphaAttempts.delete(uid);}
function alphaView(room,uid,now){if(!room)return null;return {code:room.code,role:room.players[0].uid===uid?'J1':'J2',players:room.players.map((p,i)=>({role:'J'+(i+1),you:p.uid===uid,ready:p.ready,connected:now-p.seen<=ALPHA_PRESENT})),bothReady:room.players.length===2&&room.players.every(p=>p.ready&&now-p.seen<=ALPHA_PRESENT),expiresIn:Math.max(0,Math.ceil((room.expires-now)/1000))};}
async function handleAlphaLobby(req,res){
 try{
  const a=await verifyAccount(req,true),p=await readJson(req,2048),uid=a.uid,now=Date.now();
  alphaPrune(now);const action=p?.action;
  if(!['create','join','status','ready','leave'].includes(action))return json(res,400,{ok:false,error:'BAD_ACTION'});
  let room=alphaRooms.get(alphaSeats.get(uid));
  if(action==='create'||action==='join'){
   if(room)return json(res,409,{ok:false,error:'ALREADY_IN_ROOM',room:alphaView(room,uid,now)});
   let limit=alphaAttempts.get(uid);if(!limit){limit={count:0,until:now+60000};alphaAttempts.set(uid,limit);}
   if(++limit.count>10)return json(res,429,{ok:false,error:'TRY_LATER'});
   if(action==='create'){
    if(alphaRooms.size>=100)return json(res,503,{ok:false,error:'LOBBY_FULL'});
    let code;do{code=crypto.randomBytes(5).toString('hex').toUpperCase()}while(alphaRooms.has(code));
    room={code,players:[{uid,ready:false,seen:now}],expires:now+ALPHA_TTL};alphaRooms.set(code,room);alphaSeats.set(uid,code);
   }else{
    const code=String(p.code||'').trim().toUpperCase();if(!/^[A-F0-9]{10}$/.test(code))return json(res,400,{ok:false,error:'BAD_ROOM_CODE'});
    room=alphaRooms.get(code);if(!room||room.players.length!==1)return json(res,404,{ok:false,error:'ROOM_UNAVAILABLE'});
    room.players.push({uid,ready:false,seen:now});alphaSeats.set(uid,code);room.expires=now+ALPHA_TTL;
   }
  }
  if(action==='leave'&&room){if(room.players[0].uid===uid){alphaRemove(room);}else{room.players=room.players.filter(x=>x.uid!==uid);alphaSeats.delete(uid);room.players[0].ready=false;}room=null;}
  if(room){const me=room.players.find(x=>x.uid===uid);if(!me)return json(res,403,{ok:false,error:'NOT_MEMBER'});
   me.seen=now;room.expires=now+ALPHA_TTL;
   if(action==='ready')me.ready=p.ready===true;
  }
  return json(res,200,{ok:true,room:alphaView(room,uid,now),stage:'LOBBY_ONLY'});
 }catch(e){const m=String(e&&e.message||e);return json(res,m==='ACCOUNT_AUTH_REQUIRED'?401:m==='ACCOUNT_TEST_ONLY'?403:503,{ok:false,error:m.startsWith('ACCOUNT_')?m:'LOBBY_UNAVAILABLE'});}
}


/* V34.12B: isolated unranked private games. No persistent writes. */
const betaLobby=(()=>{
const SUITS=['♠','♥','♦','♣'];
const RANKS=['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

const RV={
  '2':2,
  '3':3,
  '4':4,
  '5':5,
  '6':6,
  '7':7,
  '8':8,
  '9':9,
  '10':10,
  'J':11,
  'Q':12,
  'K':13,
  'A':14
};

function eval5(cs){
  const rs=cs
    .map(c=>RV[c.r])
    .sort((a,b)=>b-a);

  const cnt={};

  rs.forEach(r=>{
    cnt[r]=(cnt[r]||0)+1;
  });

  const g=Object.entries(cnt)
    .map(([r,n])=>({
      r:+r,
      n
    }))
    .sort(
      (a,b)=>b.n-a.n||b.r-a.r
    );

  const flush=cs.every(
    c=>c.s===cs[0].s
  );

  const u=[
    ...new Set(rs)
  ].sort((a,b)=>b-a);

  let st=0;

  if(u.length===5){
    if(u[0]-u[4]===4){
      st=u[0];
    }else if(
      u.join(',')==='14,5,4,3,2'
    ){
      st=5;
    }
  }

  if(flush&&st){
    return{
      c:8,
      t:[st],
      n:'Quinte flush'
    };
  }

  if(g[0].n===4){
    return{
      c:7,
      t:[g[0].r,g[1].r],
      n:'Carré'
    };
  }

  if(
    g[0].n===3 &&
    g[1].n===2
  ){
    return{
      c:6,
      t:[g[0].r,g[1].r],
      n:'Full'
    };
  }

  if(flush){
    return{
      c:5,
      t:rs,
      n:'Couleur'
    };
  }

  if(st){
    return{
      c:4,
      t:[st],
      n:'Suite'
    };
  }

  if(g[0].n===3){
    return{
      c:3,
      t:[
        g[0].r,
        ...g
          .slice(1)
          .map(x=>x.r)
          .sort((a,b)=>b-a)
      ],
      n:'Brelan'
    };
  }

  if(
    g[0].n===2 &&
    g[1].n===2
  ){
    const hi=Math.max(
      g[0].r,
      g[1].r
    );

    const lo=Math.min(
      g[0].r,
      g[1].r
    );

    return{
      c:2,
      t:[hi,lo,g[2].r],
      n:'Deux paires'
    };
  }

  if(g[0].n===2){
    return{
      c:1,
      t:[
        g[0].r,
        ...g
          .slice(1)
          .map(x=>x.r)
          .sort((a,b)=>b-a)
      ],
      n:'Paire'
    };
  }

  return{
    c:0,
    t:rs,
    n:'Carte haute'
  };
}

function cmp(a,b){
  if(a.c!==b.c){
    return a.c>b.c?1:-1;
  }

  for(
    let i=0;
    i<Math.max(
      a.t.length,
      b.t.length
    );
    i++
  ){
    const x=a.t[i]||0;
    const y=b.t[i]||0;

    if(x!==y){
      return x>y?1:-1;
    }
  }

  return 0;
}


const rooms=new Map(),seats=new Map(),attempts=new Map();
const rankQueue=new Map();let rankMatching=false;
const rankTTL=25000;
async function rankRpc(name,body={}){return sb('rpc/pd_rank_'+name+'_v3600',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});}
function rankRadius(q,now){return Math.min(600,100+Math.floor(Math.max(0,now-q.since)/15000)*100);}
function rankQueueView(uid,now){const q=rankQueue.get(uid);return q?{waiting:true,checking:!!q.checking,seconds:Math.floor((now-q.since)/1000),radius:rankRadius(q,now)}:null;}
async function rankTryMatch(uid){
 if(rankMatching)return;
 const q=rankQueue.get(uid);if(!q||q.checking)return;
 rankMatching=true;
 try{
  const now=Date.now();if(rooms.size>=100)return;
  const candidates=[...rankQueue.values()].filter(x=>x.uid!==uid&&!x.checking&&!seats.has(x.uid)&&!pendingFor(x.uid)&&now-x.seen<=rankTTL&&Math.abs(q.rating-x.rating)<=Math.min(rankRadius(q,now),rankRadius(x,now))).sort((a,b)=>Math.abs(a.rating-q.rating)-Math.abs(b.rating-q.rating)||a.since-b.since);
  for(const other of candidates.slice(0,4)){
   const gate=await rankRpc('pair',{p_0:q.uid,p_1:other.uid});
   const stamp=Date.now();
   if(rankQueue.get(q.uid)!==q||stamp-q.seen>rankTTL||seats.has(q.uid)||pendingFor(q.uid))return;
   if(rankQueue.get(other.uid)!==other||stamp-other.seen>rankTTL||seats.has(other.uid)||pendingFor(other.uid))continue;
   if(!gate?.allowed0){rankQueue.delete(q.uid);return;}
   if(!gate?.allowed1){rankQueue.delete(other.uid);continue;}
   if(!gate?.pairAllowed)continue;
   let code;do{code=crypto.randomBytes(5).toString('hex').toUpperCase()}while(rooms.has(code));
   const room={code,ranked:true,players:[q,other].map(x=>({uid:x.uid,rating:x.rating,ready:false,seen:stamp})),expires:stamp+TTL,game:null};
   rankQueue.delete(q.uid);rankQueue.delete(other.uid);rooms.set(code,room);seats.set(q.uid,code);seats.set(other.uid,code);return;
  }
 }finally{rankMatching=false;}
}

// One immutable terminal record per game, independent of room lifetime.
const pendingRecords=new Map();
// Facts derive exclusively from server cards and terminal result, never browser inputs.
function rewardFacts(g){
 const normal=g.result&&!g.result.cause;
 const side=i=>{
  if(!normal)return {combos:0,royals:0,sfwin:0,quadwin:0,remontada:false,comeback:false};
  const hands=g.cols[i].map(eval5),rows=g.result.rows,decided=rows.filter(x=>x.winner!==null),won=g.result.winner===i;
  return {combos:hands.filter(h=>h.c>=1).length,royals:hands.filter(h=>h.c===8).length,
  sfwin:hands.filter((h,k)=>h.c===8&&rows[k].winner===i).length,quadwin:hands.filter((h,k)=>h.c===7&&rows[k].winner===i).length,
  remontada:won&&decided.length>=2&&decided.slice(0,2).every(x=>x.winner===1-i),
  comeback:won&&g.result.wins[i]===3&&g.result.wins[1-i]===2&&rows[4].winner===i&&rows.slice(0,4).filter(x=>x.winner===1-i).length===2};
 };
 return {rematch:!!g.rematch,p0:side(0),p1:side(1)};
}
function queueRecord(r){
 const g=r.game;
 if(!g?.result||g.recorded)return;
 if(!pendingRecords.has(g.id)){
  const result=g.result;
  pendingRecords.set(g.id,{g,ranked:!!r.ranked,body:{p_id:g.id,p_0:r.players[0].uid,p_1:r.players[1].uid,p_winner:result.winner,p_cause:result.cause||'normal',p_c0:result.wins[0],p_c1:result.wins[1],p_finished:new Date().toISOString(),p_facts:rewardFacts(g)},next:0,inflight:null});
 }
}
async function flushRecord(g){
 const job=pendingRecords.get(g.id);
 if(!job)return !!g.recorded;
 if(job.inflight)return job.inflight;
 if(job.next>Date.now())return false;
 job.inflight=(async()=>{
  try{
   const body={...job.body};const rankedUnified=job.ranked&&SUPABASE_URL===ACCOUNT_TEST_URL;if(job.ranked&&!rankedUnified)delete body.p_facts;
   const ok=await sb(job.ranked?(rankedUnified?'rpc/pd_rank_record_v3720':'rpc/pd_rank_record_v3600'):'rpc/pd_mp_record_v3412m',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
   if(ok!==true)throw Error('DUEL_RECORD_NOT_CONFIRMED');
   g.recorded=true;pendingRecords.delete(g.id);return true;
  }catch(e){job.next=Date.now()+3000;return false;}
 })();
 try{return await job.inflight;}finally{job.inflight=null;}
}
async function privateDuelStats(uid){
 return await sb('rpc/pd_mp_stats_v3412k',{method:'POST',body:JSON.stringify({p_uid:uid}),signal:AbortSignal.timeout(10000)});
}
const TTL=20*60*1000,PRESENT=25000;
const TURN_MS=45000;
function pendingFor(uid){for(const j of pendingRecords.values())if(j.body.p_0===uid||j.body.p_1===uid)return true;return false;}
async function mpLifeRpc(name,body){
 return await sb('rpc/pd_mp_'+name+'_v3412m',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
}
// V37.00.7 — quick messages, authorized by the server, no gameplay revision or clock mutation.
const CHAT_GOALS_37007=[0,0,0,0,0,10,25,50,100,250];
function chatProgress37007(privateStats,rankedStats){
 const count=(d,k)=>{if(!Number.isSafeInteger(d?.[k])||d[k]<0)throw Error('CHAT_STATS_UNAVAILABLE');return d[k];};
 const played=count(privateStats,'played')+count(rankedStats,'played');
 const wins=count(privateStats,'wins')+count(rankedStats,'wins');
 return {played,wins,allowed:CHAT_GOALS_37007.map((goal,i)=>i<5||(i===5?played:wins)>=goal)};
}
function chatStorage37007(g){return g.chat37007||=( {last:[null,null],seq:0,progress:[null,null],pending:[null,null]} );}
async function chatProgressFor37007(g,me,uid){
 const c=chatStorage37007(g);
 if(c.progress[me])return c.progress[me];
 if(!c.pending[me])c.pending[me]=Promise.all([privateDuelStats(uid),rankRpc('state',{p_uid:uid})]).then(([a,b])=>{const x=chatProgress37007(a,b);c.progress[me]=x;return x;}).finally(()=>{c.pending[me]=null;});
 return c.pending[me];
}
function chatIncoming37007(g,me,now){
 const x=g?.chat37007?.last[1-me];
 return x&&now-x.at<=10000?{id:x.id,message:x.message,at:x.at}:null;
}
function chatSend37007(g,me,message,now){
 const c=chatStorage37007(g);
 if(!Number.isInteger(message)||message<0||message>=CHAT_GOALS_37007.length)return {error:'CHAT_BAD_MESSAGE'};
 if(message>=5&&!c.progress[me]?.allowed[message])return {error:'CHAT_LOCKED'};
 if(c.last[me]&&now-c.last[me].at<5000)return {error:'CHAT_COOLDOWN'};
 const item={id:++c.seq,message,at:now};c.last[me]=item;return {item};
}
function firstDeadline(room){
 const game=room.game;
 let deadline={at:game.turnDeadline,player:game.turn,cause:'inaction'};
 for(const [player,seat] of room.players.entries()){
  const at=seat.seen+TURN_MS;
  if(at<deadline.at || (at===deadline.at && player===game.turn))
   deadline={at,player,cause:'disconnect'};
 }
 return deadline;
}
function settleTimeout(room,now){
 const g=room.game;
 if(!g || g.result)return;
 const deadline=firstDeadline(room);
 if(now<deadline.at)return;
 const winner=1-deadline.player;
 g.result={kind:'timeout',cause:deadline.cause,winner,reason:deadline.cause==='disconnect'?'Déconnexion de 45 secondes':'Temps de réflexion écoulé',rows:[],wins:[0,0],discards:g.discards};
 g.turn=null;g.draw=null;g.rev++;queueRecord(room);
}
function remove(r){rooms.delete(r.code);for(const p of r.players)if(seats.get(p.uid)===r.code)seats.delete(p.uid);}
function prune(now){for(const r of rooms.values())if(r.expires<=now)remove(r);for(const [u,a] of attempts)if(a.until<=now)attempts.delete(u);for(const [u,q] of rankQueue)if(now-q.seen>rankTTL)rankQueue.delete(u);}
setInterval(()=>{
 const now=Date.now();
 for(const room of rooms.values()){if(room.adPause&&!room.adPause.committing&&room.adPause.expires<=now)cancelAdPause370502(room);settleTimeout(room,now);queueRecord(room);}
 for(const job of pendingRecords.values())void flushRecord(job.g);
 prune(now);
},250).unref();
function start(r,now){
 const deck=SUITS.flatMap(s=>RANKS.map(r=>({r,s})));
 for(let i=deck.length-1;i>0;i--){const j=crypto.randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}
 const starter=r.game?1-r.game.starter:crypto.randomInt(2),cols=[[],[]];for(let i=0;i<5;i++){cols[starter].push([deck.shift()]);cols[1-starter].push([deck.shift()]);}
 r.game={id:crypto.randomBytes(16).toString('hex'),rematch:!!r.game,rev:0,turnDeadline:now+TURN_MS,deck,cols,starter,turn:starter,draw:null,counts:[0,0],discards:[null,null],result:null};r.players.forEach(p=>p.ready=false);
}
function finish(g){
 const h=g.cols[0].map(eval5),a=g.cols[1].map(eval5),rows=h.map((x,i)=>({j1:x.n,j2:a[i].n,winner:cmp(x,a[i])>0?0:cmp(x,a[i])<0?1:null}));
 const wins=[rows.filter(x=>x.winner===0).length,rows.filter(x=>x.winner===1).length];let winner,reason='Majorité de colonnes';
 if(wins[0]!==wins[1])winner=wins[0]>wins[1]?0:1;else{const x=h.slice().sort((a,b)=>-cmp(a,b)),y=a.slice().sort((a,b)=>-cmp(a,b));let c=0;for(let i=0;i<5&&!c;i++)c=cmp(x[i],y[i]);winner=c?c>0?0:1:1-g.starter;reason=c?'Départage global par les meilleures mains':'Égalité parfaite : le second joueur gagne';}
 g.result={wins,winner,reason,rows,discards:g.discards};g.turn=null;
}
function view(r,uid,now){if(!r)return null;const me=r.players.findIndex(p=>p.uid===uid);if(me<0)return null;const g=r.game;
 return {serverNow:now,clock:g&&!g.result?firstDeadline(r):null,code:r.code,ranked:!!r.ranked,role:'J'+(me+1),players:r.players.map((p,i)=>({role:'J'+(i+1),rating:r.ranked?p.rating:null,you:i===me,ready:p.ready&&!p.left,connected:!p.left&&now-p.seen<=PRESENT,left:!!p.left})),chatVersion:1,adPause:r.adPause?{id:r.adPause.id,phase:r.adPause.phase,trigger:r.adPause.trigger||'GAME_INTERVAL',ack:r.adPause.ack[me],done:r.adPause.done[me],startAt:r.adPause.startAt||null,endAt:r.adPause.endAt||null}:null,game:g?{id:g.id,rev:g.rev,chatIncoming:chatIncoming37007(g,me,now),starter:g.starter,turn:g.turn,cols:g.cols,remaining:g.deck.length,draw:g.turn===me?g.draw:null,opponentDrawing:g.turn!==me&&!!g.draw,discardUsed:g.discards.map(Boolean),mustDiscard:g.turn===me&&g.counts[me]===21&&!g.discards[me],result:g.result,recorded:g.result?!!g.recorded:null}:null,aborted:!!r.aborted,lifeBlocked:r.lifeBlocked||null,starting:!!r.starting};
}
function fail(res,code,error,room,uid,now){return json(res,code,{ok:false,error,room:view(room,uid,now)});}
return async function(req,res){try{
 const {uid}=await verifyAccount(req,true),p=await readJson(req,2048),now=Date.now();prune(now);
 const action=p?.action;let r=rooms.get(seats.get(uid));
 if(action==='rank-state')return json(res,200,{ok:true,rank:await rankRpc('state',{p_uid:uid}),stage:'RANK_TEST'});
 if(action==='rank-board')return json(res,200,{ok:true,board:await rankRpc('board'),stage:'RANK_TEST'});
 if(action==='rank-cancel'){rankQueue.delete(uid);return json(res,200,{ok:true,room:view(r,uid,now),queue:null,stage:'RANK_TEST'});}
 if(action==='rank-search'){
  if(r)return fail(res,409,'ALREADY_IN_ROOM',r,uid,now);
  if(pendingFor(uid))return fail(res,409,'RESULT_SAVING',null,uid,now);
  let q=rankQueue.get(uid);
  if(!q){
   if(rankQueue.size>=100)return fail(res,503,'LOBBY_FULL',null,uid,now);
   q={uid,since:now,seen:now,checking:true,rating:1000};rankQueue.set(uid,q);
   try{
    const life=await mpLifeRpc('life_state',{p_uid:uid});
    const rank=await rankRpc('state',{p_uid:uid});
    if(rankQueue.get(uid)!==q||seats.has(uid))return json(res,200,{ok:true,room:view(rooms.get(seats.get(uid)),uid,Date.now()),queue:null,stage:'RANK_TEST'});
    if(!life||life.lives<=0){rankQueue.delete(uid);return fail(res,409,'NO_MP_LIFE',null,uid,Date.now());}
    if(!Number.isInteger(rank?.rating)||rank.rating<0)throw Error('RANK_UNAVAILABLE');
    q.rating=rank.rating;q.checking=false;q.seen=Date.now();
   }catch(e){if(rankQueue.get(uid)===q)rankQueue.delete(uid);throw e;}
  }
  q.seen=Date.now();await rankTryMatch(uid);r=rooms.get(seats.get(uid));
  return json(res,200,{ok:true,room:view(r,uid,Date.now()),queue:rankQueueView(uid,Date.now()),stage:'RANK_TEST'});
 }
 if(action==='status'&&!r&&rankQueue.has(uid)){
  rankQueue.get(uid).seen=now;await rankTryMatch(uid);r=rooms.get(seats.get(uid));
  return json(res,200,{ok:true,room:view(r,uid,Date.now()),queue:rankQueueView(uid,Date.now()),stage:'RANK_TEST'});
 }
 if(action==='stats')return json(res,200,{ok:true,stats:await privateDuelStats(uid),stage:'GAME_TEST'});
 if(action==='lives')return json(res,200,{ok:true,lives:await mpLifeRpc('life_state',{p_uid:uid}),stage:'GAME_TEST'});
 if(action==='life-ad-start'){
  const state=await mpLifeRpc('life_state',{p_uid:uid});
  if(state.lives>=5)return json(res,409,{ok:false,error:'LIVES_FULL',lives:state});
  try{await reserveReward3804(uid);}catch(e){if(e.message==='AD_COOLDOWN')return json(res,409,{ok:false,error:'AD_COOLDOWN',retryAfterMs:e.retryAfterMs});throw e;}
  return json(res,200,{ok:true,receipt:makeReceipt(hash('PD-MP-TEST-AD:'+uid)),minimumViewSeconds:Math.ceil(AD_MIN/1000),simulation:true});
 }
 if(action==='life-ad-redeem'){
  try{
   const receipt=verifyReceipt(p.receipt,hash('PD-MP-TEST-AD:'+uid));
   const lives=await mpLifeRpc('life_test_reward',{p_uid:uid,p_nonce:receipt.n});
   return json(res,200,{ok:true,lives,simulation:true});
  }catch(e){const code=String(e?.detail?.message||e?.message||'');return json(res,409,{ok:false,error:['AD_RECEIPT_REPLAY','AD_TOO_SHORT','BAD_AD_RECEIPT','LIVES_FULL'].includes(code)?code:'LIFE_UNAVAILABLE'});}
 }
 if(action==='rewards')return json(res,200,{ok:true,rewards:await sb('rpc/pd_mp_reward_state_v3412l',{method:'POST',body:JSON.stringify({p_uid:uid}),signal:AbortSignal.timeout(10000)}),stage:'GAME_TEST'});
 if(action==='equip'){
  if(typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,48}$/.test(p.id)||typeof p.on!=='boolean')return json(res,400,{ok:false,error:'BAD_REWARD'});
  const rewards=await sb('rpc/pd_mp_equip_v3412l',{method:'POST',body:JSON.stringify({p_uid:uid,p_id:p.id,p_on:p.on}),signal:AbortSignal.timeout(10000)});
  return json(res,200,{ok:true,rewards,stage:'GAME_TEST'});
 }
 // Separate chat endpoint operations: they must never update seat.seen, turnDeadline or rev.
 if(action==='chat-state'||action==='chat-send'){
  if(!r)return json(res,409,{ok:false,error:'CHAT_NO_GAME'});
  const me=r.players.findIndex(x=>x.uid===uid&&!x.left),g=r.game;
  if(me<0||!g||g.id!==p.gameId||g.result||r.players[1-me]?.left)return json(res,409,{ok:false,error:'CHAT_NO_GAME'});
  settleTimeout(r,Date.now());
  if(g.result)return json(res,409,{ok:false,error:'CHAT_NO_GAME'});
  if(action==='chat-state'){
   try{
    const progress=await chatProgressFor37007(g,me,uid);
    if(rooms.get(r.code)!==r||r.game!==g||g.result||r.players[me].left)return json(res,409,{ok:false,error:'CHAT_NO_GAME'});
    return json(res,200,{ok:true,gameId:g.id,progress});
   }catch(e){return json(res,503,{ok:false,error:'CHAT_STATS_UNAVAILABLE'});}
  }
  const sent=chatSend37007(g,me,p.message,Date.now());
  if(sent.error)return json(res,409,{ok:false,error:sent.error});
  return json(res,200,{ok:true,gameId:g.id,message:sent.item});
 }
 if(!['create','join','status','ready','leave','draw','place','discard','ad-ack','ad-done','ad-cancel'].includes(action))return fail(res,400,'BAD_ACTION',r,uid,now);
 if(action==='create'||action==='join'){
  rankQueue.delete(uid);
  if(r)return fail(res,409,'ALREADY_IN_ROOM',r,uid,now);
  let a=attempts.get(uid);if(!a){a={count:0,until:now+60000};attempts.set(uid,a);}if(++a.count>10)return fail(res,429,'TRY_LATER',null,uid,now);
  if(action==='create'){
   if(rooms.size>=100)return fail(res,503,'LOBBY_FULL',null,uid,now);
   const tagged=p.inviteId!==undefined||p.inviteDevice!==undefined;
   if(tagged&&(!isInviteId3703061(p.inviteId)||!isInviteDevice3703061(p.inviteDevice)))return fail(res,400,'ROOM_UNAVAILABLE',null,uid,now);
   let code;do{code=crypto.randomBytes(5).toString('hex').toUpperCase()}while(rooms.has(code));
   r={code,players:[{uid,ready:false,seen:now}],expires:now+TTL,game:null};
   if(tagged)r.invite3703061={id:p.inviteId,receiver:null,binding:true};
   rooms.set(code,r);seats.set(uid,code);
   if(tagged){
    try{
     const d=await inviteRoom3703061('bind',uid,p,code);
     if(!d?.ok||!isInviteId3703061(d.receiver)||rooms.get(code)!==r||seats.get(uid)!==code)throw Error('INVITE_UNAVAILABLE');
     r.invite3703061.receiver=d.receiver;r.invite3703061.binding=false;
    }catch(_){if(rooms.get(code)===r)remove(r);return fail(res,409,'ROOM_UNAVAILABLE',null,uid,Date.now());}
   }
  }else{
   const code=String(p.code||'').trim().toUpperCase();
   if(!/^[A-F0-9]{10}$/.test(code))return fail(res,400,'BAD_ROOM_CODE',null,uid,now);
   r=rooms.get(code);
   if(!r||r.players.length!==1||r.game||r.aborted)return fail(res,404,'ROOM_UNAVAILABLE',null,uid,now);
   const tag=r.invite3703061;
   if(tag){
    if(tag.binding||tag.joining||tag.receiver!==uid||p.inviteId!==tag.id||!isInviteDevice3703061(p.inviteDevice))return fail(res,404,'ROOM_UNAVAILABLE',null,uid,now);
    tag.joining=true;
    try{
     const d=await inviteRoom3703061('join',uid,p,code);
     if(!d?.ok||d.sender!==r.players[0]?.uid||rooms.get(code)!==r||r.players.length!==1||r.game||r.aborted||seats.has(uid))return fail(res,409,'ROOM_UNAVAILABLE',null,uid,Date.now());
     r.players.push({uid,ready:false,seen:Date.now()});seats.set(uid,code);
    }catch(_){return fail(res,409,'ROOM_UNAVAILABLE',null,uid,Date.now());}
    finally{tag.joining=false;}
   }else{
    if(p.inviteId!==undefined||p.inviteDevice!==undefined)return fail(res,404,'ROOM_UNAVAILABLE',null,uid,now);
    r.players.push({uid,ready:false,seen:now});seats.set(uid,code);
   }
  }
 }
 if(!r)return json(res,200,{ok:true,room:null,stage:'GAME_TEST'});
 const me=r.players.findIndex(x=>x.uid===uid);if(me<0)return fail(res,403,'NOT_MEMBER',null,uid,now);
 settleTimeout(r,now);
 r.players[me].seen=now;r.expires=now+TTL;
 if(r.adPause&&r.adPause.expires<=now)cancelAdPause370502(r);
 if(action==='ad-ack'||action==='ad-done'||action==='ad-cancel'){
  const a=r.adPause;
  if(!a||p.adId!==a.id)return json(res,200,{ok:true,room:view(r,uid,Date.now()),stage:'GAME_TEST'});
  if(action==='ad-cancel'){if(!a.committing)cancelAdPause370502(r);return json(res,200,{ok:true,room:view(r,uid,Date.now()),stage:'GAME_TEST'});}
  if(action==='ad-ack'&&a.phase==='prepare'){
   a.ack[me]=true;if(a.ack.every(Boolean)){a.phase='playing';a.startAt=Date.now()+5000;a.endAt=a.startAt+3000;a.expires=a.endAt+12000;}
  }
  if(action==='ad-done'&&a.phase==='playing'&&now>=a.endAt&&now<a.expires){
   a.done[me]=true;
   if(a.done.every(Boolean)&&!a.committing){
    a.committing=true;const prior=r.game,players=r.players.map(x=>x.uid);
    try{await adPairClaim370502(players,a.id,a.trigger);
      if(rooms.get(r.code)===r&&r.adPause===a&&r.game===prior&&r.players.every((x,i)=>x.uid===players[i]&&seats.get(x.uid)===r.code&&!x.left&&x.ready)){
       r.adPause=null;r.skipAdOnce=false;start(r,Date.now());
      }
    }catch(_){if(r.adPause===a)cancelAdPause370502(r);}
   }
  }
  return json(res,200,{ok:true,room:view(r,uid,Date.now()),stage:'GAME_TEST'});
 }
 if(action==='leave'){if(r.adPause)cancelAdPause370502(r);
  if(!r.game){remove(r);return json(res,200,{ok:true,room:null,stage:'GAME_TEST'});}
  const g=r.game;
  if(!g.result){g.result={kind:'timeout',cause:'abandon',winner:1-me,reason:'Abandon du duel',rows:[],wins:[0,0],discards:g.discards};g.turn=null;g.draw=null;g.rev++;}
  queueRecord(r);void flushRecord(g);
  r.players[me].left=true;r.players.forEach(p=>p.ready=false);
  if(seats.get(uid)===r.code)seats.delete(uid);
  if(r.players.every(p=>p.left))remove(r);
  return json(res,200,{ok:true,room:null,stage:'GAME_TEST'});
 }
 if(action==='ready'){
  if(r.ranked&&r.game?.result)return fail(res,409,'RANK_NEW_SEARCH',r,uid,now);
  if(r.game?.result&&!r.game.recorded){queueRecord(r);void flushRecord(r.game);return fail(res,409,'RESULT_SAVING',r,uid,now);}
  if(r.players.some(p=>p.left))return fail(res,409,'OPPONENT_LEFT',r,uid,now);
  if(r.game&&!r.game.result)return fail(res,409,'GAME_ACTIVE',r,uid,now);
  if(r.adPause)return fail(res,409,'READY_CHANGED',r,uid,now);
  r.players[me].ready=p.ready===true;
  r.players[me].adVersion=[370502,370503].includes(p.adVersion)?p.adVersion:0;
  r.lifeBlocked=null;
  if(r.players.length===2&&r.players.every(x=>x.ready&&now-x.seen<=PRESENT)&&!r.starting){
   // A previous terminal result must finish saving before either player can launch any new match.
   if(r.players.some(x=>pendingFor(x.uid))){
    r.players.forEach(x=>x.ready=false);r.lifeBlocked='RESULT_SAVING';return fail(res,409,'RESULT_SAVING',r,uid,now);
   }
   const prior=r.game,players=r.players.map(x=>x.uid);
   r.starting=true;
   try{
    const gate=r.ranked?await rankRpc('pair',{p_0:players[0],p_1:players[1]}):await mpLifeRpc('life_gate',{p_0:players[0],p_1:players[1]});
    const stamp=Date.now();
    // Re-check the room and readiness after the awaited network call.
    if(rooms.get(r.code)!==r||r.game!==prior||!r.players.every((x,i)=>x.uid===players[i]&&seats.get(x.uid)===r.code&&!x.left&&x.ready&&stamp-x.seen<=PRESENT)){
     if(rooms.get(r.code)===r)r.players.forEach(x=>x.ready=false);
     return fail(res,409,'READY_CHANGED',rooms.get(seats.get(uid)),uid,stamp);
    }
    if(r.ranked&&!gate?.pairAllowed){r.players.forEach(x=>x.ready=false);r.lifeBlocked='RANK_PAIR_LIMIT';return fail(res,409,'RANK_PAIR_LIMIT',r,uid,stamp);}
    if(!gate?.allowed0||!gate?.allowed1){
     r.lifeBlocked=(!gate?.allowed0&&!gate?.allowed1)?'BOTH':!gate?.allowed0?'J1':'J2';
     r.players.forEach(x=>x.ready=false);return fail(res,409,'NO_MP_LIFE',r,uid,stamp);
    }
    if(r.players.some(x=>pendingFor(x.uid))){r.lifeBlocked='RESULT_SAVING';r.players.forEach(x=>x.ready=false);return fail(res,409,'RESULT_SAVING',r,uid,stamp);}
    if(!r.skipAdOnce&&r.players.every(x=>[370502,370503].includes(x.adVersion))){
     // Mixed 37.05.02/37.05.03 pairs retain the old synchronized cadence.
     const targetMode=r.players.every(x=>x.adVersion===370503)?(r.ranked?'ranked':'private'):null;
     let eligible=null;try{eligible=await adPairEligible370502(players,targetMode);}catch(_){}
     const after=Date.now();
     if(rooms.get(r.code)!==r||r.game!==prior||!r.players.every((x,i)=>x.uid===players[i]&&seats.get(x.uid)===r.code&&!x.left&&x.ready&&after-x.seen<=PRESENT))return fail(res,409,'READY_CHANGED',rooms.get(seats.get(uid)),uid,after);
     if(eligible){r.adPause={id:crypto.randomBytes(16).toString('hex'),phase:'prepare',trigger:eligible,ack:[false,false],done:[false,false],expires:after+30000};return json(res,200,{ok:true,room:view(r,uid,after),stage:'GAME_TEST'});}
    }
    r.skipAdOnce=false;start(r,Date.now());
   }catch(e){r.players.forEach(x=>x.ready=false);r.lifeBlocked='LIFE_UNAVAILABLE';return fail(res,503,'LIFE_UNAVAILABLE',r,uid,Date.now());}
   finally{r.starting=false;}
  }
 }
 if(['draw','place','discard'].includes(action)){
  const g=r.game;if(!g||g.result||p.gameId!==g.id||p.rev!==g.rev)return fail(res,409,'STALE_GAME',r,uid,now);
  if(g.turn!==me)return fail(res,409,'NOT_YOUR_TURN',r,uid,now);
  if(action==='draw'){if(g.draw||!g.deck.length||g.counts[me]>=21)return fail(res,409,'DRAW_NOT_ALLOWED',r,uid,now);g.draw=g.deck.shift();g.counts[me]++;}
  else{if(!g.draw)return fail(res,409,'DRAW_FIRST',r,uid,now);
   if(action==='discard'){if(g.discards[me])return fail(res,409,'ALREADY_DISCARDED',r,uid,now);g.discards[me]=g.draw;}
   else{if(!Number.isInteger(p.column)||p.column<0||p.column>4||g.cols[me][p.column].length>=5||g.counts[me]===21&&!g.discards[me])return fail(res,409,'PLACE_NOT_ALLOWED',r,uid,now);g.cols[me][p.column].push(g.draw);}
   g.draw=null;if(g.deck.length===0){finish(g);queueRecord(r);void flushRecord(g);}else {g.turn=1-me;g.turnDeadline=now+TURN_MS;}
  }g.rev++;
 }
 return json(res,200,{ok:true,room:view(r,uid,now),stage:'GAME_TEST'});
}catch(e){const m=String(e?.message||e);return json(res,m==='ACCOUNT_AUTH_REQUIRED'?401:m==='ACCOUNT_TEST_ONLY'?403:503,{ok:false,error:m.startsWith('ACCOUNT_')?m:'LOBBY_UNAVAILABLE'});}};
})();

function isInviteId3703061(v){return typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);}
function isInviteDevice3703061(v){return typeof v==='string'&&/^[0-9a-f]{32}$/.test(v);}
async function inviteRoom3703061(action,uid,p,code){
 return sb('rpc/pd_invite_room_v3703061',{method:'POST',body:JSON.stringify({p_action:action,p_actor:uid,p_invite:p.inviteId,p_device:p.inviteDevice,p_code:code}),signal:AbortSignal.timeout(10000)});
}
async function createSolo3703061(req,res){
 try{
  const {uid}=await verifyAccount(req,true),p=await readJson(req,2048);
  if(p?.confirm!=='CREATE_NEW_SOLO'||! /^(fr|en|de|es|it|pt)$/.test(p.language))return json(res,400,{ok:false,error:'BAD_CONFIRMATION'});
  const baseline=freshSharedStats();baseline.playerState={};baseline.playerState.serverEconomy=fresh(p.language);
  const d=await sb('rpc/pd_create_solo_v3703061',{method:'POST',body:JSON.stringify({p_actor:uid,p_hash:crypto.randomBytes(32).toString('hex'),p_baseline:baseline}),signal:AbortSignal.timeout(10000)});
  if(!d?.ok)return json(res,409,{ok:false,error:d?.error||'ACCOUNT_SERVICE_UNAVAILABLE'});
  return json(res,200,{ok:true,created:d.created===true});
 }catch(e){const m=String(e?.message||e);return json(res,status(m),{ok:false,error:m.startsWith('ACCOUNT_')?m:'ACCOUNT_SERVICE_UNAVAILABLE'});}
}
async function handleAccount(req,res,listener){
 const path=req.url.slice('/account'.length);
 if(path==='/lobby')return handleAlphaLobby(req,res);
 if(path==='/lobby-game')return betaLobby(req,res);
 if(path==='/ad-interstitial-v370502')return handleAds370502(req,res);
 if(path==='/solo-create')return createSolo3703061(req,res);
 if(!accountPaths.has(path)&&!['/session/open','/session/close'].includes(path))return json(res,404,{ok:false,error:'ACCOUNT_ROUTE_DISABLED'});
 try{
  req.pdAccount=await verifyAccount(req);const h=req.pdAccount.h;req.pdAccount.dailyPlayerId='ACCT-'+hash('POKADUEL-DAILY-ACCOUNT-V1:'+h).slice(0,32);
  if(path==='/session/open'){const request=await readJson(req,2048);const takeover=request?.takeover===true;return await lock(h,async()=>{const l=activeAccountLease(h),different=!!(l&&l.owner!==req.pdAccount.owner);if(different&&!takeover)throw Error('ACCOUNT_DEVICE_ACTIVE');const b=await load(h);accountLeases.set(h,{owner:req.pdAccount.owner,until:Date.now()+ACCOUNT_LEASE_MS,...(!different&&l?.dailyPermitDay?{dailyPermitDay:l.dailyPermitDay,start35:l.start35}:{})});return json(res,200,{ok:true,stats:b,revision:accountRevision(b),leaseSeconds:ACCOUNT_LEASE_MS/1000,transferred:different,dailyPlayerId:req.pdAccount.dailyPlayerId});});}
  if(path==='/session/close')return await lock(h,async()=>{const l=activeAccountLease(h);if(l&&l.owner!==req.pdAccount.owner)return json(res,409,{ok:false,error:'ACCOUNT_DEVICE_ACTIVE'});if(l)accountLeases.delete(h);return json(res,200,{ok:true,released:true});});
  if(path==='/stats/load'||path==='/stats/init')return await lock(h,async()=>{guardAccountWriter(req,h);const b=await load(h);return json(res,200,{ok:true,stats:b,revision:accountRevision(b)});});
  if(path==='/daily-duel/result')return await lock(h,async()=>{guardAccountWriter(req,h);req.pdAccount.dailyPermitDay=activeAccountLease(h)?.dailyPermitDay;req.pdAccount.start35=activeAccountLease(h)?.start35;req.url=path;return await listener(req,res);});
  if(path==='/daily-duel/ranking'){const request=await readJson(req,2048);const day=String(request?.day||today());if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return json(res,400,{ok:false,error:'BAD_DUEL_DAY'});return await lock(h,async()=>{guardAccountWriter(req,h);req.url=path+'?day='+encodeURIComponent(day);req.method='GET';return await listener(req,res);});}
  req.url=path;
  if(path==='/stats/save')return authoritativeStatsSave(req,res);
  return handleEconomy(req,res);
 }catch(e){const m=String(e&&e.message||e);return json(res,status(m),{ok:false,error:m.startsWith('ACCOUNT_')?m:'ACCOUNT_SERVICE_UNAVAILABLE'});}
}

const original=http.createServer.bind(http);
http.createServer=function(listener){return original(async(req,res)=>{if(req.method==='OPTIONS'&&req.url.startsWith('/account/'))return json(res,204,{});if(req.method==='POST'&&req.url.startsWith('/account/'))return handleAccount(req,res,listener);if(req.method==='GET'&&req.url==='/health')return json(res,200,{ok:true,app:'POKADUEL',version:'20.00',accountSoloTest:SUPABASE_URL===ACCOUNT_TEST_URL,accountTransferV34082:SUPABASE_URL===ACCOUNT_TEST_URL,accountRefreshV3409:SUPABASE_URL===ACCOUNT_TEST_URL,accountDailyV3410:SUPABASE_URL===ACCOUNT_TEST_URL,accountRewardTestV34113:SUPABASE_URL===ACCOUNT_TEST_URL,accountLobbyV3412A:SUPABASE_URL===ACCOUNT_TEST_URL,accountGameV3412B:SUPABASE_URL===ACCOUNT_TEST_URL,accountChatV37007:SUPABASE_URL===ACCOUNT_TEST_URL,accountSecurityV3703061:SUPABASE_URL===ACCOUNT_TEST_URL,advertisingV370502:SUPABASE_URL===ACCOUNT_TEST_URL,advertisingV370503:SUPABASE_URL===ACCOUNT_TEST_URL,profileCapacityV372601:SUPABASE_URL===ACCOUNT_TEST_URL,profileStateMaxBytes:PROFILE_STATE_MAX_BYTES,profileRequestMaxBytes:PROFILE_REQUEST_MAX_BYTES,multiplayerTurnSeconds:45,economyServer:true,economyAuthority:'server',maxLives:MAX,regenMinutes:30,dailyFreeServer:true,languageServer:true,rewardedReceipt:true,adMinimumViewSeconds:Math.ceil(AD_MIN/1000)});if(req.method==='POST'&&req.url.startsWith('/economy/'))return handleEconomy(req,res);if(req.method==='POST'&&req.url==='/stats/solo-result')return recordSoloResult(req,res);if(req.method==='POST'&&req.url==='/stats/save')return authoritativeStatsSave(req,res);if(req.method==='POST'&&req.url==='/stats/init')return authoritativeStatsInit(req,res);return listener(req,res)});};
require('./server.js');
