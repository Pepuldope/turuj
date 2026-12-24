"""Path maps for custom routes (pipeline/pathmaps.py, 23 Dec 2026)."""
import numpy as np
from shapely.geometry import box

from pipeline import pathmaps as pm
from pipeline.osm import Feature, OsmData, Way

LAT0, LON0 = 49.0, 20.0
M = 1 / 111195  # about a metre in latitude


def way(wid, nodes, pts, hw="path", routes=(), oneway=0, sac=0, tags=()):
    lats = np.array([LAT0 + y * M for _, y in pts])
    lons = np.array([LON0 + x * M / np.cos(np.radians(LAT0)) for x, _ in pts])
    return Way(id=wid, nodes=np.array(nodes), lats=lats, lons=lons, highway=hw, sac=sac, oneway=oneway,
               routes=list(routes), tags=frozenset(tags))


def square_osm(**diag):
    """Paths round a 1 km square (nodes 1-4) and a diagonal 1-3; the goal at node 3."""
    o = OsmData()
    o.routes = [dict(id=1, ref="1", colour="red", name="red")]
    sq = [(0, 0), (1000, 0), (1000, 1000), (0, 1000)]
    o.ways = [way(10 + i, [i + 1, (i + 1) % 4 + 1], [sq[i], sq[(i + 1) % 4]]) for i in range(4)]
    o.ways.append(way(20, [1, 3], [sq[0], sq[2]], **diag))
    return o


def trip():
    return {"destination": {"name": "Cieľ", "kind": "vrchol", "location": {"lat": LAT0 + 1000 * M, "lon": LON0 + 1000 * M / np.cos(np.radians(LAT0))}},
            "routes": [], "path": []}


def build(o, areas=None):
    net = pm.Network(o, areas)
    return net, pm.build_place(net, pm.OsmIndex(o), trip(), None)


def test_square_becomes_one_map_round_the_goal():
    _, d = build(square_osm())
    assert len(d["edges"]) == 5
    assert d["pts"][0] == {"k": "vrchol", "n": "Cieľ", "x": 0, "y": 0, "p": 10, "m": 1}
    assert any(n[:2] == [0, 0] for n in d["nodes"])  # the goal node is the origin


def test_one_way_is_stored_the_way_it_may_be_walked():
    _, d = build(square_osm(oneway=-1))
    diag = [e for e in d["edges"] if len(e) > 6 and e[6] & pm.F_ONEWAY]
    assert len(diag) == 1
    a, b = d["nodes"][diag[0][0]], d["nodes"][diag[0][1]]
    assert a[:2] == [0, 0] and b[0] < -900  # from the goal (node 3) to node 1, as oneway=-1 says


def test_a_dead_end_one_way_leaves_the_map():
    o = square_osm()
    o.ways.append(way(30, [3, 5], [(1000, 1000), (1500, 1500)], oneway=1))  # walk in, never out
    _, d = build(o)
    assert len(d["edges"]) == 5


def test_unmarked_paths_in_a_tatra_park_are_left_out_marked_and_streets_stay():
    o = square_osm()
    o.ways[0].routes = [0]  # one side marked
    o.ways[1] = way(11, [2, 3], [(1000, 0), (1000, 1000)], hw="residential")
    park = box(LON0 - 1, LAT0 - 1, LON0 + 1, LAT0 + 1)
    net, d = build(o, park)
    assert net.dropped_protected == 3  # two sides and the diagonal
    assert len(d["edges"]) == 2


def test_chains_and_steps_are_flagged_and_unmarked_t5_dropped():
    o = square_osm(sac=5)  # an unmarked T5 diagonal: not walked at all
    o.ways[2] = way(12, [3, 4], [(1000, 1000), (0, 1000)], hw="steps")
    _, d = build(o)
    assert len(d["edges"]) == 4
    assert sum(1 for e in d["edges"] if len(e) > 6 and e[6] & pm.F_STEPS) == 1
    o = square_osm(sac=4, routes=[0])  # a marked T4 diagonal with chains: walked, flagged
    _, d = build(o)
    assert sum(1 for e in d["edges"] if len(e) > 6 and e[6] & pm.F_ALPINE) == 1


def test_car_parks_and_places_off_the_paths():
    o = square_osm()
    lat = lambda y: LAT0 + y * M
    lon = lambda x: LON0 + x * M / np.cos(np.radians(LAT0))
    o.parking = [Feature("way/1", None, lat(0), lon(0), {"amenity": "parking", "_area_m2": 1000}),  # 40 spaces
                 Feature("way/2", None, lat(20), lon(20), {"amenity": "parking", "_area_m2": 1000}),  # same car park
                 Feature("node/3", None, lat(1000), lon(0), {"amenity": "parking"})]  # tiny, unnamed
    o.pois = [("pramen", Feature("node/4", "Studnička", lat(500), lon(0), {})),
              ("vyhliadka", Feature("node/5", "Ďaleko", lat(250), lon(500), {}))]  # 177 m off the nearest path
    _, d = build(o)
    assert [p["cap"] for p in d["parks"]] == [40]
    # 1.4 km along the flat diagonal to the goal: 21 minutes, rounded to 5
    assert d["parks"][0]["min"] == 20 and "at" not in d["parks"][0]
    assert [p["n"] for p in d["pts"]] == ["Cieľ", "Studnička"]
