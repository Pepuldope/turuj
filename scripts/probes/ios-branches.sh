#!/bin/bash
# One-off (night test 22-23 Dec 2026): do the iPhone branches that were never compiled build in Xcode?
# widget (PR 383), live walk (PR 384), Apple Health. Simulator only, never signs, never uploads.
set -u
tl() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
OUT="$PWD/probe-out/ios-branches"; mkdir -p "$OUT"
XC=$(ls -d /Applications/Xcode_*.app 2>/dev/null | sort -V | tail -1)
[ -n "$XC" ] && sudo xcode-select -s "$XC"
xcodebuild -version
PHONE=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
rts=sorted([k for k in d if "iOS" in k], key=lambda k:[int(x) for x in re.findall(r"\d+",k.split("iOS")[-1])])
devs=[x for x in d[rts[-1]] if x["name"].startswith("iPhone")]
print(devs[-1]["udid"])')
echo "phone $PHONE"
NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
for b in ${BRANCHES:-project-thread-d3oep4 project-thread-m8bq63 project-thread-9eh1t4}; do
  echo "=================== $b"
  git fetch -q --depth=1 origin "claude/$b" || { echo "fetch failed"; continue; }
  W="$RUNNER_TEMP/w-$b"; rm -rf "$W"; mkdir -p "$W"
  git archive FETCH_HEAD ios | tar -x -C "$W"
  git log -1 --format='%h %s' FETCH_HEAD
  xcodebuild -list -project "$W/ios/Turuj.xcodeproj" 2>&1 | sed -n '/Targets:/,/Build Configurations/p'
  for cfg in Debug Release; do
    tl 1200 xcodebuild build -project "$W/ios/Turuj.xcodeproj" -scheme Turuj -configuration $cfg -destination "id=$PHONE" \
      -derivedDataPath "$RUNNER_TEMP/dd-$b-$cfg" "${NOSIGN[@]}" > "$OUT/$b-$cfg.log" 2>&1
    code=$?
    echo "--- $b $cfg build exit $code"
    grep -E "error:" "$OUT/$b-$cfg.log" | sed "s|$W/||" | sort -u | head -40
    grep -E "warning:" "$OUT/$b-$cfg.log" | grep -v "appintentsmetadataprocessor\|Run script build phase" | sed "s|$W/||" | sort -u | head -25
  done
  echo "--- $b unit tests"
  tl 1200 xcodebuild test -project "$W/ios/Turuj.xcodeproj" -scheme Turuj -destination "id=$PHONE" -only-testing:TurujTests \
    -derivedDataPath "$RUNNER_TEMP/dd-$b-Debug" "${NOSIGN[@]}" > "$OUT/$b-test.log" 2>&1
  echo "unit test exit $?"
  grep -E "Test Case .* failed|error:|Executed" "$OUT/$b-test.log" | sed "s|$W/||" | tail -20
done
