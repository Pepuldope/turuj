#!/bin/bash
# One-off (night test 22-23 Dec 2026), round 2: the iPhone app as submitted (Release, live turuj.sk) and the Debug app
# against tomorrow's pages (main + PRs 382, 385-389 built here), on a big iPhone, a small iPhone and an iPad.
# Never signs, never uploads. Results in probe-out/ios2/.
set -u
OUT="$PWD/probe-out/ios2"; mkdir -p "$OUT"
log() { echo "=== $(date -u +%H:%M:%S) $*"; }
tl() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
XC=$(ls -d /Applications/Xcode_*.app 2>/dev/null | sort -V | tail -1)
[ -n "$XC" ] && sudo xcode-select -s "$XC"
xcodebuild -version; uname -m
read -r PHONE SMALL PAD < <(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
rts=sorted([k for k in d if "iOS" in k], key=lambda k:[int(x) for x in re.findall(r"\d+",k.split("iOS")[-1])])
devs=d[rts[-1]]
def pick(f, fb):
    c=[x for x in devs if f(x["name"])]
    return (c[-1] if c else fb)["udid"]
phones=[x for x in devs if x["name"].startswith("iPhone")]
phone=pick(lambda n: re.fullmatch(r"iPhone \d+ Pro",n) is not None, phones[-1])
small=pick(lambda n: n.startswith("iPhone") and (n.endswith("e") or "SE" in n or "mini" in n), phones[0])
pad=pick(lambda n: n.startswith("iPad Air") or n.startswith("iPad (") or n.startswith("iPad Pro 11"), devs[-1])
print(phone,small,pad)')
for u in $PHONE $SMALL $PAD; do xcrun simctl list devices | grep "$u"; done

NOSIGN=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=)
log "build Release and Debug for the simulator"
tl 1500 xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Release -destination "id=$PHONE" -derivedDataPath "$RUNNER_TEMP/rel" "${NOSIGN[@]}" > "$OUT/build-release.log" 2>&1; echo "release exit $?"
tl 1500 xcodebuild build -project ios/Turuj.xcodeproj -scheme Turuj -configuration Debug -destination "id=$PHONE" -derivedDataPath "$RUNNER_TEMP/dbg" "${NOSIGN[@]}" > "$OUT/build-debug.log" 2>&1; echo "debug exit $?"
REL=$(find "$RUNNER_TEMP/rel/Build/Products" -name Turuj.app -path "*iphonesimulator*" | head -1)
DBG=$(find "$RUNNER_TEMP/dbg/Build/Products" -name Turuj.app -path "*iphonesimulator*" | head -1)
echo "rel=$REL dbg=$DBG"

boot() { xcrun simctl boot "$1" 2>/dev/null; tl 400 xcrun simctl bootstatus "$1" -b >/dev/null; xcrun simctl status_bar "$1" override --time 9:41 --batteryLevel 100 2>/dev/null
  xcrun simctl location "$1" set 48.1486,17.1077 2>/dev/null; }
grant() { xcrun simctl privacy "$1" grant location sk.turuj.ios 2>/dev/null; }
snap() { xcrun simctl io "$1" screenshot "$OUT/$2.png" >/dev/null 2>&1 && echo "shot $2"; }

log "1. the app as submitted: Release build, live turuj.sk"
for pair in "phone:$PHONE" "small:$SMALL" "ipad:$PAD"; do
  tag=${pair%%:*}; dev=${pair#*:}
  boot "$dev"; tl 300 xcrun simctl install "$dev" "$REL"; grant "$dev"
  tl 60 xcrun simctl launch "$dev" sk.turuj.ios >/dev/null; sleep 20; snap "$dev" "rel-$tag-home"
  xcrun simctl ui "$dev" appearance dark; sleep 4; snap "$dev" "rel-$tag-home-dark"; xcrun simctl ui "$dev" appearance light
  xcrun simctl terminate "$dev" sk.turuj.ios
  xcrun simctl shutdown "$dev"
done

log "2. tomorrow's pages: main + PRs 382 385 386 387 388 389, built here"
git config user.email probe@local; git config user.name probe
for b in xk20zb mcg5c0 jey7s0 usl729 tgzr3v 6qbb13; do
  git fetch -q origin "claude/project-thread-$b" && git merge -q --no-edit FETCH_HEAD >/dev/null 2>&1 && echo "merged $b" || { echo "MERGE FAILED $b"; git merge --abort; }
done
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm ci
tl 1200 npm run build > "$OUT/site-build.log" 2>&1 || { echo "SITE BUILD FAILED"; tail -30 "$OUT/site-build.log"; }
(npx next start -p 3210 > "$OUT/site.log" 2>&1 &)
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3210/ && break; sleep 2; done
for p in / /trasa/sitno /vylety-z /caste-otazky /ulozene; do curl -s -o /dev/null -w "warm %{http_code} $p\n" "http://localhost:3210$p"; done

dshot() { local dev=$1 name=$2 path=$3; shift 3
  xcrun simctl terminate "$dev" sk.turuj.ios >/dev/null 2>&1
  tl 60 xcrun simctl launch "$dev" sk.turuj.ios -site http://localhost:3210 -open "$path" "$@" >/dev/null; sleep 15; snap "$dev" "$name"; }
for pair in "phone:$PHONE" "small:$SMALL" "ipad:$PAD"; do
  tag=${pair%%:*}; dev=${pair#*:}
  boot "$dev"; tl 300 xcrun simctl install "$dev" "$DBG"; grant "$dev"
  dshot "$dev" "dbg-$tag-home" "/"
  dshot "$dev" "dbg-$tag-trip" "/trasa/sitno"
  dshot "$dev" "dbg-$tag-step5" "/trasa/sitno#krok-5"
  dshot "$dev" "dbg-$tag-towns" "/vylety-z"
  dshot "$dev" "dbg-$tag-faq" "/caste-otazky"
  dshot "$dev" "dbg-$tag-saved" "/ulozene"
  xcrun simctl ui "$dev" appearance dark; dshot "$dev" "dbg-$tag-step5-dark" "/trasa/sitno#krok-5"; xcrun simctl ui "$dev" appearance light
  xcrun simctl shutdown "$dev"
done

log "3. first start without connection (Debug, an address where nothing listens)"
boot "$PHONE"
tl 60 xcrun simctl launch "$PHONE" sk.turuj.ios -site http://localhost:9 -open / >/dev/null; sleep 15; snap "$PHONE" "dbg-phone-nosignal"

log "4. scripted checks: page state, save + cold start without network, bridge"
for s in "shot -path /trasa/sitno -seconds 6" "save -slug sitno" "cold -slug sitno" "bridge -path /trasa/sitno"; do
  echo "--- spike $s"
  tl 150 xcrun simctl launch --console-pty "$PHONE" sk.turuj.ios -site http://localhost:3210 -spike $s 2>&1 | grep SPIKE | cut -c1-400 | head -20
done
ls -la "$OUT"
