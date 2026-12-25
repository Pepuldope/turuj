#!/bin/bash
# Compiles the iPhone app (app + widget extension) unsigned for the simulator, Debug and Release, and runs the unit tests.
# Run with runner=macos-15-intel. Thread "Polish iPhone widget and live card", 25 Dec 2026. Delete when done.
set -o pipefail
X=$(ls -d /Applications/Xcode_26*.app 2>/dev/null | sort -V | tail -1)
echo "Xcode: $X"; sudo xcode-select -s "$X"; xcodebuild -version
cd ios
# An iOS 26 simulator: the app links libswiftWebKit, which older runtimes (18.x) lack.
SIM=$(xcrun simctl list devices available | awk '/^-- iOS 26/{f=1;next} /^--/{f=0} f' | grep -m1 -o 'iPhone [^(]*([0-9A-F-]\{36\})' | grep -o '[0-9A-F-]\{36\}')
echo "Simulator: $SIM"
common=(-project Turuj.xcodeproj -scheme Turuj -destination "id=$SIM" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
code=0
for cfg in Debug Release; do
  echo "=== build $cfg"
  xcodebuild "${common[@]}" -configuration $cfg build 2>&1 | grep -E "error:|warning: .*(TrailActivity|NextTripWidget|FirstTripSetup|NextTrips|Bridge|HealthExport)|BUILD (SUCCEEDED|FAILED)" | head -60 || true
  [ "${PIPESTATUS[0]}" = 0 ] || code=1
done
echo "=== unit tests"
xcodebuild "${common[@]}" -configuration Debug -only-testing:TurujTests test > ../test.log 2>&1
[ "$?" = 0 ] || code=1
grep -E "error:|Executed|TEST (SUCCEEDED|FAILED)|failed|Test Case .* (passed|failed)" ../test.log | head -80
echo "--- last lines"; tail -40 ../test.log
exit $code
