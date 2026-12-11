"""Make a TOTP enrollment payload from two private synthetic fixture files."""
import base64
import hmac
import json
import sys
import time
from pathlib import Path

payload = json.loads(Path(sys.argv[1]).read_text())
key = json.loads(Path(sys.argv[2]).read_text())["secret"]
counter = int(time.time()) // 30
digest = hmac.digest(base64.b32decode(key + "=" * (-len(key) % 8)), counter.to_bytes(8, "big"), "sha1")
offset = digest[-1] & 15
payload["code"] = f"{(int.from_bytes(digest[offset : offset + 4], 'big') & 0x7fffffff) % 1000000:06d}"
print(json.dumps(payload))
