"""Path maps for custom routes ("Vlastná trasa", Dec 2026): one small footpath map per place, which the
phone routes on by itself (lib/customRoute.ts reads them; format = its PathData).

Built from the same OSM reading as the trips (pipeline/osm.py), so a path map follows the same rules:
no via ferratas, no private or foot=no ways, unmarked T4+ and any T6 left out, `oneway` for walkers only on
footpaths. On top of that:
- service roads, streets and roads between villages are kept (Peter 22 Dec 2026, Kamzík: leaving out service
  roads made long detours), each with its class so the phone walks them only when they save real time;
- in Tatra national parks (TANAP, PIENAP and their Polish twins) and in nature reserves (prírodná / národná
  prírodná rezervácia, 5th degree), walkers must keep to marked trails: unmarked paths there are dropped;
- each edge carries flags: one-way, marked T4-T5 (chains), steps or ladders, and a closure rule;
- car parks (10+ spaces or named) and named bus / tram stops round the goal, for the first step.

The map covers 2.5 km round the goal and 1.2 km round every route of the place, so the starts of the long
Tatra routes are on it too. Coordinates are metres east (x) and south (y) of the goal.

Run: python -m pipeline.pathmaps --pbf slovakia.osm.pbf --dem DIR --out DIR [--only slug,slug]
"""

import argparse
import json
import math
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

from . import osm as osm_mod
from .geo import LocalProjection

VERSION = 1
GOAL_R = 2500  # metres round the goal
ROUTE_R = 1200  # metres round each route of the place
CELL = 250  # grid cell for cutting a place's area
INNER_M = 15  # keep a shape point every 15 m
PARK_R = 2500
ONEWAY_GROW_M = 1500  # widen the map this far round a one-way stretch it cut
ROUTE_START_R = 700  # car parks and stops this close to a route of the place count too
PARK_MIN = 10
PT_SNAP_M = 150
TOWN_STREET_M = 700  # metres of streets and service roads that make a 250 m cell town
TOWN_NEAR_M = 500  # town this close to the goal or a route of the place stays on its map
START_NEAR_M = 300  # ... and this close to one of the trip's own car parks
START_OFF_M = 250  # other car parks and stops further than this from the map (in town left out) are not offered  # a place to pick lies this close to a path on the map  # spaces; a named car park counts whatever its size
PARK_DEDUPE_M = 120
STOP_DEDUPE_M = 250
SPACE_M2 = 25  # one car space per 25 m² of a car park drawn as an area

# Edge classes as lib/customRoute.ts weighs them: 0 path, 1 forest road / track, 2 street / walkway by a road,
# 3 service road, 4 minor road, 5 road between villages.
ROAD_CLASS = {None: 0, "track": 1, "forest_road": 1, "gravel": 1, "paved": 1, "closed": 1,
              "sidewalk": 2, "street": 2, "service": 3, "minor": 4, "tertiary": 5}
COLOUR = {"red": 1, "blue": 2, "green": 3, "yellow": 4}
COLOUR_RANK = [1, 2, 3, 4]  # a way on several routes shows the higher one (red over blue over green over yellow)

F_ONEWAY = 1  # walkable only from the edge's first node to its second
F_ALPINE = 2  # marked T4-T5: chains, scrambling
F_STEPS = 4  # steps or ladders
F_CLOSED = 8  # a closure rule covers it (seasonal TANAP closure...): see `closures`

# Where walkers must keep to marked trails.
MARKED_ONLY_PARKS = {"Tatranský národný park", "Pieninský národný park", "Tatrzański Park Narodowy",
                     "Pieniński Park Narodowy"}
MARKED_ONLY_TITLES = {"Prírodná rezervácia", "Národná prírodná rezervácia"}

# Point kinds the page knows (components/CustomRoute.tsx KIND_COLOUR).
PT_KIND = {"vrchol": "vrchol", "vyhliadka": "vyhliadka", "pramen": "pramen", "utulna": "besiedka",
           "obcerstvenie": "jedlo", "chata": "jedlo", "ihrisko": "ihrisko", "hrad": "zaujimavost",
           "jaskyna": "zaujimavost", "roklina": "zaujimavost", "ine": "zaujimavost", "vodopad": "voda",
           "pleso": "voda"}
WELL_KNOWN = {"vyhliadka", "hrad", "chata", "vodopad", "jaskyna", "pleso", "roklina"}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def marked_only_areas(pbf, reserves=True):
    """Shapely geometry (lon/lat) of the areas where walkers keep to marked trails, or None. reserves=False: the
    national parks only (the trip routes, pipeline/run.py: a show cave's own path runs through a reserve)."""
    import osmium
    from shapely import wkb
    from shapely.ops import unary_union

    fab = osmium.geom.WKBFactory()
    polys = []

    class H(osmium.SimpleHandler):
        def area(self, a):
            t = a.tags
            hit = (t.get("boundary") == "national_park" and t.get("name") in MARKED_ONLY_PARKS) or (
                reserves and t.get("protection_title") in MARKED_ONLY_TITLES)
            if not hit:
                return
            try:
                polys.append(wkb.loads(fab.create_multipolygon(a), hex=True))
            except Exception:  # a broken ring in the map data: that area is skipped
                pass

    H().apply_file(str(pbf), locations=True)
    if not polys:
        return None
    return unary_union([p.buffer(0) for p in polys])


def edge_class(w):
    if w.highway == "pedestrian":
        return 2
    return ROAD_CLASS.get(osm_mod.road_class(w), 0)


def way_colour(w, routes):
    cs = {COLOUR.get(routes[i]["colour"]) for i in w.routes} - {None}
    return next((c for c in COLOUR_RANK if c in cs), 0)


class Network:
    """Every walkable way of the country, cut into edges at junctions."""

    def __init__(self, osm, keep_only=None):
        self.proj = LocalProjection()
        t0 = time.time()
        ways = []
        dropped_protected = 0
        mids = []
        for w in osm.ways:
            marked = bool(w.routes)
            if w.sac >= 6 or (w.sac >= 4 and not marked):
                continue
            ways.append(w)
            mids.append((float(w.lons[len(w.lons) // 2]), float(w.lats[len(w.lats) // 2])))
        if keep_only is not None and ways:
            import shapely

            m = np.array(mids)
            inside = shapely.contains_xy(keep_only, m[:, 0], m[:, 1])
            kept = []
            for w, ins in zip(ways, inside):
                # Unmarked paths and forest roads inside: out. Streets and roads (a village inside a park) stay.
                if ins and not w.routes and edge_class(w) <= 1:
                    dropped_protected += 1
                    continue
                kept.append(w)
            ways = kept
        self.dropped_protected = dropped_protected
        use = defaultdict(int)
        for w in ways:
            for i, r in enumerate(w.nodes.tolist()):
                use[r] += 2 if i in (0, len(w.nodes) - 1) else 1
        ids = {}
        lat, lon = [], []

        def nid(r, la, lo):
            k = ids.get(r)
            if k is None:
                k = ids[r] = len(lat)
                lat.append(la)
                lon.append(lo)
            return k

        E = []  # a, b, length, class, inner lat/lon list, colour, flags, way id
        for w in ways:
            cls = edge_class(w)
            col = way_colour(w, osm.routes)
            flags = (F_ALPINE if w.sac >= 4 else 0) | (F_STEPS if w.highway in ("steps", "ladder") or "ladder=yes" in w.tags else 0)
            refs = w.nodes.tolist()
            la, lo = w.lats.tolist(), w.lons.tolist()
            xy = self.proj.xy(la, lo)
            step = np.hypot(np.diff(xy[:, 0]), np.diff(xy[:, 1]))
            s = 0
            for i in range(1, len(refs)):
                if use[refs[i]] > 1 or i == len(refs) - 1:
                    L = float(step[s:i].sum())
                    if L > 0 or refs[s] != refs[i]:
                        inner, acc = [], 0.0
                        for j in range(s + 1, i):
                            acc += step[j - 1]
                            if acc >= INNER_M:
                                inner.append((la[j], lo[j]))
                                acc = 0.0
                        a, b = nid(refs[s], la[s], lo[s]), nid(refs[i], la[i], lo[i])
                        f = flags
                        if w.oneway == 1:
                            f |= F_ONEWAY
                        elif w.oneway == -1:  # store it the way it may be walked
                            a, b = b, a
                            inner.reverse()
                            f |= F_ONEWAY
                        E.append((a, b, L, cls, inner, col, f, w.id))
                    s = i
        self.lat = np.array(lat)
        self.lon = np.array(lon)
        self.xy = self.proj.xy(self.lat, self.lon)
        self.edges = E
        # grid: cell -> edge indices (by both ends)
        grid = defaultdict(list)
        cx = np.floor(self.xy[:, 0] / CELL).astype(np.int64)
        cy = np.floor(self.xy[:, 1] / CELL).astype(np.int64)
        for k, e in enumerate(E):
            grid[(cx[e[0]], cy[e[0]])].append(k)
            if (cx[e[1]], cy[e[1]]) != (cx[e[0]], cy[e[0]]):
                grid[(cx[e[1]], cy[e[1]])].append(k)
        self.grid = grid
        log(f"network: {len(E)} edges, {len(lat)} nodes from {len(ways)} ways "
            f"({dropped_protected} unmarked ways in parks and reserves left out), {time.time() - t0:.0f} s")

    def cells(self, lat, lon, r):
        """Grid cells within r metres of each (lat, lon)."""
        out = set()
        p = self.proj.xy(lat, lon)
        n = int(math.ceil(r / CELL))
        for x, y in p:
            gx, gy = int(math.floor(x / CELL)), int(math.floor(y / CELL))
            for dx in range(-n, n + 1):
                for dy in range(-n, n + 1):
                    # the cell's nearest corner within r
                    nx = max(abs(dx) - 1, 0) * CELL
                    ny = max(abs(dy) - 1, 0) * CELL
                    if nx * nx + ny * ny <= r * r:
                        out.add((gx + dx, gy + dy))
        return out


def thin(points, step_m=100.0):
    """Every ~step_m along a lon/lat line (for the corridor round a route)."""
    out, acc, last = [], step_m, None
    for lo, la in points:
        if last is not None:
            acc += math.hypot((lo - last[0]) * 73000, (la - last[1]) * 111195)
        if acc >= step_m:
            out.append((la, lo))
            acc = 0.0
        last = (lo, la)
    if last:
        out.append((last[1], last[0]))
    return out


def place_area(net, trip):
    g = trip["destination"]["location"]
    cells = net.cells([g["lat"]], [g["lon"]], GOAL_R)
    pts = []
    for r in trip.get("routes") or []:
        pts += thin(r.get("up") or [])
    pts += thin([(p[0], p[1]) for p in trip.get("path") or []])
    for k in ("start", "parking"):
        loc = (trip.get(k) or {}).get("location")
        if loc:
            pts.append((loc["lat"], loc["lon"]))
    if pts:
        cells |= net.cells([p[0] for p in pts], [p[1] for p in pts], ROUTE_R)
    return cells, pts


def town_cells(net):
    """Grid cells that are town: over TOWN_STREET_M of streets and service roads in one 250 m cell (cached)."""
    got = getattr(net, "_town", None)
    if got is None:
        E = net.edges
        X = net.xy
        length = defaultdict(float)
        for e in E:
            if e[3] >= 2:
                c = (int(np.floor(X[e[0], 0] / CELL)), int(np.floor(X[e[0], 1] / CELL)))
                length[c] += e[2]
        got = net._town = {c for c, L in length.items() if L >= TOWN_STREET_M}
    return got


def street_filter(net, cells, anchors, starts=()):
    """Edge keys inside `cells`, without town far from the place (Peter 23 Dec 2026: the maps of places on a city's
    edge were 1-1.6 MB, mostly city streets and pavements nobody walks to a castle or a hill). In a town cell
    (town_cells) only what lies within TOWN_NEAR_M of the goal or a route of the place (`anchors`, lat/lon) stays;
    paths and forest roads elsewhere stay whatever."""
    from scipy.spatial import cKDTree

    E = net.edges
    town = town_cells(net)
    X = net.xy
    anc_tree = cKDTree(net.proj.xy([a[0] for a in anchors], [a[1] for a in anchors]))
    # car parks and stops in town keep the streets round them, so the walk can start there
    st_tree = cKDTree(net.proj.xy([a[0] for a in starts], [a[1] for a in starts])) if starts else None
    out = []
    for c in cells:
        ks = net.grid.get(c, ())
        if not ks:
            continue
        if c in town:
            cx, cy = (c[0] + 0.5) * CELL, (c[1] + 0.5) * CELL
            if anc_tree.query([cx, cy])[0] > TOWN_NEAR_M + CELL and (
                    st_tree is None or st_tree.query([cx, cy])[0] > START_NEAR_M + CELL):
                continue
        out.extend(ks)
    return sorted(set(out))


def walkable_piece(net, cells, anchors=None, starts=()):
    """Edges inside `cells` that belong to the biggest piece where every node can be reached from every other,
    one-way trails respected (strongly connected). Sets walkable_piece.lost_oneway to the one-way edges left out."""
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components

    E = net.edges
    ks = street_filter(net, cells, anchors, starts) if anchors else sorted({k for c in cells for k in net.grid.get(c, ())})
    walkable_piece.lost_oneway = []
    if not ks:
        return None
    ids = {}
    for k in ks:
        for n in E[k][:2]:
            if n not in ids:
                ids[n] = len(ids)
    a = np.array([ids[E[k][0]] for k in ks])
    b = np.array([ids[E[k][1]] for k in ks])
    two = np.array([not (E[k][6] & F_ONEWAY) for k in ks])
    src = np.concatenate([a, b[two]])
    dst = np.concatenate([b, a[two]])
    m = csr_matrix((np.ones(len(src)), (src, dst)), shape=(len(ids), len(ids)))
    _, lab = connected_components(m, directed=True, connection="strong")
    big = np.bincount(lab[a][lab[a] == lab[b]]).argmax()
    keep = (lab[a] == big) & (lab[b] == big)
    walkable_piece.lost_oneway = [k for k, ok, t in zip(ks, keep, two) if not ok and not t]
    return [k for k, ok in zip(ks, keep) if ok]


def add_walks(nodes, edges, starts, tree_nodes):
    """Each car park and stop gets `at`: where it meets the path map (a big car park drawn as an area has its middle
    up to 300 m from any path) when that is over 30 m off, and `min`: walking minutes from there to the goal by the
    quickest way (4 km/h plus a minute per 10 m up, as lib/customRoute.ts walkMinutes), for the car park step."""
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra

    n = len(nodes)
    if not n or not starts:
        return
    z = np.array([p[2] for p in nodes], float)
    src, dst, cost = [], [], []
    for e in edges:
        a, b, L = e[0], e[1], e[2]
        one = len(e) > 6 and e[6] & F_ONEWAY
        for u, v in ((a, b),) if one else ((a, b), (b, a)):
            src.append(u)
            dst.append(v)
            cost.append(max(L * 0.015 + max(0.0, z[v] - z[u]) / 10, 0.001))
    # minutes from every node TO the goal: search from the goal over the reversed edges
    G = csr_matrix((cost, (dst, src)), shape=(n, n))
    goal = int(tree_nodes.query([0, 0])[1])
    to_goal = dijkstra(G, indices=goal)
    for s0 in starts:
        d, i = tree_nodes.query([s0["x"], s0["y"]])
        if d > START_OFF_M and not s0.get("own"):
            s0["far"] = True
            continue
        if d > 30:
            s0["at"] = [int(nodes[i][0]), int(nodes[i][1])]
        m = to_goal[i]
        if np.isfinite(m):
            s0["min"] = int(round(m / 5) * 5)


def build_place(net, osm_idx, trip, dem, rules=None):
    """The PathData dict for one place."""
    g = trip["destination"]["location"]
    glat, glon = g["lat"], g["lon"]
    kx = 111195 * math.cos(math.radians(glat))
    cells, corridor = place_area(net, trip)
    cxy = [(round((lo - glon) * kx), round(-(la - glat) * 111195)) for la, lo in corridor]

    def near_route(x, y):
        """Within PARK_R of the goal, or ROUTE_START_R of any route of the place (a Tatra peak's car parks are 8 km off)."""
        return math.hypot(x, y) <= PARK_R or any(abs(x - a) <= ROUTE_START_R and abs(y - b) <= ROUTE_START_R
                                                  and math.hypot(x - a, y - b) <= ROUTE_START_R for a, b in cxy)

    E = net.edges
    anchors = [(glat, glon)] + list(corridor)
    # the trip's own car parks and stops keep the town round them
    starts = [(pk["location"]["lat"], pk["location"]["lon"]) for pk in [trip.get("parking"), trip.get("transit")]
              + list(trip.get("parking_alternatives") or []) + list(trip.get("transit_alternatives") or []) if (pk or {}).get("location")]
    ks = walkable_piece(net, cells, anchors, starts)
    if ks is None:
        return None
    # A one-way stretch cut by the map's edge (the gorges of Slovenský raj are walked up only) leaves its places
    # reachable one way at most: widen the map round what was lost, once.
    lost = {E[k][i] for k in walkable_piece.lost_oneway for i in (0, 1)}
    if lost:
        cells = cells | net.cells(net.lat[list(lost)], net.lon[list(lost)], ONEWAY_GROW_M)
        anchors = [(glat, glon)] + list(corridor)
    # the trip's own car parks and stops keep the town round them
    starts = [(pk["location"]["lat"], pk["location"]["lon"]) for pk in [trip.get("parking"), trip.get("transit")]
              + list(trip.get("parking_alternatives") or []) + list(trip.get("transit_alternatives") or []) if (pk or {}).get("location")]
    ks = walkable_piece(net, cells, anchors, starts)
    local = {}
    nodes = []

    def to_xy(la, lo):
        return round((lo - glon) * kx), round(-(la - glat) * 111195)

    def lid(n):
        k = local.get(n)
        if k is None:
            k = local[n] = len(nodes)
            nodes.append(n)
        return k

    edges = []
    closures = defaultdict(list)
    for k in ks:
        a, b, L, cls, inner, col, f, wid = E[k]
        mid = []
        for la, lo in inner:
            mid += to_xy(la, lo)
        if rules is not None:
            hit = rules.get(wid)
            if hit:
                f |= F_CLOSED
                for rid in hit:
                    closures[rid].append(len(edges))
        e = [lid(a), lid(b), round(L), cls, mid, col]
        if f:
            e.append(f)
        edges.append(e)
    nlat = net.lat[nodes]
    nlon = net.lon[nodes]
    z = dem.sample(nlat, nlon) if dem is not None else np.full(len(nodes), np.nan)
    z = np.where(np.isfinite(z), z, 0)
    out_nodes = [[*to_xy(la, lo), int(round(h))] for la, lo, h in zip(nlat.tolist(), nlon.tolist(), z.tolist())]

    xs = np.array([p[0] for p in out_nodes]) if out_nodes else np.zeros(0)
    ys = np.array([p[1] for p in out_nodes]) if out_nodes else np.zeros(0)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()

    def inside(la, lo, pad=0):
        x, y = to_xy(la, lo)
        return x0 - pad <= x <= x1 + pad and y0 - pad <= y <= y1 + pad, x, y

    from scipy.spatial import cKDTree

    # every 50 m along every path (a straight way has no shape points between its ends)
    along = []
    for e in edges:
        line = [out_nodes[e[0]][:2]] + [e[4][q:q + 2] for q in range(0, len(e[4]), 2)] + [out_nodes[e[1]][:2]]
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            n = max(1, int(math.hypot(bx - ax, by - ay) // 50))
            along += [(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n)]
        along.append(tuple(line[-1]))
    tree = cKDTree(np.array(along, float))

    def on_map(x, y):
        return tree.query([x, y])[0] <= PT_SNAP_M

    # places to pick (only those a path reaches: an unmarked Tatra summit is no pick)
    pts = []
    goal_name = trip["destination"].get("name") or trip.get("name")
    pts.append({"k": PT_KIND.get(trip["destination"].get("kind"), "zaujimavost"), "n": goal_name, "x": 0, "y": 0, "p": 10, "m": 1})
    seen = [(0, 0, goal_name)]
    for kind, f in osm_idx.near(glat, glon, max(x1 - x0, y1 - y0)):
        ok, x, y = inside(f.lat, f.lon)
        if not ok or not f.name and kind not in ("vyhliadka", "pramen") or not on_map(x, y):
            continue
        name = f.name or {"vyhliadka": "Vyhliadka", "pramen": "Prameň"}[kind]
        if any(abs(x - a) < 60 and abs(y - b) < 60 and (n == name) for a, b, n in seen):
            continue
        if any(math.hypot(x - a, y - b) < 25 for a, b, _ in seen):
            continue
        seen.append((x, y, name))
        known = bool(f.tags.get("wikidata") or f.tags.get("wikipedia"))
        p = 10 if known else 8 if kind in WELL_KNOWN or (kind == "vrchol" and f.name) else 5
        m = 1 if known or kind in WELL_KNOWN else 0
        pts.append({"k": PT_KIND.get(kind, "zaujimavost"), "n": name, "x": x, "y": y, "p": p, "m": m})

    parks = []
    reach = max(PARK_R, x1 - x0, y1 - y0)
    for f in sorted(osm_idx.parks_near(glat, glon, reach), key=lambda f: -(_spaces(f) or 0)):
        ok, x, y = inside(f.lat, f.lon)
        if not ok or not near_route(x, y):
            continue
        sp = _spaces(f)
        if not f.name and (sp is None or sp < PARK_MIN):
            continue
        if any(math.hypot(x - q["x"], y - q["y"]) < PARK_DEDUPE_M for q in parks):
            continue
        fee = f.tags.get("fee")
        parks.append({"n": f.name, "x": x, "y": y, "cap": sp, "fee": fee})
    # The car parks the trip's own routes start from always count, whatever their size (Peter 22 Dec: a WIDE range).
    for pk in [trip.get("parking")] + list(trip.get("parking_alternatives") or []):
        loc = (pk or {}).get("location")
        if not loc:
            continue
        x, y = to_xy(loc["lat"], loc["lon"])
        same = [q for q in parks if math.hypot(x - q["x"], y - q["y"]) < PARK_DEDUPE_M]
        for q in same:
            q["own"] = True
        if not same:
            parks.append({"n": pk.get("name"), "x": x, "y": y, "cap": None, "fee": "yes" if pk.get("fee") else None, "own": True})
    stops = []
    for f in osm_idx.stops_near(glat, glon, reach):
        mode = f.tags.get("_mode")
        if mode not in ("autobus", "elektricka", "vlak"):
            continue
        ok, x, y = inside(f.lat, f.lon)
        if not ok or not near_route(x, y):
            continue
        if any(q["n"] == f.name and math.hypot(x - q["x"], y - q["y"]) < STOP_DEDUPE_M for q in stops):
            continue
        stops.append({"n": f.name, "x": x, "y": y, "tram": mode == "elektricka", **({"train": True} if mode == "vlak" else {})})

    # likewise the stops the trip's own routes start from (Železný kopec starts at a bus stop 7 km off, in town)
    for tp in [trip.get("transit")] + list(trip.get("transit_alternatives") or []):
        loc = (tp or {}).get("location")
        if not loc or not tp.get("name"):
            continue
        x, y = to_xy(loc["lat"], loc["lon"])
        same = [q for q in stops if q["n"] == tp["name"] and math.hypot(x - q["x"], y - q["y"]) < STOP_DEDUPE_M]
        for q in same:
            q["own"] = True
        if not same:
            stops.append({"n": tp["name"], "x": x, "y": y, "tram": tp.get("mode") == "elektricka",
                          **({"train": True} if tp.get("mode") == "vlak" else {}), "own": True})
    add_walks(out_nodes, edges, parks + stops, tree_nodes=cKDTree(np.array([p[:2] for p in out_nodes], float)))
    parks = [{k: v for k, v in p.items() if k != "own"} for p in parks if not p.get("far")]
    stops = [{k: v for k, v in p.items() if k != "own"} for p in stops if not p.get("far")]
    out = {"v": VERSION, "origin": {"lat": round(glat, 6), "lon": round(glon, 6)}, "nodes": out_nodes, "edges": edges,
           "pts": pts, "parks": parks, "stops": stops}
    if closures:
        out["closures"] = dict(closures)
    return out


def _spaces(f):
    cap = f.tags.get("capacity")
    if cap and str(cap).isdigit():
        return int(cap)
    a = f.tags.get("_area_m2")
    return round(a / SPACE_M2) if a else None


class OsmIndex:
    """Points, car parks and stops by grid cell, for quick lookups round each place."""

    def __init__(self, osm):
        self.proj = LocalProjection()
        # Hand-picked goals (config `include:`) too: their own tags make no goal kind, so without them Posed, a trip
        # of its own 600 m from Kamzík, was missing from Kamzík's custom route places (Peter, 26 Dec 2026).
        kinds = getattr(osm, "included_kinds", {})
        hand = [(kinds.get(ref), f) for ref, f in getattr(osm, "included", {}).items() if kinds.get(ref) and f.name]
        self.pts = self._grid([(k, f) for k, f in osm.pois] + [(k, f) for k, f in osm.destinations] + hand)
        self.parks = self._grid([(None, f) for f in osm.parking])
        self.stops = self._grid([(None, f) for f in osm.stops])

    def _grid(self, items, cell=2000):
        g = defaultdict(list)
        for k, f in items:
            x, y = self.proj.xy([f.lat], [f.lon])[0]
            g[(int(x // cell), int(y // cell))].append((k, f))
        return g

    def _near(self, g, lat, lon, r, cell=2000):
        x, y = self.proj.xy([lat], [lon])[0]
        n = int(r // cell) + 1
        gx, gy = int(x // cell), int(y // cell)
        for dx in range(-n, n + 1):
            for dy in range(-n, n + 1):
                yield from g.get((gx + dx, gy + dy), ())

    def near(self, lat, lon, r):
        return list(self._near(self.pts, lat, lon, r))

    def parks_near(self, lat, lon, r):
        return [f for _, f in self._near(self.parks, lat, lon, r)]

    def stops_near(self, lat, lon, r):
        return [f for _, f in self._near(self.stops, lat, lon, r)]


def closure_ways(osm, graph_free_rules):
    """way id -> [rule ids] for closure rules whose stretches a way lies on (matched by RuleMatcher's sections)."""
    from scipy.spatial import cKDTree  # noqa: F401  (RuleMatcher's trees)

    cm = graph_free_rules
    out = defaultdict(list)
    for r in cm.rules:
        if not r["sections"] and not r["route_refs"]:
            continue
        refs = r["route_refs"]
        for w in osm.ways:
            hit = False
            if refs and any(osm.routes[i].get("ref") in refs for i in w.routes):
                hit = True
            elif r["sections"]:
                w_, s_, e_, n_ = r["bbox"]
                mla, mlo = float(w.lats.mean()), float(w.lons.mean())
                if not (w_ <= mlo <= e_ and s_ <= mla <= n_):
                    continue
                xy = cm.proj.xy(w.lats, w.lons)
                for sec in r["sections"]:
                    d, _ = sec["tree"].query(xy, distance_upper_bound=25)
                    if np.isfinite(d).mean() >= 0.6:
                        hit = True
                        break
            if hit:
                out[w.id].append(r["id"])
    return out


def write_all(root, osm, cm, dem, pbf, log=log):
    """Path maps for every place of the build just published, into public/data/paths/<slug>.json (one per place;
    a route of a place uses its place's map). Files of places gone since last week are removed. Called by
    pipeline/run.py when config.yaml has path_maps: true."""
    t = time.time()
    root = Path(root)
    net = Network(osm, marked_only_areas(pbf))
    rule_ways = closure_ways(osm, cm) if cm is not None else None
    idx = OsmIndex(osm)
    trips_dir = root / "public" / "data" / "trips"
    out = root / "public" / "data" / "paths"
    out.mkdir(parents=True, exist_ok=True)
    lst = json.loads((trips_dir / "list.json").read_text())["trips"]
    written, empty, size = set(), [], 0
    for tr in lst:
        if tr.get("variant_of"):
            continue
        d = build_place(net, idx, json.loads((trips_dir / f"{tr['slug']}.json").read_text()), dem, rule_ways)
        if d is None:
            empty.append(tr["slug"])
            continue
        s = json.dumps(d, separators=(",", ":"), ensure_ascii=False)
        (out / f"{tr['slug']}.json").write_text(s)
        written.add(f"{tr['slug']}.json")
        size += len(s)
    for f in out.glob("*.json"):
        if f.name not in written:
            f.unlink()
    log(f"path maps: {len(written)} places, {size / 1e6:.0f} MB, {time.time() - t:.0f} s; no paths: {', '.join(empty) or 'none'}")
    return written


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--pbf", required=True)
    ap.add_argument("--dem")
    ap.add_argument("--out", required=True)
    ap.add_argument("--trips", default="public/data/trips")
    ap.add_argument("--only", default="")
    ap.add_argument("--osm-pickle", help="reuse a pickled osm.load result (lab runs)")
    ap.add_argument("--no-rules", action="store_true")
    a = ap.parse_args(argv)
    import yaml

    from .dem import Dem
    from .rules import RuleMatcher, section_keys

    cfg = yaml.safe_load(open("pipeline/config.yaml"))
    closures = json.load(open("data/closure-rules.json"))["rules"]
    fees = json.load(open("data/fee-rules.json"))["rules"]
    if a.osm_pickle and Path(a.osm_pickle).exists():
        import pickle

        osm = pickle.load(open(a.osm_pickle, "rb"))
    else:
        boxes = [b for r in cfg["regions"] for b in r["bboxes"]]
        probe_names = {p for rs in (closures, fees) for r in rs for p in (r.get("selector") or {}).get("probes", [])}
        osm = osm_mod.load(a.pbf, boxes, probe_names, name_keys=section_keys(closures + fees), include=cfg.get("include") or [])
    t = time.time()
    areas = marked_only_areas(a.pbf)
    log(f"marked-only areas: {time.time() - t:.0f} s")
    net = Network(osm, areas)
    rule_ways = None
    if not a.no_rules:
        from .graph import Graph

        t = time.time()
        cm = RuleMatcher(closures, osm.probes, Graph(osm, cfg.get("walk_cost")), osm.named, osm.guideposts)
        rule_ways = closure_ways(osm, cm)
        log(f"closure rules on {len(rule_ways)} ways, {time.time() - t:.0f} s")
    idx = OsmIndex(osm)
    dem = Dem(a.dem) if a.dem else None
    only = {s for s in a.only.split(",") if s}
    lst = json.load(open(Path(a.trips) / "list.json"))["trips"]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    stats = []
    t = time.time()
    for tr in lst:
        if tr.get("variant_of") or (only and tr["slug"] not in only):
            continue
        full = json.load(open(Path(a.trips) / f"{tr['slug']}.json"))
        d = build_place(net, idx, full, dem, rule_ways)
        if d is None:
            log(f"{tr['slug']}: no paths")
            continue
        s = json.dumps(d, separators=(",", ":"), ensure_ascii=False)
        (out / f"{tr['slug']}.json").write_text(s)
        stats.append((tr["slug"], len(s), len(d["nodes"]), len(d["edges"]), len(d["parks"]), len(d["stops"]), len(d["pts"])))
    log(f"{len(stats)} places in {time.time() - t:.0f} s")
    json.dump(stats, open(out / "_stats.json", "w"))


if __name__ == "__main__":
    main()
