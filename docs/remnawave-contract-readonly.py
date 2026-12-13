"""Operator-only Stage 01A.1b. See V2_IDENTITY_CONTRACT_VERIFICATION.md first."""
import getpass
import http.client
import json
import re
import ssl
import sys
import warnings
from collections import Counter
from datetime import datetime, timezone
from urllib.parse import urlencode, urlsplit
from uuid import UUID

LIMIT = 256 * 1024


def require(condition):
    if not condition:
        raise ValueError()


def run():
    require(sys.stdin.isatty() and sys.stderr.isatty())
    warnings.simplefilter("error", getpass.GetPassWarning)
    origin = urlsplit(input("Approved HTTPS origin (no path): ").strip())
    require(origin.scheme == "https" and origin.hostname and origin.username is None
            and origin.path in ("", "/") and not origin.query and not origin.fragment)
    require(input("Only synthetic profiles visible, query logging safe? Type YES: ") == "YES")
    token = getpass.getpass("Scoped read-only token: ")
    require(token and token.isascii() and token.isprintable() and not token.isspace())
    target = getpass.getpass("Existing synthetic numeric remote ID: ")
    require(re.fullmatch("[1-9][0-9]{0,15}", target) and int(target) < 2**53)
    exact = input("Documented equality mode (blank to omit): ").strip()
    require(not exact or re.fullmatch("[A-Za-z]{1,24}", exact))
    calls = 0

    def read(path):
        nonlocal calls
        calls += 1
        require(calls <= 10)
        conn = http.client.HTTPSConnection(origin.hostname, origin.port or 443, timeout=8,
                                           context=ssl.create_default_context())
        try:
            conn.request("GET", path, headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
            reply = conn.getresponse()
            require(reply.status == 200 and reply.getheader("Content-Type", "").split(";")[0] == "application/json")
            body = reply.read(LIMIT + 1)
            require(len(body) <= LIMIT)
            return json.loads(body)["response"]
        finally:
            conn.close()

    version = read("/api/system/metadata")["version"]
    require(re.fullmatch(r"[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}", version))
    print("version", version)
    control = read("/api/users/" + target)
    require(type(control["id"]) is int and control["id"] == int(target))
    stats = Counter()
    seen = set()

    def observe(row):
        uid = row["id"]
        require(type(uid) is int and 0 < uid < 2**53)
        if uid in seen:
            return
        seen.add(uid)
        for key in ("telegramId", "email", "description", "tag", "username", "hwidDeviceLimit"):
            value = row.get(key)
            kind = ("missing" if key not in row else "null" if value is None else
                    "zero" if type(value) is int and value == 0 else
                    "positive" if type(value) is int and 0 < value < 2**53 else
                    "text" if isinstance(value, str) and value.strip() else "other")
            stats[key + "." + kind] += 1
        stats["noContacts"] += int(not row.get("telegramId") and not row.get("email"))
        status = row.get("status")
        stats[status if status in ("ACTIVE", "DISABLED", "EXPIRED", "LIMITED") else "unknownStatus"] += 1
        expiry = datetime.fromisoformat(row["expireAt"].replace("Z", "+00:00"))
        stats["future"] += int(expiry > datetime.now(timezone.utc))
        groups = row["activeInternalSquads"]
        require(isinstance(groups, list))
        for group in groups:
            UUID(group["uuid"])
        stats["withSquads"] += int(bool(groups))

    observe(control)
    for field in ("telegramId", "email"):
        value = control.get(field)
        if value is None:
            print(field, "no control value")
            continue
        if field == "telegramId":
            require(type(value) is int and 0 < value < 2**53)
        else:
            require(isinstance(value, str) and re.fullmatch(r"[^@\s]{1,64}@[^@\s]{1,189}", value))
            value = value.lower()
        for mode in (["contains", exact] if exact else ["contains"]):
            ids = set()
            totals = []
            matches = 0
            for start in (0, 2):
                query = urlencode(dict(start=start, size=2, filters=json.dumps([dict(id=field, value=str(value))]),
                                       filterModes=json.dumps({field: mode})))
                page = read("/api/users/?" + query)
                rows, total = page["users"], page["total"]
                require(isinstance(rows, list) and len(rows) <= 2 and type(total) is int and total >= 0)
                totals.append(total)
                for row in rows:
                    observe(row)
                    require(row["id"] not in ids)
                    ids.add(row["id"])
                    actual = row.get(field)
                    if field == "email" and isinstance(actual, str):
                        actual = actual.lower()
                    matches += int(type(actual) is type(value) and actual == value)
                if len(rows) < 2:
                    break
            print(field, "contains" if mode == "contains" else "documented equality",
                  dict(totals=totals, sampled=len(ids), exactMatches=matches, includesControl=int(target) in ids,
                       consistentCount=all(n == len(ids) for n in totals)))
    print("requests", calls, "distinctProfiles", len(seen), dict(stats))
    print("Sample only. Coverage and uniqueness NOT established.")


if __name__ == "__main__":
    try:
        run()
    except (Exception, KeyboardInterrupt):
        sys.exit("Stopped. Incomplete verification. No evidence of absence.")
