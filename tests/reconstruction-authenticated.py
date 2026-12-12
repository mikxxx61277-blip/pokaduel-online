"""End-to-end account and private game test. Local ephemeral services only."""
import copy
import json
import os
import pathlib
import re
import runpy
import secrets
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

root = pathlib.Path(__file__).resolve().parents[1]
# This runs the previously validated Auth/REST assertions and creates the two users once.
auth = runpy.run_path(str(root / "tests/reconstruction-auth-rest.py"))
api, users, anon, admin = auth["base"], auth["users"], auth["anon"], auth["admin"]
call = auth["call"]
assert urllib.parse.urlsplit(api).hostname == "127.0.0.1" or urllib.parse.urlsplit(api).hostname == "localhost"
assert admin.count(".") == 2, "Local legacy service JWT required"
for i, (_, token) in enumerate(users):
    alias = "CI-Rebuild-" + str(i+1)
    if i == 1:
        dup = call("/rest/v1/rpc/pd_identity_v370305", token=token, body={"p_action":"claim","p_alias":"CI-Rebuild-1"})
        assert dup.get("error") == "AVATAR_NAME_TAKEN", "Duplicate alias accepted"
    claimed = call("/rest/v1/rpc/pd_identity_v370305", token=token, body={"p_action":"claim","p_alias":alias})
    assert claimed.get("ok") is True and claimed.get("alias")==alias
print("AUTH_UNIQUE_ALIASES_OK", flush=True)

with tempfile.TemporaryDirectory(prefix="pokaduel-authenticated-", dir=os.environ["RUNNER_TEMP"]) as folder:
    tmp = pathlib.Path(folder)
    source = (root/"bootstrap.js").read_text()
    # Modify only two declarations in a disposable copy. The equality guard and all game logic stay intact.
    for name,value in (("ACCOUNT_TEST_URL",api),("ACCOUNT_PUBLIC_KEY",anon)):
        source,n = re.subn(r"const "+name+r"='[^']*';", lambda _: "const "+name+"="+json.dumps(value)+";", source)
        assert n==1, "Unexpected account configuration declaration"
    (tmp/"bootstrap.js").write_text(source)
    shutil.copyfile(root/"server.js",tmp/"server.js")
    # Deny every fetch outside the exact disposable API origin, and deny redirects.
    (tmp/"guard.cjs").write_text("""const native=globalThis.fetch;
const allowed=new URL(process.env.SUPABASE_URL).origin;
if(!['127.0.0.1','localhost'].includes(new URL(allowed).hostname))throw Error('Nonlocal origin');
globalThis.fetch=(input,init={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  if(url.origin!==allowed)throw Error('External fetch blocked');
  return native(input,{...init,redirect:'error'});
};
""")
    port=19474
    local=f"http://127.0.0.1:{port}"
    env={"PATH":os.environ["PATH"],"HOME":os.environ["HOME"],"NODE_PATH":str(root/"node_modules"),
         "SUPABASE_URL":api,"SUPABASE_SERVICE_ROLE_KEY":admin,"PORT":str(port),
         "POKADUEL_ECONOMY_SECRET":secrets.token_hex(32)}
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}), auth["NoRedirect"]())
    def post(path, body, who=0, device=None, expect=200, token=True):
        headers={"Content-Type":"application/json"}
        if token: headers["Authorization"]="Bearer "+users[who][1]
        if device is not None: headers["x-pd-instance"]=device
        req=urllib.request.Request(local+path,data=json.dumps(body).encode(),headers=headers,method="POST")
        try:
            with opener.open(req,timeout=15) as resp: status,raw=resp.status,resp.read()
        except urllib.error.HTTPError as e: status,raw=e.code,e.read()
        result=json.loads(raw)
        assert status==expect, f"{path} {body.get('action','')} HTTP {status}, expected {expect}, error={result.get('error','none')}"
        if expect==200: assert result.get("ok") is True, f"{path} returned failure"
        return result
    proc=subprocess.Popen(["node","--require",str(tmp/"guard.cjs"),str(tmp/"bootstrap.js")],
                          cwd=tmp,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for i in range(80):
            assert proc.poll() is None,"Local POKADUEL exited"
            try:
                with opener.open(local+"/health",timeout=1) as resp: health=json.load(resp)
                break
            except OSError: time.sleep(.15)
        else: raise AssertionError("Local POKADUEL not ready")
        assert health["accountSoloTest"] is True and health["accountSecurityV3703061"] is True
        print("LOCAL_COPY_ACCOUNT_GUARD_OK", flush=True)
        args={"confirm":"CREATE_NEW_SOLO","language":"fr"}
        assert post("/account/solo-create",args,token=False,expect=401)["error"]=="ACCOUNT_AUTH_REQUIRED"
        for i in range(2):
            assert post("/account/solo-create",args,who=i)["created"] is True
            assert post("/account/solo-create",args,who=i)["created"] is False
            preview=call("/rest/v1/rpc/pd_v3407_profile_preview",token=users[i][1],body={})
            assert preview["state"]=="found" and int(preview["ai_played"])==0
        print("TWO_SOLO_PROFILES_CREATED_DUPLICATES_DENIED_OK", flush=True)
        d1,d2,d3="a"*32,"b"*32,"c"*32
        a=post("/account/session/open",{},device=d1)
        b=post("/account/session/open",{},who=1,device=d3)
        assert a["stats"]["playerState"]["rewardCollectionV3412G"]["avatarName"]=="CI-Rebuild-1"
        assert b["stats"]["playerState"]["rewardCollectionV3412G"]["avatarName"]=="CI-Rebuild-2"
        stats=copy.deepcopy(a["stats"])
        stats["playerState"]["progression"]={"xp":123}
        saved=post("/account/stats/save",{"stats":stats,"expectedRevision":a["revision"]},device=d1)
        assert saved["stats"]["playerState"]["progression"]["xp"]==123
        assert post("/account/stats/save",{"stats":stats,"expectedRevision":a["revision"]},device=d1,expect=409)["error"]=="ACCOUNT_STALE_SNAPSHOT"
        assert post("/account/session/open",{},device=d2,expect=409)["error"]=="ACCOUNT_DEVICE_ACTIVE"
        moved=post("/account/session/open",{"takeover":True},device=d2)
        assert moved["transferred"] is True and moved["stats"]["playerState"]["progression"]["xp"]==123
        assert post("/account/stats/load",{},device=d1,expect=409)["error"]=="ACCOUNT_LEASE_EXPIRED"
        other=post("/account/stats/load",{},who=1,device=d3)
        assert other["stats"]["playerState"].get("progression",{}).get("xp",0)==0
        assert post("/account/economy/state",{},device=d2)["economy"]["lives"]==5
        assert post("/account/economy/consume",{"kind":"standard"},device=d2)["economy"]["lives"]==4
        assert post("/account/economy/state",{},who=1,device=d3)["economy"]["lives"]==5
        print("PROFILE_XP_ISOLATION_STALE_SAVE_DEVICE_TRANSFER_SOLO_LIVES_OK",flush=True)
        def lobby(who, action, expect=200, **extra):
            return post("/account/lobby-game",{"action":action,**extra},who=who,expect=expect)
        assert post("/account/lobby-game",{"action":"create"},token=False,expect=401)["error"]=="ACCOUNT_AUTH_REQUIRED"
        assert all(lobby(i,"lives")["lives"]["lives"]==5 for i in range(2))
        assert all(lobby(i,"stats")["stats"]["played"]==0 for i in range(2))
        room=lobby(0,"create")["room"]
        code=room["code"]
        assert lobby(1,"join",code=code)["room"]["role"]=="J2"
        assert lobby(0,"ready",ready=True)["room"]["game"] is None
        r=lobby(1,"ready",ready=True)["room"]
        g=r["game"]
        assert g and g["remaining"]==42 and g["result"] is None
        assert all(lobby(i,"lives")["lives"]["lives"]==5 for i in range(2))
        gameid=g["id"]
        assert lobby(1-g["turn"],"draw",expect=409,gameId=gameid,rev=g["rev"])["error"]=="NOT_YOUR_TURN"
        print("AUTH_PRIVATE_DUEL_START_NO_PREMATURE_DEBIT_WRONG_TURN_DENIED_OK",flush=True)
        # Play all 42 remaining cards. Each player discards once and fills their five columns.
        for _ in range(42):
            who=g["turn"]
            g=lobby(who,"draw",gameId=gameid,rev=g["rev"])["room"]["game"]
            assert g["draw"] is not None
            if not g["discardUsed"][who]:
                r=lobby(who,"discard",gameId=gameid,rev=g["rev"])["room"]
            else:
                col=next(i for i,c in enumerate(g["cols"][who]) if len(c)<5)
                r=lobby(who,"place",gameId=gameid,rev=g["rev"],column=col)["room"]
            g=r["game"]
        assert g["result"] is not None and g["remaining"]==0
        assert all(len(c)==5 for side in g["cols"] for c in side)
        winner=g["result"]["winner"]
        for _ in range(60):
            r=lobby(0,"status")["room"]
            if r["game"]["recorded"]: break
            time.sleep(.25)
        else: raise AssertionError("Terminal duel not recorded")
        for i in range(2):
            st=lobby(i,"stats")["stats"]
            assert st["played"]==1 and st["wins"]==int(i==winner) and st["losses"]==int(i!=winner)
            assert st["history"][0]["duel_id"]==gameid and st["history"][0]["cause"]=="normal"
            assert lobby(i,"lives")["lives"]["lives"]==4
            assert lobby(i,"status")["room"]["game"]["recorded"] is True
        ledger=call("/rest/v1/pd_mp_life_debits_v3412m?select=duel_id&duel_id=eq."+gameid,key=admin)
        assert len(ledger)==1
        print("FULL_PRIVATE_DUEL_42_TURNS_RESULT_STATS_HISTORY_SINGLE_MP_DEBIT_OK",flush=True)
        print("AUTHENTICATED_POKADUEL_INTEGRATION_OK",flush=True)
        # Ranked through the real authenticated server; existing private history stays separate.
        for i in range(2):
            lobby(i,"leave")
            assert lobby(i,"rank-state")["rank"]["rating"]==1000
            assert lobby(i,"rank-state")["rank"]["played"]==0
        assert lobby(0,"rank-board")["board"]==[]
        assert lobby(0,"rank-search")["queue"]["waiting"] is True
        assert lobby(0,"rank-cancel")["queue"] is None
        assert lobby(0,"lives")["lives"]["lives"]==4
        assert lobby(0,"rank-search")["queue"]["waiting"] is True
        r=lobby(1,"rank-search")["room"]
        assert r["ranked"] is True
        a=lobby(0,"status")["room"]
        assert a["code"]==r["code"] and a["role"]!=r["role"]
        seat=[None,None]
        for i in range(2):
            seat[int(lobby(i,"status")["room"]["role"][1])-1]=i
        lobby(0,"ready",ready=True)
        g=lobby(1,"ready",ready=True)["room"]["game"]
        gid=g["id"]
        assert g["remaining"]==42
        for _ in range(42):
            side=g["turn"]; who=seat[side]
            g=lobby(who,"draw",gameId=gid,rev=g["rev"])["room"]["game"]
            if not g["discardUsed"][side]:
                r=lobby(who,"discard",gameId=gid,rev=g["rev"])["room"]
            else:
                col=next(i for i,c in enumerate(g["cols"][side]) if len(c)<5)
                r=lobby(who,"place",gameId=gid,rev=g["rev"],column=col)["room"]
            g=r["game"]
        winner=seat[g["result"]["winner"]]
        for _ in range(60):
            if lobby(0,"status")["room"]["game"]["recorded"]: break
            time.sleep(.25)
        else: raise AssertionError("Ranked duel not recorded")
        for i in range(2):
            rank=lobby(i,"rank-state")["rank"]
            assert rank["played"]==1 and rank["rating"]==(1016 if i==winner else 984)
            assert rank["placementRemaining"]==4 and rank["history"][0]["duel_id"]==gid
            assert lobby(i,"lives")["lives"]["lives"]==3
            assert lobby(i,"stats")["stats"]["played"]==1
            rew=lobby(i,"rewards")["rewards"]
            assert rew["allPlayed"]==2 and rew["played"]==2 and rew["factsMissing"]==0
            assert rew["xp"]>0 and rew["daily"]["n"]==2 and rew["weekly"]["n"]==2
        assert lobby(0,"rank-board")["board"]==[]
        facts=call("/rest/v1/pd_rank_reward_facts_v3720?select=duel_id,facts&duel_id=eq."+gid,key=admin)
        assert len(facts)==1 and set(facts[0]["facts"])=={"p0","p1","rematch"}
        assert next(x for x in lobby(winner,"rewards")["rewards"]["items"] if x["id"]=="badge-first")["unlocked"]
        equipped=lobby(winner,"equip",id="badge-first",on=True)["rewards"]
        assert equipped["equipped"]["badge"]=="badge-first"
        print("RANKED_FULL_DUEL_CANCEL_ELO_1016_984_REWARDS_XP_SINGLE_DEBIT_OK",flush=True)

    finally:
        proc.terminate()
        try: proc.wait(timeout=5)
        except subprocess.TimeoutExpired: proc.kill();proc.wait()
