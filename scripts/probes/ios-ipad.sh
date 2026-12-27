#!/bin/bash
set -o pipefail
X=$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1); sudo xcode-select -s "$X"; xcodebuild -version
mkdir -p probe-out
RT=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys; r=[x for x in json.load(sys.stdin)["runtimes"] if x["isAvailable"] and x["platform"]=="iOS" and x["version"].startswith("26")]; print(sorted(r,key=lambda x:x["version"])[-1]["identifier"])')
DT=$(xcrun simctl list devicetypes -j | python3 -c 'import json,sys; t=[x for x in json.load(sys.stdin)["devicetypes"] if x["name"].startswith("iPad Pro 13")]; print(t[-1]["identifier"])')
echo "runtime $RT type $DT"
SIM=$(xcrun simctl create "Probe iPad" "$DT" "$RT")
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
