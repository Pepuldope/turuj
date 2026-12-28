"""Read what the trip pipeline needs from an OpenStreetMap extract (.osm.pbf or .osm).

Two passes over the file: hiking route relations first (relations come last in
the file, and we need them to know which ways are marked), then nodes and ways
with locations. A short pass after that places the goals mapped as relations (a castle
drawn as a multipolygon, Strečno) at the centre of their member ways. A last, optional pass
assembles the country border to keep only Slovak towns and trailheads.
"""

from types import SimpleNamespace

from dataclasses import dataclass, field

import numpy as np
import osmium

WALK_HIGHWAYS = {
    "path", "footway", "track", "steps", "bridleway", "pedestrian", "cycleway", "ladder",
    "residential", "unclassified", "service", "living_street", "tertiary", "road",
}
FOOTPATHS = {"path", "footway", "track", "steps", "bridleway", "pedestrian", "cycleway", "ladder"}
# A plain `oneway` binds walkers only on ways made for walking (outside review A60, 6 Dec 2026): on a
# cycleway, track or bridleway it is meant for bikes, carts and horses; `oneway:foot` always counts.
ONEWAY_FOR_WALKERS = {"path", "footway", "steps"}


def bike_trail(t):
    """A path built for mountain bikes (bike-park "Výstupový trail", mtb:scale): its plain `oneway` is for bikes.
    Read as binding walkers it forced random loops back down (Trávny Ždiar, Peter 17 Dec 2026)."""
    return bool(t.get("mtb:scale") or t.get("mtb") or t.get("bicycle") in ("yes", "designated")
                or (t.get("name") or "").lower().endswith(" trail"))
SAC = {
    "hiking": 1, "mountain_hiking": 2, "demanding_mountain_hiking": 3,
    "alpine_hiking": 4, "demanding_alpine_hiking": 5, "difficult_alpine_hiking": 6,
}
KST_COLOURS = {"red": "red", "blue": "blue", "green": "green", "yellow": "yellow", "black": "black"}
NO_ACCESS = {"no", "private"}
FOOT_OK = {"yes", "designated", "permissive"}
# way tags kept for rule selectors (way_tags in fee-rules.json and closure-rules.json)
# "foot" and "maxspeed": road_class's "confirmed safe road" rule reads them (outside review, Dec 2026: they were dropped
# on load, so the rule never worked).
WATCH_TAGS = {"highway", "ladder", "foot", "maxspeed", "oneway", "oneway:foot", "via_ferrata_scale", "access", "fee",
              "access:conditional", "foot:conditional", "surface", "tracktype", "motor_vehicle", "vehicle",
              "motorcar", "sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right", "footway"}
SIDEWALK = {"both", "left", "right", "yes"}
PAVED = {"asphalt", "paved", "concrete", "concrete:plates", "paving_stones", "sett", "chipseal"}


def road_class(way):
    """What a walker treads ('sidewalk': a car road with a pavement tagged on it) (Peter 11 Dec 2026: routes should keep off car roads): 'tertiary' (a road between
    villages), 'minor' (unclassified / road), 'street' (residential / living_street), 'service', 'paved' (an
    asphalt track or path, often a forestry road), or None (a footpath, a forest track)."""
    hw = way.highway
    tags = way.tags
    if hw in CAR_ROADS:
        # a road closed to cars (a forestry or valley road behind a barrier) walks like a track: 'closed'
        for key in ("motorcar", "motor_vehicle", "vehicle", "access"):
            v = next((t.split("=", 1)[1] for t in tags if t.startswith(key + "=")), None)
            if v is not None:
                if v in CAR_CLOSED:
                    return "closed"
                break
    if hw in CAR_ROADS and (any(f"{k}={v}" in tags for k in ("sidewalk", "sidewalk:both", "sidewalk:left",
                                                             "sidewalk:right") for v in SIDEWALK)):
        return "sidewalk"  # a road with a pavement drawn on it (Peter 12 Dec 2026: walkways by the road are fine)
    if hw in CAR_ROADS and ("foot=designated" in tags or any(f"maxspeed={v}" in tags for v in ("5", "10", "20", "30"))):
        # Marked safe for walkers in the map data: a road meant for walking, or cars at 30 km/h at most (Peter 15 Dec
        # 2026: roads between villages only "unless they are confirmed safe"). Walks like a road with a pavement.
        return "sidewalk"
    if hw == "tertiary":
        return "tertiary"
    if hw in ("unclassified", "road"):
        return "minor"
    if hw in ("residential", "living_street"):
        return "street"
    if hw == "service":
        return "service"
    if any(f"surface={v}" in tags for v in PAVED) or "tracktype=grade1" in tags:
        return "paved"
    if hw == "track":
        # a wide forest road walks like a road (Peter 12 Dec 2026, Skalka: "still going on roads"): 'gravel'
        # (grade2, a gravel road), 'forest_road' (grade3), 'track' (no grade given); grade4/5 are ruts in the
        # grass and walk like a path (None)
        if "tracktype=grade2" in tags:
            return "gravel"
        if "tracktype=grade3" in tags:
            return "forest_road"
        if not any(t.startswith("tracktype=") for t in tags):
            return "track"
    return None
# A path graded as a via ferrata (any grade but 0, "protected path, no gear") needs a ferrata set:
# no trip walks it (Peter, 2026-11-24). highway=via_ferrata is not in WALK_HIGHWAYS at all.
NO_GEAR_FERRATA = {None, "0"}


@dataclass
class Feature:
    osm: str
    name: str | None
    lat: float
    lon: float
    tags: dict


@dataclass
class Way:
    id: int
    nodes: np.ndarray  # OSM node ids
    lats: np.ndarray
    lons: np.ndarray
    highway: str
    sac: int
    oneway: int  # 0 both ways, 1 forward only, -1 backward only (walking)
    routes: list  # indices into OsmData.routes
    tags: frozenset  # "k=v" strings from WATCH_TAGS


@dataclass
class OsmData:
    routes: list = field(default_factory=list)  # dicts: id, ref, colour, name
    ways: list = field(default_factory=list)
    # (lats, lons, route indices) of marked ways no trip walks: a main road, a closed track. The signs
    # still stand there, beside the pavement the trip does walk (pipeline/beside.py).
    marked_lines: list = field(default_factory=list)
    guideposts: list = field(default_factory=list)
    parking: list = field(default_factory=list)
    stops: list = field(default_factory=list)
    trailheads: list = field(default_factory=list)  # highway=trailhead: where people start walking (C269)
    destinations: list = field(default_factory=list)  # (kind, Feature)
    pois: list = field(default_factory=list)  # (kind, Feature)
    towns: list = field(default_factory=list)
    places: list = field(default_factory=list)  # villages and towns near trails (how well known a start is)
    included: dict = field(default_factory=dict)  # osm ref -> Feature, for the config `include:` list (any kind of object)
    included_kinds: dict = field(default_factory=dict)  # osm ref -> the kind its `include:` entry gives it
    others: list = field(default_factory=list)  # well-known named features that are no goal kind (report only)
    probes: dict = field(default_factory=dict)  # name -> [(lat, lon)]
    named: list = field(default_factory=list)  # (name, plain name, lat, lon) whose plain name holds a name_keys entry
    border: object = None  # shapely geometry of the country, or None
    data_at: str | None = None
    parking_dropped: list = field(default_factory=list)  # car parks reached only over closed roads (report)
    # Ways of a route=via_ferrata relation (Kyseľ): (lats, lons) for the goal check; no trip walks them.
    ferrata_lines: list = field(default_factory=list)
    ferrata_dropped: list = field(default_factory=list)  # goals on a via ferrata (report)


def kst_colour(tags):
    """Trail colour from osmc:symbol ('red:white:red_bar') or colour."""
    sym = tags.get("osmc:symbol", "")
    for part in [sym.split(":")[0], sym.split(":")[2].split("_")[0] if sym.count(":") >= 2 else ""]:
        if part in KST_COLOURS:
            return KST_COLOURS[part]
    return KST_COLOURS.get(tags.get("colour", "").lower())


def plain(name):
    """Lower case without diacritics, for loose name matching ("Rázcestie nad Žabím potokom")."""
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFKD", name.lower()) if not unicodedata.combining(c))


def clean_name(t):
    """Slovak name: name:sk if present, else the first part of bilingual names like 'Volovec / Wołowiec'."""
    name = t.get("name:sk") or t.get("name")
    if name and " / " in name:
        name = name.split(" / ")[0].strip()
    return tidy_name(name)


def tidy_name(name):
    """Bus stop names keep the timetable's empty middle part ("Malatiná,,Lata", "Smolenice,,OcÚ"): one comma."""
    if not name:
        return name
    return __import__("re").sub(r"\s*,(\s*,)+\s*", ", ", name).strip()


# Gorges people walk through: Jánošíkove diery, Zejmarská roklina, Prielom Hornádu, Kyseľ (tiesňava).
GORGE_WORDS = __import__("re").compile(r"roklin|tiesňav|diery|prielom|kaňon|soutěsk", __import__("re").I)
VALLEYS = ("valley", "gully", "gorge", "canyon")
# A valley drawn as a short stub (Vrátna dolina: 3 nodes at Starý dvor) says nothing about its length: not a gorge
# unless its name or tags say so (report 37 L9).
GORGE_MIN_M = 600
GORGE_MAX_M = 4500  # a valley this short with an article is a gorge (Suchá Belá, Sokolia dolina); longer is a valley
ROCKS = ("rock", "stone", "cliff", "arch", "rock_formation", "bare_rock")
NOT_SIGHTS = ("historic", "building", "amenity", "man_made", "religion", "memorial", "railway", "leisure", "shop",
              "office", "craft", "place", "landuse", "waterway")
MAIN_KEYS = ("natural", "tourism", "historic", "leisure", "man_made", "waterway", "boundary", "amenity", "landuse",
             "geological", "building", "place")


def main_tag(t):
    return next((f"{k}={t[k]}" for k in MAIN_KEYS if t.get(k)), "?")


def destination_kind(t):
    name = t.get("name", "")
    low = name.lower()
    if "ferrat" in low:
        # a via ferrata is a climb, not a walk ("Via Ferrata Skalka (... Jánošíkove diery)"), whatever it is
        # tagged as: "Via ferrata Sokolie skaly" is a viewpoint in OSM (report 38 J14, 11 Dec 2026)
        return None
    if t.get("natural") == "peak":
        return "vrchol"
    if t.get("man_made") == "tower" and t.get("tower:type") == "observation":
        return "vyhliadka"
    if t.get("tourism") == "viewpoint":
        return "vyhliadka"
    if t.get("historic") == "castle" and t.get("castle_type") not in ("palace", "manor", "stately", "citywalls"):
        return "hrad"
    if t.get("historic") == "ruins" and (t.get("ruins") == "castle" or "hrad" in low):
        return "hrad"
    if t.get("tourism") == "alpine_hut":
        return "chata"
    if t.get("waterway") == "waterfall":
        return "vodopad"
    if t.get("natural") == "water" and ("pleso" in low or (
            # a lake people travel to (Morské oko, a Štiavnica tajch), not every fishing pond: it has an article
            (t.get("wikipedia") or t.get("wikidata")) and t.get("water") in (None, "lake", "oxbow")
            and any(w in low for w in ("jazero", "oko", "tajch")))):
        return "pleso"
    if t.get("natural") == "cave_entrance" and (t.get("show_cave") == "yes" or t.get("tourism") == "attraction" or t.get("fee")):
        return "jaskyna"
    known = t.get("wikipedia") or t.get("wikidata")
    gorge_word = GORGE_WORDS.search(name) or GORGE_WORDS.search(t.get("wikipedia", ""))
    cirque = any(w in low for w in ("kotlin", "kotol"))  # "Kotlina pod Prielomom" is a Tatra cirque
    if t.get("natural") in VALLEYS and not cirque and (gorge_word or t.get("natural") in ("gorge", "canyon") or (
            known and GORGE_MIN_M <= t.get("_len_m", GORGE_MIN_M) <= GORGE_MAX_M)):
        return "roklina"
    if t.get("tourism") == "attraction" and gorge_word and t.get("natural") not in ("saddle", "peak"):
        return "roklina"  # Jánošíkove diery is mapped as one point
    # A sight in nature with its own article: a rock town, a famous rock, Kláštorisko. Not churches,
    # memorials, manors or museums that happen to be tagged as attractions.
    if known and t.get("natural") not in ("saddle", "peak") and (t.get("natural") in ROCKS or (
            t.get("tourism") == "attraction" and not any(t.get(k) for k in NOT_SIGHTS))):
        return "ine"
    return None


def poi_kind(t):
    if t.get("tourism") == "viewpoint" or t.get("tower:type") == "observation":
        return "vyhliadka"
    # Ruins of anything (a bunker, a chapel) are not a castle.
    if t.get("historic") == "castle" or (t.get("historic") == "ruins" and (
            t.get("ruins") == "castle" or "hrad" in t.get("name", "").lower())):
        return "hrad"
    if t.get("tourism") in ("alpine_hut", "chalet"):
        return "chata"
    if t.get("tourism") == "wilderness_hut" or t.get("amenity") == "shelter":
        return "utulna"
    if t.get("amenity") in ("restaurant", "pub", "fast_food", "cafe"):
        return "obcerstvenie"
    if t.get("natural") == "spring" or t.get("amenity") == "drinking_water":
        return "pramen"
    if t.get("leisure") == "playground":
        return "ihrisko"
    return None


def food_kind(t):
    """Which pictogram a food place gets on the site (lib/food.ts): restaurant, café or bar, or buffet.
    Mountain buffets are often tagged as restaurants, so the name decides those."""
    if t.get("amenity") == "fast_food" or "bufet" in (t.get("name") or "").lower():
        return "bufet"
    if t.get("amenity") in ("cafe", "pub", "bar"):
        return "kaviaren"
    return "restauracia"


def stop_mode(t):
    # A seasonal tourist road-train stop ("vláčik na Hrad", Čachtice) is no bus stop (report 37 L31)
    if __import__("re").search(r"vláčik|vlacik|turistick\w* vlak", t.get("name", ""), __import__("re").I):
        return None
    if t.get("railway") in ("station", "halt") and t.get("station") not in ("subway", "funicular"):
        return "vlak"
    if t.get("railway") == "tram_stop":
        return "elektricka"
    if t.get("highway") == "bus_stop" or (t.get("public_transport") == "platform" and t.get("bus") == "yes"):
        return "autobus"
    return None


PLACES = ("city", "town", "village", "suburb", "hamlet")


def _area_m2(lats, lons):
    """Area of a closed way (shoelace on a local flat projection)."""
    k = np.cos(np.radians(lats.mean()))
    x, y = lons * 111320.0 * k, lats * 110540.0
    return float(abs(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2)


# Who may drive a car somewhere, by the most specific of these keys that is set (OSM access hierarchy).
CAR_ACCESS_KEYS = ("motorcar", "motor_vehicle", "vehicle", "access")
# Values that keep an ordinary visitor's car out: officials, residents, delivery vans, permit holders, a
# shop's or office's own customers (Bratislavský hrad, Peter 8 Dec 2026: the two car parks nearest the
# castle are for officials only, reached over roads tagged vehicle=private).
CAR_CLOSED = {"private", "no", "customers", "permit", "delivery", "official", "military", "agricultural",
              "forestry", "emergency", "employees", "staff", "residents", "permissive_residents"}
# Roads a car drives on. Footways, pedestrian zones, steps and forest tracks are left out on purpose.
CAR_ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
             "living_street", "service", "motorway_link", "trunk_link", "primary_link", "secondary_link",
             "tertiary_link", "road"}
# A car park whose nearest car road is closed to the public, and with no public road within this much
# further, is one you can't legally drive to (the castle grounds behind a vehicle=private gate).
CLOSED_ROAD_NEAR_M = 40
OPEN_ROAD_SLACK_M = 20


def car_access(t):
    """The car access value that applies to these tags (most specific key first), or None."""
    for k in CAR_ACCESS_KEYS:
        if t.get(k):
            return t[k]
    return None


def car_closed(t):
    return car_access(t) in CAR_CLOSED


def parking_ok(t):
    return (
        t.get("amenity") == "parking"
        and not car_closed(t)
        and t.get("parking") not in ("garage_boxes", "carports")
    )


def says_public(t):
    """A car park that says itself it is for the public (access=yes, a fee, an operator): kept whatever
    road it sits beside, since the roads' own tags are often less exact than the car park's."""
    return car_access(t) in ("yes", "public", "destination", "permissive") or t.get("fee") not in (None, "no") \
        or bool(t.get("charge")) or bool(t.get("operator"))


def _densify(lats, lons, step_m=20.0):
    """Points every step_m along a line, so a long straight road is not one far-away pair of vertices."""
    out_lat, out_lon = [float(lats[0])], [float(lons[0])]
    k = np.cos(np.radians(float(lats.mean())))
    for i in range(1, len(lats)):
        dx = (lons[i] - lons[i - 1]) * 111320.0 * k
        dy = (lats[i] - lats[i - 1]) * 110540.0
        n = max(1, int(np.hypot(dx, dy) // step_m))
        for j in range(1, n + 1):
            out_lat.append(float(lats[i - 1] + (lats[i] - lats[i - 1]) * j / n))
            out_lon.append(float(lons[i - 1] + (lons[i] - lons[i - 1]) * j / n))
    return out_lat, out_lon


def drop_behind_closed_roads(parking, roads_open, roads_closed):
    """The car parks you can legally drive to: those whose nearest car road is open, or that have an open
    road almost as near. `roads_*` are (lats, lons) point lists along car roads. Returns (kept, dropped)."""
    from scipy.spatial import cKDTree

    if not parking or not roads_closed[0]:
        return parking, []

    def xy(lats, lons):
        lats, lons = np.asarray(lats), np.asarray(lons)
        return np.column_stack([lons * 111320.0 * np.cos(np.radians(48.7)), lats * 110540.0])

    closed = cKDTree(xy(*roads_closed))
    opened = cKDTree(xy(*roads_open)) if roads_open[0] else None
    kept, dropped = [], []
    for f in parking:
        # Someone runs it (a fee, an operator): cars get there whatever the road's tags say (Garáž Hrad,
        # Bratislava). A bare access=yes on the lot itself is not enough: Biely kríž's lot says access=yes
        # but every road to it is motor_vehicle=private (outside logic check L4, 11 Dec 2026).
        if f.tags.get("fee") not in (None, "no") or f.tags.get("charge") or f.tags.get("operator"):
            kept.append(f)
            continue
        p = xy([f.lat], [f.lon])[0]
        dc, _ = closed.query(p)
        do = opened.query(p)[0] if opened is not None else float("inf")
        if dc <= CLOSED_ROAD_NEAR_M and do > dc + OPEN_ROAD_SLACK_M:
            dropped.append(f)
        else:
            kept.append(f)
    return kept, dropped


FERRATA_GOAL_M = 60


def drop_on_ferrata(destinations, ferrata_lines):
    """Goals that are a via ferrata: a goal point, or either end of a goal line (a gorge), within
    FERRATA_GOAL_M of a via ferrata's way (Kyseľ). Returns (kept, dropped)."""
    from scipy.spatial import cKDTree

    if not ferrata_lines:
        return destinations, []
    k = 111320.0 * np.cos(np.radians(48.7))
    pts = [(lo * k, la * 110540.0) for lats, lons in ferrata_lines for la, lo in zip(*_densify(lats, lons))]
    tree = cKDTree(pts)
    kept, dropped = [], []
    for kind, f in destinations:
        probe = [(f.lat, f.lon)] + list((f.tags.get("_ends") or ()) if isinstance(f.tags, dict) else ())
        near = any(tree.query((lo * k, la * 110540.0))[0] <= FERRATA_GOAL_M for la, lo in probe)
        (dropped if near else kept).append((kind, f))
    return kept, dropped


class _Boxes:
    def __init__(self, boxes, pad):
        self.b = [(w - pad, s - pad, e + pad, n + pad) for w, s, e, n in boxes]

    def __contains__(self, latlon):
        lat, lon = latlon
        return any(w <= lon <= e and s <= lat <= n for w, s, e, n in self.b)

    def overlaps(self, lat0, lon0, lat1, lon1):
        return any(lon0 <= e and lon1 >= w and lat0 <= n and lat1 >= s for w, s, e, n in self.b)


def load(path, boxes, probe_names=(), border_relation=14296, name_keys=(), include=()):
    """Read everything inside `boxes` ([w,s,e,n] list), plus towns and probes anywhere. Named features
    inside the boxes whose plain() name contains one of `name_keys` go to `named` (closure sections).
    `include` is the config list of hand-picked objects ({osm: "way/65383743", kind, ...}); each one found
    inside the boxes ends in `data.included`, whatever its tags say."""
    include = {e["osm"]: e for e in include}
    data = OsmData()
    feature_box = _Boxes(boxes, 0.03)
    way_box = _Boxes(boxes, 0.05)
    probe_names = set(probe_names)
    name_keys = tuple(set(name_keys))

    # pass 1: hiking routes
    way_routes = {}
    ferrata_ways = set()
    rel_goals = {}  # goals mapped as a relation (a castle as a multipolygon): placed after pass 2
    for r in osmium.FileProcessor(path, osmium.osm.RELATION):
        t = r.tags
        if t.get("type") == "route" and t.get("route") == "via_ferrata":
            # Kyseľ (Slovenský raj) is mapped as a via ferrata route over ways with no ferrata grade: one way
            # upstream, helmet and ferrata set compulsory (outside logic check L3, 11 Dec 2026).
            ferrata_ways.update(m.ref for m in r.members if m.type == "w")
        elif t.get("type") == "route" and t.get("route") in ("hiking", "foot"):
            idx = len(data.routes)
            data.routes.append(dict(id=r.id, ref=t.get("ref"), colour=kst_colour(t), name=t.get("name")))
            for m in r.members:
                if m.type == "w":
                    way_routes.setdefault(m.ref, []).append(idx)
        elif t.get("type") in ("multipolygon", "site") and (
                (t.get("name") and destination_kind(dict(t))) or f"relation/{r.id}" in include):
            site = t.get("type") == "site"
            rel_goals[r.id] = dict(
                tags=dict(t),
                ways=[m.ref for m in r.members if m.type == "w" and (site or m.role in ("outer", ""))],
                nodes=[m.ref for m in r.members if m.type == "n" and m.role in ("label", "admin_centre")],
            )

    # pass 2: nodes and ways
    def add_feature(o, lat, lon, osm_ref, extra=None):
        t = dict(o.tags)
        if extra:
            t.update(extra)
        name = clean_name(t) or (include.get(osm_ref) or {}).get("name")
        if t.get("name") in probe_names or name in probe_names:
            data.probes.setdefault(name, []).append((lat, lon))
        if name and name_keys and (lat, lon) in feature_box:
            p = plain(name)
            if any(k in p for k in name_keys):
                data.named.append((name, p, lat, lon))
        if t.get("place") in PLACES and name and osm_ref.startswith("node") and (lat, lon) in feature_box:
            data.places.append(Feature(osm_ref, name, lat, lon, {"place": t["place"]}))
        if t.get("place") in ("city", "town") and name and osm_ref.startswith("node"):
            data.towns.append(Feature(osm_ref, name, lat, lon, t))
            return
        if (lat, lon) not in feature_box:
            return
        f = Feature(osm_ref, name, lat, lon, t)
        if osm_ref in include:
            data.included[osm_ref] = f
            data.included_kinds[osm_ref] = include[osm_ref].get("kind")
            return
        if t.get("tourism") == "information" and t.get("information") == "guidepost":
            data.guideposts.append(f)
            # Stoh's summit node is a peak and a guidepost at once: still a goal (report 37 L11)
            if not (name and destination_kind(t)):
                return
        if t.get("highway") == "trailhead":
            data.trailheads.append(f)
        if parking_ok(t):
            data.parking.append(f)
            return
        mode = stop_mode(t)
        if mode and name:
            f.tags["_mode"] = mode
            data.stops.append(f)
            return
        if name:
            kind = destination_kind(t)
            if kind:
                data.destinations.append((kind, f))
            elif t.get("wikidata") and not any(t.get(k) for k in ("place", "landuse", "building", "boundary",
                                                                   "highway", "waterway", "route")):
                data.others.append(f)
            pk = poi_kind(t)
            if pk:
                data.pois.append((pk, f))

    fp = (
        osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.EmptyTagFilter())
    )
    roads_open, roads_closed = ([], []), ([], [])
    for o in fp:
        if o.is_node():
            add_feature(o, o.location.lat, o.location.lon, f"node/{o.id}")
            continue
        t = o.tags
        hw = t.get("highway")
        if hw in CAR_ROADS and t.get("area") != "yes":
            try:
                rl = np.array([n.lat for n in o.nodes])
                rn = np.array([n.lon for n in o.nodes])
            except osmium.InvalidLocationError:
                rl = np.array([])
            if len(rl) >= 2 and feature_box.overlaps(rl.min(), rn.min(), rl.max(), rn.max()):
                dl, dn = _densify(rl, rn)
                into = roads_closed if car_closed(t) else roads_open
                into[0].extend(dl)
                into[1].extend(dn)
        walk = hw in WALK_HIGHWAYS
        feature = hw is None and ("name" in t or t.get("amenity") == "parking")
        marked = o.id in way_routes
        if not (walk or feature or marked or o.id in ferrata_ways):
            continue
        try:
            lats = np.array([n.lat for n in o.nodes])
            lons = np.array([n.lon for n in o.nodes])
        except osmium.InvalidLocationError:
            continue
        if len(lats) == 0:
            continue
        in_box = len(lats) >= 2 and way_box.overlaps(lats.min(), lons.min(), lats.max(), lons.max())
        walked = False
        if walk and in_box:
            access_blocked = t.get("access") in NO_ACCESS and t.get("foot") not in FOOT_OK
            ferrata = t.get("via_ferrata_scale") not in NO_GEAR_FERRATA or o.id in ferrata_ways
            if not access_blocked and not ferrata and t.get("foot") != "no" and t.get("area") != "yes":
                ow_tag = t.get("oneway:foot") or (t.get("oneway") if hw in ONEWAY_FOR_WALKERS
                                                  and not bike_trail(t) else None)
                oneway = 1 if ow_tag in ("yes", "1", "true") else -1 if ow_tag == "-1" else 0
                data.ways.append(Way(
                    id=o.id,
                    nodes=np.array([n.ref for n in o.nodes], dtype=np.int64),
                    lats=lats,
                    lons=lons,
                    highway=hw,
                    sac=SAC.get(t.get("sac_scale"), 0),
                    oneway=oneway,
                    routes=way_routes.get(o.id, []),
                    tags=frozenset(f"{k}={t.get(k)}" for k in WATCH_TAGS if k in t),
                ))
                walked = True
        if o.id in ferrata_ways and len(lats) >= 2:
            data.ferrata_lines.append((lats, lons))
        if marked and in_box and not walked:
            data.marked_lines.append((lats, lons, way_routes[o.id]))
        if feature:
            extra = None
            if t.get("amenity") == "parking" and len(lats) >= 4 and o.nodes[0].ref == o.nodes[-1].ref:
                extra = {"_area_m2": _area_m2(lats, lons)}
            elif t.get("natural") in VALLEYS and len(lats) >= 2:
                # a gorge is a line: the trip goes to its upper end (trips.py), not to the middle of the line
                seg = _line_m(lats, lons)
                extra = {"_len_m": seg, "_ends": ((float(lats[0]), float(lons[0])), (float(lats[-1]), float(lons[-1])))}
            add_feature(o, float(lats.mean()), float(lons.mean()), f"way/{o.id}", extra)

    data.parking, data.parking_dropped = drop_behind_closed_roads(data.parking, roads_open, roads_closed)
    data.destinations, data.ferrata_dropped = drop_on_ferrata(data.destinations, data.ferrata_lines)

    # pass 3: where the relation goals are (the centre of their member ways, or their label node)
    if rel_goals:
        want_ways = {w for g in rel_goals.values() for w in g["ways"]}
        want_nodes = {n for g in rel_goals.values() for n in g["nodes"]}
        way_mid, node_at = {}, {}
        fp3 = (
            osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY)
            .with_locations()
            .with_filter(osmium.filter.IdFilter(list(want_ways | want_nodes)))
        )
        for o in fp3:
            if o.is_node():
                if o.id in want_nodes:
                    node_at[o.id] = (o.location.lat, o.location.lon)
            elif o.id in want_ways:
                try:
                    pts = [(n.lat, n.lon) for n in o.nodes]
                except osmium.InvalidLocationError:
                    continue
                if pts:
                    way_mid[o.id] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        for rid, g in rel_goals.items():
            pts = [node_at[n] for n in g["nodes"] if n in node_at] or [way_mid[w] for w in g["ways"] if w in way_mid]
            if pts:
                lat, lon = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
                add_feature(SimpleNamespace(tags=g["tags"]), lat, lon, f"relation/{rid}")

    if border_relation:
        data.border = _border(path, border_relation)
        if data.border is not None:
            from shapely.geometry import Point

            data.towns = [f for f in data.towns if data.border.contains(Point(f.lon, f.lat))]
    return data


def _line_m(lats, lons):
    """Length of a line in metres (equirectangular, fine for a few km)."""
    k = np.cos(np.radians(lats.mean()))
    return float(np.hypot(np.diff(lats), np.diff(lons) * k).sum() * 111_320)


def _border(path, relation_id):
    """Country polygon from the admin boundary relation, or None when it isn't in the file."""
    import shapely.wkb

    wkb = osmium.geom.WKBFactory()
    fp = (
        osmium.FileProcessor(path)
        .with_areas(osmium.filter.TagFilter(("admin_level", "2")))
        .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
        .with_filter(osmium.filter.IdFilter([relation_id * 2 + 1]))
    )
    for o in fp:
        if o.is_area() and not o.from_way() and o.orig_id() == relation_id:
            try:
                return shapely.wkb.loads(wkb.create_multipolygon(o), hex=True)
            except Exception:
                return None
    return None


WATER_WAYS = {"river", "stream", "canal"}


def load_water(path, boxes):
    """Points every 20 m along the rivers and streams inside `boxes` (lat, lon arrays), so the walk round a place
    can tell a path beside water (Peter 12 Dec 2026: "go north to see the river there")."""
    box = _Boxes(boxes, 0.05)
    lat, lon = [], []
    fp = osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("waterway"))
    for o in fp:
        if o.tags.get("waterway") not in WATER_WAYS or o.tags.get("tunnel") or o.tags.get("intermittent") == "yes":
            continue
        try:
            la = np.array([n.lat for n in o.nodes])
            lo = np.array([n.lon for n in o.nodes])
        except osmium.InvalidLocationError:
            continue
        if len(la) < 2 or not box.overlaps(la.min(), lo.min(), la.max(), lo.max()):
            continue
        dl, dn = _densify(la, lo)
        lat.extend(dl)
        lon.extend(dn)
    return np.array(lat), np.array(lon)
