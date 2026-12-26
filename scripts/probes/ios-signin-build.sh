#!/bin/bash
# Compile the iPhone app (unsigned, simulator) and run its unit tests: the Apple + Google sign-in branch (C301).
# Run with probe.yml runner=macos-15-intel. Result: probe-out/ios-signin.txt.
set -u
mkdir -p probe-out
X=$(ls -d /Applications/Xcode_26*.app 2>/dev/null | sort -V | tail -1)
[ -n "$X" ] && sudo xcode-select -s "$X"
xcodebuild -version | tee probe-out/ios-signin.txt
SIM=$(xcrun simctl list devices available | grep -m1 -E "iPhone 1[6-9] Pro \(" | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')
echo "simulator $SIM" | tee -a probe-out/ios-signin.txt
cd ios
perl -e 'alarm 2400; exec @ARGV' xcodebuild test -project Turuj.xcodeproj -scheme Turuj -destination "id=$SIM" \
  -only-testing:TurujTests CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= > ../probe-out/xcodebuild.log 2>&1
code=$?
grep -E "error:|warning: .*AppSignIn|Test Case .*(passed|failed)|Executed|BUILD|TEST (SUCCEEDED|FAILED)|Testing failed|xcodebuild: error" ../probe-out/xcodebuild.log | tail -80 | tee -a ../probe-out/ios-signin.txt
echo "--- last lines" | tee -a ../probe-out/ios-signin.txt
tail -40 ../probe-out/xcodebuild.log | tee -a ../probe-out/ios-signin.txt
echo "exit $code" | tee -a ../probe-out/ios-signin.txt
rm -f ../probe-out/xcodebuild.log
