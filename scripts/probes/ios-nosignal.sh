#!/bin/bash
# One-off (night test 23 Dec 2026): why does the first start without connection stay white in the simulator?
# Port 9 is on WebKit's list of blocked ports, so the test may hit a different error than a phone with no signal.
# Tries port 9 and a free port (3999), logs the app's "NAV failed" line and takes a screenshot. Never signs, never uploads.
set -u
OUT="$PWD/probe-out/ios-nosignal"; mkdir -p "$OUT"
tl() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
XC=$(ls -d /Applications/Xcode_*.app 2>/dev/null | sort -V | tail -1)
[ -n "$XC" ] && sudo xcode-select -s "$XC"
PHONE=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
rts=sorted([k for k in d if "iOS" in k], key=lambda k:[int(x) for x in re.findall(r"\d+",k.split("iOS")[-1])])
devs=[x for x in d[rts[-1]] if re.fullmatch(r"iPhone \d+ Pro", x["name"])] or [x for x in d[rts[-1]] if x["name"].startswith("iPhone")]
print(devs[-1]["udid"])')
NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
tl 1500 xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Debug -destination "id=$PHONE" -derivedDataPath "$RUNNER_TEMP/dbg" "${NOSIGN[@]}" > "$OUT/build.log" 2>&1; echo "debug build exit $?"
APP="$RUNNER_TEMP/dbg/Build/Products/Debug-iphonesimulator/Turuj.app"
xcrun simctl boot "$PHONE"; tl 400 xcrun simctl bootstatus "$PHONE" -b >/dev/null
tl 300 xcrun simctl install "$PHONE" "$APP"
for port in 9 3999; do
  echo "--- port $port"
  xcrun simctl terminate "$PHONE" sk.turuj.ios >/dev/null 2>&1
  (tl 40 xcrun simctl launch --console-pty "$PHONE" sk.turuj.ios -site "http://localhost:$port" -open / > "$OUT/console-$port.log" 2>&1 &)
  sleep 30
  xcrun simctl io "$PHONE" screenshot "$OUT/nosignal-$port.png" >/dev/null 2>&1 && echo "shot nosignal-$port"
  grep -E "NAV|rror" "$OUT/console-$port.log" | head -10
done
echo "--- UI test with port 9 as written"
tl 900 xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -destination "id=$PHONE" -only-testing:TurujUITests/WalkFlowTests/testFirstStartWithoutConnection \
  -derivedDataPath "$RUNNER_TEMP/dbg" "${NOSIGN[@]}" > "$OUT/uitest-9.log" 2>&1; echo "ui test exit $?"
grep -E "error:|Test Case .*(passed|failed)" "$OUT/uitest-9.log" | tail -5
sed -i '' 's|"http://localhost:9"|"http://localhost:3999"|' ios/TurujUITests/WalkFlowTests.swift
echo "--- UI test with port 3999"
tl 900 xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -destination "id=$PHONE" -only-testing:TurujUITests/WalkFlowTests/testFirstStartWithoutConnection \
  -derivedDataPath "$RUNNER_TEMP/dbg" "${NOSIGN[@]}" > "$OUT/uitest-3999.log" 2>&1; echo "ui test exit $?"
grep -E "error:|Test Case .*(passed|failed)" "$OUT/uitest-3999.log" | tail -5
git checkout ios/TurujUITests/WalkFlowTests.swift
