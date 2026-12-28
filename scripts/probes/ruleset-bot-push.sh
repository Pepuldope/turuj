#!/usr/bin/env bash
# Checks that the workflow token (the data bots' identity) may still push to a branch
# that the main-branch ruleset also covers (claude/ruleset-test-bot). Delete when done.
set -u
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git fetch -q origin claude/ruleset-test-bot && git checkout -q -B t FETCH_HEAD || { echo "test branch missing"; exit 3; }
git commit -q --allow-empty -m "Ruleset test: bot push $(date -u +%FT%TZ)"
if git push origin HEAD:refs/heads/claude/ruleset-test-bot 2>&1; then
  echo "BOT PUSH ALLOWED (the data bots will keep working)"
else
  echo "BOT PUSH REFUSED (the data bots would break: undo or fix the bypass)"; exit 1
fi
