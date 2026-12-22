#!/bin/bash
# One-off (night test 22-23 Dec 2026): build the iPhone app as submitted, run its unit + UI tests in the
# simulator against a local build of the site, and take screenshots on a small iPhone, a big iPhone and an iPad.
# Never signs, never uploads. Results in probe-out/ios/.
set -u
OUT="$PWD/probe-out/ios"; mkdir -p "$OUT"
log() { echo "=== $(date -u +%H:%M:%S) $*"; }
# Each slow step gets its own limit, so one hang never eats the whole run (macOS has no `timeout`).
tl() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
# Pick the newest Xcode on the image
XC=$(ls -d /Applications/Xcode_*.app 2>/dev/null | sort -V | tail -1)
[ -n "$XC" ] && sudo xcode-select -s "$XC"
xcodebuild -version
xcrun simctl list runtimes | grep -i ios
log "pick devices"
read -r PHONE SMALL PAD < <(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
rts=sorted([k for k in d if "iOS" in k], key=lambda k:[int(x) for x in re.findall(r"\d+",k.split("iOS")[-1])])
devs=d[rts[-1]]
def pick(f):
    c=[x for x in devs if f(x["name"])]
    return c[-1]["udid"] if c else devs[0]["udid"]
phone=pick(lambda n: re.fullmatch(r"iPhone \d+ Pro",n) is not None)
small=pick(lambda n: ("SE" in n) or n.endswith("e") or "mini" in n)
pad=pick(lambda n: n.startswith("iPad Air") or n.startswith("iPad Pro 11") or n.startswith("iPad ("))
print(phone,small,pad)')
for u in $PHONE $SMALL $PAD; do xcrun simctl list devices | grep "$u"; done

log "site: npm ci + build + start on :3210"
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm ci
tl 1200 npm run build > "$OUT/site-build.log" 2>&1 || { echo "SITE BUILD FAILED"; tail -40 "$OUT/site-build.log"; }
(npx next start -p 3210 > "$OUT/site.log" 2>&1 &)
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3210/ && break; sleep 2; done
curl -s -o /dev/null -w "site / -> %{http_code}\n" http://localhost:3210/

DD="$RUNNER_TEMP/dd"
NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
log "Release build for simulator (compile check of what goes to Apple)"
tl 1500 xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Release \
  -destination "id=$PHONE" -derivedDataPath "$DD-rel" "${NOSIGN[@]}" > "$OUT/build-release.log" 2>&1
echo "release build exit $?"; grep -E "error:|warning:" "$OUT/build-release.log" | sort -u | head -40

log "unit + UI tests (Debug) on $PHONE"
TEST_RUNNER_TURUJ_SITE=http://localhost:3210 tl 1800 xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj \
  -destination "id=$PHONE" -derivedDataPath "$DD" -resultBundlePath "$OUT/tests.xcresult" "${NOSIGN[@]}" > "$OUT/test.log" 2>&1
echo "test exit $?"
grep -E "Test Case .* (passed|failed)|error:|XCTAssert|Executed" "$OUT/test.log" | tail -60

APP=$(find "$DD/Build/Products" -name "Turuj.app" -path "*iphonesimulator*" | head -1)
echo "app: $APP"
shot() { # device name path
  local dev=$1 name=$2 path=$3 extra=${4:-}
  xcrun simctl terminate "$dev" sk.turuj.ios >/dev/null 2>&1
  tl 60 xcrun simctl launch "$dev" sk.turuj.ios -site http://localhost:3210 -open "$path" $extra >/dev/null
  sleep 9
  xcrun simctl io "$dev" screenshot "$OUT/$name.png" >/dev/null 2>&1 && echo "shot $name"
}
log "screenshots"
for pair in "phone:$PHONE" "small:$SMALL" "ipad:$PAD"; do
  tag=${pair%%:*}; dev=${pair#*:}
  xcrun simctl boot "$dev" 2>/dev/null; tl 300 xcrun simctl bootstatus "$dev" -b >/dev/null
  xcrun simctl status_bar "$dev" override --time 9:41 --batteryLevel 100 2>/dev/null
  tl 300 xcrun simctl install "$dev" "$APP"
  xcrun simctl privacy "$dev" grant location sk.turuj.ios 2>/dev/null
  xcrun simctl location "$dev" set 48.1486,17.1077 2>/dev/null
  shot "$dev" "$tag-home" "/" "-reset"
  shot "$dev" "$tag-trip" "/trasa/sitno"
  shot "$dev" "$tag-towns" "/vylety-z"
  shot "$dev" "$tag-saved" "/ulozene"
  shot "$dev" "$tag-en" "/en"
  shot "$dev" "$tag-faq" "/caste-otazky"
  xcrun simctl ui "$dev" appearance dark
  shot "$dev" "$tag-home-dark" "/"
  shot "$dev" "$tag-trip-dark" "/trasa/sitno"
  xcrun simctl ui "$dev" appearance light
  # scrolled home: the clock strip over content
  tl 60 xcrun simctl spawn "$dev" log show --last 2m --predicate 'process == "Turuj"' --style compact 2>/dev/null | grep -iE "error|fault" | tail -15
  xcrun simctl shutdown "$dev"
done
log "spike checks on phone (save, cold start offline is not possible in CI; bridge + page only)"
xcrun simctl boot "$PHONE"; tl 300 xcrun simctl bootstatus "$PHONE" -b >/dev/null
for s in bridge page; do
  tl 120 xcrun simctl launch --console-pty "$PHONE" sk.turuj.ios -site http://localhost:3210 -spike $s 2>&1 | grep SPIKE | head -20
done
rm -rf "$OUT/tests.xcresult"
ls -la "$OUT"
