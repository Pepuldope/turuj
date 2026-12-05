import json, os, urllib.parse, urllib.request
UA = {"User-Agent": "TurujPhotoCandidates/1.0 (https://turuj.sk)"}
API = "https://commons.wikimedia.org/w/api.php?"
def q(**p):
    p.update(format="json", formatversion="2")
    with urllib.request.urlopen(urllib.request.Request(API + urllib.parse.urlencode(p), headers=UA), timeout=60) as r:
        return json.load(r)
CUR = "File:Banská Bystrica - Barbakán - Mestský hrad v Banskej Bystrici 005.jpg"
titles = []
cats = [c["title"] for c in q(action="query", prop="categories", titles=CUR, clshow="!hidden")["query"]["pages"][0].get("categories", [])]
print("categories", cats)
i = 0
while i < len(cats) and i < 15:
    try:
        r = q(action="query", list="categorymembers", cmtitle=cats[i], cmtype="file|subcat", cmlimit="200")
    except Exception as e:
        print("fail", cats[i], e); i += 1; continue
    for m in r.get("query", {}).get("categorymembers", []):
        if m["title"].startswith("Category:"):
            if m["title"] not in cats: cats.append(m["title"])
        elif m["title"].startswith("File:"): titles.append(m["title"])
    i += 1
for s in ["Mestský hrad Banská Bystrica", "Banská Bystrica castle", "Barbakán Banská Bystrica", "Banská Bystrica hrad"]:
    r = q(action="query", list="search", srsearch=s, srnamespace="6", srlimit="40")
    titles += [m["title"] for m in r["query"]["search"]]
seen, uniq = set(), []
for t in titles:
    if t not in seen and t.lower().endswith((".jpg", ".jpeg", ".png")): seen.add(t); uniq.append(t)
uniq = uniq[:150]
os.makedirs("out/img", exist_ok=True)
rows = []
for i in range(0, len(uniq), 40):
    r = q(action="query", prop="imageinfo", titles="|".join(uniq[i:i+40]), iiprop="url|size|extmetadata", iiurlwidth="320")
    for p in r["query"]["pages"]:
        ii = (p.get("imageinfo") or [{}])[0]
        if not ii.get("thumburl"): continue
        md = ii.get("extmetadata", {})
        rows.append({"title": p["title"], "w": ii["width"], "h": ii["height"], "thumb": ii["thumburl"], "page": ii["descriptionurl"],
                     "author": md.get("Artist", {}).get("value", ""), "license": md.get("LicenseShortName", {}).get("value", "")})
for n, row in enumerate(rows):
    fn = f"out/img/{n:03d}.jpg"; row["file"] = fn
    try:
        with urllib.request.urlopen(urllib.request.Request(row["thumb"], headers=UA), timeout=60) as r, open(fn, "wb") as f: f.write(r.read())
    except Exception as e:
        print("thumb fail", row["title"], e)
json.dump({"categories": cats, "rows": rows}, open("out/list.json", "w"), ensure_ascii=False, indent=1)
print(len(rows), "candidates")

import base64
for r in rows: print("ROW", json.dumps({k: r[k] for k in ("file","title","w","h","page","author","license","thumb")}, ensure_ascii=False))
for r in rows:
    if not os.path.exists(r["file"]): continue
    b = base64.b64encode(open(r["file"], "rb").read()).decode()
    for k in range(0, len(b), 8000): print("IMG", r["file"][8:11], k // 8000, b[k:k+8000])
