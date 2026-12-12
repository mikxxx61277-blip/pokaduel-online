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
        # Social and head-to-head from real authenticated API, no synthetic direct inserts.
        for i in range(2):
            lobby(i,"leave")
        def social(who, action, **args):
            return call("/rest/v1/rpc/pd_social_v370301",token=users[who][1],body={"p_action":action,**args})
        def presence(who, action, device=None, **args):
            return call("/rest/v1/rpc/pd_social_duel_v370302",token=users[who][1],body={"p_action":action,"p_device":device or ("a" if who==0 else "b")*32,**args})
        uid0,uid1=users[0][0],users[1][0]
        hit=social(0,"search",p_alias="CI-Rebuild-2")
        assert hit["ok"] and hit["item"]["id"]==uid1 and hit["item"]["state"]=="available"
        assert social(0,"request",p_peer=uid1)["ok"]
        assert social(0,"request",p_peer=uid1)["error"]=="ALREADY"
        assert social(0,"accept",p_peer=uid1)["ok"] is False
        assert any(x["id"]==uid0 and x["state"]=="incoming" for x in social(1,"list")["items"])
        assert social(1,"accept",p_peer=uid0)["ok"]
        for i,uid in [(0,uid1),(1,uid0)]:
            assert any(x["id"]==uid and x["state"]=="friend" for x in social(i,"list")["items"])
        for mode,expected in [("all",2),("private",1),("ranked",1)]:
            h=call("/rest/v1/rpc/pd_social_history_v370304",token=users[0][1],body={"p_action":"detail","p_peer":uid1,"p_mode":mode})
            assert h["ok"] and h["total"]==expected and h["summary"]["total"]==expected
            assert h["summary"]["wins"]+h["summary"]["losses"]==expected
            if mode=="ranked":
                assert h["summary"]["elo_count"]==1 and h["summary"]["elo_net"] in (-16,16)
        print("SOCIAL_SEARCH_REQUEST_ACCEPT_AND_H2H_FILTERS_OK",flush=True)
        assert presence(0,"pulse",p_state="ready")["ok"]
        assert presence(0,"invite",p_peer=uid1)["ok"] is False
        assert presence(1,"pulse",p_state="busy")["ok"]
        assert presence(0,"invite",p_peer=uid1)["ok"] is False
        assert presence(1,"pulse",p_state="ready")["ok"]
        pulse=presence(0,"pulse",p_state="ready")
        assert any(x["id"]==uid1 and x["status"]=="ready" for x in pulse["friends"])
        inv=presence(0,"invite",p_peer=uid1)
        assert inv["ok"]
        iid=inv["id"]
        assert any(x["id"]==iid and x["state"]=="pending" and x["direction"]=="in" for x in presence(1,"pulse",p_state="ready")["invites"])
        assert presence(1,"accept",p_invite=iid)["ok"]
        # Cannot publish a room from the browser before a server-side bind.
        assert presence(0,"publish",p_invite=iid,p_code="ABCDEF1234")["ok"] is False
        r=lobby(0,"create",inviteId=iid,inviteDevice="a"*32)["room"]
        code=r["code"]
        assert any(x["id"]==iid and x["state"]=="room" and x["code"]==code for x in presence(1,"pulse",p_state="ready")["invites"])
        # A wrong device and untagged join are both refused.
        assert lobby(1,"join",expect=409,code=code,inviteId=iid,inviteDevice="c"*32)["error"]=="ROOM_UNAVAILABLE"
        assert lobby(1,"join",expect=404,code=code)["error"]=="ROOM_UNAVAILABLE"
        assert lobby(1,"join",code=code,inviteId=iid,inviteDevice="b"*32)["room"]["role"]=="J2"
        assert presence(1,"joined",p_invite=iid)["ok"]
        pulse=presence(1,"pulse",p_state="ready")
        assert any(x["id"]==iid and x["state"]=="joined" and x["code"] is None for x in pulse["invites"])
        print("SOCIAL_PRESENCE_INVITATION_SERVER_BIND_DEVICE_GUARD_OK",flush=True)
        lobby(0,"ready",ready=True)
        r=lobby(1,"ready",ready=True)["room"]
        g=r["game"]
        gid=g["id"]
        turn=g["turn"]
        deadline=r["clock"]["at"]
        assert 40000 <= deadline-r["serverNow"] <= 45000
        for i in range(2):
            p=lobby(i,"chat-state",gameId=gid)["progress"]
            assert p["played"]==2 and p["allowed"][:5]==[True]*5 and p["allowed"][5:]==[False]*5
        assert lobby(0,"chat-send",expect=409,gameId=gid,message=5)["error"]=="CHAT_LOCKED"
        sent=lobby(0,"chat-send",gameId=gid,message=0)["message"]
        assert sent["message"]==0
        assert lobby(0,"chat-send",expect=409,gameId=gid,message=1)["error"]=="CHAT_COOLDOWN"
        assert lobby(0,"chat-send",expect=409,gameId=gid,message=99)["error"]=="CHAT_BAD_MESSAGE"
        r=lobby(1,"status")["room"]
        assert r["game"]["chatIncoming"]["id"]==sent["id"]
        assert r["game"]["rev"]==g["rev"] and r["game"]["turn"]==turn
        # The effective first deadline may change with presence but the turn deadline remains fixed.
        lobby(0,"status")
        r=lobby(1,"status")["room"]
        assert r["clock"]["cause"]=="inaction" and r["clock"]["at"]>=deadline
        limit=r["clock"]["at"]
        print("CHAT_DELIVERY_LOCKED_MESSAGES_ANTISPAM_NO_GAME_MUTATION_OK",flush=True)
        # Keep both players present without playing; check no result before the deadline.
        while True:
            a=lobby(0,"status")["room"]; b=lobby(1,"status")["room"]
            if b["game"]["result"] is not None: break
            assert b["serverNow"]<=limit+1500
            remaining=limit-b["serverNow"]
            time.sleep(max(.05,min(3,remaining/1000-.25)))
        result=b["game"]["result"]
        assert result["cause"]=="inaction" and result["winner"]==1-turn
        assert b["serverNow"]>=limit and b["serverNow"]<=limit+5000
        for _ in range(60):
            if lobby(0,"status")["room"]["game"]["recorded"]: break
            time.sleep(.25)
        else: raise AssertionError("Inactivity result not persisted")
        for i in range(2):
            assert lobby(i,"lives")["lives"]["lives"]==2
        assert lobby(turn,"stats")["stats"]["inactionLosses"]==1
        print("REAL_45S_INACTION_FORFEIT_AND_DEBIT_OK",flush=True)
        for i in range(2): lobby(i,"leave")
        # A second private duel: one seat stops polling after the first move.
        code=lobby(0,"create")["room"]["code"]
        lobby(1,"join",code=code)
        lobby(0,"ready",ready=True)
        g=lobby(1,"ready",ready=True)["room"]["game"]
        gid=g["id"]; absent=g["turn"]; active=1-absent
        g=lobby(absent,"draw",gameId=gid,rev=g["rev"])["room"]["game"]
        g=lobby(absent,"place",gameId=gid,rev=g["rev"],column=0)["room"]["game"]
        time.sleep(.4)
        g=lobby(active,"draw",gameId=gid,rev=g["rev"])["room"]["game"]
        r=lobby(active,"place",gameId=gid,rev=g["rev"],column=0)["room"]
        assert r["game"]["turn"]==absent and r["clock"]["cause"]=="disconnect" and r["clock"]["player"]==absent
        limit=r["clock"]["at"]
        while True:
            r=lobby(active,"status")["room"]
            if r["game"]["result"] is not None: break
            assert r["serverNow"]<=limit+1500
            time.sleep(max(.05,min(3,(limit-r["serverNow"])/1000-.25)))
        assert limit<=r["serverNow"]<=limit+5000 and r["game"]["result"]["cause"]=="disconnect" and r["game"]["result"]["winner"]==active
        for _ in range(60):
            if lobby(active,"status")["room"]["game"]["recorded"]: break
            time.sleep(.25)
        else: raise AssertionError("Disconnect result not persisted")
        assert lobby(absent,"stats")["stats"]["disconnectLosses"]==1
        for i in range(2):
            assert lobby(i,"lives")["lives"]["lives"]==1
            lobby(i,"leave")
        print("REAL_45S_DISCONNECT_FORFEIT_AND_DEBIT_OK",flush=True)
        assert social(0,"remove",p_peer=uid1)["ok"]
        assert not any(x["id"]==uid1 and x["state"]=="friend" for x in social(0,"list")["items"])
        assert social(0,"block",p_peer=uid1)["ok"]
        assert social(1,"search",p_alias="CI-Rebuild-1")["ok"] is False
        assert presence(1,"invite",p_peer=uid0)["ok"] is False
        assert social(0,"unblock",p_peer=uid1)["ok"]
        assert social(1,"search",p_alias="CI-Rebuild-1")["ok"]
        print("SOCIAL_REMOVE_BLOCK_UNBLOCK_OK",flush=True)
        print("SOCIAL_CHAT_REAL_TIMEOUT_INTEGRATION_OK",flush=True)
        # Test the real local Edge runtime with a synthetic function, never the private code.
        endpoint="/functions/v1/pokaduel-reconstruction-probe"
        for i in range(2):
            value=call(endpoint,token=users[i][1],body={})
            assert value=={"probe":"edge-local-v1","uid":users[i][0]}
        call(endpoint,token="not-a-valid-jwt",body={},expect=(401,403))
        call(endpoint,body={},expect=(401,403))
        call(endpoint,token=users[0][1],method="GET",expect=(405,))
        print("EDGE_REAL_RUNTIME_TWO_JWT_IDENTITIES_AND_REJECTION_OK",flush=True)



    finally:
        proc.terminate()
        try: proc.wait(timeout=5)
        except subprocess.TimeoutExpired: proc.kill();proc.wait()
