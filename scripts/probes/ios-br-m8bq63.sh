#!/bin/bash
# One branch of ios-branches.sh per run, so each run stays well under the 90-minute limit.
BRANCHES=project-thread-m8bq63 exec bash "$(dirname "$0")/ios-branches.sh"
