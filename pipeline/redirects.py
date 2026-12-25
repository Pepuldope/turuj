"""Old trip addresses that still lead somewhere: data/slug-redirects.json, `{"version": 1, "redirects": {old: new}, "near": [old, ...]}`.

A slug changes (a typo fixed, a collision suffix redone) or is retired (a variant that is no longer
a route of its place); the page of the old address answers with a permanent redirect to the new one
(components/TripRoute.tsx, lib/slugRedirects.ts) instead of a 404. update() runs after every build:

- a slug that was published last time and is gone now gets an entry: to the slug it was renamed to,
  else (a retired variant) to the place it was a route of;
- chains are followed (a -> b -> c becomes a -> c), and an entry is dropped when its target is not a
  live trip, so a redirect never leads to a 404;
- a live slug never redirects: the page that exists wins;
- a retired place with no new slug and no parent (its OSM object was removed or renamed past
  recognition) goes to the nearest live main trip within NEAR_KM (else FAR_KM) of where it was, so Google and old
  links land on a trip in the same spot instead of a 404 (252 such 404s in Search Console, 30 Nov 2026).
  Such a guess is listed under "near" and answered with a temporary redirect (307), so search engines
  don't move the old page's standing to a different place for good (outside review A9, 6 Dec 2026).
"""

import json
import math
from pathlib import Path

FILE = Path("data") / "slug-redirects.json"
NEAR_KM = 3.0
# Nothing that close: a trip in the same area still beats a 404 (a lookout in a town park, a spring in a field).
FAR_KM = 10.0
# A redirect to a goal this far from the old page's goal leads to another place: temporary, like a near guess.
SAME_SPOT_KM = 0.5


def km(a, b):
    """Distance in km between two (lat, lon) points (equirectangular: fine at a few km)."""
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(b[0] - a[0])
    return 6371.0 * math.hypot(x, y)


def where(trip):
    """(lat, lon) of a trip's destination, or None."""
    loc = (trip.get("destination") or {}).get("location") or {}
    return (loc["lat"], loc["lon"]) if "lat" in loc and "lon" in loc else None


def nearest(point, mains, limit=NEAR_KM):
    """The live main trip closest to `point` within `limit` km, or None. `mains` is {slug: (lat, lon)}."""
    best = None
    for slug, p in mains.items():
        d = km(point, p)
        if d <= limit and (best is None or d < best[0] or (d == best[0] and slug < best[1])):
            best = (d, slug)
    return best[1] if best else None


def previous_places(root):
    """Where each slug published last time was, `{slug: (lat, lon)}`, read before this build overwrites them."""
    root = Path(root)
    out = {}
    for rel in ("public/data/trips/index.json", "data/trip-variants.json"):
        f = root / rel
        if f.exists():
            for t in json.loads(f.read_text()).get("trips", []):
                p = where(t)
                if p:
                    out[t["slug"]] = p
    return out


def previous(root):
    """The slugs published last time, `{slug: variant_of or None}`, read before this build overwrites them."""
    root = Path(root)
    out = {}
    for rel, key in (("public/data/trips/index.json", "trips"), ("data/trip-variants.json", "trips")):
        f = root / rel
        if f.exists():
            for t in json.loads(f.read_text()).get(key, []):
                out[t["slug"]] = t.get("variant_of")
    return out


def load(root):
    f = Path(root) / FILE
    return json.loads(f.read_text()).get("redirects", {}) if f.exists() else {}


def load_near(root):
    """The old slugs whose redirect is only a guess at the nearest place."""
    f = Path(root) / FILE
    return set(json.loads(f.read_text()).get("near", [])) if f.exists() else set()


def parents_from_slugs(slugs):
    """{route slug: its place's slug} from the slug table (pipeline/slugs.json): a route's key is
    `v|<place key>|<start key>[|alt]`, its place's key is `<place key>`. The table keeps every slug ever
    given out, so this knows the place of a route that was never in a published file (C255)."""
    out = {}
    for k, v in slugs.items():
        parts = k.split("|")
        if parts[0] == "v" and len(parts) >= 3 and parts[1] in slugs:
            out[v] = slugs[parts[1]]
    return out


def update(table, prev, live, renames, prev_where=None, live_mains=None, parents=None, near=None):
    """New redirect table. `table` is the old one, `prev` the slugs published last time ({slug: variant_of}),
    `live` the slugs of this build, `renames` {old slug: new slug} for slugs this build changed.
    `prev_where` ({slug: (lat, lon)} of last time) and `live_mains` ({slug: (lat, lon)} of this build's
    main trips) add the nearest-place fallback for a retired place with nowhere else to go.
    `near` (a set, changed in place) holds the old slugs whose redirect is such a guess: last week's,
    and the ones made now; on return it lists exactly the table's guesses (any hop of the chain).
    `parents` ({route slug: place slug}, parents_from_slugs) sends any known route that is not live,
    published last time or not, to its place."""
    out = dict(table)
    for old, place in (parents or {}).items():
        if old not in live and old not in out and place != old:
            out[old] = place  # dropped below when the place leads nowhere live
    for old, variant_of in prev.items():
        if old in live:
            continue
        target = renames.get(old) or variant_of
        if target and target != old:
            out[old] = target
    if prev_where and live_mains:
        for old in prev:
            if old in live:
                continue
            t, seen = out.get(old), {old}
            while t is not None and t not in live and t in out and t not in seen:
                seen.add(t)
                t = out[t]
            if t in live:
                continue
            p = prev_where.get(old)  # its place is gone too: the nearest trip in the same spot
            guess = (nearest(p, live_mains) or nearest(p, live_mains, FAR_KM)) if p else None
            if guess:
                out[old] = guess
                if near is not None:
                    near.add(old)
    final = {}
    guessed = set()
    for old, target in out.items():
        if old in live:
            continue
        seen = {old}
        while target not in live and target in out and target not in seen:
            seen.add(target)
            target = out[target]
        if target in live:
            final[old] = target
            if near is not None and seen & near:
                guessed.add(old)
            # Lands on another spot than the old page was about (a retired place sent on through a rename or its
            # parent): only a guess too, so temporary (outside review, Dec 2026: 14 such redirects were permanent).
            elif near is not None and prev_where and live_mains and old in prev_where and target in live_mains \
                    and km(prev_where[old], live_mains[target]) > SAME_SPOT_KM:
                guessed.add(old)
    if near is not None:
        near.clear()
        near.update(guessed)
    return dict(sorted(final.items()))


def write(root, table, near=()):
    f = Path(root) / FILE
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(dict(version=1, redirects=table, near=sorted(near)), ensure_ascii=False, indent=1) + "\n")


def apply_renames(slugs, renames):
    """Config `slug_renames:` {old: new}: re-point the pinned slugs of a place, and of its other routes
    (`<old>-<start>` becomes `<new>-<start>`), in the slug table before the build."""
    for k, v in slugs.items():
        for old, new in renames.items():
            if v == old:
                slugs[k] = new
                break
            if v.startswith(old + "-"):
                slugs[k] = new + v[len(old):]
                break
    return slugs
