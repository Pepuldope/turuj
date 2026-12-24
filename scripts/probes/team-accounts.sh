#!/usr/bin/env bash
# Stats access (24 Dec 2026): the one team account today (Peter's) may see /statistiky. Counts only in the log.
set -uo pipefail
npx -y wrangler@4 d1 execute mountour-visits --remote --command "ALTER TABLE account ADD COLUMN stats INTEGER NOT NULL DEFAULT 0" || echo "column already there"
set -e
npx -y wrangler@4 d1 execute mountour-visits --remote --command "UPDATE account SET stats = 1 WHERE team = 1"
npx -y wrangler@4 d1 execute mountour-visits --remote --command "SELECT SUM(stats = 1) AS stats, SUM(team = 1) AS team FROM account"
