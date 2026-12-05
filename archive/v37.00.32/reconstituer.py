from pathlib import Path
import hashlib, json
root = Path(__file__).resolve().parent
m = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
parts = []
for p in m["parts"]:
    data = (root / p["path"]).read_bytes()
    if len(data) != p["bytes"] or hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() != p["git_blob_sha1"]:
        raise SystemExit("Fragment invalide: " + p["path"])
    parts.append(data)
data = b"".join(parts)
if len(data) != m["bytes"] or hashlib.sha256(data).hexdigest() != m["sha256"]:
    raise SystemExit("HTML invalide")
out = root / m["filename"]
if out.exists() and out.read_bytes() != data:
    raise SystemExit("Refus d'écraser un fichier différent")
out.write_bytes(data)
print("HTML original vérifié :", out)
