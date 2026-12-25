#!/usr/bin/env bash
# Which accounts may see /statistiky (no emails or ids in the log: it is public).
set -euo pipefail
npx -y wrangler@4 d1 execute mountour-visits --remote --command "SELECT ROW_NUMBER() OVER (ORDER BY seen DESC) AS n, team, stats, google IS NOT NULL AS google, pw IS NOT NULL AS pw, substr(created,1,10) AS created, seen, (SELECT COUNT(*) FROM account_session s WHERE s.account = a.id AND s.expires > CAST(strftime('%s','now') AS INTEGER) * 1000) AS sessions FROM account a ORDER BY seen DESC LIMIT 6"
