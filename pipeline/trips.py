"""Turn OSM data into trips: destination x trailhead pairs, walked there and back."""

import math
import os
import re
import sys
from dataclasses import dataclass, field

import numpy as np
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from . import names
from . import osm as osm_mod
from .beside import MarkedLines
from .geo import LocalProjection, ascent_descent, colour_runs, din33466_minutes, haversine, rdp_indices, resample, round_up_15, slugify

COLOUR_ORDER = ["red", "blue", "green", "yellow", "black"]
COLOUR_SK = {"red": "červenej", "blue": "modrej", "green": "zelenej", "yellow": "žltej", "black": "čiernej"}
KIND_BONUS = {"hrad": 30, "pleso": 30, "vodopad": 25, "jaskyna": 25, "roklina": 28, "chata": 20, "vyhliadka": 18, "vrchol": 12, "ine": 15}
GENERIC_NAMES = {"jazero", "vyhliadka", "výhľad", "rozhľadňa", "altánok", "vyhliadkové miesto", "chata", "hrad", "pleso"}
APPROACH_M_PER_MIN = 4000 / 60 / 1.25  # lib/dayPlan.ts: the walk to the trail at the page's pace


def approach_min(walk_m):
    """lib/dayPlan.ts approachMin: minutes the page adds for the walk from the car park or stop (one way)."""
    if walk_m < 150:
        return 0
    return math.ceil(walk_m / APPROACH_M_PER_MIN / 5) * 5


def fit_walk_cap(trip, cap, metres=lambda p: p["walk_m"]):
    """The page shows trail time plus the walk from the first car park or the stop, both ways: keep that
    within `cap` minutes. Returns why the trip fails by car (it is not kept), or None. Stops that make
    it too long are dropped from `transit` / `transit_alternatives` (in place); a trip with no car park
    and no stop that fits returns a reason too. `metres` gives a spot's walk (straight line at build time,
    along paths once walks.add has run)."""
    def total(p):
        return trip["duration_min"] + 2 * approach_min(metres(p))
    if trip.get("parking") and total(trip["parking"]) > cap:
        return "too long with the walk from the car park"
    # Keep the stops' order: the home list and the trip page pick the stop by where its walk meets the trail
    # (scripts/list-joins.ts, lib/data.ts nearestStop), which a re-sort by walk length would contradict.
    stops = [s for s in [trip.get("transit"), *(trip.get("transit_alternatives") or [])] if s]
    fit = [s for s in stops if total(s) <= cap]
    trip["transit"] = fit[0] if fit else None
    trip["transit_alternatives"] = fit[1:]
    if stops and not fit and not trip.get("parking"):
        return "too long with the walk from the stop"
    return None


CAR_ROAD_KINDS = ("tertiary", "minor", "street", "service")  # pipeline/osm.py road_class, open to cars
ROUTE_LIMIT = 18000  # weighted metres one way, generous; time limits are applied afterwards
PENDING = "__pending__"  # slug of a route until it is known whether it is the main one
TOWN_STREETS = {"residential", "living_street", "pedestrian"}  # their density marks a built-up area
TOWN_GOALS = {"hrad", "vrchol", "jaskyna", "vodopad"}  # worth a walk even when in a built-up area (a castle above a town)
CITY_CORE_M = 2500  # around the centre of a big city (Bratislava, Košice) every goal is a city sight, not a trip
CITY_CORE_POP = 200_000
# Main routes (Peter 16 Dec 2026): at most 3 per place, by popularity, then straight vs loop, then bus.
SPUR_OK_KINDS = {"vrchol", "vyhliadka", "veza"}  # a dead end out to the goal and back is worth it only here
STRAIGHT_FIRST_KINDS = {"hrad", "jaskyna", "veza"}  # route 1 = straight there and back, route 2 = loop past sights
POI_POP = {"hrad": 30, "vodopad": 25, "pleso": 25, "jaskyna": 25, "vyhliadka": 25, "veza": 25, "vrchol": 20,
           "chata": 20, "obcerstvenie": 20, "roklina": 20, "utulna": 8, "ine": 10}
MAIN_WHY = {  # Slovak reason under each main route (English lines in lib/en.ts)
    "tam-a-spat": "Najpriamejšie k cieľu",
    "okruh": "Okruh popri tom najlepšom v okolí",
    "bus": "Dá sa autobusom či vlakom",
    "kombinacia": "Aj s ďalším miestom cestou",
}
FAMOUS = 6  # Wikipedia languages with an article: a place known well beyond its valley
DISTINCT_GOALS = {"vodopad", "pleso", "jaskyna", "hrad", "roklina"}  # two of these near each other are two goals
GORGE_VALLEY_FAME = 3
GORGE_TOP_MAX_ELE = 1300  # m; a valley reaching higher is a mountain valley  # a plain "dolina" counts as a gorge when this many Wikipedias have it
SHORT_LABEL = "Krátko od auta"  # a car park by the goal: look round the castle, no hike
# Peter 10 Dec 2026: a short visit only where the place itself fills an hour or two (castle grounds, a cave tour).
# A waterfall, viewpoint or lake seen in 15 minutes is not a day out, so those keep only real walks.
SHORT_KINDS = {"hrad", "jaskyna"}
# Never a "small sight" for the temporary far-sight walk (C283): a peak or a hut is the hike itself.
FAR_SKIP_KINDS = {"vrchol", "chata"}
# the walk is the trip: a peak, a hut, a gorge (Prielom Hornádu) keep their hike as the main route (trip audit A)
LONE_SKIP_KINDS = FAR_SKIP_KINDS | {"roklina"}
# goals you climb to: a main route that starts well above one is odd (trip audit B)
DOWNHILL_ODD_KINDS = {"vrchol", "vyhliadka", "hrad"}
# Park near the top and walk round it (C269, Peter 9 Dec 2026: testers like parking at Kamzík's top and walking
# about there more than going up and back): a loop from a car park by the goal, past it and back to the car.
LOOP_LABEL = "Prechádzka hore"
LOOP_KINDS = {"vrchol", "vyhliadka", "chata", "hrad"}
# Ways you stroll on: a loop must keep mostly to these (no village streets or roads with cars).
AROUND_OK = {None, "closed", "sidewalk"}  # what counts as a walk on the walk round a place: no forest or car roads
# Points for a sight the walk round a place passes (on top of how known it is)
POI_POINTS = {"vyhliadka": 4, "vodopad": 4, "pleso": 4, "hrad": 4, "jaskyna": 3, "vrchol": 3, "roklina": 3, "chata": 2, "ine": 2}
STROLL_HIGHWAYS = {"path", "footway", "steps", "track", "bridleway", "pedestrian", "cycleway"}
DETOUR_KINDS = {"vyhliadka", "hrad", "chata", "obcerstvenie"}  # worth a side trip; springs and playgrounds are not
VIEW_KINDS = {"vyhliadka", "hrad"}
DETOUR_SNAP_M = 300  # a side-trip sight this far from any way still counts, walked cross-country
OFF_PATH = 1.5  # cross-country metres count this much more than a path
VERY_FAMOUS = 12  # every Tatra peak has a few (Polish, German); this many is a household name
# The marked trail often stops short of the goal: the castle gate is up a plain path, the summit a few
# steps off the ridge trail (Trenčiansky hrad's main route ended 135 m below the castle, Peter 6 Dec 2026).
# Each route then walks on, over any path or road, to the way nearest the goal (TripBuilder.to_goal).
GOAL_REACHED_M = 30  # this close to the mapped goal is there
GOAL_GAIN_M = 20  # the last steps must bring you at least this much closer
GOAL_TAIL_MAX_M = 700  # and be at most this long ...
GOAL_TAIL_FACTOR = 3.0  # ... and at most this many times the straight-line gap (no long way round to the far side)
# A castle sits on its hill behind walls: the way in zigzags up through the gates (Trenčiansky hrad: 135 m
# in a straight line, 517 m on foot from where the marked trail stops), so it may always take this much.
GOAL_TAIL_CASTLE_M = 600
GOAL_TAIL_SKIP = {"pleso"}
MARKED_ONLY_SNAP_KINDS = {"vrchol", "chata", "vyhliadka"}  # goals you reach, not see (candidates); tarns: _other_lake_nearer
LAKE_NEARER_M = 100  # see _other_lake_nearer
REMAP_M = 300  # a place mapped again under a new OSM id keeps last week's address within this distance (_remapped_slug)
PAID_TAGS = {"access=customers", "fee=yes"}  # a way only for paying visitors  # a lake is reached at its shore; its mapped point is the middle of the water
SHORT_MAIN_KINDS = {"hrad", "jaskyna"}  # a show cave or castle: people drive to it, so the car-park visit can be the main route
# A car park whose OSM name says nothing ("Parkovisko", "TANAP parking", "P") names no start: it is treated as unnamed.
GENERIC_PARKING = re.compile(
    r"^\s*(?:(?:tanap|platené|bezplatné|verejné|hlavné|veľké|malé|horné|dolné)\s+)?(?:parkovisko|parking|p)"
    r"(?:\s+(?:tanap|zadarmo|pre návštevníkov))?\s*$", re.I)
# A short visit's car park, by what you came to see (Peter, 7 Nov 2026: name the car park, not a bare "Parkovisko").
KIND_PARKING = {"hrad": "Parkovisko pod hradom", "jaskyna": "Parkovisko pri jaskyni", "vodopad": "Parkovisko pri vodopáde",
                "pleso": "Parkovisko pri plese", "vyhliadka": "Parkovisko pod vyhliadkou"}


def is_generic_parking(name):
    """True for no name or a name that only says "car park" ("Parkovisko", "TANAP parking")."""
    return not (name or "").strip() or bool(GENERIC_PARKING.match(name))
# A guidepost named for a junction or a walking time ("Odbočka na Urpín, vyhliadku", "Rázcestie Šindľovec",
# "Hradište pod Vrátnom, rázc.", "Suchý vrch, odb. na vyhliadku", "Skalka, križ. S - J okruh", "Vyhliadka 8 min.",
# "Dva stromy 35'") says where
# a path forks, not where people start: such a start is labelled by what is round it (start_label).
JUNCTION_NAME = re.compile(r"\b(rázcestie|rázc\b\.?|odbočka|odb\.|križ\.)|\d+\s?min\.?\s*$|\d+['\u2019\u2032]\s*$", re.I)


@dataclass
class Start:
    name: str
    lat: float
    lon: float
    ele: float | None
    osm: str | None
    node: int
    parking: list = field(default_factory=list)  # (walk_m, Feature)
    stops: list = field(default_factory=list)
    guidepost: str | None = None  # the guidepost's own name, when `name` is a label made from what is round it


def is_junction_name(name):
    return not name or not name.strip() or bool(JUNCTION_NAME.search(name))


def start_label(parking, stops, places, parking_m=250, stop_m=150, place_m=800, fallback_m=12000):
    """A start's name when its guidepost is only a junction: the nearest of a named car park, a bus or
    rail stop within `stop_m`, or a place (village, town) within `place_m`. Each list holds
    (distance_m, Feature), nearest first. A last resort names the nearest place at any distance up
    to `fallback_m` (12 km) ("Tokaríny, okolie"), else a plain "Turistický chodník"."""
    found = []
    for d, f in parking:
        nm = (f.name or "").strip()
        if d <= parking_m and re.search(r"[^\W\d_]{3,}", nm) and not is_junction_name(nm) and not is_generic_parking(nm):
            found.append((d, nm if "park" in names.fold(nm) else f"{nm}, parkovisko"))
    for d, f in stops:
        nm = (f.name or "").strip()
        if d <= stop_m and nm and not is_junction_name(nm):
            rail = f.tags.get("_mode") == "vlak" and not re.search(r"stani|zel|zast", names.fold(nm))
            found.append((d, f"{nm}, stanica" if rail else nm))
    places = [(d, f) for d, f in places if f.name and not is_junction_name(f.name)]
    for d, f in places:
        if d <= place_m:
            found.append((d, f.name))
    if found:
        return min(found, key=lambda x: x[0])[1]
    near = next(((d, f) for d, f in places if d <= fallback_m), None)
    return f"{near[1].name}, okolie" if near else "Turistický chodník"


@dataclass
class Candidate:
    kind: str
    feature: object
    region: dict
    node: int
    score: float
    limits: dict | None = None  # per-place limits from the config `include:` list
    included: bool = False  # hand-picked in `include:`: skips the fame and valley checks


KX_48 = 111_195.0 * math.cos(math.radians(48.7))  # metres per degree of longitude across Slovakia


def _drawn_lobes(path):
    """_figure8 on the line the map draws ([lon, lat, ...] points): it can cross where the graph walk only touched."""
    import shapely
    p = np.asarray([[q[0], q[1]] for q in path], float)
    if len(p) < 5:
        return 0.0
    xy = np.column_stack([p[:, 0] * 111320 * np.cos(np.radians(p[:, 1].mean())), p[:, 1] * 110540])
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    total = float(cum[-1]) or 1.0
    segs = shapely.linestrings(np.stack([xy[:-1], xy[1:]], axis=1))
    a, b = shapely.STRtree(segs).query(segs, predicate="crosses")
    worst = 0.0
    for i, j in zip(a, b):
        if j > i + 1:
            inner = float(cum[j] - cum[i]) / total
            worst = max(worst, min(inner, 1 - inner))
    return worst


def _unspike(path, keep):
    """The walk without dead ends walked out and straight back (a, b, a -> a), except to keep (the goal):
    out to a sight 40 m off the path and back reads on the map as a route going both ways (Peter 12 Dec 2026,
    Kamzík: "arrows both ways"). The sight stays near the walk."""
    out = []
    for n in path:
        if len(out) >= 2 and out[-2] == n and out[-1] != keep:
            out.pop()
        else:
            out.append(n)
    return out


class TripBuilder:
    def __init__(self, cfg, osm, graph, dem, closures, fees, slugs, sitelinks=None, log=print, car_ok=None):
        self.cfg = cfg
        self.t = cfg["trips"]
        self.osm = osm
        self.g = graph
        self.dem = dem
        self.closures = closures
        self.fees = fees
        self.slugs = slugs  # key -> slug, updated in place
        self.sitelinks = sitelinks or {}
        self.log = log
        self.car_ok = car_ok  # parking -> bool, True when a car can reach it (OSRM); None = no check
        self.proj = LocalProjection()
        # Hand-picked trips keep their own slugs; no generated trip may take one.
        self.used_slugs = {p["slug"] for p in cfg.get("pinned", [])}
        self.report = dict(rejected={}, regression=[], regions={}, watch={})
        self._tails = {}  # (trail end, goal node) -> the last steps to the goal (to_goal)
        # Well-known places (config `watch`): the report says what became of each one.
        self.watch = {names.fold(n): n for n in cfg.get("watch", [])}
        self.report["watch_names"] = list(cfg.get("watch", []))
        # Places whose main route is a named start (config `main_start:`): destination osm id -> start guidepost osm id.
        self.main_start = {e["dest"]: e["start"] for e in cfg.get("main_start") or []}
        self._village_names = None
        self._current = None  # name of the destination being built, for _reject

        def tree(feats):
            if not feats:
                return None
            return cKDTree(self.proj.xy([f.lat for f in feats], [f.lon for f in feats]))

        self.parking_tree = tree(osm.parking)
        self.stop_tree = tree(osm.stops)
        self.trailhead_tree = tree(getattr(osm, "trailheads", []))
        self.poi_feats = [f for _, f in osm.pois]
        self.poi_kinds = [k for k, _ in osm.pois]
        self._poi_feat = {f.osm: f for _, f in osm.pois}
        self._place_costs = {}
        self.poi_tree = tree(self.poi_feats)
        self.place_tree = tree(getattr(osm, "places", []))
        self.town_cells = self._town_cells()
        # marked routes through each graph node: a start where several trails meet is a known one
        self.node_routes = {}
        for w in graph.ways:
            if w.routes:
                for i in np.searchsorted(graph.node_ids, w.nodes):
                    self.node_routes.setdefault(int(i), set()).update(w.routes)
        # every marked way, walked or not: a pavement beside one takes its marking (make_trip)
        self.marked_lines = MarkedLines(
            [(w.lats, w.lons, self._colour(w)) for w in graph.ways if w.routes]
            + [(lats, lons, self._routes_colour(r)) for lats, lons, r in getattr(osm, "marked_lines", [])],
            self.proj)

    # ----------------------------------------------------------- helpers --
    def _town_cells(self):
        """Grid cells dense with town streets: a built-up area, where a walk is a city walk."""
        size = self.t.get("town_cell_m", 250)
        street = {}
        for w in self.g.ways:
            if w.highway not in TOWN_STREETS or len(w.lats) < 2:
                continue
            xy = self.proj.xy(w.lats, w.lons)
            seg = np.hypot(*np.diff(xy, axis=0).T)
            for c, L in zip(map(tuple, ((xy[:-1] + xy[1:]) / 2 // size).astype(int)), seg):
                street[c] = street.get(c, 0.0) + float(L)
        vals = np.array(list(street.values())) if street else np.zeros(1)
        self.log(f"town streets: {len(street)} cells, metres per cell p50/p90/p99/max "
                 f"{np.percentile(vals, [50, 90, 99]).round().tolist()} / {vals.max():.0f}; "
                 f">=800: {(vals >= 800).sum()}, >=1500: {(vals >= 1500).sum()}")
        return {c for c, L in street.items() if L >= self.t.get("town_street_m", 700)}

    def _in_town(self, lat, lon):
        """In a built-up area: its own square is, or most squares around it are (a bridge, a square)."""
        size = self.t.get("town_cell_m", 250)
        x, y = (self.proj.xy([lat], [lon])[0] // size).astype(int)
        around = sum((x + dx, y + dy) in self.town_cells for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        return (x, y) in self.town_cells or around >= 4

    def _city_core(self, lat, lon):
        return any(
            f.tags.get("place") == "city" and _population(f.tags) >= CITY_CORE_POP
            and haversine(lat, lon, f.lat, f.lon) < CITY_CORE_M
            for f in self.osm.towns
        )

    def city_walk(self, path, dest, lim):
        """How much of a walk runs through a town, and whether that is too much: this site is
        for getting into nature, not touring a town. Returns (metres, verdict): "hard" when the
        walk runs long through a built-up area (never kept), "soft" when village or town
        streets are a big part of the way to a goal in nature (kept only when no start out of
        town is about as quick), else None. A goal in town (a castle above it) gets only the
        hard check."""
        if len(path) < 2 or lim.get("allow_city"):
            # A hand-picked place in town (`include:` limits allow_city): its streets are the way there.
            return 0.0, None
        g = self.g
        idx = g.edges(path)
        size = self.t.get("town_cell_m", 250)
        xy = self.proj.xy(g.lat[path], g.lon[path])
        cells = [tuple(c) for c in ((xy[:-1] + xy[1:]) / 2 // size).astype(int)]
        lens = g.edge_len[idx]
        dense = float(sum(L for c, L in zip(cells, lens) if c in self.town_cells))
        one_way = float(lens.sum())
        if dense > lim.get("town_walk_max_m", 1500) or (dense > 800 and dense > 0.5 * one_way):
            return dense, "hard"
        streets = float(sum(L for c, L, w in zip(cells, lens, g.edge_way[idx])
                            if c in self.town_cells or g.ways[w].highway in TOWN_STREETS))
        if self._in_town(dest["lat"], dest["lon"]):
            return streets, None
        if streets > lim.get("town_walk_free_m", 1000) and streets > lim.get("town_walk_share", 0.35) * one_way:
            return streets, "soft"
        return streets, None

    def in_country(self, lat, lon):
        if self.osm.border is None:
            return True
        from shapely.geometry import Point

        return self.osm.border.contains(Point(lon, lat))

    def region_of(self, lat, lon):
        for r in self.cfg["regions"]:
            if any(w <= lon <= e and s <= lat <= n for w, s, e, n in r["bboxes"]):
                return r
        return None

    def _near(self, tree, feats, lat, lon, radius):
        if tree is None:
            return []
        p = self.proj.xy([lat], [lon])[0]
        idx = tree.query_ball_point(p, radius)
        out = [(float(haversine(lat, lon, feats[i].lat, feats[i].lon)), feats[i]) for i in idx]
        return sorted(out, key=lambda x: x[0])

    def make_start(self, name, lat, lon, ele, osm_ref, node):
        st = Start(name, lat, lon, ele, osm_ref, node)
        st.parking = self._near(self.parking_tree, self.osm.parking, lat, lon, self.t["parking_max_m"])
        if self.car_ok:
            st.parking = [(d, f) for d, f in st.parking if self.car_ok(f)]
        st.parking = self._rank_parks(st.parking, self.t.get("public_parking_slack_m", 300))
        st.parking = self._nearest_on_foot(st.parking, node)
        stops = self._near(self.stop_tree, self.osm.stops, lat, lon, self.t["train_max_m"])
        st.stops = [
            (d, f) for d, f in stops
            if d <= (self.t["train_max_m"] if f.tags["_mode"] == "vlak" else self.t["bus_stop_max_m"])
        ]
        return st

    def start_label(self, st):
        """Name for a start whose guidepost is a junction label (see start_label())."""
        t = self.t
        places = self._near(self.place_tree, getattr(self.osm, "places", []), st.lat, st.lon, 12000)
        return start_label(st.parking, st.stops, places, t.get("start_label_parking_m", 250),
                           t.get("start_label_stop_m", 150), t.get("start_label_place_m", 800))

    # -------------------------------------------------------- trailheads --
    def trailheads(self):
        out = {}
        skip = set(self.t.get("exclude_starts", []))
        for f in self.osm.guideposts:
            if f.name in skip or (f.name and re.fullmatch(r"[\d\s,.]+m?(\s*n\.\s*m\.)?", f.name)):
                continue  # excluded, or named only by its elevation ("829 m")
            if not f.name or not self.in_country(f.lat, f.lon):
                continue
            node = self.g.snap(f.lat, f.lon, 60)
            if node is None or node in out:
                continue
            st = self.make_start(f.name, f.lat, f.lon, _num(f.tags.get("ele")), f.osm, node)
            hand = (self.cfg.get("start_names") or {}).get(f.osm)
            if hand or is_junction_name(f.name):
                st.guidepost = f.name
                # hand-kept name first (config `start_names:`): the nearest village in a straight line
                # can lie in the next valley, with no road to this start; it also renames a guidepost whose own
                # name means nothing to someone driving there ("Nad bytom" at Tri Studničky)
                st.name = hand or self.start_label(st)
                self.report.setdefault("start_labels", {})[f.osm] = (f.name, st.name)
            near_stop = any(d <= self.t["trailhead_needs_stop_max_m"] for d, _ in st.stops)
            if self.t.get("park_starts") and not near_stop and any(
                    self._public_score(pf) >= self.t.get("park_start_min_score", 0) for _, pf in st.parking):
                continue  # its car park is a start of its own (below): the route walks through this guidepost
            if st.parking or near_stop:
                out[node] = st
        if self.t.get("park_starts"):
            self._park_starts(out)
        self.log(f"trailheads with parking or a stop: {len(out)}")
        return out

    def _park_starts(self, out):
        """Every car park people can use is a start of its own (Peter 12 Dec 2026: "the start is the parking spot
        basically", not a guidepost picked off the map with a fixed walk to it from the car park). A guidepost with a
        car park near it is no longer a start; the route from the car park walks through it when that is the way."""
        n = 0
        guides = [f for f in self.osm.guideposts if f.name]
        gtree = cKDTree(self.proj.xy([f.lat for f in guides], [f.lon for f in guides])) if guides else None
        for f in self.osm.parking:
            if not self.in_country(f.lat, f.lon) or (self.car_ok and not self.car_ok(f)):
                continue
            if self._public_score(f) < self.t.get("park_start_min_score", 0):
                continue
            node = self.g.snap(f.lat, f.lon, self.t.get("park_start_snap_m", 120))
            if node is None or node in out:
                continue
            name = f.name if f.name and not is_generic_parking(f.name) and not is_junction_name(f.name) else None
            ele = None
            if gtree is not None:
                near = self._near(gtree, guides, f.lat, f.lon, self.t.get("park_start_guide_m", 250))
                # The guidepost by the car park gives its height (where there is no height model) and its name.
                ele = next((_num(g.tags.get("ele")) for _, g in near if g.tags.get("ele")), None)
                near = [g for _, g in near if not is_junction_name(g.name)]
                if name is None:
                    name = near[0].name if near else None
            st = self.make_start(name or "", f.lat, f.lon, ele, f.osm, node)
            st.parking = [(0.0, f)] + [p for p in st.parking if p[1] is not f]
            if getattr(self, "_top_now", None):
                # From the top only the car parks up there that people plan round: not a few spaces by the road
                # (Peter 18 Dec 2026: "a small 6-spot random one"), not a tower's or a guests' one. A walk found
                # from a tiny one shows the big one next to it.
                def big(q):
                    cap = _cars(q) if q.tags.get("capacity") else None
                    return (cap is None or cap >= self.t.get("top_min_cars", 10)) and self._public_score(q) > 0
                ok = [q for _, q in self._top_now if big(q)]
                if ok:
                    if not big(f):
                        near_ = [q for q in ok if haversine(f.lat, f.lon, q.lat, q.lon) <= 150]
                        if near_:
                            st.parking = [(0.0, near_[0])] + [p for p in st.parking if p[1] is not near_[0]]
                    keep_ = {id(q) for q in ok}
                    st.parking = [p for p in st.parking if id(p[1]) in keep_]
            if not name:
                st.name = self.start_label(st)
            out[node] = st
            n += 1
        self.log(f"car parks as starts: {n}")

    # ------------------------------------------------------ destinations --
    def candidates(self):
        out = []
        goals = {f.osm: (kind, f) for kind, f in self.osm.destinations}
        hand = {}  # osm ref -> its entry in the config `include:` list
        for e in self.cfg.get("include") or []:
            f = getattr(self.osm, "included", {}).get(e["osm"])
            if f is None:
                self.log(f"include: {e['osm']} not found in the OSM data (outside the regions, or deleted)")
                self.report.setdefault("include_missing", []).append(e["osm"])
                continue
            goals[f.osm] = (e["kind"], f)
            hand[f.osm] = e
        for kind, f in goals.values():
            self._note(f.name, f"found in OSM as {kind} ({f.osm}, Wikipedia in {self.fame(f)} languages)")
            if f.name.strip().lower() in GENERIC_NAMES or names.is_junk(f.name):
                continue
            if names.is_foreign(f.name, f.tags):
                self.report.setdefault("foreign", []).append(f.name)
                continue
            region = self.region_of(f.lat, f.lon)
            if region is None or not self.in_country(f.lat, f.lon):
                self._note(f.name, "outside Slovakia or every region")
                continue
            e = hand.get(f.osm)
            top = self._gorge_top(f) if f.tags.get("_ends") else None
            if e is None and kind == "roklina" and not osm_mod.GORGE_WORDS.search(f.name) and (
                    (top or 0) > GORGE_TOP_MAX_ELE
                    or self.fame(f) < (GORGE_VALLEY_FAME if "dolin" in f.name.lower() else 2)):
                # a high-mountain valley is a glacial one (Velická dolina, Meďodoly), not a gorge; lower down
                # only the known gorge-like ones (Suchá Belá, Sokolia dolina, Prosiecka dolina)
                self._note(f.name, "left out: a valley, not a known gorge")
                continue
            if e is None and kind == "ine" and self.fame(f) < 2:
                self._note(f.name, "left out: a sight not known enough")
                continue
            # A castle, waterfall or lake is a sight you see from the trail; a peak you stand on.
            snap_m = self.t["destination_snap_m"] if kind in ("vrchol", "vyhliadka") else self.t.get("sight_snap_m", 350)
            # A hand-picked show cave or castle with `limits: {snap_any: true}` sits by a road or a plain path, not
            # on a marked trail (Demänovská ľadová jaskyňa, Važecká jaskyňa: Peter 23 Dec 2026, trip audit C)
            any_path = bool(e and (e.get("limits") or {}).get("snap_any"))
            if kind in MARKED_ONLY_SNAP_KINDS and self.g.marked_only_at(f.lat, f.lon):
                # Where walkers keep to marked trails, a goal you stand at must be by one: a tarn 350 m off the trail
                # is not reached (Kvetnicové pleso ended at Velické pleso, report 48 B8). A waterfall is still seen
                # from the trail (Kmeťov vodopád).
                snap_m = min(snap_m, self.t.get("marked_only_snap_m", 150))
            node = self.g.snap(f.lat, f.lon, snap_m, marked_only=not any_path)
            if node is None:
                self._note(f.name, f"no marked trail within {snap_m} m")
                continue
            if kind == "pleso" and self.g.marked_only_at(f.lat, f.lon) and self._other_lake_nearer(f, node):
                # A tarn's mapped point is the middle of the water, so a big one sits well off the trail on its shore
                # (Veľké Hincovo pleso). But where the trail comes nearer another tarn, it leads there instead
                # (Kvetnicové pleso ended at Velické pleso, report 48 B8).
                self._note(f.name, "left out: the nearest marked trail leads to another tarn")
                continue
            lims = {**(self.cfg.get("place_limits") or {}).get(f.osm, {}), **((e or {}).get("limits") or {})}
            out.append(Candidate(kind, f, region, node, self.score(kind, f), lims or None, e is not None))
        out.sort(key=lambda c: -c.score)
        self._famous_first(out)
        self.log(f"destination candidates near marked trails: {len(out)}")
        return out

    def _gorge_top(self, f):
        """A gorge is walked up: its goal is the upper end, where the ladders and falls are behind you.
        Returns the height of its upper end (None without elevation data)."""
        ends = list(f.tags["_ends"])
        top = None
        if self.dem:
            ele = self.dem.sample(np.array([e[0] for e in ends]), np.array([e[1] for e in ends]))
            if np.isfinite(ele).all():
                ends = [ends[i] for i in np.argsort(-ele)]
                top = float(ele.max())
        for lat, lon in ends:
            if self.g.snap(lat, lon, self.t.get("sight_snap_m", 350), marked_only=True) is not None:
                f.lat, f.lon = lat, lon
                break
        return top

    def fame(self, f):
        """How widely known a place is: Wikipedia languages that have an article on it."""
        return self.sitelinks.get(f.tags.get("wikidata"), 0) + (1 if f.tags.get("wikipedia") else 0)

    def _famous_first(self, cands):
        """Among places close together (a hut at a tarn, peaks on one ridge), the one people know
        is built first, so it is the one that stays: Téryho chata, not Malé Spišské pleso."""
        r = self.t.get("same_walk_m", 1500)
        order = sorted(range(len(cands)), key=lambda i: (-self.fame(cands[i].feature), -cands[i].score))
        for i in order:
            a = cands[i]
            fa = self.fame(a.feature)
            if fa < FAMOUS:
                break
            for b in cands:
                if (b is not a and b.score >= a.score and fa > 2 * self.fame(b.feature)
                        and haversine(a.feature.lat, a.feature.lon, b.feature.lat, b.feature.lon) < r):
                    a.score = b.score + 0.01
        # Parts of one gorge (Dolné Diery, Horné Diery): the one with the article, or else the one mapped as
        # the attraction, is the goal (Jánošíkove diery).
        def _known(c):
            return self.fame(c.feature), c.feature.tags.get("tourism") == "attraction"

        for a in cands:
            if a.kind != "roklina":
                continue
            for b in cands:
                if (b is not a and b.kind == "roklina" and b.score >= a.score and _known(a) > _known(b)
                        and haversine(a.feature.lat, a.feature.lon, b.feature.lat, b.feature.lon) < r):
                    a.score = b.score + 0.01
        # A hut by a tarn is the goal people name (Téryho chata, Zbojnícka chata), unless the hut
        # is named after the tarn (Chata pri Zelenom plese) or the tarn is better known (Skalnaté pleso).
        for a in cands:
            if a.kind != "chata" or "ples" in a.feature.name.lower():
                continue
            for b in cands:
                if (b.kind == "pleso" and b.score >= a.score and self.fame(a.feature) >= self.fame(b.feature)
                        and haversine(a.feature.lat, a.feature.lon, b.feature.lat, b.feature.lon) < self.t["dedupe_m"]):
                    a.score = b.score + 0.01
        cands.sort(key=lambda c: -c.score)

    def unused_famous(self, limit=250):
        """Well-known named places by a marked trail that no goal kind covers: what to add next."""
        out = []
        for f in getattr(self.osm, "others", []):
            if not self.region_of(f.lat, f.lon) or not self.in_country(f.lat, f.lon):
                continue
            if self.g.snap(f.lat, f.lon, 300, marked_only=True) is None:
                continue
            out.append((self.fame(f), f.name, osm_mod.main_tag(f.tags), self.region_of(f.lat, f.lon)["id"], f.osm))
        out.sort(key=lambda x: (-x[0], x[1]))
        return out[:limit]

    def _note(self, name, text):
        key = names.fold(name)
        if key in self.watch:
            self.report["watch"].setdefault(self.watch[key], []).append(text)

    def score(self, kind, f):
        t = f.tags
        s = KIND_BONUS.get(kind, 0)
        if t.get("wikipedia"):
            s += 15
        if t.get("wikidata"):
            s += 5
            s += min(30, 3 * self.sitelinks.get(t["wikidata"], 0))
        ele = _num(t.get("ele"))
        if kind == "vrchol" and ele:
            s += min(20, ele / 125)
        if "rozhľadň" in f.name.lower() or t.get("tower:type") == "observation":
            s += 10
        return s

    # ------------------------------------------------------------ build --
    def build(self):
        ths = self.trailheads()
        th_nodes = np.array(sorted(ths), dtype=np.int64)
        trips = []
        variants = []  # other routes to a trip's destination; not on the home list
        taken = []  # (region id, lat, lon, name, kind)

        for p in self.cfg.get("pinned", []):
            trip = self.build_pinned(p, ths, th_nodes)
            if trip:
                others = trip.pop("_others")
                trips.append(trip)
                variants += self._finish_variants(trip, others)
                taken.append((trip["region"], trip["destination"]["location"]["lat"], trip["destination"]["location"]["lon"], trip["name"],
                              trip["destination"]["kind"]))

        by_region = {}
        cands = self.candidates()
        # Goals of this build by OSM id: a slug whose old id is among them stays with it (_remapped_slug).
        self._cand_keys = {c.feature.osm for c in cands if c.feature.osm}
        for c in cands:
            by_region.setdefault(c.region["id"], []).append(c)

        for region in self.cfg["regions"]:
            rid = region["id"]
            # Plain sights (a famous rock, Kláštorisko) come last: never instead of a peak, waterfall or
            # viewpoint at the same spot (Veža nad Skokom must not take Vodopád Skok's place).
            cands = sorted(by_region.get(rid, []), key=lambda c: c.kind == "ine")
            chosen = []
            fam_needed = self.t["min_family_per_region"]
            # No cap means every destination that makes a good trip (the full import).
            cap = region.get("max_trips") or float("inf")
            for c in cands:
                n_regular = len([x for x in chosen if not x.get("_extra")])
                n_family = len([x for x in chosen if x["family_friendly"]])
                if n_regular >= cap and n_family >= fam_needed:
                    break
                # One place, two goals: a hut at a tarn, a viewpoint on a peak. A waterfall below a
                # tarn is a place of its own (Vajanského vodopád).
                near = None if c.included else next((n for r, la, lo, n, k in taken
                             if r == rid and haversine(c.feature.lat, c.feature.lon, la, lo) < self.t["dedupe_m"]
                             and _same_goal(k, c.kind)), None)
                if near:
                    self._note(c.feature.name, f"left out: within {self.t['dedupe_m']} m of the trip to {near}")
                    continue
                self._current = c.feature.name
                trip = self.build_generated(c, ths, th_nodes)
                if not trip:
                    continue
                others = trip.pop("_others")
                same_start = [x for x in chosen if x["start"]["osm"] == trip["start"]["osm"]]
                watched = names.fold(c.feature.name) in self.watch
                if len(same_start) >= self.t["max_trips_per_start"] and self.fame(c.feature) < FAMOUS and not c.included and not watched:
                    self._reject("start already has enough trips")
                    continue
                # A peak with its own Wikipedia article is a goal of its own, even one ridge away (Ostrý Roháč), and so
                # is a watched well-known place (config `watch`: on marked trails only, Ostrý Roháč's walk from Zverovka
                # came within 10% of Plačlivé's, test rebuild 28 Dec 2026).
                if not c.included and self.fame(c.feature) < VERY_FAMOUS and not watched and any(
                        _same_goal(x["destination"]["kind"], c.kind)
                        and abs(x["distance_m"] - trip["distance_m"]) < 0.1 * trip["distance_m"]
                        and haversine(x["destination"]["location"]["lat"], x["destination"]["location"]["lon"],
                                      c.feature.lat, c.feature.lon) < self.t.get("same_walk_m", 1500) for x in same_start):
                    self._reject("almost the same walk as another trip")
                    continue
                if n_regular >= cap:
                    if not trip["family_friendly"]:
                        continue
                    trip["_extra"] = True
                chosen.append(trip)
                variants += self._finish_variants(trip, others)
                taken.append((rid, c.feature.lat, c.feature.lon, c.feature.name, c.kind))
                self._note(c.feature.name, f"trip {trip['slug']}")
            self.report["regions"][rid] = dict(candidates=len(cands), trips=len(chosen))
            self.log(f"{rid}: {len(chosen)} trips from {len(cands)} candidates")
            trips += chosen

        for t in trips:
            t.pop("_extra", None)
        trips, self.report["names"] = names.tidy(trips, names.Places(getattr(self.osm, "places", [])))
        for a, s, b, k, m in self.report["names"]["merged"]:
            self._note(a, f"merged into {k} ({m} m away, same name)")
        mains = {t["slug"] for t in trips}
        variants = [v for v in variants if v["variant_of"] in mains]
        self.report["unused"] = self.unused_famous()
        self._rank(trips)
        primary_rank = {t["slug"]: t["rank"] for t in trips}
        by_slug = {t["slug"]: t for t in trips}
        # "Cez Pajštún": the route passes another place people go to (a goal of a known trip).
        # Plain huts and viewpoints along the way are often cottages or nameless spots, so not those.
        goals = {t["destination"]["osm"]: t["destination"]["name"] for t in trips
                 if t["destination"]["osm"] and t["rank"] >= 40}
        via, by_place = {}, {}
        for v in variants:
            v.pop("_score", None)
            main = by_slug[v["variant_of"]]
            v["rank"] = primary_rank[v["variant_of"]]
            if not v["curated"]:
                v["name"] = main["name"]
            on_main = {p["osm"] for p in main["pois"]}
            hit = next((goals[p["osm"]] for p in v["pois"] if p["osm"] in goals and p["osm"] not in on_main
                        and goals[p["osm"]] != v["destination"]["name"] and len(goals[p["osm"]]) <= 26), None)
            if hit and names.fold(hit) not in names.fold(v["start"]["name"]):  # not "Cez Devín" from Devín
                via[v["slug"]] = hit
            by_place.setdefault(v["variant_of"], []).append(v)
        if self.t.get("main_routes_max"):
            keep = set()
            for slug, routes in by_place.items():
                kept = self.rank_mains(by_slug[slug], routes, via)
                keep |= {id(r) for r in kept}
                by_place[slug] = kept
                by_slug[slug]["route_count"] = 1 + len(kept)
            variants = [v for v in variants if id(v) in keep]
            by_place = {k: v for k, v in by_place.items() if v}
            for slug in mains - set(by_place):
                self.rank_mains(by_slug[slug], [], via)
                by_slug[slug].pop("route_count", None)
                if by_slug[slug].get("route_label") == "Hlavná cesta":
                    by_slug[slug].pop("route_label")
        for slug, routes in by_place.items():
            self.assign_labels(by_slug[slug], routes, via)
        start = lambda t: t["start"]["osm"] or t["start"]["name"]
        self.report["alternatives"] = sum(len(rs) + 1 - len({start(t) for t in rs + [by_slug[s]]}) for s, rs in by_place.items())
        self.report["variants"] = len(variants)
        self.report["detours"] = sum(self.add_detours(t) for t in trips + variants)
        for t in trips + variants:  # sights by how much people go for them (stops list on the trip page)
            for p in t["pois"]:
                if "pop" not in p:
                    f = self._poi_feat.get(p["osm"])
                    p["pop"] = self.poi_pop(p["kind"], f) if f is not None else 20
        return trips + variants

    def add_detours(self, trip):
        """Sights worth a short side trip: a viewpoint, castle, hut or food off the walk but within
        detour_max_min there and back. They join `pois` with `detour_min`; returns how many."""
        full = trip.pop("_full", None)
        lim = self.t.get("detour_max_min", 30)
        # A view or a castle is worth a steeper side trip than a buffet (Peter 2026-10-23).
        lims = {k: self.t.get("detour_view_max_min", lim) if k in VIEW_KINDS else lim for k in DETOUR_KINDS}
        lim = max(lims.values())
        if self.poi_tree is None or full is None or lim <= 0:
            return 0
        g = self.g
        on = {p["osm"] for p in trip["pois"]} | {trip["destination"]["osm"]}
        reach = lim / 60 * 4000 / 2  # metres one way at 4 km/h on the flat: the most a detour can be
        xy = g.proj.xy(g.lat[full], g.lon[full])
        hits = set()
        for lst in self.poi_tree.query_ball_point(xy, reach):
            hits.update(lst)
        cands = [i for i in sorted(hits)
                 if self.poi_kinds[i] in DETOUR_KINDS and self.poi_feats[i].osm not in on and self.poi_feats[i].name]
        if not cands:
            return 0
        dist, _, src = dijkstra(g.L, directed=True, indices=np.unique(np.asarray(full, np.int64)), limit=reach,
                                min_only=True, return_predecessors=True)
        path_tree = cKDTree(xy)
        found = []
        for i in cands:
            f, kind = self.poi_feats[i], self.poi_kinds[i]
            # Straight off the walk (a rock just off the path, a way the graph doesn't join up)...
            off, j = path_tree.query(self.proj.xy([f.lat], [f.lon])[0])
            best = (OFF_PATH * off, full[j]) if off <= DETOUR_SNAP_M else (np.inf, None)
            # ...or along the paths to the way nearest it, and the last bit cross-country.
            node = g.snap(f.lat, f.lon, DETOUR_SNAP_M)
            if node is not None and np.isfinite(dist[node]):
                d = dist[node] + OFF_PATH * haversine(f.lat, f.lon, g.lat[node], g.lon[node])
                if d < best[0]:
                    best = (d, src[node])
            d, start = best
            if not np.isfinite(d):
                continue
            climb = 0.0
            if self.dem:
                e = self.dem.sample(np.array([f.lat, g.lat[start]]), np.array([f.lon, g.lon[start]]))
                climb = abs(float(e[0] - e[1])) if np.isfinite(e).all() else 0.0
            minutes = din33466_minutes(2 * d, climb, climb)
            if minutes <= lims[kind]:
                found.append((minutes, dict(kind=kind, name=f.name, location=_loc(f.lat, f.lon), osm=f.osm,
                                            detour_min=max(5, int(round(minutes / 5)) * 5), **_food(kind, f))))
        found.sort(key=lambda x: x[0])
        trip["pois"] = trip["pois"] + [p for _, p in found[: self.t.get("detour_max", 6)]]
        return len(found[: self.t.get("detour_max", 6)])

    def _reject(self, why):
        self.report["rejected"][why] = self.report["rejected"].get(why, 0) + 1
        if self._current:
            self._note(self._current, f"left out: {why}")
        return None

    def build_generated(self, c, ths, th_nodes):
        """The main route to a destination, with the other routes to it under `_others`."""
        dest = dict(name=c.feature.name, kind=c.kind, lat=c.feature.lat, lon=c.feature.lon,
                    ele=_num(c.feature.tags.get("ele")), osm=c.feature.osm, tags=c.feature.tags)
        # A hand-picked place with `limits: {allow_city: true}` is kept in town (Bratislavský hrad, Peter 30 Nov 2026).
        city_ok = c.included and bool((c.limits or {}).get("allow_city"))
        if not city_ok and self._city_core(dest["lat"], dest["lon"]):
            # UFO, the castle, Slavín: you take the tram there, not a hiking trip.
            self.report.setdefault("town", []).append((dest["name"], c.kind, "city centre", "", 0))
            return self._reject("sight in a city centre")
        if not city_ok and c.kind not in TOWN_GOALS and self._in_town(dest["lat"], dest["lon"]):
            # A tower or viewpoint in a town is a sight you go straight to, not a trip (UFO).
            self.report.setdefault("town", []).append((dest["name"], c.kind, "in town", "", 0))
            return self._reject("sight in a town")
        routes, why = self.routes_to(c.node, dest, c.region, ths, th_nodes, limits=c.limits)
        if not routes and self.g.GT0 is not None:
            # Only roads lead there (Vlkolínec): path-first costs send the walk on long detours that fail the
            # time limits, so this place keeps the old costs (pipeline/config.yaml walk_cost).
            self.report.setdefault("plain_cost", []).append(dest["name"])
            routes, why = self.routes_to(c.node, dest, c.region, ths, th_nodes, limits=c.limits, plain=True)
        danger = self.t.get("danger_road_max_m")
        if danger and routes:
            # A walk along a road between villages with no pavement is no trip (Peter 14 Dec 2026: "get rid of the
            # problematic trips which are on dangerous roads"). _road counts there and back.
            way_m = lambda r: (r.get("_road") or {}).get("tertiary", 0) / (1 if r["route"] == "okruh" else 2)
            unsafe = [r for r in routes if way_m(r) > danger]
            if unsafe:
                self.report.setdefault("danger_road", []).extend(
                    (dest["name"], r["start"]["name"], int(way_m(r))) for r in unsafe)
                # Listed only until Peter picks which go (the first full run listed 72 routes, some on valley roads
                # people do walk, Brestová): the build log's "routes along roads between villages".
                if self.t.get("danger_road_drop"):
                    routes = [r for r in routes if way_m(r) <= danger]
                    if not routes:
                        return self._reject("only along a road between villages")
        village = self.t.get("minor_road_max_m")
        if village and len(routes) > 1:
            # Open village roads (unclassified) count too (report 48 B27, Peter 25 Dec 2026: the limit is set at the
            # joint rebuild): a route walking more than this one way on them goes when the place keeps another
            # route. A place only such roads reach keeps its route (listed in the report).
            minor_m = lambda r: (r.get("_road") or {}).get("minor", 0) / (1 if r["route"] == "okruh" else 2)
            ok = [r for r in routes if minor_m(r) <= village]
            if ok and len(ok) < len(routes):
                self.report.setdefault("village_road", []).extend(
                    (dest["name"], r["start"]["name"], int(minor_m(r))) for r in routes if minor_m(r) > village)
                routes = ok
        visit_only = False
        if not routes and c.kind in SHORT_MAIN_KINDS and self.capped_routes:
            # Every hike is over the 9-hour cap, but the visit from the car park by the castle or cave is a
            # trip of its own (Brazovica, Čonkavár, C106): keep that, without the hike.
            base = min(self.capped_routes, key=lambda r: r["duration_min"])
            short = self.short_visit(base, self.capped_routes, c.node, dest, c.region)
            if short:
                short["_known"] = base["_known"]
                routes, visit_only = [short], True
        if not routes:
            return self._reject(why)
        main = self._pick_main(routes, self.main_start.get(dest["osm"]))
        hike = main
        if c.kind in SHORT_MAIN_KINDS and main["start"]["osm"] != self.main_start.get(dest["osm"]):
            # A castle or show cave people drive to: the visit from the car park by it is the main route,
            # the hike stays as another route (Gombasecká jaskyňa came with a 9 km walk from the next village).
            # Not where config `main_start:` names the main route's start and that route exists (Bratislavský
            # hrad from Most SNP, Peter 1 Dec 2026): the car-park visit then stays one of the other routes.
            short = self.short_visit(main, routes, c.node, dest, c.region)
            if short:
                short["_known"] = main["_known"]
                routes = routes + [short]
                main = short
        st = main["start"]
        self._set_slug(main, self._slug(f"{dest['osm'] or dest['name']}|{st['osm'] or st['name']}", dest["name"],
                                        self._collision_tag(dest, c.region), where=(dest["lat"], dest["lon"])))
        main["_score"] = c.score
        others = [r for r in routes if r is not main]
        main["_others"] = [] if visit_only else others + self._alternatives_for(
            hike, [r for r in others if r is not hike], c.node, dest, c.region, routes, c.limits)
        main = self._short_main(main, dest, c.score)
        return self._place_loop(main, hike, c, dest)

    def poi_pop(self, kind, f):
        """How much people go for a sight, 0-100, from map signals until we have our own counts (Peter 16 Dec
        2026): its kind, Wikipedia articles on it, a name."""
        return int(min(100, 10 + POI_POP.get(kind, 5) + 12 * min(self.fame(f), 5) + (10 if f.name else 0)))

    def route_pop(self, r):
        """A route's pull: the sights it passes (best three), how much of it is marked trail, a car park."""
        pops = sorted((p.get("pop", 0) for p in r.get("pois", [])), reverse=True)[:3]
        return sum(pops) / 3 + 20 * (r.get("marked_share") or 0) + (10 if r.get("parking") else 0) + 3 * r.get("_known", 0)

    def _place_loop(self, main, hike, c, dest):
        """The loop past the sights near the place (place_walk) joins the place's routes. It becomes route 1 when
        it pulls more than the main route, or as much where a loop suits the place (not a castle, cave or tower,
        whose route 1 is straight there and back unless the loop clearly pulls more: Peter 16 Dec 2026, "routes
        which benefit more from a route, in that scenario 1 and 2 switch"). Not where config `main_start:` names
        the main route's start."""
        if not self.t.get("around_target_m"):
            return main
        lim = {**self.t, **(c.limits or {})}
        self._place_costs = {}  # searches shared by this place's two walks, dropped after
        loop = self.place_walk(hike, c.node, dest, c.region, lim)
        if loop is None:
            # The walk round the place came out only as a figure 8: the plain walk round the top takes its place
            # as route 1 where it is an outing of its own (Peter 16 Dec 2026, Skalka).
            top = [r for r in main.get("_others", []) if r.get("_loop") and r["duration_min"] >= self.t.get("short_main_min_min", 60)]
            if getattr(self, "_fig8_only", False) and top and not self.main_start.get(dest["osm"]) \
                    and dest["kind"] not in STRAIGHT_FIRST_KINDS and not main.get("_short"):
                best = max(top, key=lambda r: r["duration_min"])
                best["_others"] = [main] + [r for r in main.pop("_others") if r is not best]
                self._set_slug(best, main["slug"])
                self._set_slug(main, PENDING)
                best["_known"], best["_score"] = main.get("_known", 0), c.score
                best.pop("_loop", None)
                self.report.setdefault("fig8_top", []).append(dest["name"])
                return best
            return main
        loop.pop("_around", None)
        loop["_place"] = True
        # A second walk past other sights (another peak nearby: Peter 16 Dec 2026, Skalka) for route 3.
        seen = set(loop.get("_sights") or ())
        # It may run longer: route 3 is for a walking time 1 and 2 leave open.
        more = self.place_walk(hike, c.node, dest, c.region, {**lim, "around_max_min": self.t.get("third_max_min", 300)},
                               exclude=seen) if seen else None
        if more is not None and not self._distinct([loop], [more]):
            more = None
        if more is not None:
            more.pop("_around", None)
            more["_place"], more["_known"], more["_score"] = True, main.get("_known", 0), c.score
            self._set_slug(more, PENDING)
            main["_others"] = main["_others"] + [more]
        self._place_costs = {}
        loop["_known"], loop["_score"] = main.get("_known", 0), c.score
        for r in (main, loop):
            for p in r.get("pois", []):
                p["pop"] = self.poi_pop(p["kind"], self._poi_feat.get(p["osm"])) if p["osm"] in self._poi_feat else 20
        a, b = self.route_pop(main), self.route_pop(loop)
        # A walk round the top from the car park there is route 1 (Peter 18 Dec 2026: "park as close as possible, but
        # walk for as long as possible"), except at a castle, cave or tower, whose route 1 is straight there and back.
        top = loop.get("_top") and dest["kind"] not in STRAIGHT_FIRST_KINDS
        swap = not self.main_start.get(dest["osm"]) and (top or loop["duration_min"] >= self.t.get("around_main_min", 90) and (
            b >= 1.5 * a if dest["kind"] in STRAIGHT_FIRST_KINDS or main.get("_short") else b >= 0.8 * a))
        self.report.setdefault("place_loop", []).append((dest["name"], int(a), int(b), swap))
        if not swap:
            self._set_slug(loop, PENDING)
            main["_others"] = main["_others"] + [loop]
            return main
        loop["_others"] = [main] + main.pop("_others")
        self._set_slug(loop, main["slug"])  # the place keeps its address
        self._set_slug(main, PENDING)
        return loop

    def rank_mains(self, main, routes, via):
        """At most 3 main routes per place, in order (Peter 16 Dec 2026): route 1 is the place's main route; route 2
        the best-pulling other one, the loop past sights first for a castle, cave or tower; route 3 a bus route when
        1 and 2 have none, otherwise one that takes in another place on the way ("kombinacia"). Never filler.
        Sets main_rank, main_kind, main_why; returns the 0-2 other routes kept."""
        kind = lambda r: "okruh" if r["route"] == "okruh" else "tam-a-spat"
        for r in [main] + routes:
            for p in r.get("pois", []):
                if "pop" not in p:
                    f = self._poi_feat.get(p["osm"])
                    p["pop"] = self.poi_pop(p["kind"], f) if f is not None else 20
        main["main_rank"], main["main_kind"] = 1, kind(main)
        main["main_why"] = MAIN_WHY[main["main_kind"]]
        left = sorted(routes, key=lambda r: -self.route_pop(r))
        if not left:
            return []
        castle = main["destination"]["kind"] in STRAIGHT_FIRST_KINDS
        # Route 2: popularity, then the other shape of walk (a loop after a straight walk, and the other way round).
        two = max(left, key=lambda r: (self.route_pop(r) + (15 if kind(r) != kind(main) else 0)
                                        + (30 if castle and r.get("_place") else 0)))
        two["main_rank"], two["main_kind"] = 2, kind(two)
        two["main_why"] = MAIN_WHY[two["main_kind"]]
        left = [r for r in left if r is not two]
        kept = [two]
        bus = [r for r in left if r["transit"]]
        if not main["transit"] and not two["transit"] and bus:
            three = max(bus, key=self.route_pop)
            three["main_kind"] = "bus"
        else:
            combo = [r for r in left if via.get(r["slug"])]
            three = max(combo, key=self.route_pop) if combo else None
            if three is not None:
                three["main_kind"] = "kombinacia"
            else:
                # No bus and nothing on the way: a normal route for a walking time 1 and 2 leave open, loop or
                # straight (Peter 16 Dec 2026, Skalka: the walk round the top, the hike from the village, and a
                # third to the peak north of it). Not one within half an hour of either.
                gap = lambda r: min(abs(r["duration_min"] - main["duration_min"]), abs(r["duration_min"] - two["duration_min"]))
                open_ = [r for r in left if gap(r) >= self.t.get("third_gap_min", 30)]
                three = max(open_, key=lambda r: (self.route_pop(r) + gap(r) / 6)) if open_ else None
                if three is not None:
                    three["main_kind"] = kind(three)
                    three["_why"] = "Kratšia možnosť" if three["duration_min"] < main["duration_min"] else "Dlhšia možnosť"
        # A hand-picked route is never dropped (the regression set, lib/trips.test.ts): it takes route 3.
        pinned = next((r for r in left if r.get("curated") and r is not three), None)
        if pinned is not None:
            if three is not None:
                three.pop("main_kind", None)
                three.pop("_why", None)
            three = pinned
            three["main_kind"] = kind(three)
        if three is not None:
            three["main_rank"], three["main_why"] = 3, three.pop("_why", None) or MAIN_WHY[three["main_kind"]]
            kept.append(three)
        return kept

    def _around_main(self, main, hike, c, dest):
        """The walk round the place from its own car park is the main route where there is one (Peter 12 Dec 2026,
        Skalka: people drive to the place and walk round there; the hike in from another village stays another
        route). Not where config `main_start:` names the main route's start, nor for a castle or cave (own rule)."""
        if not self.t.get("around_target_m") or self.main_start.get(dest["osm"]) or main.get("_short"):
            return None
        lim = {**self.t, **(c.limits or {})}
        best = self.place_walk(hike, c.node, dest, c.region, lim)
        if best is None:
            return None
        self.report.setdefault("around_main", []).append((main["slug"], main["duration_min"], best["duration_min"]))
        best["_others"] = [main] + main.pop("_others")
        self._set_slug(best, main["slug"])  # the place keeps its address
        self._set_slug(main, PENDING)  # the hike gets a route's address from its start (_finish_variants)
        best["_known"], best["_score"] = main.get("_known", 0), c.score
        best.pop("_around", None)
        return best

    def _short_main(self, main, dest, score):
        """A place whose main route takes hours while a visit from a car park by it or a walk round the top takes
        a fraction of that: the short one is the main route, the hike another (Peter, 2026-12-10: Hrhovský vodopád
        showed 6 h 30 min, 15 min from its car park). Not where config `main_start:` names the main route's start."""
        if self.main_start.get(dest["osm"]):
            return main
        # A main route is a trip of its own: a 15-minute look at a waterfall is no day out (Peter, 2026-12-10), so
        # only a walk of short_main_min_min or more (in practice the walk round the top) can take the main route.
        # A castle or a show cave fills an hour or two itself (Peter, 2026-12-10), so the visit from its own car park
        # is the main route once the hike takes own_parking_main_min or more (report 37 L5-L7: Zborov, Domica, Driny).
        own = dest.get("kind") in (self.t.get("own_parking_main_kinds") or ()) and \
            main["duration_min"] >= self.t.get("own_parking_main_min", 120)
        # A small sight (not a peak or a hut) whose every walk is a long hike while a car park lies by it: the visit
        # from the car park is the main route, the hike another one (Peter 23 Dec 2026, trip audit A: Hrhovský
        # vodopád showed 8 h 30 min, 30 min from its car park).
        hikes = [main["duration_min"]] + [r["duration_min"] for r in main["_others"]
                                          if not (r.get("_short") or r.get("_loop"))]
        lone = bool(self.t.get("lone_sight_min")) and dest.get("kind") not in LONE_SKIP_KINDS and \
            min(hikes) >= self.t["lone_sight_min"]
        short = [r for r in main["_others"] if (r.get("_short") or r.get("_loop"))
                 and ((own or lone) and r.get("_short") or r["duration_min"] >= self.t.get("short_main_min_min", 60))]
        if not short:
            return main
        real = [r for r in short if r["duration_min"] >= self.t.get("short_main_min_min", 60)]
        # a walk round the place of an hour or more still beats a 15-minute look where there is one
        best = min(real if lone and real else short, key=lambda r: r["duration_min"])
        if lone:
            self.report.setdefault("lone_sight", []).append((dest.get("name"), main["duration_min"], best["duration_min"]))
        if not (lone or (own and best.get("_short"))) and (
                main["duration_min"] < self.t.get("short_main_ratio", 3) * best["duration_min"] or
                main["duration_min"] - best["duration_min"] < self.t.get("short_main_gap_min", 120)):
            return main
        self.report.setdefault("short_main", []).append((main["slug"], main["duration_min"], best["duration_min"]))
        best["_others"] = [main] + [r for r in main.pop("_others") if r is not best]
        self._set_slug(best, main["slug"])  # the place keeps its address
        self._set_slug(main, PENDING)  # the hike gets a route's address from its start (_finish_variants)
        best["_known"], best["_score"] = main.get("_known", 0), score
        best.pop("_short", None)
        best.pop("_loop", None)
        return best

    def routes_to(self, target, dest, region, ths, th_nodes, known=(), limits=None, plain=False):
        """Good routes to `target` from different trailheads, cheapest first.

        Routes that share more than route_overlap_max of their length count as one
        (two guideposts in one village, or the same trail joined a little lower).
        `known` holds edge sets of routes already built (a hand-picked trip); `limits` can
        lower min_round_trip_m and min_ascent_m for one place (a short stroll from a car park
        that everyone takes, like Kamzík)."""
        lim = {**self.t, **(limits or {})}
        # Routes turned down only by the 9-hour cap with the walk from the car park or stop (fit_walk_cap):
        # a castle or show cave keeps its car-park visit even when every hike to it is that long.
        self.capped_routes = []
        dist, succ = self.g.costs_to(target, ROUTE_LIMIT, plain=plain)
        costs = dist[th_nodes]
        if not np.isfinite(costs).any():
            return [], "no trailhead within reach"
        seen = list(known)
        out, why, looked, town_walks = [], "trailheads too close", 0, []
        for i in np.argsort(costs):
            if not np.isfinite(costs[i]) or looked >= self.t.get("route_trailheads_max", 25):
                break
            st = ths[int(th_nodes[i])]
            if haversine(st.lat, st.lon, dest["lat"], dest["lon"]) < lim["min_round_trip_m"] / 4:
                continue
            looked += 1
            path = self.g.walk_to_target(succ, st.node, target)
            if path is None:
                why = "path broken"
                continue
            edges = self._edge_set(path)
            if any(self._overlap(edges, e) for e in seen):
                continue
            trip = self.make_trip(st, dest, path, region, curated=False, slug=PENDING)
            bad = self._quality(trip, dest["kind"], lim) if trip else "could not build"
            if not bad:
                town, verdict = self.city_walk(path, dest, lim)
                if verdict == "soft":
                    # Half the way through village streets: only if no start out of town is about as quick.
                    town_walks.append((trip, edges, st.name, round(town)))
                    continue
                if verdict:
                    # Nobody walks an hour through streets to reach a hill; from the edge of town, fine.
                    bad = "city walk"
                    self.report.setdefault("town", []).append((dest["name"], dest["kind"], "city walk", st.name, round(town)))
            if bad:
                if bad.startswith("too long with the walk") and not self.city_walk(path, dest, lim)[1]:
                    trip["_known"] = self.known_score(st)
                    trip["_edges"] = edges
                    self.capped_routes.append(trip)
                why = bad
                continue
            trip["_known"] = self.known_score(st)
            trip["_edges"] = edges
            seen.append(edges)
            out.append(trip)
            if len(out) >= 2 * self.t.get("max_starts_per_destination", 3):
                break
        if town_walks:
            trip, edges, name, town = min(town_walks, key=lambda t: t[0]["duration_min"])
            quick = trip["duration_min"] + max(60, 0.5 * trip["duration_min"])
            # The start out of town must do the same job: by car, so with parking (the main route needs it).
            other = next((t for t in out if t["duration_min"] <= quick and t["parking"]), None)
            # A long way from far out that ends on the same path is no reason to drop it (Zobor from Nitra).
            longer = [t for t in out if self._overlap(edges, t["_edges"])]
            if not other and not any(self._overlap(edges, e) for e in known):
                out = [t for t in out if not any(t is x for x in longer)]
                trip["_known"] = self.known_score(trip["_st"])
                trip["_edges"] = edges
                out.append(trip)
                self.report.setdefault("town_kept", []).append((dest["name"], name, town))
            else:
                instead = f"{other['start']['name']} {other['duration_min']} min" if other else "a hand-picked route"
                for _, _, name, town in town_walks:
                    self.report.setdefault("town", []).append((dest["name"], instead, "streets, start out of town used", name, town))
        return out, why

    def max_minutes(self, osm):
        """The trail-plus-walk cap for a place: its `include:` limits, else `place_limits`, else the default."""
        for e in self.cfg.get("include") or []:
            if str(e.get("osm")) == str(osm) and "max_duration_min" in (e.get("limits") or {}):
                return e["limits"]["max_duration_min"]
        return ((self.cfg.get("place_limits") or {}).get(osm) or {}).get("max_duration_min", self.t["max_duration_min"])

    def _quality(self, trip, kind, lim):
        if trip["duration_min"] > lim["max_duration_min"]:
            return "too long"
        if trip["distance_m"] < lim["min_round_trip_m"]:
            return "too short"
        if trip["marked_share"] < lim["min_marked_share"]:
            return "mostly unmarked"
        if trip["ascent_m"] < lim["min_ascent_m"] and kind not in ("pleso", "vodopad", "jaskyna"):
            return "too flat (city walk)"
        # Last, so "too long with the walk ..." means the route is fine but for the cap (capped_routes).
        return fit_walk_cap(trip, lim["max_duration_min"])

    def _edge_set(self, path):
        g = self.g
        e = g.edges(path) if len(path) > 1 else np.zeros(0, int)
        return {(min(a, b), max(a, b)): float(L) for a, b, L in zip(path[:-1], path[1:], g.edge_len[e])}

    def _walk_points(self, t):
        """A route's walk (the way up; a loop whole) as points every 15 m, in metres."""
        if "_walk_xy" not in t:
            p = t["path"] if t["route"] == "okruh" else t["path"][: t["turnaround_index"] + 1]
            lats, lons, _ = resample([q[1] for q in p], [q[0] for q in p], 15.0)
            t["_walk_xy"] = np.column_stack([lons * KX_48, lats * 111_195.0])
        return t["_walk_xy"]

    def _unused_trails(self, main, routes):
        """Report only (route audit, Peter 2026-12-10): marked trails that reach the goal but that none of the
        place's routes walks, the likely missing popular ways up."""
        g, loc = self.g, main["destination"]["location"]
        if g.routable_tree is None or not main.get("_path"):
            return
        near = set()
        for i in g.routable_tree.query_ball_point(g.proj.xy([loc["lat"]], [loc["lon"]])[0], self.t.get("unused_trail_goal_m", 150)):
            a = int(g.routable_nodes[i])
            for b in g.G.indices[g.G.indptr[a]:g.G.indptr[a + 1]]:
                near.update(g.ways[g.edge_way[g.edges([a, int(b)])[0]]].routes)
        used = set()
        for r in [main] + routes:
            if r.get("_path") and len(r["_path"]) > 1:
                for w in g.edge_way[g.edges(r["_path"])]:
                    used.update(g.ways[w].routes)
        for i in sorted(near - used):
            rt = self.osm.routes[i]
            self.report.setdefault("unused_trails", []).append(
                (main["slug"], main["destination"]["name"], rt.get("colour"), rt.get("ref"), rt.get("name"), rt.get("id")))

    def _along(self, a, b):
        """Share of walk a that runs within twin_route_m of walk b."""
        return float((cKDTree(self._walk_points(b)).query(self._walk_points(a))[0] <= self.t.get("twin_route_m", 30)).mean())

    def _same_walk(self, a, b):
        """Both walks run along the other for most of their length (twin_route_share), or a is a short visit along
        b from a car park b offers (Rozhľadňa na Kamzíku over a path beside b's: short_on_route_share)."""
        if a.get("_short") and a.get("parking"):
            parks = {p.get("osm") for p in [b.get("parking"), *(b.get("parking_alternatives") or [])] if p}
            if a["parking"].get("osm") in parks and self._along(a, b) >= self.t.get("short_on_route_share", 0.8):
                return True
        share = self.t.get("twin_route_share", 0.7)
        return self._along(a, b) >= share and self._along(b, a) >= share

    def _distinct(self, kept, candidates):
        """The candidates, in order, without any that is the same walk as one kept or one before it."""
        out = []
        for r in candidates:
            twin = next((k for k in kept + out if self._same_walk(r, k)), None)
            if twin is None:
                out.append(r)
            else:
                self.report.setdefault("same_walk", []).append((r["destination"]["name"], r["start"]["name"], twin["start"]["name"]))
        return out

    def _on_a_route(self, path, park_osm, routes):
        """The walk runs along one of the routes (short_on_route_share of it), and that route offers this car park."""
        mine = self._edge_set(path)
        total = sum(mine.values())
        for r in routes:
            parks = {p.get("osm") for p in [r.get("parking"), *(r.get("parking_alternatives") or [])] if p}
            if park_osm not in parks:
                continue
            theirs = r.get("_edges") or self._edge_set(r["_path"])
            if sum(L for k, L in mine.items() if k in theirs) >= self.t.get("short_on_route_share", 0.8) * total:
                return True
        return False

    def _overlap(self, a, b):
        la, lb = sum(a.values()), sum(b.values())
        if la <= 0 or lb <= 0:
            return True
        shared = sum(L for k, L in a.items() if k in b)
        return shared > self.t.get("route_overlap_max", 0.5) * min(la, lb)

    def known_score(self, st):
        """How well known a start is, from what OSM shows around it: a big car park, a stop,
        a place to eat, several marked trails meeting, a village. No per-route popularity
        data is free for commercial use, so these stand in for it."""
        s = 0.0
        cars = [_cars(f) for d, f in st.parking if d <= 400]
        if cars:
            c = max(cars)
            s += 25 if c >= 100 else 18 if c >= 40 else 10 if c >= 15 else 5
        if any(d <= 500 for d, _ in st.stops):
            s += 10
        kinds = {k for _, k in self._near_pois(st.lat, st.lon, 300)}
        s += 6 * len(kinds & {"obcerstvenie", "chata"})
        routes = set()
        for n in self._nodes_near(st.lat, st.lon, 60):
            routes |= self.node_routes.get(n, set())
        s += min(12, 4 * max(0, len(routes) - 1))
        if self.place_tree is not None and self._near(self.place_tree, self.osm.places, st.lat, st.lon, 800):
            s += 6
        return s

    def _near_pois(self, lat, lon, radius):
        if self.poi_tree is None:
            return []
        p = self.proj.xy([lat], [lon])[0]
        return [(self.poi_feats[i], self.poi_kinds[i]) for i in self.poi_tree.query_ball_point(p, radius)]

    def _nodes_near(self, lat, lon, radius):
        g = self.g
        if g.marked_tree is None:
            return []
        p = g.proj.xy([lat], [lon])[0]
        return [int(g.marked_nodes[i]) for i in g.marked_tree.query_ball_point(p, radius)]

    def _pick_main(self, routes, prefer_start=None):
        """The route most people would take: the best-known start, unless it is a lot longer.
        By car the main route needs parking, so a start with only a bus stop is never it
        when another route has parking. `prefer_start` (config `main_start:`, a guidepost's OSM id)
        names the start of the main route for one place, when the place has a route from it."""
        chosen = next((r for r in routes if prefer_start and r["start"]["osm"] == prefer_start), None)
        if chosen:
            return chosen
        with_parking = [r for r in routes if r["parking"]] or routes
        shortest = min(r["duration_min"] for r in with_parking)
        # A big car park at an aquapark must not send people on a walk two hours longer (Veľký Choč).
        ok = [r for r in with_parking if r["duration_min"] <= min(1.5 * shortest, shortest + 60)]
        if ok and all(self._starts_above(r) for r in ok):
            # Walking down to a hill and back up reads as nonsense (Dolný chlm from Skalka, 1,195 m down to 809 m):
            # a start below the goal wins when there is one, a little longer allowed. With none, the place keeps its
            # route: you do sometimes go down first, and the page shows it (Peter 23 Dec 2026, trip audit B).
            up = [r for r in with_parking if not self._starts_above(r)
                  and r["duration_min"] <= min(2 * shortest, shortest + 120)]
            if up:
                self.report.setdefault("start_below", []).append(
                    (ok[0]["destination"].get("name"), ok[0]["start"].get("name"), up[0]["start"].get("name")))
                ok = up
        return max(ok, key=lambda r: (r["_known"] - (r["duration_min"] - shortest) / 10, -r["duration_min"]))

    def _starts_above(self, r):
        """A route to a peak, viewpoint or castle that starts start_above_goal_m or more above it."""
        lim = self.t.get("start_above_goal_m")
        dest, st = r.get("destination") or {}, r.get("start") or {}
        if not lim or dest.get("kind") not in DOWNHILL_ODD_KINDS:
            return False
        se, de = st.get("ele_m"), dest.get("ele_m")
        return se is not None and de is not None and se - de >= lim

    def _keep_starts(self, others):
        """The other starts a place keeps: a hand-picked route always, then the best-known."""
        starts = [r for r in others if "_alt_of" not in r and not r.get("_short") and not r.get("_loop") and not r.get("_place")]
        starts = sorted(starts, key=lambda r: (not r["curated"], -r["_known"], r["duration_min"]))
        return starts[: self.t.get("max_starts_per_destination", 3) - 1]

    def _alternatives_for(self, main, others, target, dest, region, routes, limits=None):
        """Other ways up from the main start and from each other start the place keeps."""
        if not self.t.get("alt_routes_per_start", 1):
            return []
        lim = {**self.t, **(limits or {})}
        seen = [r.get("_edges") or self._edge_set(r["_path"]) for r in routes]
        alts = []
        for base in [main] + self._keep_starts(others):
            for a in self.alternatives(base, target, dest, region, seen, lim):
                seen.append(a["_edges"])
                alts.append(a)
        short = self.short_visit(main, routes + alts, target, dest, region, not_on_routes=True)
        loop = self.loop_walk(main, target, dest, region, lim)
        return alts + ([short] if short else []) + ([loop] if loop else [])

    def loop_walk(self, main, target, dest, region, lim, pre="loop_"):
        """Park near the top and walk round it (C269): from a car park close to the goal and not far below
        it, up to the goal, on along other paths and back to the car, about loop_target_m in all. Never
        the main route, and only where the main route is a real hike (Kamzík: an hour up from Koliba,
        but a car park by the TV tower 150 m from the summit).

        pre="around_": the longer walk round the place from its own car park (Peter 12 Dec 2026, Skalka: "most
        people want to go to Skalka and then walk around there", not hike in from the next village), with the
        around_* settings in pipeline/config.yaml (none set: not used yet)."""
        t, g = self.t, self.g
        P = lambda k, d: t.get(pre + k, t.get("loop_" + k, d))
        kinds = set(t.get("around_kinds") or ()) if pre == "around_" else LOOP_KINDS
        if dest["kind"] not in kinds or main["duration_min"] < P("main_min", 60) or self.dem is None:
            return None
        goal_ele = dest["ele"] if dest["ele"] is not None else float(self.dem.sample([dest["lat"]], [dest["lon"]])[0])
        if not np.isfinite(goal_ele):
            return None
        reach = P("reach_max_m", 1500)
        tried = 0
        parks = self._near(self.parking_tree, self.osm.parking, dest["lat"], dest["lon"], P("park_max_m", 1000))
        # The car park everyone uses first, not simply the nearest: at Kamzík the small ones by the TV tower
        # serve the hotel and the restaurant, the public one is a little lower by the bus stop (Peter 9 Dec 2026).
        parks = self._rank_parks(parks, None)
        if pre == "around_" and getattr(self, "_top_now", None):
            # From the top car park: a shorter walk that stays up there (Peter 18 Dec 2026).
            parks = self._top_now
            top_keys = {"drop_max_m": t.get("top_drop_max_m", 120), "min_min": t.get("top_min_min", 60)}
            P = lambda k, d, _P=P: top_keys[k] if k in top_keys else _P(k, d)
        for d, f in parks:
            if tried >= P("parks_tried", 2):
                break
            if self.car_ok and not self.car_ok(f):
                continue
            pe = float(self.dem.sample([f.lat], [f.lon])[0])
            if not np.isfinite(pe) or goal_ele - pe > P("below_max_m", 120):
                continue  # a car park down in the valley: that is a hike, not a stroll at the top
            node = g.snap(f.lat, f.lon, 150)
            if node is None or node == target:
                continue
            dist, pred = g.costs_from(node, 4 * reach)
            up = g.walk_from_source(pred, node, target) if np.isfinite(dist[target]) else None
            if up is None or len(up) < 2 or float(g.edge_len[g.edges(up)].sum()) > reach:
                continue
            tried += 1
            back = self._loop_back(up, target, node, min(goal_ele, pe) - P("drop_max_m", 40), P)
            if back is None:
                continue
            name = f.name
            if is_generic_parking(name):
                name = KIND_PARKING.get(dest["kind"]) or f"{dest['name']}, parkovisko"
            st = self.make_start(name, f.lat, f.lon, None, f.osm, node)
            trip = self.make_trip(st, dest, up, region, curated=False, slug=PENDING, back_path=back)
            if not trip or trip["route"] != "okruh":
                continue
            if not P("min_min", 30) <= trip["duration_min"] <= P("max_min", 120):
                continue
            full = trip["_full"]
            idx = g.edges(full)
            if self._figure8(full, g.edge_len[idx]) >= t.get("place_lobe_share", 0.25):
                continue  # crosses itself: a figure 8, not a walk round the top (Peter 17 Dec 2026)
            stroll = sum(L for L, w in zip(g.edge_len[idx], g.edge_way[idx])
                         if (g.ways[w].routes or g.ways[w].highway in STROLL_HIGHWAYS)
                         and (pre == "loop_" or osm_mod.road_class(g.ways[w]) in AROUND_OK))
            if stroll < P("stroll_share", 0.75) * float(g.edge_len[idx].sum()):
                continue  # mostly along roads: not a walk round the top
            town, verdict = self.city_walk(full, dest, lim)
            if verdict:
                continue
            trip["_known"] = 0
            trip["_around" if pre == "around_" else "_loop"] = True
            trip["_edges"] = self._edge_set(full)
            return trip
        return None

    def place_walk(self, main, target, dest, region, lim, exclude=()):
        """A walk round a place that strings together the sights near it (Peter 12 Dec 2026: "go around some pois at
        the destination, things like rivers, watch towers, cliffs or views"): from a car park by the place, through the
        goal and up to two other sights within reach, out one way and back another, preferring paths beside water.
        Scored on the sights it passes, metres beside water, car-road metres and doubling back; the plain walk round
        the top (loop_walk with around_ settings) competes as one candidate. None when nothing scores."""
        t, g = self.t, self.g
        self._fig8_only = False
        if dest["kind"] not in set(t.get("around_kinds") or ()) or self.dem is None:
            return None
        cands = []
        self._top_now = self._top_parks(dest)
        plain = None if exclude else self.loop_walk(main, target, dest, region, lim, pre="around_")
        if plain:
            cands.append((self._walk_score(plain["_full"], [dest["name"]], plain), plain))
        # From the top car park the sights are the ones up there: a stream or a sight far off pulls the walk down
        # into the valley (Kamzík: every sketch went down to Železná studnička and back).
        reach = t.get("top_poi_m", 1500) if self._top_now else t.get("place_poi_m", 3500)
        water = None if self._top_now else getattr(g, "edge_water", None)
        pois, seen_osm = [], set()
        for kind, f in self.osm.destinations:
            if f.osm == dest["osm"] or not f.name or f.name in exclude or f.osm in seen_osm:
                continue  # a place in `include:` is listed twice: one sight
            seen_osm.add(f.osm)
            d = haversine(dest["lat"], dest["lon"], f.lat, f.lon)
            if d > reach or d < 150:
                continue
            node = g.snap(f.lat, f.lon, 150)
            if node is None or node == target:
                continue
            pois.append((POI_POINTS.get(kind, 1) + min(self.fame(f), 3), node, f.name, kind))
        pois.sort(key=lambda p: -p[0])
        pois = pois[: t.get("place_pois_max", 5)]
        if water is not None and water.any():
            # A stream or river nearby is a sight too: one point by water per direction, about 2 km out.
            idx = np.nonzero(water)[0]
            wn = np.unique(g.edge_key[idx] // g.n)
            d = haversine(dest["lat"], dest["lon"], g.lat[wn], g.lon[wn])
            sel = (d >= t.get("place_water_min_m", 800)) & (d <= t.get("place_water_max_m", 3000))
            wn, d = wn[sel], d[sel]
            if len(wn):
                ang = np.degrees(np.arctan2(g.lat[wn] - dest["lat"], (g.lon[wn] - dest["lon"]) * np.cos(np.radians(dest["lat"]))))
                sector = ((ang + 180) // 60).astype(int)
                for s_ in np.unique(sector):
                    m = sector == s_
                    j = int(np.argmin(np.abs(d[m] - t.get("place_water_mid_m", 2000))))
                    pois.append((t.get("place_water_points", 3), int(wn[m][j]), None, "voda"))
        parks = self._rank_parks(self._near(self.parking_tree, self.osm.parking, dest["lat"], dest["lon"],
                                            t.get("around_park_max_m", 1500)), None)
        # A walk round the top may be shorter: staying up there matters more than the hours (Peter 18 Dec 2026).
        min_m = t.get("top_min_m", 2500) if self._top_now else t.get("around_min_m", 4000)
        min_min = t.get("top_min_min", 60) if self._top_now else t.get("around_min_min", 90)
        if self._top_now:
            parks = self._top_now  # park as near the top as the car goes, walk round there (Peter 18 Dec 2026)
        tried = 0
        rough = []
        limit = t.get("place_search_cost", 12000)
        for _, f in parks:
            if tried >= t.get("around_parks_tried", 3):
                break
            if self.car_ok and not self.car_ok(f):
                continue
            car = g.snap(f.lat, f.lon, 150)
            if car is None or car == target:
                continue
            tried += 1
            pts = [car, target] + [p[1] for p in pois]
            preds, dists = {}, {}
            for x in pts:
                # The second walk round the same place (route 3) asks from the same points: reuse the search.
                key = (int(x), limit)
                if key not in self._place_costs:
                    self._place_costs[key] = g.costs_from(x, limit)
                dists[x], preds[x] = self._place_costs[key]
            if not np.isfinite(dists[car][target]):
                continue
            name = f.name if f.name and not is_generic_parking(f.name) else (
                KIND_PARKING.get(dest["kind"]) or f"{dest['name']}, parkovisko")
            st = self.make_start(name, f.lat, f.lon, None, f.osm, car)
            st.parking = [(0.0, f)] + [p for p in st.parking if p[1] is not f]
            if self._top_now:
                # From the top only the car parks up there that people plan round: not a few spaces by the road
                # (Peter 18 Dec 2026: "a small 6-spot random one"), not a tower's or a guests' one. A walk found
                # from a tiny one shows the big one next to it.
                def big(q):
                    cap = _cars(q) if q.tags.get("capacity") else None
                    return (cap is None or cap >= self.t.get("top_min_cars", 10)) and self._public_score(q) > 0
                ok = [q for _, q in self._top_now if big(q)]
                if ok:
                    if not big(f):
                        near_ = [q for q in ok if haversine(f.lat, f.lon, q.lat, q.lon) <= 150]
                        if near_:
                            st.parking = [(0.0, near_[0])] + [p for p in st.parking if p[1] is not near_[0]]
                    keep_ = {id(q) for q in ok}
                    st.parking = [p for p in st.parking if id(p[1]) in keep_]
            seqs = []
            for i in range(len(pois)):
                a = pois[i]
                seqs += [[target, a], [a, target]]
                for j in range(i + 1, len(pois)):
                    b = pois[j]
                    seqs += [[target, a, b], [a, target, b], [a, b, target], [target, b, a], [b, target, a], [b, a, target]]
            for seq in seqs:
                stops = [car] + [x if isinstance(x, (int, np.integer)) else x[1] for x in seq] + [car]
                legs, ok = [], True
                for u, v in zip(stops[:-1], stops[1:]):
                    if not np.isfinite(dists[u][v]):
                        ok = False
                        break
                    legs.append(g.walk_from_source(preds[u], u, v))
                if not ok or any(l is None for l in legs):
                    continue
                k = next(i for i, x in enumerate(seq) if not isinstance(x, tuple)) + 1  # legs up to the goal
                up = [car]
                for l in legs[:k]:
                    up += l[1:]
                back = [target]
                for l in legs[k:]:
                    back += l[1:]
                full = up + back[1:]
                length = float(g.edge_len[g.edges(full)].sum())
                if not min_m <= length <= t.get("place_max_m", 10000):
                    continue
                names_ = [dest["name"]] + [x[2] for x in seq if isinstance(x, tuple) and x[2]]
                pts_ = sum(x[0] for x in seq if isinstance(x, tuple))
                low = 0.0
                if self._top_now and self.dem is not None:
                    # From the top, sketches that stay up there come first (Peter 18 Dec 2026, Posed).
                    sub = np.asarray(full[:: max(1, len(full) // 60)])
                    ele = self.dem.sample(g.lat[sub], g.lon[sub])
                    ele = ele[np.isfinite(ele)]
                    if len(ele):
                        low = max(0.0, float(min(ele[0], ele.max())) - float(ele.min()))
                        if low > t.get("top_drop_max_m", 120) * 1.5:
                            continue
                aim = t.get("top_target_m", 5000) if self._top_now else t.get("around_target_m", 7000)
                rough.append((pts_ - abs(length - aim) / 2000 - t.get("top_drop_weight", 2.0) * low / 100,
                              stops, k, names_, pts_, st))
        # The best few, walked again leg by leg with the ways already walked made dearer, so the walk goes out one
        # way and back another instead of doubling back to each sight.
        for _, stops, k, names_, pts_, st in sorted(rough, key=lambda r: -r[0])[: t.get("place_refine", 25)]:
            legs = self._fresh_legs(stops, limit)
            if legs is None:
                continue
            up = [stops[0]]
            for l in legs[:k]:
                up += l[1:]
            back = [target]
            for l in legs[k:]:
                back += l[1:]
            # Out to the point nearest the goal and straight back only for a summit or a top view: nobody walks a
            # dead end to stand near anything else (Peter 16 Dec 2026). Elsewhere the walk passes by.
            keep = target if dest["kind"] in SPUR_OK_KINDS else None
            up, back = _unspike(up, keep), _unspike(back, keep)
            while keep is None and len(up) >= 2 and len(back) >= 2 and up[-2] == back[1]:
                up, back = up[:-1], back[1:]  # the spur to the goal itself: turn where the walk passes nearest
            full = up + back[1:]
            if float(g.edge_len[g.edges(full)].sum()) > t.get("place_max_m", 10000):
                continue
            cands.append((self._walk_score(full, names_, None) + pts_, (st, up, back, names_)))
        best = fallback = None
        why = {}
        for sc, c in sorted(cands, key=lambda x: -x[0])[: t.get("place_tries", 25)]:
            if sc < -1e8:
                break
            if isinstance(c, dict):
                trip = c
            else:
                st, up, back, names_ = c
                trip = self.make_trip(st, dest, up, region, curated=False, slug=PENDING, back_path=back)
                if not trip or trip["route"] != "okruh":
                    why["no loop"] = why.get("no loop", 0) + 1
                    continue
                # lim first: route 3 asks for longer walks (third_max_min, report 48 B50)
                if not min_min <= trip["duration_min"] <= lim.get("around_max_min", t.get("around_max_min", 210)):
                    why[f"time {trip['duration_min']}"] = 1
                    continue
                town, verdict = self.city_walk(trip["_full"], dest, lim)
                if verdict:
                    why["town"] = why.get("town", 0) + 1
                    continue
                trip["_known"] = 0
                trip["_edges"] = self._edge_set(trip["_full"])
                trip["_sights"] = names_[1:]
            # From a car park at the top the walk stays up there: nobody drives up and then walks down the hill and
            # back up (Peter 18 Dec 2026, Posed).
            if os.environ.get("PLACE_DEBUG") and os.environ["PLACE_DEBUG"] in dest["name"]:
                e_ = [q[2] for q in trip.get("path", []) if len(q) > 2 and q[2] is not None]
                print("  CAND", dest["name"], trip["duration_min"], trip["distance_m"], trip["start"]["name"], trip["start"].get("ele_m"),
                      min(e_) if e_ else None, round(self._figure8(trip["_full"], g.edge_len[g.edges(trip["_full"])]), 3) if trip.get("_full") is not None else None,
                      file=sys.stderr)
            if self._top_now and not self._stays_up(trip, dest):
                why["goes down"] = why.get("goes down", 0) + 1
                continue
            # The walk as built may cross itself where the sketch did not: a figure 8 only if nothing else fits
            # (Peter 16 Dec 2026, Skalka).
            full_ = trip.get("_full")
            if full_ is not None and len(full_) > 3 and max(self._figure8(
                    full_, g.edge_len[g.edges(full_)]), _drawn_lobes(trip["path"])) >= (
                    t.get("top_lobe_share", 0.06) if self._top_now else t.get("place_lobe_share", 0.25)):
                fallback = fallback or trip
                why["figure 8"] = why.get("figure 8", 0) + 1
                continue
            if not self._top_now:
                best = trip
                break
            # From the top: of the walks that fit, the one that stays highest wins over a slightly better sketch
            # (Peter 18 Dec 2026: people walk round the top, not down into the valley).
            e_ = [q[2] for q in trip.get("path", []) if len(q) > 2 and q[2] is not None]
            drop = max(0.0, (trip["start"].get("ele_m") or (max(e_) if e_ else 0)) - (min(e_) if e_ else 0))
            sc_ = sc - t.get("top_drop_weight", 1.0) * drop / 100
            if best is None or sc_ > best["_sc"]:
                best = trip
                best["_sc"] = sc_
        if best is not None:
            best.pop("_sc", None)
        # Only figure 8s: none (Peter 16 Dec 2026: use the plain walk round the top or a shorter loop instead).
        self._fig8_only = best is None and fallback is not None
        if os.environ.get("PLACE_DEBUG") and os.environ["PLACE_DEBUG"] in dest["name"]:
            print("PLACE", dest["name"], len(rough), len(cands), sorted([round(c[0], 1) for c in cands])[-10:], why,
                  None if best is None else best["duration_min"],
                  None if best is None or "_full" not in best else round(self._figure8(best["_full"], self.g.edge_len[self.g.edges(best["_full"])]), 2),
                  file=sys.stderr)
        if best is None and cands:
            self._note(dest["name"], f"no walk round the place: {len(cands)} tried, {why}")
        if best is not None:
            best["_around"] = True
            best["_top"] = bool(self._top_now)
            self.report.setdefault("place_walk", []).append((dest["name"], best["duration_min"], best.get("_sights", [])))
        return best

    def _fresh_legs(self, stops, limit):
        """Shortest legs between consecutive stops, each leg kept off the ways the walk has already used."""
        g, pen = self.g, self.t.get("loop_penalty", 8.0)
        legs, saved = [], []
        try:
            for u, v in zip(stops[:-1], stops[1:]):
                d, p = g.costs_from(u, limit)
                if not np.isfinite(d[v]):
                    return None
                leg = g.walk_from_source(p, u, v)
                if leg is None:
                    return None
                legs.append(leg)
                pos = g.data_pos(leg)
                saved.append((pos, g.G.data[pos].copy()))
                g.G.data[pos] = saved[-1][1] * pen
            return legs
        finally:
            for pos, old in reversed(saved):
                g.G.data[pos] = old

    def _near_itself(self, full, L, near_m=35.0, apart_m=300.0):
        """Metres of a walk that run beside another part of the same walk (within near_m, at least apart_m further
        along it): out to a sight by one path and back by the one next to it is no loop either."""
        g = self.g
        xy = g.proj.xy(g.lat[full], g.lon[full])
        cum = np.concatenate([[0.0], np.cumsum(L)])
        tree = cKDTree(xy)
        out = 0.0
        for i, nb in enumerate(tree.query_ball_point(xy, near_m)):
            if i and any(abs(cum[j] - cum[i]) >= apart_m for j in nb):
                out += float(L[i - 1])
        return out / 2  # each stretch is counted on its way out and on its way back

    def _walk_score(self, full, names_, trip):
        """Metres beside water count for, metres on car roads and walked twice against (walk round a place)."""
        g = self.g
        idx = g.edges(full)
        L = g.edge_len[idx]
        water = getattr(g, "edge_water", None)
        wet = float(L[water[idx]].sum()) if water is not None else 0.0
        road = sum(float(l) for l, w in zip(L, g.edge_way[idx]) if osm_mod.road_class(g.ways[w]) in CAR_ROAD_KINDS)
        seen, again = set(), 0.0
        for a, b, l in zip(full[:-1], full[1:], L):
            k = (min(a, b), max(a, b))
            if k in seen:
                again += float(l)
            seen.add(k)
        total = float(L.sum())
        again = max(again, self._near_itself(full, L))
        if total <= 0 or road > self.t.get("place_road_share", 0.15) * total \
                or again > self.t.get("place_again_share", 0.15) * total:
            return -1e9  # on car roads, or out and back to the sights rather than a loop
        # A loop that crosses itself into two big lobes walks a figure 8 (Peter 16 Dec 2026, Skalka): not a walk
        # round a place. A small lobe (a short detour that crosses back) costs a little.
        lobes = self._figure8(full, L)
        crossings = 2 if lobes >= self.t.get("place_lobe_share", 0.25) else 1 if lobes > 0.05 else 0
        target = self.t.get("top_target_m", 5000) if getattr(self, "_top_now", None) else self.t.get("around_target_m", 7000)
        # A walk round a place goes round something: a round shape, not a zigzag between sights or a long thin
        # out-and-back with a kink (Peter 17 Dec 2026: the long loops look "robotic or random or weird").
        round_ = self._roundness(full)
        return (wet / 400 - road / 150 - again / 80 - abs(total - target) / 1000 + 2 - 5 * crossings
                + self.t.get("place_round_weight", 8.0) * round_)

    def _roundness(self, full):
        """How round a loop is, 0-1: its area against a circle of the same length (4 pi A / P^2). A circle is 1, a
        fair walk round a hill 0.3-0.6, a thin out-and-back or a zigzag near 0."""
        import shapely
        g = self.g
        xy = g.proj.xy(g.lat[full], g.lon[full])
        if len(xy) < 4:
            return 0.0
        per = float(np.hypot(*np.diff(xy, axis=0).T).sum())
        if per <= 0:
            return 0.0
        area = float(shapely.make_valid(shapely.Polygon(xy)).area)
        return min(1.0, 4 * np.pi * area / per ** 2)

    def _figure8(self, full, L, pinch_m=None):
        """The smaller lobe's share of the walk at its worst self-crossing (0 when it never crosses itself): where
        the line crosses itself at positions i < j, the lobes are the walk between them and the rest."""
        import shapely
        g = self.g
        xy = g.proj.xy(g.lat[full], g.lon[full])
        x, y = xy[:, 0], xy[:, 1]
        n = len(full) - 1
        if n < 4:
            return 0.0
        segs = shapely.linestrings(np.stack([np.column_stack([x[:-1], y[:-1]]), np.column_stack([x[1:], y[1:]])], axis=1))
        tree = shapely.STRtree(segs)
        a_idx, b_idx = tree.query(segs, predicate="crosses")
        cum = np.concatenate([[0.0], np.cumsum(L)])
        total = float(cum[-1]) or 1.0
        pairs = [(int(i), int(j) + 1) for i, j in zip(a_idx, b_idx) if j > i + 1]
        # Ways that cross at a junction share a node: the walk passes it twice without walking an edge twice.
        seen_e, rep_e = set(), set()
        for a, b in zip(full[:-1], full[1:]):
            k = (min(a, b), max(a, b))
            (rep_e if k in seen_e else seen_e).add(k)
        on_rep = {v for e in rep_e for v in e}
        first = {}
        for pos, v in enumerate(full[1:-1], 1):
            if v in first and v not in on_rep:
                pairs.append((first[v], pos))
            first.setdefault(v, pos)
        # Two parts of the walk that come within pinch_m of each other cross for the eye too (two paths meeting at a
        # waist, a bridge over the other path): a figure 8 on the map (Skalka's loop never shared a node).
        for i, j in cKDTree(xy).query_pairs(pinch_m if pinch_m is not None else self.t.get("place_pinch_m", 40.0)):
            if full[i] == full[j] or (full[i] in on_rep and full[j] in on_rep):
                continue  # the same way walked out and back (the path from the car park): a lollipop, not an 8
            pairs.append((min(i, j), max(i, j)))
        worst = 0.0
        for i, j in pairs:
            inner = float(cum[j] - cum[i]) / total
            worst = max(worst, min(inner, 1 - inner))
        return worst

    def _top_parks(self, dest):
        """Car parks at the top: at most top_park_max_m from the goal and top_below_max_m below it, the nearest
        first unless a clearly more public one is a little further (Peter 18 Dec 2026: "park as close as possible,
        but walk for as long as possible": at Posed and Kamzík people park by the top and walk round there, not
        hike up from the valley). Empty when the setting is off or the car does not get that close."""
        t = self.t
        if not t.get("top_park_max_m") or self.dem is None:
            return []
        goal = dest["ele"] if dest.get("ele") is not None else float(self.dem.sample([dest["lat"]], [dest["lon"]])[0])
        if not np.isfinite(goal):
            return []
        near = self._near(self.parking_tree, self.osm.parking, dest["lat"], dest["lon"], t["top_park_max_m"])
        out = []
        for d, f in near:
            if self.car_ok and not self.car_ok(f):
                continue
            e = float(self.dem.sample([f.lat], [f.lon])[0])
            if np.isfinite(e) and goal - e <= t.get("top_below_max_m", 150):
                out.append((d, f))
        # The car park everyone uses up there wins over a nearer one by a restaurant or the tower (staff, guests):
        # Peter 18 Dec 2026, Kamzík and Posed: "the loop one near the bus stop".
        top = t.get("top_public_score", 5)
        sc = {id(f): self._public_score(f) for _, f in out}
        out.sort(key=lambda df: (-min(sc[id(df[1])], top), df[0]))
        if out and sc[id(out[0][1])] >= top:
            out = [df for df in out if sc[id(df[1])] > 0]  # bare unnamed points (a tower's, a hotel's) go
        return out

    def _stays_up(self, trip, dest):
        """The walk never goes more than top_drop_max_m below the lower of its car park and the goal."""
        eles = [p[2] for p in trip.get("path", []) if len(p) > 2 and p[2] is not None]
        if not eles:
            return True
        start = trip.get("start", {}).get("ele_m")
        goal = trip.get("destination", {}).get("ele_m")
        top = min(x for x in (start, goal, eles[0]) if x is not None)
        if min(eles) < top - self.t.get("top_drop_max_m", 200):
            return False
        # Nor down past a car park well below the one you left: you could have driven there (Peter 18 Dec 2026,
        # Posed: parked by the top, the walk went down to the car parks at the foot and back up).
        near, below = self.t.get("top_low_park_m", 150), self.t.get("top_low_park_below_m", 70)
        for p in trip["path"][:: max(1, len(trip["path"]) // 200)]:
            for d, f in self._near(self.parking_tree, self.osm.parking, p[1], p[0], near):
                e = float(self.dem.sample([f.lat], [f.lon])[0])
                if np.isfinite(e) and e < top - below:
                    return False
        return True

    def _rank_parks(self, parks, slack_m):
        """Car parks (distance, feature), the ones most surely public first (Peter 9 Dec 2026: "make sure this
        gets out globally"). With slack_m, a more public one wins only within slack_m more walking than the
        nearest; the others follow by distance. Without, every one is ranked by publicness, then distance."""
        if not parks:
            return parks
        key = lambda df: (-self._public_score(df[1]), df[0])
        if slack_m is None:
            return sorted(parks, key=key)
        # At a start: the nearest car park stays first unless one clearly more public (lead of public_parking_lead)
        # is at most slack_m further; the rest keep their order by distance. The first full run moved 1,394 trips'
        # car park, some from 17 m to 261 m away for a small lead: too eager.
        base = self._public_score(parks[0][1])
        lead = self.t.get("public_parking_lead", 2)
        better = [p for p in parks[1:] if p[0] <= parks[0][0] + slack_m and self._public_score(p[1]) >= base + lead]
        if not better:
            return parks
        first = min(better, key=key)
        return [first] + [p for p in parks if p is not first]

    def _nearest_on_foot(self, parks, node):
        """The first car park is chosen in a straight line; on foot it can be much further than another one offered
        (srnie: 1,735 m against 341 m, 77 routes 300 m or more, report 48 B48). When another car park, no less
        public, is at least parking_foot_gain_m shorter to walk from, it goes first."""
        gain = self.t.get("parking_foot_gain_m", 300)
        if len(parks) < 2 or node is None or not gain:
            return parks
        g = self.g
        lim = self.t["parking_max_m"] * 3
        # One search per start node (the same node is a start for many goals); only the metres to its car parks kept.
        cache = self.__dict__.setdefault("_foot_cache", {})
        on_foot = cache.get(node)
        if on_foot is None or any(f.osm not in on_foot for _, f in parks):
            dist = dijkstra(g.L, directed=False, indices=node, limit=lim)  # plain metres, only this far out
            on_foot = {}
            for _, f in self._near(self.parking_tree, self.osm.parking, g.lat[node], g.lon[node], self.t["parking_max_m"] * 2):
                n = g.snap(f.lat, f.lon, 100)
                on_foot[f.osm] = float(dist[n]) if n is not None and np.isfinite(dist[n]) else math.inf
            for _, f in parks:
                if f.osm not in on_foot:
                    n = g.snap(f.lat, f.lon, 100)
                    on_foot[f.osm] = float(dist[n]) if n is not None and np.isfinite(dist[n]) else math.inf
            cache[node] = on_foot
        foot = lambda f: on_foot[f.osm]

        first = foot(parks[0][1])
        base = self._public_score(parks[0][1])
        best = min((p for p in parks[1:] if self._public_score(p[1]) >= base), key=lambda p: foot(p[1]), default=None)
        if best is None or not math.isfinite(foot(best[1])) or not foot(best[1]) + gain <= first:
            return parks
        self.report.setdefault("parking_on_foot", []).append((parks[0][1].osm, best[1].osm, int(min(first, 99999)), int(foot(best[1]))))  # first may be unreachable: 99999
        return [best] + [p for p in parks if p is not best]

    def _guests_only(self, f):
        """A small bare car park right by a restaurant or café: the place's own, for its guests (Peter 9 Dec
        2026: "we don't want to point people towards parking at restaurants and private parking"). Bare =
        no fee tag, nothing saying it is public, no name, room for fewer than 20 cars. Only ranked lower, never
        hidden: many such car parks by a buffet are fine to use (Peter, same day), and OSM can't tell which."""
        tg = f.tags
        if _paid(tg) is not None or osm_mod.says_public(tg) or _cars(f) >= 20:
            return False
        if f.name and not is_generic_parking(f.name):
            return False
        cache = self.__dict__.setdefault("_guest_cache", {})
        if f.osm not in cache:
            near = self._near_pois(f.lat, f.lon, self.t.get("guest_parking_near_m", 60))
            cache[f.osm] = any(k == "obcerstvenie" for _, k in near)
            if cache[f.osm]:
                self.report.setdefault("guest_parking", []).append(f.osm)
        return cache[f.osm]

    def _public_score(self, f):
        """How surely a car park is for anyone who drives up, from its OSM tags and what is round it:
        a fee tag either way, open access or an operator, room for many cars, a bus stop next to it.
        A bare unnamed point by a hotel or a tower scores lowest: that is mostly staff or guests' parking."""
        tg, s = f.tags, 0
        if _paid(tg) is not None:
            s += 2
        if osm_mod.says_public(tg):
            s += 2
        if _cars(f) >= 20:
            s += 1
        if f.name and not is_generic_parking(f.name):
            s += 1
        if self._near(self.stop_tree, self.osm.stops, f.lat, f.lon, self.t.get("loop_stop_near_m", 150)):
            s += 2
        # Mapped as where people start walking, or where several marked trails set off: the hikers' car park.
        if self._near(self.trailhead_tree, getattr(self.osm, "trailheads", []), f.lat, f.lon, 80):
            s += 2
        routes = set()
        for n in self._nodes_near(f.lat, f.lon, 80):
            routes |= self.node_routes.get(n, set())
        if len(routes) >= 2:
            s += 1
        if not tg.get("_area_m2") and not tg.get("capacity"):
            s -= 1
        if self._guests_only(f):
            s -= 2
        return s

    def _loop_back(self, up, goal, car, floor, P=None):
        """The way from the goal back to the car that makes the best loop: on to a point some way off
        (one per direction tried), then back to the car, each leg kept off the ways already walked.
        The whole loop stays up top, never below `floor` (metres above sea level): a walk round the top,
        not down the hill and back up (Peter 9 Dec 2026, Kamzík: the paths through the forest north-east of
        the summit, not down to the south-west). None when no such loop is there."""
        g, t = self.g, self.t
        P = P or (lambda k, d: t.get("loop_" + k, d))
        target_m = P("target_m", 3500)
        pen = P("penalty", 8.0)
        up_len = float(g.edge_len[g.edges(up)].sum())
        pos = g.data_pos(up)
        old = g.G.data[pos].copy()
        g.G.data[pos] = old * pen
        try:
            dg, pg = g.costs_from(goal, 2 * pen * target_m)
            lo, hi = P("via_min", 0.2) * target_m, P("via_max", 0.55) * target_m
            # Any path, marked or not: the forest paths round a summit are mostly unmarked.
            cand = np.nonzero(np.isfinite(dg) & (dg >= lo) & (dg <= hi))[0]
            if len(cand):
                ele = self.dem.sample(g.lat[cand], g.lon[cand])
                cand = cand[np.isfinite(ele) & (ele >= floor)]
            if not len(cand):
                return None
            # One point per direction, the one whose distance is nearest the middle of the band.
            ang = np.degrees(np.arctan2(g.lat[cand] - g.lat[goal], (g.lon[cand] - g.lon[goal]) * np.cos(np.radians(g.lat[goal]))))
            sector = ((ang + 180) // (360 / P("directions", 6))).astype(int)
            mid = (lo + hi) / 2
            picks = []
            for s_ in np.unique(sector):
                c = cand[sector == s_]
                picks.append(int(c[np.argmin(np.abs(dg[c] - mid))]))
            best = None
            up_edges = self._edge_set(up)
            for via in picks:
                leg1 = g.walk_from_source(pg, goal, via)
                if leg1 is None:
                    continue
                pos1 = g.data_pos(leg1)
                old1 = g.G.data[pos1].copy()
                g.G.data[pos1] = old1 * pen
                try:
                    dc, pc = g.costs_from(via, 2 * pen * target_m)
                    leg2 = g.walk_from_source(pc, via, car) if np.isfinite(dc[car]) else None
                finally:
                    g.G.data[pos1] = old1
                if leg2 is None:
                    continue
                back = leg1 + leg2[1:]
                be = self.dem.sample(g.lat[back], g.lon[back])
                if np.nanmin(be) < floor:
                    continue  # goes down the hill on the way round
                seen, again, total = dict(up_edges), 0.0, up_len
                for a, b, L in zip(back[:-1], back[1:], g.edge_len[g.edges(back)]):
                    k = (min(a, b), max(a, b))
                    total += float(L)
                    if k in seen:
                        again += float(L)
                    seen[k] = L
                share = again / total
                if share > P("max_shared", 0.3) or total < P("min_m", 1500):
                    continue
                score = abs(total - target_m) + 3 * target_m * share
                if best is None or score < best[0]:
                    best = (score, back)
            return best[1] if best else None
        finally:
            g.G.data[pos] = old

    def _far_sight(self, main, routes, dest):
        """A small sight (not a peak or a hut) whose every route takes far_sight_min or more (C283, temporary)."""
        return dest["kind"] not in FAR_SKIP_KINDS and min(
            [main["duration_min"]] + [r["duration_min"] for r in routes]) >= self.t.get("far_sight_min", 150)

    def short_visit(self, main, routes, target, dest, region, not_on_routes=False):
        """Park by the castle and look round it: a few hundred metres from a car park at the goal.
        Never the main route and only where the main route is a real walk; an option for people
        who came for the place, not the hike.

        not_on_routes: no visit that is the last stretch of a route the place has, from a car park that
        route already offers (Rozhľadňa na Kamzíku: "Krátko od auta" was the main route from the car park
        you can pick on it; Peter, 2026-12-10)."""
        # TEMPORARY (C283, Peter 10 Dec 2026, until the outside logic check reports): a small sight whose
        # every route is a long hike (Hrhovský vodopád: 6 h 30 min, a car park 200 m away) also gets a walk
        # from a car park near it, a little further out than at a castle.
        far = self._far_sight(main, routes, dest)
        if (dest["kind"] not in SHORT_KINDS and not far) or main["duration_min"] < self.t.get("short_main_min", 60):
            return None
        if any(r["duration_min"] <= self.t.get("short_max_min", 45) for r in routes):
            return None  # a short route is there already
        g = self.g
        max_m = self.t.get("far_walk_max_m", 1500) if far else self.t.get("short_walk_max_m", 800)
        max_min = self.t.get("far_max_min", 75) if far else self.t.get("short_max_min", 45)
        for d, f in self._rank_parks(self._near(self.parking_tree, self.osm.parking, dest["lat"], dest["lon"], max_m), None):
            if self.car_ok and not self.car_ok(f):
                continue
            node = g.snap(f.lat, f.lon, 150)
            if node is None or node == target:
                continue
            dist, pred = g.costs_from(node, 4 * max_m)
            path = g.walk_from_source(pred, node, target) if np.isfinite(dist[target]) else None
            if path is None or len(path) < 2 or float(g.edge_len[g.edges(path)].sum()) > max_m:
                continue
            if not_on_routes and self._on_a_route(path, f.osm, routes):
                self.report.setdefault("short_on_route", []).append((dest["name"], f.osm))
                continue
            name = f.name
            if is_generic_parking(name):  # "Parkovisko pod hradom", not a bare "Parkovisko" (it is often a main route's start)
                near = self._near(self.place_tree, getattr(self.osm, "places", []), f.lat, f.lon, 3000)
                name = KIND_PARKING.get(dest["kind"]) or (f"{near[0][1].name}, parkovisko" if near else f"{dest['name']}, parkovisko")
            st = self.make_start(name, f.lat, f.lon, None, f.osm, node)
            trip = self.make_trip(st, dest, path, region, curated=False, slug=PENDING)
            if not trip or trip["duration_min"] > max_min:
                continue
            if far:
                self.report.setdefault("far_sight", []).append((dest["name"], trip["duration_min"]))
            trip["_known"] = 0
            trip["_short"] = True
            return trip
        return None

    def alternatives(self, base, target, dest, region, seen, lim):
        """Other ways from the same start: the shortest way to Devínska Kobyla skirts the hill, a
        longer one goes over the top. Found by making the walks already found dearer and routing
        again, like a map app's "other routes". A way counts when a good part of it is new and
        mostly on marked trails, and it is not much longer."""
        g, st = self.g, base["_st"]
        taken = [base["_path"]]
        union = dict(self._edge_set(base["_path"]))
        out = []
        tries = self.report.setdefault("alt_tries", [])

        def why(text, **kw):
            # The hand-picked trips show in the report why no other way was found (Devínska Kobyla).
            if base["curated"]:
                tries.append(dict(slug=base["slug"], start=st.name, why=text, **kw))

        for _ in range(self.t.get("alt_tries", 3)):
            if len(out) >= self.t.get("alt_routes_per_start", 1):
                break
            pos = np.unique(np.concatenate([g.data_pos(p) for p in taken]))
            old = g.G.data[pos].copy()
            g.G.data[pos] = old * self.t.get("alt_penalty", 4.0)
            try:
                dist, pred = g.costs_from(st.node, ROUTE_LIMIT * 2)
            finally:
                g.G.data[pos] = old
            if not np.isfinite(dist[target]):
                why("no other path")
                break
            path = g.walk_from_source(pred, st.node, target)
            if path is None:
                why("no other path")
                break
            taken.append(path)
            edges = self._edge_set(path)
            idx = g.edges(path)
            # A marked trail or a plain footpath (a ridge path, a nature trail); not a forest road.
            new = [(L, bool(g.ways[w].routes) or g.ways[w].highway in ("path", "footway", "steps"))
                   for a, b, L, w in zip(path[:-1], path[1:], g.edge_len[idx], g.edge_way[idx])
                   if (min(a, b), max(a, b)) not in union]
            union.update(edges)
            new_m = sum(L for L, _ in new)
            good_m = sum(L for L, ok in new if ok)
            if new_m < max(self.t.get("alt_new_min_m", 1000), self.t.get("alt_new_share", 0.35) * sum(edges.values())):
                why("same walk with a small detour", new_m=round(new_m))
                continue
            if good_m < self.t.get("alt_new_marked_share", 0.6) * new_m:
                why("new part mostly forest road", new_m=round(new_m), good_m=round(good_m))
                continue
            if any(self._overlap(edges, e) for e in seen if e is not None):
                why("another start's route", new_m=round(new_m))
                continue
            trip = self.make_trip(st, dest, path, region, curated=False, slug=PENDING)
            # Ridge paths and nature trails are often unmarked (Devínska Kobyla over the top), so the
            # other way may be less marked than a first route, as long as its new part is footpath.
            alt_lim = {**lim, "min_marked_share": self.t.get("alt_min_marked_share", 0.35)}
            bad = self._quality(trip, dest["kind"], alt_lim) if trip else "could not build"
            if bad:
                why(bad, new_m=round(new_m))
                continue
            if trip["duration_min"] > base["duration_min"] + max(60, 0.8 * base["duration_min"]):
                why("much longer", new_m=round(new_m), min=trip["duration_min"])
                continue
            town, verdict = self.city_walk(path, dest, lim)
            if verdict:
                why("city walk", new_m=round(new_m))
                continue
            why("kept", new_m=round(new_m), min=trip["duration_min"])
            trip["_known"] = base.get("_known", 0)
            trip["_edges"] = edges
            trip["_alt_of"] = base
            out.append(trip)
        return out

    def _finish_variants(self, main, others):
        """Slugs for the other routes a place keeps: up to max_starts_per_destination - 1 other
        starts, plus other ways from the main start and from those starts, at most
        max_routes_per_destination - 1 in all. Labels come later (assign_labels)."""
        starts = self._keep_starts(others)
        kept = {id(main)} | {id(r) for r in starts}
        alts = [r for r in others if "_alt_of" in r and id(r["_alt_of"]) in kept]
        short = [r for r in others if r.get("_short")]
        loop = [r for r in others if r.get("_loop")]
        # The main start's other way first: most people start there. The car park by the goal
        # always stays, last. The walk round the top comes on top of the cap: it must not push out
        # another way up (Kamzík's from Železná studnička, Veža na Vlášku's by bus).
        alts.sort(key=lambda r: r["_alt_of"] is not main)
        # A route that walks the same paths as one kept before it is the same walk, whatever its start or car park
        # (Peter, 10 Dec 2026: Abrazná's other way was its main route a few metres over; Trojkráľová skala's walk
        # round the top was its main route). Dropped before the cap, so it frees its place for another way.
        ways, short, loop = self._distinct([main], alts[:1] + starts + alts[1:]), self._distinct([main], short), self._distinct([main], loop)
        # Another way that walks a lot on car roads is left out (Peter 12 Dec 2026: Pecková's way from Horná
        # Dolina, a third on roads), unless the main route is no better: then it is all there is.
        cap_m, cap_share = self.t.get("alt_max_road_m"), self.t.get("alt_max_road_share")
        if cap_m or cap_share:
            on = lambda r: sum(v for k, v in (r.get("_road") or {}).items() if k in CAR_ROAD_KINDS)
            share = lambda r: on(r) / max(1, r["distance_m"])
            def roady(r):
                if share(r) <= share(main) + 0.05:
                    return False
                return bool((cap_m and on(r) > cap_m) or (cap_share and share(r) > cap_share))
            dropped = [r for r in ways if roady(r)]
            if dropped:
                self.report.setdefault("roady_alt", []).extend(r.get("start", {}).get("name") for r in dropped)
                ways = [r for r in ways if not roady(r)]
        keep = ways[: self.t.get("max_routes_per_destination", 5) - 1 - len(short)]
        short = self._distinct([main] + keep, short)
        loop = self._distinct([main] + keep + short, loop)
        place = self._distinct([main] + keep, [r for r in others if r.get("_place")])
        keep = keep + short + loop + place  # the loop past the sights: ranked with the rest (rank_mains)
        out = []
        for r in keep:
            if r["slug"] == PENDING:
                self._set_slug(r, self._variant_slug(main, r))
            r["variant_of"] = main["slug"]
            r["route_label"] = SHORT_LABEL if r.get("_short") else LOOP_LABEL if r.get("_loop") else "Iná cesta"
            r["region"], r["region_name"], r["protected_area"] = main["region"], main["region_name"], main["protected_area"]
            out.append(r)
        self._unused_trails(main, out)
        for r in [main] + others:
            road = r.pop("_road", None)
            if road is not None:  # metres on car roads, kept for the report only (Peter 11 Dec 2026)
                self.report.setdefault("road", {})[r["slug"]] = dict(road, total=r["distance_m"], main=r is main)
            for k in ("_known", "_edges", "_st", "_path", "_alt_of", "_short", "_loop", "_around", "_sights", "_top", "_sc", "_place", "_walk_xy"):
                r.pop(k, None)
        if out:  # one route only: no route fields at all
            main["route_label"] = "Hlavná cesta"
            main["route_count"] = 1 + len(out)
        return out

    @staticmethod
    def assign_labels(main, routes, via):
        """One or two words on why someone would pick each route over the main one, each used once
        per place: of two shorter routes the shortest is "Kratšia", the other gets the next word
        that fits it. `via` maps a route's slug to a known place it passes ("Cez Pajštún")."""
        m = main
        key = lambda r: r["start"]["osm"] or r["start"]["name"]
        starts = [key(m)] + [key(r) for r in routes]
        # Another way from a start the place already has (the main one's or another route's).
        same_start = lambda r: starts.count(key(r)) > 1
        rules = [  # (label, fits, better), better = lower sort key
            ("Autobusom", lambda r: r["transit"] and not m["transit"], lambda r: r["duration_min"]),
            ("Kratšia", lambda r: r["duration_min"] <= m["duration_min"] - 30, lambda r: r["duration_min"]),
            ("Na celý deň", lambda r: r["duration_min"] >= 300 and r["duration_min"] >= m["duration_min"] + 60,
             lambda r: -r["duration_min"]),
            ("Dlhšia", lambda r: r["duration_min"] >= m["duration_min"] + 45, lambda r: -r["duration_min"]),
            ("Menej do kopca", lambda r: m["ascent_m"] and r["ascent_m"] <= 0.7 * m["ascent_m"], lambda r: r["ascent_m"]),
            ("Iným chodníkom", same_start, lambda r: r["duration_min"]),
            ("Okľukou", same_start, lambda r: r["duration_min"]),
        ]
        # The car park by the goal keeps its own word.
        label = {r["slug"]: r["route_label"] for r in routes if r.get("route_label") in (SHORT_LABEL, LOOP_LABEL)}
        used = {"Hlavná cesta", SHORT_LABEL, LOOP_LABEL}
        # A place it passes says the most; then the rules, each word to the route it fits best.
        for r in sorted(routes, key=lambda r: r["duration_min"]):
            v = via.get(r["slug"])
            if v and f"Cez {v}" not in used:
                label[r["slug"]] = f"Cez {v}"
                used.add(label[r["slug"]])
        for word, fits, better in rules:
            free = [r for r in routes if r["slug"] not in label and fits(r)]
            if free:
                label[min(free, key=better)["slug"]] = word
                used.add(word)
        for r in sorted(routes, key=lambda r: r["duration_min"]):
            if r["slug"] in label:
                continue
            # Then the side of the hill it comes up from (the start's name is on the row already).
            sides = [] if same_start(r) else _sides(r)
            word = next((w for w in sides if w not in used), None)
            n = 2
            while word is None or word in used:
                word, n = ("Iná cesta" if n == 2 else f"Iná cesta {n - 1}"), n + 1
            label[r["slug"]] = word
            used.add(word)
        for r in routes:
            r["route_label"] = label[r["slug"]]

    def _set_slug(self, trip, slug):
        trip["slug"] = slug
        trip["gpx_url"] = f"/gpx/{slug}.gpx"

    def _variant_slug(self, main, r):
        """Stable per destination and start: '<main slug>-<start>', another way from that start
        '<main slug>-<start>-ina-cesta'."""
        tag = "alt" if "_alt_of" in r else "short" if r.get("_short") else "loop" if r.get("_loop") else ""
        key = f"v|{main['destination']['osm'] or main['destination']['name']}|{r['start']['osm'] or r['start']['name']}"
        key += f"|{tag}" if tag else ""
        if tag == "loop":  # one per place: the address stays when the car park it starts from changes
            key = f"v|{main['destination']['osm'] or main['destination']['name']}|loop"
        s = self.slugs.get(key)
        if not s or s in self.used_slugs:
            base = (f"{main['slug']}-od-auta" if tag == "short" else f"{main['slug']}-prechadzka" if tag == "loop"
                    else f"{main['slug']}-{slugify(r['start']['name'], 24)}" + ("-ina-cesta" if tag else ""))
            s, n = base, 2
            taken = set(self.slugs.values()) | self.used_slugs
            while s in taken:
                s = f"{base}-{n}"
                n += 1
        self.slugs[key] = s
        self.used_slugs.add(s)
        return s

    def build_pinned(self, p, ths=None, th_nodes=None):
        s, d = p["start"], p["destination"]
        s_node = self.g.snap(s["lat"], s["lon"], 300)
        d_node = self.g.snap(d["lat"], d["lon"], 300)
        if s_node is None or d_node is None:
            self.report["regression"].append(dict(slug=p["slug"], error="start or destination not on the walking graph"))
            return None
        # Same preference for marked trails as every other trip: plain shortest paths cut through
        # unmarked forest tracks (Vysoká z Kuchyne ran half its length off the marked trails).
        dist, succ = self.g.costs_to(d_node, ROUTE_LIMIT * 2)
        out_path = self.g.walk_to_target(succ, s_node, d_node) if np.isfinite(dist[s_node]) else None
        if out_path is None:
            self.report["regression"].append(dict(slug=p["slug"], error="no path"))
            return None
        st = self.make_start(s["name"], s["lat"], s["lon"], None, None, s_node)
        region = self.region_of(d["lat"], d["lon"]) or self.cfg["regions"][-1]
        dest = dict(name=d["name"], kind=p.get("kind", "ine"), lat=d["lat"], lon=d["lon"], ele=None, osm=None, tags={})
        trip = self.make_trip(st, dest, out_path, region, curated=True, slug=p["slug"], name=p["name"],
                              description=p.get("description"))
        if trip is None:
            self.report["regression"].append(dict(slug=p["slug"], error="could not build"))
            return None
        exp = p.get("expect") or {}
        row = dict(slug=p["slug"])
        for k in ("distance_m", "ascent_m", "duration_min"):
            if exp.get(k):
                row[k] = (trip[k], exp[k], (trip[k] - exp[k]) / exp[k])
        self.report["regression"].append(row)
        trip["_known"] = self.known_score(st)
        others = []
        if ths is not None and len(th_nodes):
            others, _ = self.routes_to(d_node, dest, region, ths, th_nodes, known=[self._edge_set(out_path)],
                                       limits=p.get("route_limits"))
        main = trip
        if p.get("main") == "auto" and others:
            main = self._pick_main([trip] + others)
            if main is not trip:
                # The page keeps its address (people saved and shared it); the hand-picked route moves.
                self._set_slug(main, p["slug"])
                self._set_slug(trip, PENDING)
                # Not hand-picked itself: the hand-picked route stays curated (the regression set).
                main["name"] = d["name"]
        main["_score"] = 60
        rest = [r for r in [trip] + others if r is not main]
        main["_others"] = rest + self._alternatives_for(main, rest, d_node, dest, region, [trip] + others,
                                                        p.get("route_limits"))
        if p.get("main") == "auto" and self.t.get("around_target_m"):
            # Kamzík too: the walk round the place from its car park joins its routes; the hand-picked main stays
            # route 1 (Peter 16 Dec 2026: Koliba straight up first, the loop past the tower second).
            walk = self.place_walk(main, d_node, dest, region, {**self.t, **(p.get("route_limits") or {})})
            if walk is not None:
                walk["_place"], walk["_score"], walk["_known"] = True, 60, main.get("_known", 0)
                walk.pop("_around", None)
                if walk.get("_top"):
                    # Parked at the top, walking round it is route 1 (Peter 18 Dec 2026, Kamzík); the hike up stays.
                    walk["_others"] = [main] + main.pop("_others")
                    self._set_slug(walk, p["slug"])
                    self._set_slug(main, PENDING)
                    walk["name"] = d["name"]
                    return walk
                self._set_slug(walk, PENDING)
                main["_others"] = main["_others"] + [walk]
        return main

    # ------------------------------------------------------- trip record --
    def to_goal(self, path, dest):
        """The route on to the goal from where the marked trail leaves off (see GOAL_REACHED_M).
        Returns (path, number of nodes added)."""
        g = self.g
        if dest.get("kind") in GOAL_TAIL_SKIP or len(path) < 1:
            return path, 0
        end = path[-1]
        gap = float(haversine(g.lat[end], g.lon[end], dest["lat"], dest["lon"]))
        if gap <= GOAL_REACHED_M:
            return path, 0
        node = g.snap(dest["lat"], dest["lon"], gap - GOAL_GAIN_M)
        if node is None or node == end:
            return path, 0
        cap = min(GOAL_TAIL_MAX_M, max(GOAL_TAIL_FACTOR * gap, GOAL_TAIL_CASTLE_M if dest.get("kind") == "hrad" else 0))
        key = (end, node)
        if key not in self._tails:
            dist, pred = g.costs_from(end, cap * 1.6)  # graph cost: a road counts 1.6 times its length
            tail = g.walk_from_source(pred, end, node) if np.isfinite(dist[node]) else None
            if tail is not None and (len(tail) < 2 or float(g.edge_len[g.edges(tail)].sum()) > cap):
                tail = None
            self._tails[key] = tail
        tail = self._tails[key]
        if tail is None:
            return path, 0
        path = list(path)
        tail = list(tail)
        # The shortest way on may first go back down the way you came: then the route turns off lower down.
        while len(path) > 1 and len(tail) > 1 and tail[1] == path[-2]:
            path.pop()
            tail.pop(0)
        if len(tail) < 2:
            return path, 0
        self.report["to_goal"] = self.report.get("to_goal", 0) + 1
        return path + tail[1:], len(tail) - 1

    def make_trip(self, st, dest, out_path, region, curated, slug=None, name=None, description=None, back_path=None):
        """`back_path`, when given, is the way from the goal back to the start (a loop, loop_walk)."""
        g = self.g
        trail_path = out_path
        out_path, tail_n = self.to_goal(out_path, dest)
        if back_path is not None and out_path[-1] != back_path[0]:
            # to_goal walked on past where the way back starts: come back over those last steps first.
            # to_goal may also cut the walk short or end elsewhere: then there is no loop from here.
            i = out_path.index(back_path[0]) if back_path[0] in out_path else None
            back_path = (out_path[i:][::-1] + list(back_path[1:])) if i is not None else None
            if back_path is None:
                return self._reject("loop does not meet the way up")
        if back_path is None and g.has_oneway(out_path):
            # Kept off the way up where it can be, so the way back is a way back, not the same path beside it.
            pos = g.data_pos(out_path)
            old = g.G.data[pos].copy()
            g.G.data[pos] = old * self.t.get("loop_penalty", 8.0)
            try:
                dist, pred = g.costs_from(out_path[-1], ROUTE_LIMIT * 2)
                back_path = g.walk_from_source(pred, out_path[-1], out_path[0]) if np.isfinite(dist[out_path[0]]) else None
            finally:
                g.G.data[pos] = old
            if back_path is None:
                return self._reject("one-way path without a way back")
            # A way back forced by a one-way path that crosses the way up is a figure 8 nobody would walk (Peter
            # 17 Dec 2026: "random or weird" long loops, Trávny Ždiar). A gorge walked one way keeps its loop.
            whole = out_path + back_path[1:]
            # Crossings (and paths within 12 m): up a one-way ladder and down the path beside it is the loop it makes.
            if dest["kind"] != "roklina" and max(self._figure8(whole, g.edge_len[g.edges(whole)], pinch_m=12.0),
                                                 _drawn_lobes([[g.lon[n], g.lat[n]] for n in whole])) >= \
                    self.t.get("place_lobe_share", 0.25):
                return self._reject("one-way path: the way back crosses the way up")
        full = out_path + (back_path[1:] if back_path else [])
        turn = len(out_path) - 1

        lat, lon = g.lat[full], g.lon[full]
        e_idx = g.edges(full) if len(full) > 1 else np.zeros(0, int)
        e_len = g.edge_len[e_idx]
        e_way = [g.ways[w] for w in g.edge_way[e_idx]]
        # The marking of each step; a pavement beside a marked road takes the road's (pipeline/beside.py).
        # marked_share below stays the share of marked ways walked, so the same routes pass the checks.
        e_colour = self.marked_lines.fill(lat, lon, [self._colour(w) for w in e_way])
        total = float(e_len.sum())
        marked_len = float(sum(L for L, w in zip(e_len, e_way) if w.routes))
        # Metres walked on car roads by kind, there and back (the report's "Walking on car roads").
        road = {}
        for L, w in zip(e_len, e_way):
            cls = osm_mod.road_class(w)
            if cls:
                road[cls] = road.get(cls, 0.0) + float(L) * (1 if back_path else 2)
        road = {k: int(round(v)) for k, v in road.items()}
        # The last steps to the goal (to_goal) are off the marked trail by nature: they don't count
        # against the marked share, so a route isn't dropped for walking up to the castle gate.
        tail_len = float(e_len[len(out_path) - 1 - tail_n: len(out_path) - 1].sum()) if tail_n else 0.0
        out_len = float(e_len[:turn].sum())
        walk_len = total if back_path else 2 * out_len
        if walk_len <= 0:
            return self._reject("empty path")

        # elevation
        rl, ro, rt = resample(lat, lon, 20.0)
        ele = self.dem.sample(rl, ro) if self.dem else np.full(len(rl), np.nan)
        have_dem = np.isfinite(ele).mean() > 0.9
        if have_dem:
            ele = _smooth(_fill(ele), 5)
            turn_t = float(np.cumsum(np.concatenate([[0], e_len]))[turn])
            k = int(np.searchsorted(rt, turn_t))
            up1, down1 = ascent_descent(ele[: k + 1].tolist(), 5.0)
            if back_path:
                up2, down2 = ascent_descent(ele[k:].tolist(), 5.0)
            else:
                up2, down2 = down1, up1
            max_ele = float(np.nanmax(ele))
        else:
            e0 = st.ele
            e1 = dest["ele"]
            climb = max(0.0, (e1 or 0) - (e0 or e1 or 0))
            up1, down1, up2, down2 = climb, 0.0, 0.0, climb
            max_ele = e1
        up, down = up1 + up2, down1 + down2
        duration = round_up_15(din33466_minutes(walk_len, up, down))
        max_sac = max((w.sac for w in e_way), default=0)
        difficulty = (
            "tazka" if duration >= 360 or up >= 1000 or max_sac >= 4
            else "lahka" if duration <= 180 and up <= 400 and max_sac <= 2
            else "stredna"
        )
        # Ladders, chains or a via ferrata on the way are no family walk, however short (outside review, Dec 2026:
        # Dolné diery "s lávkami a rebríkmi" was marked for families).
        climbs = any(w.highway == "ladder" or "ladder=yes" in w.tags or any(t.startswith("via_ferrata_scale=") for t in w.tags)
                     for w in e_way)
        family = difficulty == "lahka" and duration <= 150 and max_sac <= 2 and not climbs

        # marking colours by length
        col_len = {}
        for L, c in zip(e_len, e_colour):
            if c:
                col_len[c] = col_len.get(c, 0) + L
        marking = sorted(col_len, key=lambda c: -col_len[c])

        # rules
        refs = {g.routes[i]["ref"] for w in e_way for i in w.routes if g.routes[i]["ref"]}
        tags = set().union(*(w.tags for w in e_way)) if e_way else set()
        closure_ids = sorted(self.closures.match(rl, ro, refs, tags, (dest["lat"], dest["lon"]), dest.get("name")))  # the trip database lists them by id (lib/tripDb.test.ts)
        # A way closed part of the year in OSM ("access:conditional=no @ (Nov 01-Jun 14)") that no hand-kept
        # rule covers: listed in the build log so a rule with a source gets written (outside logic check L3).
        seasonal = sorted(x for x in tags if x.startswith(("access:conditional=no", "foot:conditional=no")))
        if seasonal and not closure_ids:
            self.report.setdefault("seasonal_ways", []).append((dest["name"], seasonal))
        fee_rule_ids = self.fees.match(rl, ro, refs, tags)
        fees = self._fees(dest, fee_rule_ids)
        # The last steps to the goal cross ground for paying visitors (a castle's courtyards behind the ticket
        # office, Trenčiansky hrad): say there is an entry fee, even when the goal itself has no fee tag
        # (Peter 6 Dec 2026). The amount comes only from a tag or a fee rule, never guessed.
        if tail_n and not any(f["kind"] == "vstupne" for f in fees):
            first = len(out_path) - 1 - tail_n
            paid = next((w for w in e_way[first: len(out_path) - 1] if PAID_TAGS & w.tags), None)
            if paid is not None:
                fees.append(dict(kind="vstupne", text="Vstupné", amount_eur=None, source="osm",
                                 source_url=f"https://www.openstreetmap.org/way/{paid.id}", rule_id=None))

        # path for the JSON: simplified, with elevation and colour runs
        xy = self.proj.xy(lat, lon)
        keep = rdp_indices(xy, 5.0)
        # The goal and every change of marking stay on the line, so each stored piece has one colour.
        path_pts, runs = colour_runs(list(keep) + [turn], e_colour, len(full) - 1 if back_path else turn)
        pe = self.dem.sample(lat[path_pts], lon[path_pts]) if (self.dem and have_dem) else np.full(len(path_pts), np.nan)
        path = [[round(float(lon[i]), 6), round(float(lat[i]), 6), None if not np.isfinite(e) else int(round(e))]
                for i, e in zip(path_pts, pe)]

        # POIs along the walk
        pois = []
        if self.poi_tree is not None:
            pxy = self.proj.xy(rl, ro)
            hits = set()
            for lst in self.poi_tree.query_ball_point(pxy, self.t["poi_max_m"]):
                hits.update(lst)
            for i in sorted(hits):
                f = self.poi_feats[i]
                if f.osm == dest["osm"]:
                    continue
                pois.append(dict(kind=self.poi_kinds[i], name=f.name, location=_loc(f.lat, f.lon), osm=f.osm,
                                 **_food(self.poi_kinds[i], f)))
            pois = pois[:20]

        parking = [_parking(d, f) for d, f in st.parking[:4]]
        if back_path and self.parking_tree is not None and self.t.get("loop_park_on_m"):
            # A loop can be walked from any car park on it, the same loop from another start (Peter 12 Dec 2026,
            # Skalka: the loop from Krahule passes the Skalka car park). The trip pages join the loop there
            # (lib/trailJoin.ts) when the car park is closer to the loop than to its start.
            have = {p["osm"] for p in parking}
            pxy = self.proj.xy(rl, ro)
            on = {}
            for k, lst in enumerate(self.parking_tree.query_ball_point(pxy, self.t["loop_park_on_m"])):
                for i in lst:
                    on.setdefault(i, k)
            extra = []
            for i, k in sorted(on.items(), key=lambda x: x[1]):
                f = self.osm.parking[i]
                d = float(haversine(st.lat, st.lon, f.lat, f.lon))
                if f.osm in have or d < self.t.get("loop_park_apart_m", 500) or self._public_score(f) < 1 \
                        or (self.car_ok and not self.car_ok(f)) or not self.in_country(f.lat, f.lon):
                    continue
                # One car park per stretch of the loop: the next must be well along it.
                if extra and haversine(extra[-1][1].lat, extra[-1][1].lon, f.lat, f.lon) < self.t.get("loop_park_apart_m", 500):
                    continue
                extra.append((d, f))
            parking = parking[:3] + [_parking(d, f) for d, f in extra[: self.t.get("loop_parks_max", 3)]]
        stops = [_stop(d, f) for d, f in st.stops]
        stops = stops[:3] + [s for s in stops[3:] if s["mode"] == "vlak"][:1]

        key = f"{dest['osm'] or dest['name']}|{st.osm or st.name}"
        slug = slug or self._slug(key, dest["name"], slugify(st.name, 24), where=(dest["lat"], dest["lon"]))
        name = name or dest["name"]
        lats_all, lons_all = np.asarray(lat), np.asarray(lon)
        trip = dict(
            slug=slug,
            name=name,
            description=description or self._describe(dest, st, marking, bool(back_path)),
            region=region["id"],
            region_name=region["name"],
            protected_area=region.get("protected_area"),
            destination=dict(name=dest["name"], kind=dest["kind"], location=_loc(dest["lat"], dest["lon"]),
                             ele_m=_int(dest["ele"] or (float(ele[k]) if have_dem else None)), osm=dest["osm"]),
            start=dict(name=st.name, location=_loc(st.lat, st.lon),
                       ele_m=_int(st.ele or (float(ele[0]) if have_dem else None)), osm=st.osm),
            parking=parking[0] if parking else None,
            transit=stops[0] if stops else None,
            route="okruh" if back_path else "tam-a-spat",
            distance_m=int(round(walk_len)),
            ascent_m=int(round(up)),
            duration_min=duration,
            max_ele_m=_int(max_ele),
            difficulty=difficulty,
            family_friendly=family,
            marking=marking,
            marked_share=round(min(1.0, marked_len / (total - tail_len)), 2) if total - tail_len > 0 else 0.0,
            fees=fees,
            closure_rule_ids=closure_ids,
            rank=0,
            bbox=[round(float(lons_all.min()), 5), round(float(lats_all.min()), 5),
                  round(float(lons_all.max()), 5), round(float(lats_all.max()), 5)],
            curated=curated,
            gpx_url=f"/gpx/{slug}.gpx",
            path=path,
            turnaround_index=path_pts.index(turn),
            marking_runs=runs,
            parking_alternatives=parking[1:],
            transit_alternatives=stops[1:],
            pois=pois,
            _gpx=(lat, lon, ele if have_dem else None, rt, turn, bool(back_path)),
            _st=st,
            _path=trail_path,
            _full=full,
            _road=road,
        )
        return trip

    def _colour(self, way):
        return self._routes_colour(way.routes)

    def _routes_colour(self, routes):
        cols = [self.g.routes[i]["colour"] for i in routes if self.g.routes[i]["colour"]]
        if not cols:
            return None
        return min(cols, key=lambda c: COLOUR_ORDER.index(c))

    def _fees(self, dest, rule_ids):
        fees = []
        t = dest["tags"]
        if t.get("fee") == "yes" or t.get("charge"):
            charge = t.get("charge")
            amount = _num(re.sub(r"[^\d.,]", " ", charge or "").replace(",", ".").split()[0]) if charge and re.search(r"\d", charge) else None
            fees.append(dict(kind="vstupne", text=f"Vstupné{': ' + charge if charge else ''}", amount_eur=amount,
                             source="osm", source_url=f"https://www.openstreetmap.org/{dest['osm']}" if dest["osm"] else None,
                             rule_id=None))
        for rid in rule_ids:
            r = next(x["rule"] for x in self.fees.rules if x["id"] == rid)
            fees.append(dict(kind="vstupne", text=r["text"], amount_eur=r.get("amount_eur"), source="rule",
                             source_url=r["source_url"], rule_id=rid))
        return fees

    def _collision_tag(self, dest, region):
        """What tells two places of one name apart in a slug: the nearest village, else the region
        (not the start's name: "ostredok-kralova-studna-hotel")."""
        if self._village_names is None:
            self._village_names = names.Places(getattr(self.osm, "places", []))
        village = self._village_names.nearest(dest["lat"], dest["lon"], avoid=dest["name"])
        return slugify(village, 24) if village else region["id"]

    def _slug(self, key, dest_name, tag, where=None):
        """Stable slug per destination: a new start for the same destination keeps the URL.
        On a name collision the slug gets `tag` (see _collision_tag). `where` (lat, lon): see _remapped_slug."""
        dest_key = key.split("|")[0]
        known = self.slugs.get(dest_key) or next(
            (v for k, v in self.slugs.items() if k.split("|")[0] == dest_key and v not in self.used_slugs), None)
        if not known and where is not None:
            known = self._remapped_slug(dest_key, dest_name, where)
        if known and known not in self.used_slugs:
            s = known
        else:
            base = slugify(dest_name)
            s = base
            taken = set(self.slugs.values()) | self.used_slugs
            if s in taken:
                s = f"{base}-{tag}"
            n = 2
            while s in taken:
                s = f"{base}-{n}"
                n += 1
        self.slugs[dest_key] = s
        self.used_slugs.add(s)
        return s

    def _other_lake_nearer(self, f, node):
        """Whether another tarn's middle lies clearly nearer (by LAKE_NEARER_M) to graph node `node` than tarn f's does.
        A trail between two tarns leads to both (Veľké and Malé Hincovo pleso, 297 m against 271 m)."""
        if not hasattr(self, "_lakes"):
            self._lakes = [x for k, x in self.osm.destinations if k == "pleso"]
            self._lake_tree = cKDTree(self.proj.xy([x.lat for x in self._lakes], [x.lon for x in self._lakes])) if self._lakes else None
        if self._lake_tree is None:
            return False
        la, lo = self.g.lat[node], self.g.lon[node]
        mine = float(haversine(la, lo, f.lat, f.lon))
        return any(x.osm != f.osm and d < mine - LAKE_NEARER_M
                   for d, x in self._near(self._lake_tree, self._lakes, la, lo, mine))

    def _remapped_slug(self, dest_key, dest_name, where):
        """Last week's address of this place when OSM mapped it again under a new id (a point redrawn as an outline:
        Rozhľadňa Surovina got a new address on 14-15 Dec 2026, report 48 B47): a slug of the same name, published
        last week within REMAP_M of here, whose old OSM object gives no goal this week. None otherwise."""
        prev = getattr(self, "prev_places", None)
        live = getattr(self, "_cand_keys", None)
        if not prev or live is None:
            return None
        base = slugify(dest_name)
        for k, v in self.slugs.items():
            if "|" in k or k == dest_key or k in live or v in self.used_slugs or v not in prev:
                continue
            if v != base and not re.fullmatch(re.escape(base) + r"-[a-z0-9-]+", v):
                continue
            lat, lon = prev[v]
            if haversine(lat, lon, where[0], where[1]) <= REMAP_M:
                self.report.setdefault("remapped", []).append((dest_name, k, dest_key, v))
                return v
        return None

    @staticmethod
    def _describe(dest, st, marking, loop):
        n = dest["name"]
        ele = dest["ele"]
        first = {
            "vrchol": f"Výstup na vrchol {n}" + (f" ({int(ele)} m)" if ele else "") + ".",
            "vyhliadka": f"Výlet k vyhliadke {n}.",
            "hrad": f"Výlet k hradu: {n}.",
            "chata": f"Výlet k horskej chate: {n}.",
            "pleso": f"Výlet k plesu: {n}." if "pleso" in n.lower() else f"Výlet k vode: {n}.",
            "vodopad": f"Výlet k vodopádu: {n}.",
            "jaskyna": f"Výlet k jaskyni: {n}.",
            "roklina": f"Výlet do doliny: {n}." if "dolin" in n.lower() else f"Výlet do rokliny: {n}.",
        }.get(dest["kind"], f"Výlet: {n}.")
        # The loop is a property of the route, not part of the start's name: "Štart: X (okruh)."
        second = f"Štart: {st.name} (okruh)." if loop else f"Štart: {st.name}, späť rovnakou cestou."
        third = ""
        if marking:
            cols = [COLOUR_SK[c] for c in marking[:3]]
            third = " Po " + (" a ".join([", ".join(cols[:-1]), cols[-1]]) if len(cols) > 1 else cols[0]) + (" značke." if len(cols) == 1 else " značke.")
        return f"{first} {second}{third}"

    @staticmethod
    def _rank(trips):
        if not trips:
            return
        hi = max(t["_score"] for t in trips) or 1
        for t in trips:
            t["rank"] = int(round(100 * t.pop("_score") / hi))


# ---------------------------------------------------------------- utils --
SIDES4 = ["Zo severu", "Z východu", "Z juhu", "Zo západu"]
SIDES8 = ["Zo severu", "Zo severovýchodu", "Z východu", "Z juhovýchodu", "Z juhu", "Z juhozápadu", "Zo západu",
          "Zo severozápadu"]


def _sides(r):
    """Where a route's start lies seen from its goal, as a label: the nearest of four sides, then of eight."""
    s, d = r["start"].get("location"), r.get("destination", {}).get("location")
    if not s or not d:
        return []
    dx = (s["lon"] - d["lon"]) * math.cos(math.radians(d["lat"]))
    dy = s["lat"] - d["lat"]
    deg = math.degrees(math.atan2(dx, dy)) % 360
    return [SIDES4[int((deg + 45) // 90) % 4], SIDES8[int((deg + 22.5) // 45) % 8]]


def _same_goal(a, b):
    """Could two goal kinds this close be one place? A waterfall in a gorge, or a peak above one, is a
    goal of its own (Kmeťov vodopád, Závojový vodopád in Suchá Belá)."""
    if a == b:
        return True
    return not ({a, b} <= DISTINCT_GOALS or "roklina" in (a, b))


def _num(v):
    if v is None:
        return None
    try:
        x = float(str(v).replace(",", ".").split()[0].rstrip("m"))
    except (ValueError, IndexError):
        return None
    return x if math.isfinite(x) else None  # ele=nan, ele=inf


def _population(tags):
    try:
        return int(str(tags.get("population", "0")).replace(" ", "").replace(",", "").split(".")[0] or 0)
    except ValueError:
        return 0


def _int(v):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else int(round(v))


def _food(kind, f):
    """A food place's kind of food place (restaurant, café or bar, buffet) for its pictogram."""
    return {"food": osm_mod.food_kind(f.tags)} if kind == "obcerstvenie" else {}


def _loc(lat, lon):
    return dict(lat=round(float(lat), 6), lon=round(float(lon), 6))


def _cars(f):
    """Cars a car park holds: its capacity tag, else from its area, else a small one."""
    cap = _num(f.tags.get("capacity"))
    if cap:
        return cap
    area = f.tags.get("_area_m2")
    return area / 25 if area else 8


def _paid(tags):
    """True when a car park charges, False when it says it is free, None when OSM doesn't say. A fee with hours
    ("fee=06:00-18:00") or a charge tag counts as paid: the Rysy car park says charge=15 EUR (report 37 L17)."""
    fee = tags.get("fee")
    if fee == "no" and not tags.get("charge"):
        return False
    if (fee and fee != "no") or tags.get("charge"):
        return True
    return None


def _parking(d, f):
    return dict(name=f.name, location=_loc(f.lat, f.lon), walk_m=int(round(d)), fee=_paid(f.tags), osm=f.osm)


def _stop(d, f):
    return dict(name=f.name, mode=f.tags["_mode"], location=_loc(f.lat, f.lon), walk_m=int(round(d)), osm=f.osm)


def _fill(a):
    a = np.asarray(a, float)
    ok = np.isfinite(a)
    if ok.all() or not ok.any():
        return a
    idx = np.arange(len(a))
    a[~ok] = np.interp(idx[~ok], idx[ok], a[ok])
    return a


def _smooth(a, w):
    if len(a) < w:
        return a
    k = np.ones(w) / w
    pad = w // 2
    return np.convolve(np.pad(a, pad, mode="edge"), k, mode="valid")
