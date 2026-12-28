#!/bin/bash
# One-off (28 Dec 2026): does 1.3 (Health on) compile, Debug + Release, and pass the unit tests? Simulator, no signing.
set -u
tl() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
OUT="$PWD/probe-out/ios-health13"; mkdir -p "$OUT"
XC=$(ls -d /Applications/Xcode_*.app 2>/dev/null | sort -V | tail -1)
[ -n "$XC" ] && sudo xcode-select -s "$XC"
xcodebuild -version
PHONE=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
rts=sorted([k for k in d if "iOS" in k], key=lambda k:[int(x) for x in re.findall(r"\d+",k.split("iOS")[-1])])
devs=[x for x in d[rts[-1]] if x["name"].startswith("iPhone")]
print(devs[-1]["udid"])')
NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
for cfg in Debug Release; do
  tl 1500 xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration $cfg -destination "id=$PHONE" \
    -derivedDataPath "$RUNNER_TEMP/dd-$cfg" "${NOSIGN[@]}" > "$OUT/$cfg.log" 2>&1
  echo "--- $cfg build exit $?"
  grep -E "error:" "$OUT/$cfg.log" | sort -u | head -40
  grep -E "warning:" "$OUT/$cfg.log" | grep -i "health\|Bridge" | sort -u | head -20
done
tl 1500 xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -destination "id=$PHONE" -only-testing:TurujTests \
  -derivedDataPath "$RUNNER_TEMP/dd-Debug" "${NOSIGN[@]}" > "$OUT/test.log" 2>&1
echo "unit test exit $?"
grep -E "Test Case .* failed|error:|Executed" "$OUT/test.log" | tail -20
