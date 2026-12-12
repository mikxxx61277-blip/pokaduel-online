"""Auth and REST integration tests against disposable loopback Supabase only."""
import json
import os
import pathlib
import secrets
import urllib.parse
import urllib.request
import urllib.error
import uuid

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
p = pathlib.Path(os.environ["RUNNER_TEMP"]) / "pokaduel-local.env"
vals = dict(line.split("=", 1) for line in p.read_text().splitlines() if "=" in line)
def get(*names):
    for name in names:
        if name in vals and vals[name].strip('"').strip("'"):
            return vals[name].strip('"').strip("'")
    raise AssertionError("Required local configuration missing: " + "/".join(names))

base = get("API_URL").rstrip("/")
u = urllib.parse.urlsplit(base)
assert u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost", "::1") and u.port and not u.username and not u.password and not u.path and not u.query and not u.fragment, "Only disposable loopback API allowed"
anon = get("ANON_KEY", "PUBLISHABLE_KEY")
admin = get("SERVICE_ROLE_KEY", "SECRET_KEY")

def call(path, *, key=anon, token=None, body=None, method=None, expect=(200,)):
    headers = {"apikey": key, "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    elif key.count(".") == 2:
        headers["Authorization"] = "Bearer " + key
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with opener.open(req, timeout=15) as res:
            status, raw = res.status, res.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    assert status in expect, f"{path.split('?')[0]} unexpected HTTP {status}, expected {expect}"
    return json.loads(raw) if raw else None

users = []
for i in range(2):
    email = f"ci-{uuid.uuid4().hex}@example.com"
    password = secrets.token_urlsafe(24) + "Aa1!"
    account = call("/auth/v1/admin/users", key=admin,
                   body={"email": email, "password": password, "email_confirm": True},
                   expect=(200, 201))
    uid = account["id"]
    session = call("/auth/v1/token?grant_type=password", body={"email": email, "password": password})
    token = session["access_token"]
    assert session["user"]["id"] == uid
    actual = call("/auth/v1/user", token=token)
    assert actual["id"] == uid and actual["role"] == "authenticated"
    call("/auth/v1/token?grant_type=password", body={"email": email, "password": password+"wrong"}, expect=(400, 401))
    refreshed = call("/auth/v1/token?grant_type=refresh_token", body={"refresh_token": session["refresh_token"]})
    assert refreshed["user"]["id"] == uid and refreshed["access_token"]
    users.append((uid, refreshed["access_token"]))
    print(f"AUTH_USER_{i+1}_LOGIN_REFRESH_WRONG_PASSWORD_OK", flush=True)

assert users[0][0] != users[1][0]
print("AUTH_TWO_DISTINCT_IDENTITIES_OK", flush=True)

# Positive service-role control: an existing relation, not a misspelled endpoint.
rows = call("/rest/v1/daily_duel_results?select=*&limit=1", key=admin)
assert isinstance(rows, list)
call("/rest/v1/daily_duel_results?select=*&limit=1", expect=(401, 403))
call("/rest/v1/rpc/pd_v3407_profile_preview", body={}, expect=(401, 403, 404))
for i, (_, token) in enumerate(users):
    call("/rest/v1/daily_duel_results?select=*&limit=1", token=token, expect=(401, 403))
    result = call("/rest/v1/rpc/pd_v3407_profile_preview", token=token, body={})
    assert isinstance(result, dict) and result.get("state") == "not_linked", "Unexpected unlinked profile response"
    print(f"REST_USER_{i+1}_PRIVATE_TABLE_DENIED_UNLINKED_PROFILE_OK", flush=True)
print("REST_ANON_DENIED_SERVICE_ROLE_POSITIVE_CONTROL_OK", flush=True)
print("AUTH_REST_INTEGRATION_OK", flush=True)
