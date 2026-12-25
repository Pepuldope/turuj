#!/bin/bash
# Compiles the iPhone app (app + widget extension) unsigned for the simulator, Debug and Release, and runs the unit tests.
# Run with runner=macos-15-intel. Thread "Polish iPhone widget and live card", 25 Dec 2026. Delete when done.
set -o pipefail
X=$(ls -d /Applications/Xcode_26*.app 2>/dev/null | sort -V | tail -1)
echo "Xcode: $X"; sudo xcode-select -s "$X"; xcodebuild -version
cd ios
SIM=$(xcrun simctl list devices available | grep -m1 -o 'iPhone 1[67] Pro ([0-9A-F-]*)' | grep -o '[0-9A-F-]\{36\}')
echo "Simulator: $SIM"
common=(-project Turuj.xcodeproj -scheme Turuj -destination "id=$SIM" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
code=0
for cfg in Debug Release; do
  echo "=== build $cfg"
  xcodebuild "${common[@]}" -configuration $cfg build 2>&1 | grep -E "error:|warning: .*(TrailActivity|NextTripWidget|FirstTripSetup|NextTrips|Bridge|HealthExport)|BUILD (SUCCEEDED|FAILED)" | head -60 || true
  [ "${PIPESTATUS[0]}" = 0 ] || code=1
done
echo "=== unit tests"
xcodebuild "${common[@]}" -configuration Debug -only-testing:TurujTests test 2>&1 | grep -E "error:|Executed|TEST (SUCCEEDED|FAILED)|failed" | head -40
[ "${PIPESTATUS[0]}" = 0 ] || code=1
exit $code
