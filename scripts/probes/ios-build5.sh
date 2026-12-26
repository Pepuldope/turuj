#!/bin/bash
set -e
X=$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1); sudo xcode-select -s "$X"; xcodebuild -version
SIM=$(xcrun simctl list devices available | grep -m1 -o 'iPhone 1[67][^(]*' | sed 's/ *$//')
echo "sim: $SIM"
xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -only-testing:TurujTests \
  -destination "platform=iOS Simulator,name=$SIM" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= 2>&1 | grep -E "error:|warning: .*Reminders|Executed|TEST (SUCCEEDED|FAILED)|BUILD" | tail -40; set -o pipefail
xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Release -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= 2>&1 | grep -E "error:|BUILD" | tail -20
