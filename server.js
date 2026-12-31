'use strict';

const http=require('http');
const WebSocket=require('ws');
const crypto=require('crypto');
const PROFILE_STATE_MAX_BYTES=512*1024, PROFILE_REQUEST_MAX_BYTES=1024*1024;
function profileStateTooLarge(value){return value!=null&&Buffer.byteLength(JSON.stringify(value),'utf8')>PROFILE_STATE_MAX_BYTES;}


const PORT=Number(process.env.PORT||10000);
const HOST='0.0.0.0';
const PROTOCOL='pokaduel-v1';

const SUPABASE_URL=String(process.env.SUPABASE_URL||'').replace(/\/+$/,'');
const SUPABASE_SERVICE_ROLE_KEY=String(process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();

const clients=new Map();
const rooms=new Map();
const queue=[];
/* V19.11 — suivi serveur des matchs multijoueur classés. */
const roomMeta=new Map();
const RECONNECT_GRACE_MS=60000;

function metaFor(room){
  if(!roomMeta.has(room)){
    roomMeta.set(room,{
      active:false,
      settled:false,
      matchId:null,
      disconnected:new Map()
    });
  }

  return roomMeta.get(room);
}

function json(res,status,obj){
  res.writeHead(status,{
    'content-type':'application/json; charset=utf-8',
    'access-control-allow-origin':'*',
    'access-control-allow-methods':'GET,POST,OPTIONS',
    'access-control-allow-headers':'content-type'
  });
  res.end(JSON.stringify(obj));
}

function text(res,status,body){
  res.writeHead(status,{
    'content-type':'text/plain; charset=utf-8',
    'access-control-allow-origin':'*'
  });
  res.end(body);
}

function readJson(req,max=131072){
  return new Promise((resolve,reject)=>{
    let n=0;
    const parts=[];

    req.on('data',c=>{
      n+=c.length;

      if(n>max){
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }

      parts.push(c);
    });

    req.on('end',()=>{
      try{
        resolve(JSON.parse(Buffer.concat(parts).toString('utf8')||'{}'));
      }catch(e){
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error',reject);
  });
}

function todayParis(){
  const p=new Intl.DateTimeFormat(
    'en-CA',
    {
      timeZone:'Europe/Paris',
      year:'numeric',
      month:'2-digit',
      day:'2-digit'
    }
  ).formatToParts(new Date());

  const m=Object.fromEntries(
    p.map(x=>[x.type,x.value])
  );

  return `${m.year}-${m.month}-${m.day}`;
}

function hash(s){
  let h=2166136261>>>0;

  for(let i=0;i<s.length;i++){
    h^=s.charCodeAt(i);
    h=Math.imul(h,16777619);
  }

  return h>>>0;
}

function rng(seed){
  let a=seed>>>0;

  return function(){
    a|=0;
    a=a+0x6D2B79F5|0;

    let t=Math.imul(
      a^a>>>15,
      1|a
    );

    t=t+Math.imul(
      t^t>>>7,
      61|t
    )^t;

    return ((t^t>>>14)>>>0)/4294967296;
  };
}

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

function dailyDeck(day){
  const r=rng(
    hash('POKADUEL|'+day+'|V22.01')
  );

  const d=[];

  for(const s of SUITS){
    for(const rank of RANKS){
      d.push({
        r:rank,
        s,
        id:rank+s
      });
    }
  }

  for(let i=d.length-1;i>0;i--){
    const j=Math.floor(r()*(i+1));
    [d[i],d[j]]=[d[j],d[i]];
  }

  const starter=r()<.5?'h':'a';

  return{
    deck:d,
    starter
  };
}

function cardId(c){
  return c&&String(c.r||'')+String(c.s||'');
}

function validCard(c){
  return !!c &&
    RANKS.includes(String(c.r)) &&
    SUITS.includes(String(c.s));
}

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

function ordinal(h){
  const v=[
    Number(h.c)||0
  ];

  for(let i=0;i<5;i++){
    v.push(
      Number(
        h.t&&h.t[i]
      )||0
    );
  }

  let n=0;

  for(let i=0;i<6;i++){
    n=n*15+v[i];
  }

  return n;
}

function sanitizeName(x){
  return String(
    x||'JOUEUR'
  )
    .replace(
      /[\u0000-\u001f<>]/g,
      ''
    )
    .trim()
    .slice(0,24) ||
    'JOUEUR';
}

function validateSnapshot(p){
  if(
    !p ||
    p.protocol!=='POKADUEL_DAILY_V2'
  ){
    throw new Error(
      'BAD_PROTOCOL'
    );
  }

  const day=String(
    p.day||''
  );

  if(
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day!==todayParis()
  ){
    throw new Error(
      'BAD_DUEL_DAY'
    );
  }

  const playerId=String(
    p.playerId||''
  ).trim();

  if(
    !playerId ||
    playerId.length>80
  ){
    throw new Error(
      'BAD_PLAYER_ID'
    );
  }

  if(
    p.opponent!=='LILOU' ||
    p.difficulty!=='DIFFICILE'
  ){
    throw new Error(
      'BAD_DAILY_MODE'
    );
  }

  if(
    !Array.isArray(p.human) ||
    !Array.isArray(p.ai) ||
    p.human.length!==5 ||
    p.ai.length!==5
  ){
    throw new Error(
      'BAD_COLUMNS'
    );
  }

  for(const side of [
    p.human,
    p.ai
  ]){
    for(const col of side){
      if(
        !Array.isArray(col) ||
        col.length!==5 ||
        !col.every(validCard)
      ){
        throw new Error(
          'BAD_HANDS'
        );
      }
    }
  }

  const hd=
    p.humanDiscard||null;

  const ad=
    p.aiDiscard||null;

  const rem=
    Array.isArray(
      p.remainingDeck
    ) ?
    p.remainingDeck :
    [];

  if(
    hd &&
    !validCard(hd)
  ){
    throw new Error(
      'BAD_HUMAN_DISCARD'
    );
  }

  if(
    ad &&
    !validCard(ad)
  ){
    throw new Error(
      'BAD_AI_DISCARD'
    );
  }

  if(
    !rem.every(validCard)
  ){
    throw new Error(
      'BAD_REMAINING_DECK'
    );
  }

  const all=[
    ...p.human.flat(),
    ...p.ai.flat(),
    ...(hd?[hd]:[]),
    ...(ad?[ad]:[]),
    ...rem
  ];

  if(
    all.length!==52 ||
    new Set(
      all.map(cardId)
    ).size!==52
  ){
    throw new Error(
      'BAD_DECK_PARTITION'
    );
  }

  const expected=
    dailyDeck(day);

  if(
    String(p.starter||'')!==
    expected.starter
  ){
    throw new Error(
      'BAD_STARTER'
    );
  }

  const consumed=
    52-rem.length;

  const prefixSet=
    new Set(
      expected.deck
        .slice(0,consumed)
        .map(cardId)
    );

  const consumedSet=
    new Set(
      [
        ...p.human.flat(),
        ...p.ai.flat(),
        ...(hd?[hd]:[]),
        ...(ad?[ad]:[])
      ].map(cardId)
    );

  if(
    prefixSet.size!==
    consumedSet.size ||
    [...prefixSet]
      .some(
        x=>!consumedSet.has(x)
      )
  ){
    throw new Error(
      'BAD_DAILY_CARD_SET'
    );
  }

  const expectedRem=
    expected.deck
      .slice(consumed)
      .map(cardId);

  const gotRem=
    rem.map(cardId);

  if(
    expectedRem.length!==
    gotRem.length ||
    expectedRem.some(
      (x,i)=>x!==gotRem[i]
    )
  ){
    throw new Error(
      'BAD_DAILY_REMAINDER'
    );
  }

  return{
    day,
    playerId,
    playerName:sanitizeName(
      p.playerName
    ),
    expectedSeed:hash(
      'POKADUEL|'+
      day+
      '|V22.01'
    )
  };
}

function scoreSnapshot(p){
  let humanWins=0;
  let aiWins=0;
  let ties=0;

  const duels=[];
  const non=[];
  const wins=[];

  for(let i=0;i<5;i++){
    const h=
      eval5(p.human[i]);

    const a=
      eval5(p.ai[i]);

    const c=
      cmp(h,a);

    const gap=
      Math.abs(
        ordinal(h)-
        ordinal(a)
      );

    if(c>0){
      humanWins++;
      wins.push(gap);
    }else if(c<0){
      aiWins++;
      non.push(gap);
    }else{
      ties++;
      non.push(0);
    }

    duels.push({
      column:i+1,
      result:
        c>0?'W':
        c<0?'L':
        'T',
      human:h,
      ai:a,
      gap
    });
  }

  non.sort(
    (a,b)=>a-b
  );

  wins.sort(
    (a,b)=>b-a
  );

  const nonWinTotal=
    non.reduce(
      (a,b)=>a+b,
      0
    );

  const nonWinWorst=
    non.length ?
      Math.max(...non) :
      0;

  const winTotal=
    wins.reduce(
      (a,b)=>a+b,
      0
    );

  return{
    won:
      humanWins>
      aiWins,

    draw:
      humanWins===
      aiWins,

    humanWins,
    aiWins,
    ties,

    score:
      `${humanWins}-${aiWins}`,

    nonWinTotal,
    nonWinWorst,
    winTotal,
    duels
  };
}

async function sb(
  path,
  options={}
){
  if(
    !SUPABASE_URL ||
    !SUPABASE_SERVICE_ROLE_KEY
  ){
    throw new Error(
      'SUPABASE_SERVER_NOT_CONFIGURED'
    );
  }

  const r=await fetch(
    SUPABASE_URL+
    '/rest/v1/'+
    path,
    {
      ...options,
      headers:{
        apikey:
          SUPABASE_SERVICE_ROLE_KEY,

        Authorization:
          'Bearer '+
          SUPABASE_SERVICE_ROLE_KEY,

        'Content-Type':
          'application/json',

        ...(options.headers||{})
      }
    }
  );

  const txt=
    await r.text();

  let data=null;

  try{
    data=
      txt?
      JSON.parse(txt):
      null;
  }catch{
    data=txt;
  }

  if(!r.ok){
    const e=
      new Error(
        'SUPABASE_'+
        r.status
      );

    e.detail=data;

    throw e;
  }

  return data;
}


function checkedTime35(times,start,now=Date.now()){
 if(!Number.isSafeInteger(start)||!Array.isArray(times)||times.length!==21||
    !times.every(ms=>Number.isSafeInteger(ms)&&ms>0&&ms<=86400000))return null;
 const sum=times.reduce((x,y)=>x+y,0);
 return sum>=2100&&sum<=now-start+21?sum:null;
}
// Only rerank complete groups, retaining historical order if any duration is missing.
function order35(rows){
 const key=r=>JSON.stringify([r.won,r.columns_won,r.non_win_total,r.non_win_worst,r.win_total]);
 for(let i=0,j;i<rows.length;i=j){
  for(j=i+1;j<rows.length&&key(rows[i])===key(rows[j]);j++);
  if(j===i+1)continue;
  const g=rows.slice(i,j).map(r=>({r,h:r.result_json?.duels?.map(d=>d?.human)}));
  if(!g.every(x=>x.h?.length===5&&x.h.every(h=>Number.isInteger(h?.c)&&Array.isArray(h.t))))continue;
  for(const x of g)x.v=x.h.map(ordinal).sort((a,b)=>b-a);
  const cmp=(a,b)=>{for(let k=0;k<5;k++)if(a.v[k]!==b.v[k])return b.v[k]-a.v[k];return 0};
  g.sort(cmp);
  for(let u=0,v;u<g.length;u=v){
   for(v=u+1;v<g.length&&!cmp(g[u],g[v]);v++);
   const part=g.slice(u,v).map(x=>x.r);
   if(part.every(r=>Number.isSafeInteger(r.result_json.decisionMs35)))part.sort((a,b)=>a.result_json.decisionMs35-b.result_json.decisionMs35);
   rows.splice(i+u,part.length,...part);
  }
 }
 return rows;
}
async function postDaily(
  req,
  res
){
  try{
    const p=
      await readJson(req);

    // Authenticated daily ranking: never trust a client-supplied identity.
    if(req.pdAccount){
      p.playerId=req.pdAccount.dailyPlayerId;
      p.playerName='JOUEUR '+p.playerId.slice(-8).toUpperCase();
    }else if(/^ACCT-/i.test(String(p.playerId||'').trim())){
      throw new Error('BAD_PLAYER_ID');
    }
    const v=
      validateSnapshot(p);
    if(req.pdAccount){
      const existing=await sb('daily_duel_results?duel_day=eq.'+encodeURIComponent(v.day)+'&player_id=eq.'+encodeURIComponent(v.playerId)+'&select=*',{method:'GET'});
      if(existing?.length)return json(res,200,{ok:true,row:existing[0],alreadyRanked:true});
      if(req.pdAccount.dailyPermitDay!==v.day)return json(res,403,{ok:false,error:'DAILY_OFFICIAL_NOT_AUTHORIZED'});
    }

    const s=
      scoreSnapshot(p);

    const row={
      duel_day:
        v.day,

      daily_seed:
        String(
          v.expectedSeed
        ),

      player_id:
        v.playerId,

      player_name:
        v.playerName,

      opponent:
        'LILOU',

      difficulty:
        'DIFFICILE',

      won:
        s.won,

      columns_won:
        s.humanWins,

      quality:
        -s.nonWinTotal,

      poker_tiebreak:
        s.winTotal,

      non_win_total:
        s.nonWinTotal,

      non_win_worst:
        s.nonWinWorst,

      win_total:
        s.winTotal,

      result_json:{
        schema:
          'POKADUEL_DAILY_SERVER_V24.23',

        verified:true,

        ...s,
        decisionMs35:checkedTime35(p.decisionTimes35,req.pdAccount?.start35),

        humanDiscard:
          p.humanDiscard||null,

        aiDiscard:
          p.aiDiscard||null,

        starter:
          p.starter
      },

      client_version:
        String(
          p.clientVersion||
          '24.23'
        ).slice(0,32)
    };

    const data=
      await sb(
        'daily_duel_results',
        {
          method:'POST',

          headers:{
            Prefer:
              'return=representation'
          },

          body:
            JSON.stringify(row)
        }
      );

    return json(
      res,
      201,
      {
        ok:true,
        row:
          Array.isArray(data)?
          data[0]:
          data
      }
    );

  }catch(e){

    const msg=
      String(
        e&&e.message||e
      );

    if(
      e&&
      e.detail&&
      JSON.stringify(
        e.detail
      ).includes(
        'daily_duel_one_official_per_player'
      )
    ){
      return json(
        res,
        409,
        {
          ok:false,
          error:
            'ALREADY_RANKED'
        }
      );
    }

    return json(
      res,
      msg.startsWith('BAD_')?
        400:
        500,
      {
        ok:false,
        error:msg
      }
    );
  }
}

async function getRanking(
  req,
  res
){
  try{
    const u=
      new URL(
        req.url,
        'http://localhost'
      );

    const day=
      String(
        u.searchParams.get(
          'day'
        )||
        todayParis()
      );

    if(
      !/^\d{4}-\d{2}-\d{2}$/
        .test(day)
    ){
      return json(
        res,
        400,
        {
          ok:false,
          error:
            'BAD_DUEL_DAY'
        }
      );
    }

    const q=
      'daily_duel_results?duel_day=eq.'+
encodeURIComponent(day)+
'&select=player_id,player_name,won,columns_won,non_win_total,non_win_worst,win_total,result_json,created_at'+
'&order=won.desc,columns_won.desc,non_win_total.asc,non_win_worst.asc,win_total.desc,created_at.asc';

    const rows=
      await sb(
        q,
        {
          method:'GET'
        }
      );

    // V37.04.07: only the authenticated account ranking exposes official avatar names.
    // The historic results, identity, score and ordering remain untouched.
    const avatarNames=new Map();
    let namesAvailable=false;
    if(req.pdAccount && (rows||[]).length){
      try{
        const names=await sb('rpc/pd_daily_avatar_names_v370407',{
          method:'POST',body:JSON.stringify({p_day:day}),
          signal:AbortSignal.timeout(3000)
        });
        if(!Array.isArray(names))throw new Error('INVALID_DAILY_NAMES');
        for(const n of names){
          if(/^ACCT-[a-f0-9]{32}$/.test(n?.player_id||'')&&typeof n.avatar_name==='string'&&n.avatar_name.trim()){
            avatarNames.set(n.player_id,n.avatar_name);
          }
        }
        namesAvailable=true;
      }catch(_){console.warn('[DAILY_AVATAR_NAMES_UNAVAILABLE]');}
    }

    return json(
      res,
      200,
      {
        ok:true,
        day,
        ...(req.pdAccount?{namesAvailable}:{}),

        rows:
          order35(rows||[]).map(
  (r,i)=>({
    ...r,
    ...(avatarNames.has(r.player_id)?{player_name:avatarNames.get(r.player_id),avatar_name:avatarNames.get(r.player_id)}:{}),
    rank:i+1,
    result_json:
      r&&r.result_json&&typeof r.result_json==='object'
        ? r.result_json
        : null
  })
)
      }
    );

  }catch(e){

    return json(
      res,
      500,
      {
        ok:false,
        error:
          String(
            e&&e.message||e
          )
      }
    );
  }
}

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

function statsHash(code){
  return crypto
    .createHash('sha256')
    .update(
      String(code||'')
    )
    .digest('hex');
}

function validateSyncCode(code){
  code=
    String(code||'')
      .trim()
      .toUpperCase();

  if(
    !/^[A-Z0-9-]{16,80}$/
      .test(code)
  ){
    throw new Error(
      'BAD_SYNC_CODE'
    );
  }

  return code;
}

function validateStatEvent(e){
  if(
    !e ||
    typeof e!=='object'
  ){
    throw new Error(
      'BAD_STATS_EVENT'
    );
  }

  const eventId=
    String(
      e.eventId||''
    ).trim();

  if(
    !eventId ||
    eventId.length>100
  ){
    throw new Error(
      'BAD_EVENT_ID'
    );
  }

  const mode=
    e.mode==='local'?
      'local':
      e.mode==='ai'?
        'ai':
        '';

  if(!mode){
    throw new Error(
      'BAD_STATS_MODE'
    );
  }

  const hw=
    nn(e.hw,5);

  const aw=
    nn(e.aw,5);

  if(hw+aw>5){
    throw new Error(
      'BAD_STATS_SCORE'
    );
  }

  if(mode==='ai'){
    const diff=
      String(
        e.diff||''
      );

    if(
      ![
        'easy',
        'normal',
        'hard',
        'extreme'
      ].includes(diff)
    ){
      throw new Error(
        'BAD_STATS_DIFF'
      );
    }

    if(
      e.winner!=='h' &&
      e.winner!=='a'
    ){
      throw new Error(
        'BAD_STATS_WINNER'
      );
    }

    return{
      eventId,
      mode,
      diff,
      winner:e.winner,
      hw,
      aw,

      best:
        String(
          e.best||''
        ).slice(0,160),

      straightFlushWins:
        nn(
          e.straightFlushWins,
          5
        ),

      quadWins:
        nn(
          e.quadWins,
          5
        ),

      wasDown02:
        !!e.wasDown02
    };
  }

  if(
    e.winner!=='h' &&
    e.winner!=='a'
  ){
    throw new Error(
      'BAD_STATS_WINNER'
    );
  }

  return{
    eventId,
    mode,
    winner:e.winner,
    hw,
    aw,

    best:
      String(
        e.best||''
      ).slice(0,200)
  };
}

function applyStatEvent(
  s,
  e,
  createdAt
){
  const ts=
    Date.parse(
      createdAt
    )||
    Date.now();

  if(e.mode==='ai'){
    const a=s.ai;
    const won=e.winner==='h';

    a.played++;

    if(won){
      a.wins++;
    }else{
      a.losses++;
    }

    a.currentStreak=
      won?
        a.currentStreak+1:
        0;

    a.bestStreak=
      Math.max(
        a.bestStreak,
        a.currentStreak
      );

    const bd=
      a.byDiff[e.diff] ||
      (
        a.byDiff[e.diff]={
          p:0,
          w:0,
          l:0
        }
      );

    bd.p++;

    if(won){
      bd.w++;
    }else{
      bd.l++;
    }

    if(won){
      const key=
        e.hw===5&&e.aw===0?
          '5-0':
          e.hw===4&&e.aw===1?
            '4-1':
            e.hw===3&&e.aw===2?
              '3-2':
              null;

      if(key){
        a.scoreWins[key]=
          (a.scoreWins[key]||0)+1;
      }

      if(
        e.diff==='extreme' &&
        e.hw===5 &&
        e.aw===0
      ){
        a.extremeSweeps++;
      }

      a.winningStraightFlushCols+=
        nn(
          e.straightFlushWins,
          5
        );

      a.winningQuadCols+=
        nn(
          e.quadWins,
          5
        );

      if(e.wasDown02){
        a.remontadaWins++;
      }

      const margin=
        e.hw-e.aw;

      if(
        margin>
        a.bestMargin
      ){
        a.bestMargin=
          margin;

        a.bestWinScore=
          `${e.hw}–${e.aw}`;

      }else if(
        a.bestWinScore==='—'
      ){
        a.bestWinScore=
          `${e.hw}–${e.aw}`;
      }
    }

    s.history.unshift({
      ts,
      mode:'ai',
      diff:e.diff,

      result:
        won?
          'VICTOIRE':
          'DÉFAITE',

      score:
        `${e.hw}–${e.aw}`,

      best:
        e.best||'—'
    });

  }else{

    s.local.played++;

    if(e.winner==='h'){
      s.local.j1Wins++;
    }else{
      s.local.j2Wins++;
    }

    s.history.unshift({
      ts,
      mode:'local',

      result:
        e.winner==='h'?
          'JOUEUR 1':
          'JOUEUR 2',

      score:
        `${e.hw}–${e.aw}`,

      best:
        e.best||'—'
    });
  }

  s.history=
    s.history.slice(0,20);

  return s;
}

async function loadSharedStatsByHash(profileHash){
  const prof=
    await sb(
      'player_stats_profiles?profile_hash=eq.'+
      encodeURIComponent(profileHash)+
      '&select=baseline_json',
      {
        method:'GET'
      }
    );

  if(
    !prof ||
    !prof.length
  ){
    throw new Error(
      'STATS_PROFILE_NOT_FOUND'
    );
  }

  return normalizeSharedStats(
    prof[0].baseline_json
  );
}

async function postStatsInit(
  req,
  res
){
  try{
    const p=
      await readJson(req,PROFILE_REQUEST_MAX_BYTES);
    if(profileStateTooLarge(p.stats?.playerState))return json(res,409,{ok:false,error:'PROFILE_STATE_TOO_LARGE'});

    const code=
      validateSyncCode(
        p.syncCode
      );

    const h=
      statsHash(code);

    const existing=
      await sb(
        'player_stats_profiles?profile_hash=eq.'+
        encodeURIComponent(h)+
        '&select=profile_hash',
        {
          method:'GET'
        }
      );

    if(
      !existing ||
      !existing.length
    ){
      const baseline=
        normalizeSharedStats(
          p.stats
        );

      await sb(
        'player_stats_profiles',
        {
          method:'POST',

          headers:{
            Prefer:
              'return=minimal'
          },

          body:
            JSON.stringify({
              profile_hash:h,
              baseline_json:baseline
            })
        }
      );
    }

    const stats=
      await loadSharedStatsByHash(h);

    return json(
      res,
      200,
      {
        ok:true,
        stats
      }
    );

  }catch(e){

    return json(
      res,
      String(
        e&&e.message||e
      ).startsWith('BAD_')?
        400:
        500,
      {
        ok:false,
        error:
          String(
            e&&e.message||e
          )
      }
    );
  }
}

async function postStatsLoad(
  req,
  res
){
  try{
    const p=
      await readJson(req);

    const code=
      validateSyncCode(
        p.syncCode
      );

    const h=
      statsHash(code);

    const stats=
      await loadSharedStatsByHash(h);

    return json(
      res,
      200,
      {
        ok:true,
        stats
      }
    );

  }catch(e){

    const m=
      String(
        e&&e.message||e
      );

    return json(
      res,
      m==='STATS_PROFILE_NOT_FOUND'?
        404:
        (
          m.startsWith('BAD_')?
            400:
            500
        ),
      {
        ok:false,
        error:m
      }
    );
  }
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

async function postStatsSave(
  req,
  res
){
  try{
    const p=
      await readJson(req,PROFILE_REQUEST_MAX_BYTES);
    if(profileStateTooLarge(p.stats?.playerState))return json(res,409,{ok:false,error:'PROFILE_STATE_TOO_LARGE'});

    const code=
      validateSyncCode(
        p.syncCode
      );

    const h=
      statsHash(code);

    const stats=
      normalizeSharedStats(
        p.stats
      );

    const prof=
      await sb(
        'player_stats_profiles?profile_hash=eq.'+
        encodeURIComponent(h)+
        '&select=profile_hash,baseline_json,updated_at',
        {
          method:'GET'
        }
      );

    if(
      !prof ||
      !prof.length
    ){
      return json(
        res,
        404,
        {
          ok:false,
          error:
            'STATS_PROFILE_NOT_FOUND'
        }
      );
    }

    // V33.65: reject regressions; never merge counters by summation.
    const current = normalizeSharedStats(prof[0].baseline_json);
    const regression = statsWouldRegress(current, stats);
    if (regression) {
      return json(res,409,{ok:false,error:'STATS_REGRESSION',stats:current});
    }
    stats.online = current.online;
    stats.playerState = preserveProfileProgress(current.playerState, stats.playerState);
    if (profileStateTooLarge(stats.playerState)) {
      return json(res,409,{ok:false,error:'PROFILE_STATE_TOO_LARGE',stats:current});
    }
    // Conditional update: a concurrent writer must not be silently overwritten.
    const stamp = prof[0].updated_at;
    const filter = stamp == null ? '&updated_at=is.null' :
      '&updated_at=eq.' + encodeURIComponent(stamp);
    const updated = await sb(
      'player_stats_profiles?profile_hash=eq.'+encodeURIComponent(h)+filter,
      {method:'PATCH',headers:{Prefer:'return=representation'},
       body:JSON.stringify({baseline_json:stats,updated_at:new Date(Math.max(Date.now(), (Date.parse(stamp)||0)+1)).toISOString()})}
    );
    if (!Array.isArray(updated) || updated.length !== 1) {
      return json(res,409,{ok:false,error:'STATS_CONFLICT'});
    }

    return json(
      res,
      200,
      {
        ok:true,
        stats
      }
    );

  }catch(e){

    const m=
      String(
        e&&e.message||e
      );

    return json(
      res,
      m.startsWith('BAD_')?
        400:
        500,
      {
        ok:false,
        error:m
      }
    );
  }
}

async function postStatsEvent(
  req,
  res
){
  try{
    const p=
      await readJson(req);

    const code=
      validateSyncCode(
        p.syncCode
      );

    const h=
      statsHash(code);

    const ev=
      validateStatEvent(
        p.event
      );

    const prof=
      await sb(
        'player_stats_profiles?profile_hash=eq.'+
        encodeURIComponent(h)+
        '&select=profile_hash',
        {
          method:'GET'
        }
      );

    if(
      !prof ||
      !prof.length
    ){
      return json(
        res,
        404,
        {
          ok:false,
          error:
            'STATS_PROFILE_NOT_FOUND'
        }
      );
    }

    await sb(
      'player_stats_events?on_conflict=profile_hash,event_id',
      {
        method:'POST',

        headers:{
          Prefer:
            'resolution=ignore-duplicates,return=minimal'
        },

        body:
          JSON.stringify({
            profile_hash:h,
            event_id:ev.eventId,
            event_json:ev
          })
      }
    );

    const stats=
      await loadSharedStatsByHash(h);

    return json(
      res,
      200,
      {
        ok:true,
        stats
      }
    );

  }catch(e){

    const m=
      String(
        e&&e.message||e
      );

    return json(
      res,
      m.startsWith('BAD_')?
        400:
        500,
      {
        ok:false,
        error:m
      }
    );
  }
}

async function loadProfileStatsOptional(profileHash){
  if(!profileHash){
    return null;
  }

  const rows=
    await sb(
      'player_stats_profiles?profile_hash=eq.'+
      encodeURIComponent(profileHash)+
      '&select=baseline_json',
      {
        method:'GET'
      }
    );

  if(
    !rows ||
    !rows.length
  ){
    return null;
  }

  return normalizeSharedStats(
    rows[0].baseline_json
  );
}

// V33.65: apply only the online match delta to the latest profile.
async function saveProfileStatsByHash(profileHash, matchEntry, won, forfeit){
  const path = 'player_stats_profiles?profile_hash=eq.'+encodeURIComponent(profileHash);
  for(let attempt=0;attempt<5;attempt++){
    const rows=await sb(path+'&select=baseline_json,updated_at',{method:'GET'});
    if(!rows || rows.length!==1) throw new Error('STATS_PROFILE_NOT_FOUND');
    const current=normalizeSharedStats(rows[0].baseline_json);
    current.online.played++;
    current.online[won?'wins':'losses']++;
    if(!won && forfeit) current.online.forfeits++;
    current.history.unshift(matchEntry);
    current.history=current.history.slice(0,20);
    const stamp=rows[0].updated_at;
    const filter=stamp==null?'&updated_at=is.null':'&updated_at=eq.'+encodeURIComponent(stamp);
    const updated=await sb(path+filter,{
      method:'PATCH',headers:{Prefer:'return=representation'},
      body:JSON.stringify({baseline_json:current,updated_at:new Date(Math.max(Date.now(),(Date.parse(stamp)||0)+1)).toISOString()})
    });
    if(Array.isArray(updated)&&updated.length===1)return;
    if(!Array.isArray(updated)||updated.length>1)throw new Error('STATS_UNEXPECTED_UPDATE');
  }
  throw new Error('STATS_CONFLICT');
}

async function settleOnlineHashes(
  room,
  winnerHash,
  loserHash,
  opts={}
){
  const meta=
    metaFor(room);

  if(meta.settled){
    return{
      ok:false,
      reason:'ALREADY_SETTLED'
    };
  }

  meta.settled=true;
  meta.active=false;
  meta.settling=true;

  /* Même profil sur les deux appareils = TEST.
     Aucune statistique multijoueur classée n'est modifiée. */
  if(
    !winnerHash ||
    !loserHash ||
    winnerHash===loserHash
  ){
    meta.settling=false;
    return{
      ok:true,
      test:true
    };
  }

  try{
    const [
      win,
      lose
    ]=
      await Promise.all([
        loadProfileStatsOptional(
          winnerHash
        ),

        loadProfileStatsOptional(
          loserHash
        )
      ]);

    if(
      !win ||
      !lose
    ){
      meta.settling=false;
      meta.settled=false;
      meta.active=true;
      return{
        ok:false,
        reason:'PROFILE_MISSING'
      };
    }

    win.online.played++;
    win.online.wins++;

    lose.online.played++;
    lose.online.losses++;

    if(opts.forfeit){
      lose.online.forfeits++;
    }

    const ts=
      Date.now();

    win.history.unshift({
      ts,
      mode:'online',
      result:'VICTOIRE',
      score:
        String(
          opts.score||
          '—'
        ).slice(0,16),

      best:
        opts.forfeit?
          'Victoire par abandon':
          'Multijoueur en ligne'
    });

    lose.history.unshift({
      ts,
      mode:'online',
      result:'DÉFAITE',
      score:
        String(
          opts.reverseScore||
          opts.score||
          '—'
        ).slice(0,16),

      best:
        opts.forfeit?
          'Défaite par abandon':
          'Multijoueur en ligne'
    });

    win.history=
      win.history.slice(0,20);

    lose.history=
      lose.history.slice(0,20);

    if (!meta.matchId) throw new Error('MATCH_ID_MISSING');
    const settlement = await sb('rpc/pd_settle_match_v3365', {
      method:'POST',
      body:JSON.stringify({
        p_match_id:meta.matchId,
        p_winner:winnerHash,
        p_loser:loserHash,
        p_win_entry:win.history[0],
        p_lose_entry:lose.history[0],
        p_forfeit:!!opts.forfeit
      })
    });
    if (!settlement || settlement.ok !== true) throw new Error('MATCH_SETTLEMENT_FAILED');

    meta.settling=false;
    return{
      ok:true,
      test:false
    };

  }catch(e){

    meta.settling=false;
    meta.settled=false;
    meta.active=true;

    throw e;
  }
}

function profileHashFromMessage(m){
  try{
    if(
      !m ||
      !m.syncCode
    ){
      return null;
    }

    return statsHash(
      validateSyncCode(
        m.syncCode
      )
    );

  }catch(e){

    return null;
  }
}

function scoreOnlineState(state){
  try{
    if(
      !state ||
      !Array.isArray(state.h) ||
      !Array.isArray(state.a)
    ){
      return null;
    }

    if(
      state.h.length!==5 ||
      state.a.length!==5
    ){
      return null;
    }

    let hw=0;
    let aw=0;

    for(
      let i=0;
      i<5;
      i++
    ){
      const hc=
        state.h[i];

      const ac=
        state.a[i];

      if(
        !Array.isArray(hc) ||
        !Array.isArray(ac) ||
        hc.length!==5 ||
        ac.length!==5
      ){
        return null;
      }

      if(
        !hc.every(validCard) ||
        !ac.every(validCard)
      ){
        return null;
      }

      const c=
        cmp(
          eval5(hc),
          eval5(ac)
        );

      if(c>0){
        hw++;

      }else if(c<0){
        aw++;
      }
    }

    return{
      hw,
      aw
    };

  }catch(e){

    return null;
  }
}

async function settleFromFinalState(
  ws,
  state
){
  const c=
    clients.get(ws);

  if(
    !c ||
    !c.room
  ){
    return;
  }

  const room=
    c.room;

  const meta=
    metaFor(room);

  if(meta.settled){
    return;
  }

  const score=
    scoreOnlineState(
      state
    );

  if(
    !score ||
    score.hw===score.aw
  ){
    return;
  }

  const set=
    rooms.get(room);

  const peer=
    set?
      [...set].find(
        p=>p!==ws
      ):
      null;

  const pc=
    peer?
      clients.get(peer):
      null;

  const senderWins=
    score.hw>
    score.aw;

  await settleOnlineHashes(
    room,

    senderWins?
      c.profileHash:
      (
        pc&&
        pc.profileHash
      ),

    senderWins?
      (
        pc&&
        pc.profileHash
      ):
      c.profileHash,

    {
      forfeit:false,

      score:
        score.hw+
        '-'+
        score.aw,

      reverseScore:
        score.aw+
        '-'+
        score.hw
    }
  );
}

async function settleForfeit(ws){
  const c=
    clients.get(ws);

  if(
    !c ||
    !c.room
  ){
    return;
  }

  const room=
    c.room;

  const set=
    rooms.get(room);

  const peer=
    set?
      [...set].find(
        p=>p!==ws
      ):
      null;

  const pc=
    peer?
      clients.get(peer):
      null;

  await settleOnlineHashes(
    room,

    pc&&
    pc.profileHash,

    c.profileHash,

    {
      forfeit:true,
      score:'ABANDON',
      reverseScore:'ABANDON'
    }
  );
}

function beginReconnectGrace(ws){
  const c=
    clients.get(ws);

  if(
    !c ||
    !c.room ||
    !rooms.has(c.room)
  ){
    return false;
  }

  const room=
    c.room;

  const set=
    rooms.get(room);

  const meta=
    metaFor(room);

  if(
    !meta.active ||
    meta.settled ||
    c.voluntary
  ){
    return false;
  }

  set.delete(ws);

  const seat={
    role:
      c.role,

    profileHash:
      c.profileHash,

    clientId:
      c.id,

    timer:
      null
  };

  meta.disconnected.set(
    c.role,
    seat
  );

  for(const p of set){
    send(
      p,
      {
        protocol:PROTOCOL,
        type:'peer_reconnecting',
        room,
        seconds:60
      }
    );
  }

  seat.timer=
    setTimeout(
      async()=>{
        const current=
          meta.disconnected.get(
            seat.role
          );

        if(current!==seat){
          return;
        }

        meta.disconnected.delete(
          seat.role
        );

        const peer=
          [...set][0];

        const pc=
          peer?
            clients.get(peer):
            null;

        try{
          await settleOnlineHashes(
            room,

            pc&&
            pc.profileHash,

            seat.profileHash,

            {
              forfeit:true,
              score:'ABANDON',
              reverseScore:'ABANDON'
            }
          );

        }catch(e){}

        for(const p of set){
          send(
            p,
            {
              protocol:PROTOCOL,
              type:'peer_left',
              room,
              reason:'timeout'
            }
          );
        }

        if(!set.size){
          rooms.delete(room);
          roomMeta.delete(room);
        }

      },
      RECONNECT_GRACE_MS
    );

  return true;
}

const server=
  http.createServer(
    async(req,res)=>{

      if(
        req.method==='OPTIONS'
      ){
        res.writeHead(
          204,
          {
            'access-control-allow-origin':'*',
            'access-control-allow-methods':'GET,POST,OPTIONS',
            'access-control-allow-headers':'content-type'
          }
        );

        return res.end();
      }

      if(
        req.url==='/health'
      ){
        return json(
          res,
          200,
          {
            ok:true,
            app:'POKADUEL',
            version:'19.11',
            rooms:rooms.size,
            clients:clients.size,

            dailyServer:
              !!(
                SUPABASE_URL &&
                SUPABASE_SERVICE_ROLE_KEY
              ),

            statsSync:true,
            statsMode:'snapshot',
onlineStats:true,
reconnectGraceSeconds:60
          }
        );
      }

      if(
        req.method==='POST' &&
        req.url==='/stats/init'
      ){
        return postStatsInit(
          req,
          res
        );
      }

      if(
        req.method==='POST' &&
        req.url==='/stats/load'
      ){
        return postStatsLoad(
          req,
          res
        );
      }

      if(
        req.method==='POST' &&
        req.url==='/stats/save'
      ){
        return postStatsSave(
          req,
          res
        );
      }

      if(
        req.method==='POST' &&
        req.url==='/stats/event'
      ){
        return postStatsEvent(
          req,
          res
        );
      }

      if(
        req.method==='POST' &&
        req.url==='/daily-duel/result'
      ){
        return postDaily(
          req,
          res
        );
      }

      if(
        req.method==='GET' &&
        req.url.startsWith(
          '/daily-duel/ranking'
        )
      ){
        return getRanking(
          req,
          res
        );
      }

      return text(
        res,
        200,
       'POKADUEL V19.11 WebSocket + Daily Duel + Player State + Online Stats server is online.'
      );
    }
  );

const wss=
  new WebSocket.Server({
    server
  });

function send(ws,o){
  if(
    ws.readyState===
    WebSocket.OPEN
  ){
    ws.send(
      JSON.stringify(o)
    );
  }
}

function norm(c){
  return String(c||'')
    .toUpperCase()
    .replace(
      /[^A-Z0-9]/g,
      ''
    )
    .replace(
      /^POKA/,
      ''
    )
    .slice(0,6);
}

function code(){
  const ch=
    'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  let o='';

  do{
    o='';

    for(
      let i=0;
      i<6;
      i++
    ){
      o+=
        ch[
          (
            Math.random()*
            ch.length
          )|0
        ];
    }

  }while(
    rooms.has(o)
  );

  return o;
}

function leave(ws){
  const c=
    clients.get(ws);

  if(!c){
    return;
  }

  const qi=
    queue.indexOf(ws);

  if(qi>=0){
    queue.splice(
      qi,
      1
    );
  }

  if(
    c.room &&
    rooms.has(c.room)
  ){
    const set=
      rooms.get(c.room);

    set.delete(ws);

    for(
      const p of set
    ){
      send(
        p,
        {
          protocol:PROTOCOL,
          type:'peer_left',
          room:c.room
        }
      );
    }

    if(!set.size){
      rooms.delete(
        c.room
      );
    }
  }

  c.room=null;
  c.role=null;
}

function announce(c){
  const set=
    rooms.get(c);

  if(
    !set ||
    set.size!==2
  ){
    return;
  }

  const [a,b]=
    [...set];

  const ca=
    clients.get(a);

  const cb=
    clients.get(b);

  send(
    a,
    {
      protocol:PROTOCOL,
      type:'peer_joined',
      room:c,
      peerId:cb.id,
      peerName:'JOUEUR 2'
    }
  );

  send(
    b,
    {
      protocol:PROTOCOL,
      type:'peer_joined',
      room:c,
      peerId:ca.id,
      peerName:'JOUEUR 1'
    }
  );
}

function join(
  ws,
  c,
  role='guest'
){
  c=norm(c);

  if(
    !c ||
    !rooms.has(c)
  ){
    return send(
      ws,
      {
        protocol:PROTOCOL,
        type:'error',
        message:
          'Salon introuvable.'
      }
    );
  }

  const set=
    rooms.get(c);

  if(set.size>=2){
    return send(
      ws,
      {
        protocol:PROTOCOL,
        type:'error',
        message:
          'Salon complet.'
      }
    );
  }

  leave(ws);

  set.add(ws);

  const x=
    clients.get(ws);

  x.room=c;
  x.role=role;

  send(
    ws,
    {
      protocol:PROTOCOL,
      type:'joined',
      room:c,
      role
    }
  );

  announce(c);
}

function relay(
  ws,
  m
){
  const c=
    clients.get(ws);

  if(
    !c ||
    !c.room ||
    !rooms.has(c.room)
  ){
    return;
  }

  for(
    const p of
    rooms.get(c.room)
  ){
    if(p!==ws){
      send(
        p,
        Object.assign(
          {},
          m,
          {
            protocol:PROTOCOL,
            room:c.room,
            clientId:c.id
          }
        )
      );
    }
  }
}

wss.on(
  'connection',
  ws=>{

   clients.set(
  ws,
  {
    id:null,
    room:null,
    role:null,
    profileHash:null,
    voluntary:false
  }
);

    ws.on(
      'message',
      async raw=>{
        let m;

        try{
          m=
            JSON.parse(
              raw.toString()
            );

        }catch{
          return;
        }

        if(
          !m ||
          m.protocol!==
          PROTOCOL
        ){
          return;
        }

        const c=
          clients.get(ws);

        if(m.clientId){
          c.id=
            String(
              m.clientId
            ).slice(0,64);
        }

const ph=
  profileHashFromMessage(m);

if(ph){
  c.profileHash=
    ph;
}

if(
  m.type==='reconnect_room'
){
  const r=
    norm(m.room);

  const wantedRole=
    m.role==='host'?
      'host':
      'guest';

  const meta=
    roomMeta.get(r);

  let seat=
  meta&&
  meta.disconnected&&
  meta.disconnected.get(
    wantedRole
  );

if(
  !seat &&
  r &&
  rooms.has(r) &&
  c.profileHash
){
  const set=
    rooms.get(r);

  for(const oldWs of set){
    if(oldWs===ws)continue;

    const oldClient=
      clients.get(oldWs);

    if(
  oldClient &&
  oldClient.role===wantedRole &&
  oldClient.profileHash===
    c.profileHash
){
  /*
    L'ancienne connexion est un fantôme.
    On la neutralise AVANT de la fermer afin que
    son événement "close" ne soit jamais interprété
    comme une nouvelle déconnexion du joueur.
  */
  try{
    oldClient.voluntary=true;
    oldClient.room=null;
    oldClient.role=null;
  }catch(e){}

  try{
    set.delete(oldWs);
  }catch(e){}

  try{
    clients.delete(oldWs);
  }catch(e){}

  try{
    oldWs.terminate();
  }catch(e){}

  seat={
    profileHash:
      c.profileHash,
    timer:null
  };

  break;
}
  }
}

if(
  !r ||
  !rooms.has(r) ||
  !seat ||
  !c.profileHash ||
  seat.profileHash!==
    c.profileHash
){
    send(
      ws,
      {
        protocol:PROTOCOL,
        type:'error',
        message:
          'Reconnexion impossible.'
      }
    );

    return;
  }

  if(seat.timer){
    clearTimeout(
      seat.timer
    );
  }

  meta.disconnected.delete(
    wantedRole
  );

  const set=
    rooms.get(r);

  set.add(ws);

  c.room=r;
  c.role=wantedRole;
  c.voluntary=false;

  send(
    ws,
    {
      protocol:PROTOCOL,
      type:'joined',
      room:r,
      role:wantedRole,
      reconnected:true
    }
  );

  if(
    meta.latestState
  ){
    send(
      ws,
      {
        protocol:PROTOCOL,
        type:'game_state',
        state:meta.latestState,

 stateRole:meta.latestStateRole || null,
        reconnected:true
      }
    );
  }

  for(const p of set){
    if(p!==ws){
      send(
        p,
        {
          protocol:PROTOCOL,
          type:'peer_reconnected',
          room:r
        }
      );
    }
  }

  return;
}

        if(
          m.type===
          'create_room'
        ){
          leave(ws);

          const r=
            code();

          rooms.set(
            r,
            new Set([ws])
          );

roomMeta.set(
  r,
  {
    active:false,
    settled:false,
    matchId:null,
    disconnected:new Map()
  }
);

          c.room=r;
          c.role='host';

          send(
            ws,
            {
              protocol:PROTOCOL,
              type:'created',
              room:r,
              role:'host'
            }
          );

          return;
        }

        if(
          m.type===
          'join_room'
        ){
          join(
            ws,
            m.room,
            'guest'
          );

          return;
        }

        if(
          m.type===
          'matchmake'
        ){
          leave(ws);

          while(
            queue.length &&
            queue[0].readyState!==
            WebSocket.OPEN
          ){
            queue.shift();
          }

          if(queue.length){
            const other=
              queue.shift();

            const r=
              code();

            rooms.set(
              r,
              new Set([other])
            );

roomMeta.set(
  r,
  {
    active:false,
    settled:false,
    matchId:null,
    disconnected:new Map()
  }
);

            const oc=
              clients.get(other);

            oc.room=r;
            oc.role='host';

            send(
              other,
              {
                protocol:PROTOCOL,
                type:'joined',
                room:r,
                role:'host'
              }
            );

            join(
              ws,
              r,
              'guest'
            );

          }else{

            queue.push(ws);

            send(
              ws,
              {
                protocol:PROTOCOL,
                type:'joined',
                room:null,
                role:'queue'
              }
            );
          }

          return;
        }

if(
  m.type==='online_forfeit'
){
  c.voluntary=true;

  try{
    await settleForfeit(
      ws
    );
  }catch(e){}

  relay(
    ws,
    {
      type:'peer_forfeit'
    }
  );

  return;
}

if(
  m.type==='leave_room'
){
  c.voluntary=true;

  leave(ws);

  return;
}

        if(
  m.type==='game_start' ||
  m.type==='game_state' ||
  m.type==='game_rematch'
){
  if(c.room){
    const meta=
      metaFor(
        c.room
      );

    if(
      m.type===
      'game_start' && !meta.active && !meta.settling
    ){
      meta.active=true;
      meta.settled=false;
      meta.matchId=
        crypto.randomUUID();
    }

    if(
      m.type==='game_state' &&
      m.state
    ){
      try{
        meta.latestState=
          JSON.parse(
            JSON.stringify(
              m.state
            )
          );
      }catch(e){
        meta.latestState=
          m.state;
      }

meta.latestStateRole=
  c.role || null;
}

    if(
      m.type==='game_state' &&
      m.state &&
      m.state.ended===true
    ){
      try{
        await settleFromFinalState(
          ws,
          m.state
        );
      }catch(e){}
    }
  }

  relay(
    ws,
    m
  );

  return;
}
      }
    );

    ws.on(
  'close',
  ()=>{
    const grace=
      beginReconnectGrace(ws);

    if(!grace){
      leave(ws);
    }

    clients.delete(ws);
  }
);

    ws.on(
      'error',
      ()=>{}
    );
  }
);

server.listen(
  PORT,
  HOST,
  ()=>{
    console.log(
      `POKADUEL V19.11 listening on http://${HOST}:${PORT}`
    );
  }
);
