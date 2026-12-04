from pathlib import Path
import hashlib

root = Path(__file__).resolve().parent
parts = [root / "html-parts" / f"part-{i:02d}.txt" for i in range(15)]
data = b"".join(p.read_bytes() for p in parts)
assert len(data) == 11692620, "Taille incorrecte"
assert hashlib.sha256(data).hexdigest() == "592a9081a6c0b3a1e74c868f7a921f404539e366ebfbc7e25fa45819163f83d7", "SHA-256 incorrect"
out = root / "POKADUEL_V37_00_20_TEST.html"
if out.exists() and out.read_bytes() != data:
    raise SystemExit("Fichier existant différent : arrêt")
out.write_bytes(data)
print(f"HTML original vérifié : {out}")
