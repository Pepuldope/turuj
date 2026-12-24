#!/usr/bin/env bash
# How many accounts are marked as team (counts only: the log is public).
set -euo pipefail
npx -y wrangler@4 d1 execute mountour-visits --remote --command "SELECT COUNT(*) AS accounts, SUM(team = 1) AS team, SUM(team = 1 AND pw IS NOT NULL) AS team_pw, SUM(team = 1 AND google IS NOT NULL) AS team_google FROM account"
