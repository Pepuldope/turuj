#!/bin/bash
# One branch of ios-branches.sh per run, so each run stays well under the 90-minute limit.
BRANCHES=project-thread-9eh1t4 exec bash "$(dirname "$0")/ios-branches.sh"
