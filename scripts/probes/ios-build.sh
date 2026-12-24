#!/bin/bash
# iPhone app: unit tests (Debug) and a Release build on the simulator, unsigned. Run with runner=macos-15-intel.
set -o pipefail
cd ios
# The app needs the iOS 26 SDK (WebViewController uses UIWindow.edgeInsets): pick the newest Xcode 26.
X=$(ls -d /Applications/Xcode_26*.app 2>/dev/null | sort -V | tail -1)
[ -n "$X" ] && sudo xcode-select -s "$X"
xcodebuild -version
DEST_ID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
ids=[x['udid'] for k,v in d.items() if 'iOS' in k for x in v if x['name'].startswith('iPhone')]
print(ids[-1] if ids else '')")
echo "simulator: $DEST_ID"
SIGN="CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="
fail=0
echo "=== UNIT TESTS (Debug)"
xcodebuild test -project Turuj.xcodeproj -scheme Turuj -destination "id=$DEST_ID" -only-testing:TurujTests $SIGN 2>&1 | grep -E "error:|warning:|Test Suite|Executed|TEST (SUCCEEDED|FAILED)|\*\* " | tail -60 || fail=1
echo "=== RELEASE BUILD"
xcodebuild build -project Turuj.xcodeproj -scheme Turuj -configuration Release -destination "id=$DEST_ID" $SIGN 2>&1 | grep -E "error:|warning:|\*\* BUILD" | tail -40 || fail=1
exit $fail
