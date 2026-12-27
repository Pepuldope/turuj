#!/bin/bash
set -o pipefail
X=$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1); sudo xcode-select -s "$X"; xcodebuild -version
mkdir -p probe-out
SIM=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
d=json.load(sys.stdin)["devices"]
c=[(r,x) for r,l in d.items() if "iOS-26" in r for x in l if x["name"].startswith("iPad Pro 13")] or [(r,x) for r,l in d.items() if "iOS-26" in r for x in l if x["name"].startswith("iPad")]
print(sorted(c)[-1][1]["udid"])')
echo "sim: $SIM"
# Unit tests on iPad
xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -only-testing:TurujTests -destination "platform=iOS Simulator,id=$SIM" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= 2>&1 | grep -E "error:|Executed [0-9]+ tests.*\(|TEST (SUCC|FAIL)" | tail -8
# Debug build for the simulator, then launch against a local copy of the site
xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Debug -destination "platform=iOS Simulator,id=$SIM" -derivedDataPath build/dd \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= 2>&1 | grep -E "error:|BUILD (SUCC|FAIL)" | tail -5
APP=$(ls -d build/dd/Build/Products/Debug-iphonesimulator/Turuj.app)
/usr/libexec/PlistBuddy -c "Print :UIDeviceFamily" "$APP/Info.plist"; /usr/libexec/PlistBuddy -c "Print :UISupportedInterfaceOrientations~ipad" "$APP/Info.plist"
npm ci --silent >/dev/null 2>&1; (npx next dev --port 3210 > /tmp/dev.log 2>&1 &) ; for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3210/ && break; sleep 5; done; curl -s -o /dev/null -w "site %{http_code}\n" http://localhost:3210/
xcrun simctl boot "$SIM"; xcrun simctl bootstatus "$SIM" -b >/dev/null
xcrun simctl install "$SIM" "$APP"
xcrun simctl launch "$SIM" sk.turuj.ios -site http://localhost:3210 -open / ; sleep 40
xcrun simctl io "$SIM" screenshot probe-out/ipad-portrait.png
# Landscape: rotate via AppleScript is not available headless; use the device's orientation setting
xcrun simctl launch --terminate-running-process "$SIM" sk.turuj.ios -site http://localhost:3210 -open /vylety ; sleep 25
xcrun simctl io "$SIM" screenshot probe-out/ipad-portrait-vylety.png
sips -g pixelWidth -g pixelHeight probe-out/*.png
