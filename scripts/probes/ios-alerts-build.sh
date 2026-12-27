#!/bin/bash
# Compile the iPhone app (unsigned, simulator) and run its unit tests: time-sensitive reminders + weather alert push token (C314).
# Run with probe.yml runner=macos-15-intel. Result: probe-out/ios-alerts.txt.
set -u
mkdir -p probe-out
X=$(ls -d /Applications/Xcode_26*.app 2>/dev/null | sort -V | tail -1)
[ -n "$X" ] && sudo xcode-select -s "$X"
xcodebuild -version | tee probe-out/ios-alerts.txt
SIM=$(xcrun simctl list devices available -j | python3 -c 'import json,sys
d=json.load(sys.stdin)["devices"]
rt=sorted([k for k in d if "iOS-26" in k], reverse=True)
print(next((x["udid"] for k in rt for x in d[k] if x["name"].startswith("iPhone")), ""))')
echo "simulator $SIM" | tee -a probe-out/ios-alerts.txt
cd ios
perl -e 'alarm 2400; exec @ARGV' xcodebuild test -project Turuj.xcodeproj -scheme Turuj -destination "id=$SIM" \
  -only-testing:TurujTests CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= > ../probe-out/xcodebuild.log 2>&1
code=$?
grep -E "error:|warning: .*PushToken|Reminders|Test Case .*(passed|failed)|Executed|BUILD|TEST (SUCCEEDED|FAILED)|Testing failed|xcodebuild: error" ../probe-out/xcodebuild.log | tail -80 | tee -a ../probe-out/ios-alerts.txt
echo "--- last lines" | tee -a ../probe-out/ios-alerts.txt
tail -40 ../probe-out/xcodebuild.log | tee -a ../probe-out/ios-alerts.txt
echo "exit $code" | tee -a ../probe-out/ios-alerts.txt
rm -f ../probe-out/xcodebuild.log
