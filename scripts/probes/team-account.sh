#!/usr/bin/env bash
# One-off (1 Jan 2027): mark one more of Peter's accounts as a team account (team = 1), so none of
# its browsers or app installs are counted on /statistiky. The account is picked by the SHA-256 of
# its lower-case email, so no email appears in this public repo or the run log. Prints counts only.
set -uo pipefail
WANT=b991a897f17cfa0f5eec2f6edd2bdb53b773d05e5e9bfb699fb6b793f1d394da
D="npx -y wrangler@4 d1 execute mountour-visits --remote --json --command"
$D "SELECT id, email, team, stats FROM account" > /tmp/acc.json 2>/tmp/err.txt || { tail -5 /tmp/err.txt; exit 1; }
IDS=$(python3 -I - "$WANT" <<'PY'
import json, sys, hashlib
want = sys.argv[1]
rows = json.load(open("/tmp/acc.json"))[0]["results"]
hit = [r for r in rows if hashlib.sha256((r.get("email") or "").strip().lower().encode()).hexdigest() == want]
print(f"accounts {len(rows)}, team before {sum(1 for r in rows if r['team'])}, matched {len(hit)}, matched already team {sum(1 for r in hit if r['team'])}", file=sys.stderr)
print(" ".join(r["id"] for r in hit))
PY
)
[ -z "$IDS" ] && { echo "NO MATCH"; exit 0; }
for id in $IDS; do
  case "$id" in *[!A-Za-z0-9_-]*) echo "odd id, skipped"; continue;; esac
  $D "UPDATE account SET team = 1 WHERE id = '$id'" >/dev/null 2>/tmp/err.txt || tail -5 /tmp/err.txt
  echo "logins for matched account:"; $D "SELECT provider, private_email FROM account_login WHERE account = '$id'" | python3 -c 'import json,sys;print(json.load(sys.stdin)[0]["results"])'
done
$D "SELECT count(*) AS team_now FROM account WHERE team = 1" | python3 -c 'import json,sys;print(json.load(sys.stdin)[0]["results"])'
