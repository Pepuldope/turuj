"""Run the trip pipeline.

    python -m pipeline.run --pbf slovakia-latest.osm.pbf --dem pipeline/.cache/dem \
        [--osrm http://localhost:5000] [--wikidata] [--root .]
"""

import argparse
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
import yaml

from . import drive as drive_mod
from . import areas, border, maplines
from . import osm as osm_mod
from . import publish, redirects
from . import walks
from .dem import Dem
from .graph import Graph
from .rules import RuleMatcher, section_keys
from .trips import TripBuilder

UA = "Turuj trip pipeline (https://github.com/Pepuldope/turuj)"


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", file=sys.stderr, flush=True)


SITELINKS_CACHE = Path("data") / "wikidata-sitelinks.json"
# More failed batches than this share and the build stops (outside review A10, 6 Dec 2026): sitelink
# counts decide which places are famous enough to exist, so an outage must not drop them silently.
MAX_FAILED_SHARE = 0.10


def sitelinks(qids, stats=None):
    """Wikipedia article counts per Wikidata id. A failed batch is retried, then skipped; `stats`
    (a dict) gets the counts of batches and failed batches and the ids that were not answered."""
    out = {}
    failed = 0
    missed = []
    # Only well-formed ids: one "Q1;Q2" or typo in OSM makes Wikidata refuse the whole batch.
    qids = sorted({q.strip() for v in qids for q in str(v).split(";") if re.fullmatch(r"Q\d+", q.strip())})
    for i in range(0, len(qids), 50):
        url = ("https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&format=json&ids="
               + "|".join(qids[i : i + 50]))
        # A failed batch is retried, then skipped: one hiccup must not zero the fame of every later
        # place (Rysy, Skalnaté pleso lost their trips that way on 2026-10-14).
        for wait in (0, 3, 10, 30):
            time.sleep(wait)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=60) as r:
                    body = json.loads(r.read())
                if "entities" not in body:
                    raise ValueError(str(body.get("error", body))[:200])
                ents = body["entities"]
                for q, e in ents.items():
                    out[q] = len([k for k in e.get("sitelinks", {}) if k.endswith("wiki") and k != "commonswiki"])
                break
            except Exception as e:  # ranking still works without it
                log(f"wikidata (batch {i // 50 + 1}, retry in a moment): {e}")
        else:
            failed += 1
            missed += qids[i : i + 50]
    log(f"wikidata: {len(out)} of {len(qids)} ids, {failed} batches failed")
    if stats is not None:
        stats.update(batches=(len(qids) + 49) // 50, failed=failed, missed=missed)
    return out


def sitelinks_with_cache(qids, root, force=False):
    """sitelinks() with last week's answers for the ids Wikidata did not answer (outside review A10).
    Returns (links, ok): ok is False when too many batches failed even so (the caller stops)."""
    f = Path(root) / SITELINKS_CACHE
    cache = json.loads(f.read_text()) if f.exists() else {}
    stats = {}
    links = sitelinks(qids, stats)
    filled = {q: cache[q] for q in stats.get("missed", []) if q in cache}
    if filled:
        log(f"wikidata: {len(filled)} ids filled from last week's answers ({SITELINKS_CACHE})")
    links = {**filled, **links}
    # Only fresh answers are kept for next week; ids no longer in OSM fall out.
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({q: links[q] for q in sorted(links)}, separators=(",", ":")) + "\n")
    unfilled = [q for q in stats.get("missed", []) if q not in cache]
    batches = stats.get("batches", 0)
    if batches and stats.get("failed", 0) > MAX_FAILED_SHARE * batches and len(unfilled) > MAX_FAILED_SHARE * len(set(qids)) and not force:
        log(f"wikidata: {stats['failed']} of {batches} batches failed and {len(unfilled)} ids have no earlier answer: "
            "refusing to build on missing fame (run again later, or --force)")
        return links, False
    return links, True


def lost_watched(prev_trips, new_trips, watch):
    """Well-known places (config `watch`) that had a trip last week and have none now (outside review
    A9): one OSM edit must not make Rysy vanish with only the 70% place-count guard in the way."""
    from . import names

    keys = {names.fold(n): n for n in watch}

    def seen(trips):
        out = set()
        for t in trips:
            if t.get("variant_of"):
                continue
            for n in (t.get("name"), (t.get("destination") or {}).get("name")):
                if n and names.fold(n) in keys:
                    out.add(names.fold(n))
        return out

    return sorted(keys[k] for k in seen(prev_trips) - seen(new_trips))


def lost_places(prev_trips, new_trips, top=300):
    """Main places among last week's `top` (by rank, a score where 100 is the best known) that have no trip now
    (outside review, Dec 2026: 70 vanished in three weeks with no note, Východná Vysoká at rank 88). For the run
    summary, not a stop."""
    from . import names

    def key(t):
        d = t.get("destination") or {}
        return d.get("osm") or names.fold(d.get("name") or t.get("name") or "")

    now = {key(t) for t in new_trips if not t.get("variant_of")}
    best = sorted((t for t in prev_trips if not t.get("variant_of")), key=lambda t: -(t.get("rank") or 0))[:top]
    return [(t.get("name"), t.get("rank"), t.get("slug")) for t in best if key(t) not in now]


def replay_closures(cm, closures, trips_dir=Path("public/data/trips")):
    """Walk last week's trips through today's closure rules and print each trip whose rules would
    change, so a rule edit shows its effect in the pull-request check. Only rules decided by stretches,
    probes and goals: the trip files don't keep the route refs or way tags a walk used."""
    from .geo import resample
    from .rules import STEP_M

    geo_only = {r["id"] for r in closures if not (r.get("selector") or {}).get("route_refs")
                and not (r.get("selector") or {}).get("way_tags")}
    changed = 0
    for f in sorted(trips_dir.glob("*.json")):
        t = json.loads(f.read_text())
        if not isinstance(t, dict) or not t.get("path") or "closure_rule_ids" not in t:
            continue
        lon, lat = (np.array([p[i] for p in t["path"]], float) for i in (0, 1))
        rl, ro, _ = resample(lat, lon, STEP_M)
        d = t["destination"]
        now = set(cm.match(rl, ro, set(), set(), (d["location"]["lat"], d["location"]["lon"]), d.get("name"))) & geo_only
        was = set(t["closure_rule_ids"]) & geo_only
        if now != was:
            changed += 1
            print(f"WOULD CHANGE {t['slug']}: {sorted(was)} -> {sorted(now)}")
    print(f"{changed} trips would change their closure rules")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--pbf", required=True)
    ap.add_argument("--dem", default=None, help="folder with Copernicus DEM tiles")
    ap.add_argument("--osrm", default=None, help="OSRM server URL for the drive table")
    ap.add_argument("--osrm-foot", default=None, help="OSRM server URL (foot profile) for the walks to the trail")
    ap.add_argument("--wikidata", action="store_true")
    ap.add_argument("--root", default=".")
    ap.add_argument("--osm-timestamp", default=None)
    ap.add_argument("--force", action="store_true", help="publish even if the trip count dropped a lot")
    ap.add_argument("--strict-rules", action="store_true",
                    help="stop when a closure or fee rule names a place or trail stretch OSM lacks, or covers no trip")
    ap.add_argument("--rules-only", action="store_true", help="only find the rule places and stretches, print them and stop")
    a = ap.parse_args(argv)
    root = Path(a.root)

    cfg = yaml.safe_load((root / "pipeline" / "config.yaml").read_text())
    closures = json.loads((root / "data" / "closure-rules.json").read_text())["rules"]
    fees = json.loads((root / "data" / "fee-rules.json").read_text())["rules"]
    overrides = yaml.safe_load((root / "pipeline" / "overrides.yaml").read_text()) or {}
    slugs_file = root / "pipeline" / "slugs.json"
    slugs = json.loads(slugs_file.read_text()) if slugs_file.exists() else {}
    slugs_before = dict(slugs)
    redirects.apply_renames(slugs, cfg.get("slug_renames") or {})
    published = redirects.previous(root)
    published_where = redirects.previous_places(root)
    probe_names = {n for r in closures + fees for n in (r.get("selector") or {}).get("probes", [])}
    boxes = [b for r in cfg["regions"] for b in r["bboxes"]]

    log("reading OSM")
    osm = osm_mod.load(a.pbf, boxes, probe_names, name_keys=section_keys(closures + fees), include=cfg.get("include") or [])
    log(f"routes {len(osm.routes)}, ways {len(osm.ways)}, guideposts {len(osm.guideposts)}, parking {len(osm.parking)}, "
        f"stops {len(osm.stops)}, destinations {len(osm.destinations)}, towns {len(osm.towns)}, border {'yes' if osm.border is not None else 'no'}")
    # Car parks people know aren't for visitors though OSM doesn't say so (a tower's, a firm's): overrides.yaml.
    not_public = set(overrides.get("parking_not_public", []) or [])
    if not_public:
        osm.parking = [f for f in osm.parking if f.osm not in not_public]
        log(f"car parks not for visitors (overrides): {len(not_public)}")
    log(f"parking behind roads closed to the public, dropped: {len(osm.parking_dropped)} "
        f"({', '.join(f.osm for f in osm.parking_dropped[:20])}{' …' if len(osm.parking_dropped) > 20 else ''})")
    log(f"goals on a via ferrata, dropped: {len(osm.ferrata_dropped)} "
        f"({', '.join(f'{f.name} {f.osm}' for _, f in osm.ferrata_dropped)}); ferrata ways: {len(osm.ferrata_lines)}")
    if osm.border is None and (last := border.read(root)) is not None:
        # The border relation didn't come through (a broken download, an edit mid-way): without it,
        # trips abroad and foreign towns would slip in, so keep last week's outline.
        from shapely.geometry import Point

        log("border not in the OSM file: using last week's public/data/map/border.json")
        osm.border = last
        osm.towns = [f for f in osm.towns if last.contains(Point(f.lon, f.lat))]
    # TANAP and Pieniny: marked trails only, as on the custom route maps (report 48 B8). Nature reserves too only with
    # marked_only_reserves (off: Demänovská ľadová jaskyňa's own path runs through one, test rebuild 28 Dec 2026).
    keep_only = None
    if cfg["trips"].get("marked_only_areas", True):
        from .pathmaps import marked_only_areas
        keep_only = marked_only_areas(a.pbf, reserves=cfg["trips"].get("marked_only_reserves", False))
    graph = Graph(osm, cfg["trips"].get("walk_cost"), keep_only)
    log(f"unmarked paths and forest roads left out where walkers keep to marked trails: {graph.off_limits}")
    from .graph import mark_water
    mark_water(graph, *osm_mod.load_water(a.pbf, boxes))
    log(f"graph: {graph.n} nodes, {len(graph.edge_key)} edges")
    dem = Dem(a.dem) if a.dem else None
    if dem and not dem.available:
        log("no DEM tiles found, ascent falls back to OSM elevations")
        dem = None

    qids = [f.tags["wikidata"] for _, f in osm.destinations if f.tags.get("wikidata")]
    qids += [f.tags["wikidata"] for f in osm.others if f.tags.get("wikidata")]
    links, fame_ok = sitelinks_with_cache(qids, root, a.force) if a.wikidata else ({}, True)
    if not fame_ok:
        return 1
    # The rules find their trail stretches on the whole map: a marked route can have a gap that only an unmarked
    # way bridges (0862b Hutianske sedlo – Pyšné sedlo, 28 Dec 2026). Same node numbers, so the trips' graph can
    # use what they find.
    rule_graph = Graph(osm, cfg["trips"].get("walk_cost")) if keep_only is not None else graph
    cm, fm = (RuleMatcher(rs, osm.probes, rule_graph, osm.named, osm.guideposts) for rs in (closures, fees))
    del rule_graph
    unresolved = {**cm.unresolved, **fm.unresolved}
    if a.rules_only:
        for rid, secs in {**cm.sections, **fm.sections}.items():
            for label, m in secs:
                print(f"{rid}: {label} ({m / 1000:.1f} km)")
        for rid, secs in cm.ends.items():
            for label, found in secs:
                for k, f in zip(("from", "to"), found):
                    if len(f["near"]) > 1:
                        print(f"  {rid}: {label}: {k} took {f['took']}; near the route: {'; '.join(f['near'][:6])}")
        for rid, what in unresolved.items():
            print(f"NOT FOUND {rid}: " + "; ".join(what))
        replay_closures(cm, closures)
        return 1 if unresolved else 0
    car_ok = drive_mod.CarCheck(a.osrm, cfg["trips"]["parking_road_max_m"]) if a.osrm else None
    tb = TripBuilder(cfg, osm, graph, dem, cm, fm, slugs, links, log, car_ok)
    tb.prev_places = {s: p for s, p in published_where.items() if published.get(s) is None}  # places, not routes
    trips = tb.build()
    trips = apply_overrides(trips, overrides)
    # one fixed order for every output (index, drive-table columns)
    trips.sort(key=lambda t: (t["region"], -t["rank"], t["slug"]))
    if car_ok:
        log(f"parkings checked for car access: {car_ok.checked}, unreachable: {car_ok.rejected}")
    tb.report["unresolved"] = unresolved
    log(f"bare car parks by a restaurant or cafe, ranked lower: {len(tb.report.get('guest_parking', []))}")
    log(f"routes dropped as the same walk as another route of the place: {len(tb.report.get('same_walk', []))}")
    seasonal = sorted({(n, tuple(t)) for n, t in tb.report.get("seasonal_ways", [])})
    log(f"routes over ways closed part of the year in OSM, with no closure rule: {len(seasonal)}")
    for n, t in seasonal[:40]:
        log(f"  seasonal way: {n}: {'; '.join(t)}")
    log(f"places whose short visit or walk round the top became the main route: {len(tb.report.get('short_main', []))}")
    unused = tb.report.get("unused_trails", [])
    log(f"marked trails reaching a goal that no route of the place walks: {len(unused)} in {len({u[0] for u in unused})} places")
    for u in unused:
        log("  unused trail: " + " | ".join(str(x) for x in u))
    tb.report["rule_sections"] = cm.sections
    log(f"{len(trips)} trips")
    plain = tb.report.get("plain_cost", [])
    log(f"places routed with the old costs (no path-first route): {len(plain)}: {', '.join(plain[:60])}")
    log(f"other ways left out for walking on car roads: {len(tb.report.get('roady_alt', []))}")
    danger = tb.report.get("danger_road", [])
    log(f"routes along roads between villages (over danger_road_max_m): {len(danger)}: " + ", ".join(f"{d} from {s} {m} m" for d, s, m in danger))
    village = tb.report.get("village_road", [])
    log(f"other routes left out for walking open village roads (over minor_road_max_m): {len(village)}: " + ", ".join(f"{d} from {s} {m} m" for d, s, m in village))
    log(f"first car park swapped for one much nearer on foot: {len(tb.report.get('parking_on_foot', []))}")
    log(f"places mapped again under a new OSM id that kept their address: {len(tb.report.get('remapped', []))}: "
        + ", ".join(f"{n} {v}" for n, _, _, v in tb.report.get("remapped", [])))
    log("left out: " + ", ".join(f"{k} {v}" for k, v in sorted(tb.report["rejected"].items())))
    # A rule that finds no place or covers no trip is a rule that silently stopped working
    # (tanap-juranova-dolina covered nothing for weeks, 2026-10-17): stop before publishing.
    used = {i for t in trips for i in t["closure_rule_ids"]} | {f["rule_id"] for t in trips for f in t["fees"]}
    idle = [r["id"] for r in closures + fees
            if r.get("selector") and not r["selector"].get("may_cover_no_trip") and r["id"] not in used]
    tb.report["idle_rules"] = idle
    if a.strict_rules and (unresolved or idle):
        for rid, what in unresolved.items():
            log(f"rule {rid}: not found in OSM: " + "; ".join(what))
        for rid in idle:
            log(f"rule {rid} covers no trip")
        log("rules don't match the map: refusing to publish (fix data/*-rules.json, or run without --strict-rules)")
        return 1

    prev = root / "public" / "data" / "trips" / "index.json"
    if prev.exists() and not a.force:
        # Places, not routes: index.json lists the main route of each place.
        n_prev = sum(not t.get("variant_of") for t in json.loads(prev.read_text())["trips"])
        n_new = sum(not t.get("variant_of") for t in trips)
        if n_prev >= 20 and n_new < 0.7 * n_prev:
            log(f"place count fell from {n_prev} to {n_new}: refusing to publish (use --force)")
            return 1
        tb.report["lost_places"] = lost_places(json.loads(prev.read_text())["trips"], trips)
        tb.report["shrunk_rules"] = shrunk_rules(json.loads(prev.read_text())["trips"], trips)
        for rid, before, now in tb.report["shrunk_rules"]:
            log(f"closure rule {rid} covers {now} places, {before} last week")
        lost = lost_watched(json.loads(prev.read_text())["trips"], trips, cfg.get("watch") or [])
        if lost:
            # The report isn't written when the run stops here, so the reasons go to the build log.
            for n in lost:
                for why in (tb.report.get("watch") or {}).get(n, [])[:12]:
                    log(f"  {n}: {why}")
            log(f"well-known places lost their trip since last week: {', '.join(lost)}; refusing to publish "
                "(see their lines under 'Well-known places' in the report; fix, add to overrides, or --force)")
            return 1

    drive = None
    if a.osrm:
        town_list = drive_mod.towns(osm)
        # The home list is the only user of the town table, and it lists main routes only.
        minutes, km = drive_mod.table(a.osrm, town_list, [t for t in trips if not t.get("variant_of")], log)
        drive = (town_list, minutes, km, "OSRM car profile on OpenStreetMap data")

    if a.osrm_foot:
        walks.add(a.osrm_foot, trips, log)
        walks.cap(trips, tb.max_minutes, tb.report)
        log(f"walk cap: {len(tb.report['walk_cap'])} changes")

    publish.write(root, trips, dem, drive, slugs, tb.report, a.osm_timestamp)
    if cfg.get("path_maps"):
        # Custom routes ("Vlastná trasa"): a footpath map per place for the phone to route on (pipeline/pathmaps.py).
        from . import pathmaps
        pathmaps.write_all(root, osm, cm, dem, a.pbf, log)
    # Slugs this build changed (a key's slug differs from last week's), and the old addresses that still lead somewhere.
    renames = {v: slugs[k] for k, v in slugs_before.items() if k in slugs and slugs[k] != v}
    live_mains = {t["slug"]: p for t in trips if not t.get("variant_of") and (p := redirects.where(t))}
    near = redirects.load_near(root)
    table = redirects.update(redirects.load(root), published, {t["slug"] for t in trips}, renames, published_where, live_mains, redirects.parents_from_slugs(slugs), near)
    redirects.write(root, table, near)
    log(f"slug redirects that are only a guess at the nearest place (307): {len(near)}")
    log(f"slug redirects: {len(table)}")
    log("map lines: %d trips in %d cells" % maplines.write(root))
    if osm.border is not None:
        log("map border: %d points" % border.write(root, osm.border))
    # After the border: the areas are cut to it.
    log("map areas: %d" % areas.write(root))
    log("done")
    return 0


def shrunk_rules(before, after, min_before=4, keep=0.5):
    """Closure rules that lost over half their places since last week (report 48 B49: only a rule covering none
    stopped the run, so one that quietly lost most of its trips went unnoticed). [(rule id, places then, now)]."""
    from collections import Counter

    count = lambda ts: Counter(i for t in ts if not t.get("variant_of") for i in set(t.get("closure_rule_ids") or ()))
    b, a = count(before), count(after)
    return sorted((rid, n, a[rid]) for rid, n in b.items() if n >= min_before and a[rid] < keep * n)


def apply_overrides(trips, overrides):
    drop = set(overrides.get("drop", []) or [])
    edits = overrides.get("trips", {}) or {}
    out = []
    for t in trips:
        if t["slug"] in drop or t.get("variant_of") in drop:
            continue
        for k in ("name", "description"):
            if edits.get(t["slug"], {}).get(k):
                t[k] = edits[t["slug"]][k]
        # the other routes to a renamed place carry its new name
        if t.get("variant_of") and not t.get("curated") and edits.get(t["variant_of"], {}).get("name"):
            t["name"] = edits[t["variant_of"]]["name"]
        out.append(t)
    return out


if __name__ == "__main__":
    sys.exit(main())
