#!/usr/bin/env bash
# Downloads the Slovakia OpenStreetMap extract to the path given ($1), patiently.
# Geofabrik's server is sometimes unreachable for a few minutes (11 Dec 2026: every connection refused
# for 2 minutes, the run failed and emailed Peter). So: Geofabrik for up to ~12 minutes, then the same
# extract from openstreetmap.fr's mirror. Only when both are down does the step fail.
set -euo pipefail
out="${1:?usage: fetch-osm.sh <output.osm.pbf>}"
mkdir -p "$(dirname "$out")"

try() {
  # --retry-all-errors also retries refused connections; --retry-max-time bounds the whole wait.
  curl -fsSL --retry 8 --retry-all-errors --retry-delay 60 --retry-max-time 720 --connect-timeout 30 -o "$out.part" "$1" && mv "$out.part" "$out"
}

if try https://download.geofabrik.de/europe/slovakia-latest.osm.pbf; then
  echo "OSM extract from Geofabrik."
elif try https://download.openstreetmap.fr/extracts/europe/slovakia-latest.osm.pbf; then
  echo "::warning::Geofabrik was unreachable; used the openstreetmap.fr mirror of the same extract."
else
  echo "::error::Neither Geofabrik nor the openstreetmap.fr mirror answered for about 25 minutes."
  exit 1
fi
ls -la "$out"
