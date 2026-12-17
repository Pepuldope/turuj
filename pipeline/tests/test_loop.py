"""Park near the top and walk round it ("Prechádzka hore", C269): a loop from a car park by the summit."""

import json
import math

import numpy as np

from pipeline import run
from pipeline.tests.test_pipeline import make_root

PEAK = (48.500, 19.500)


class SlopeDem:
    """A hill with a broad top: 600 m up to 1.1 km from the summit (the forest park), then 10 m lower every 100 m."""
    available = True

    def __init__(self, *_):
        pass

    def sample(self, lats, lons):
        lats, lons = np.asarray(lats, float), np.asarray(lons, float)
        dy = (lats - PEAK[0]) * 111_000
        dx = (lons - PEAK[1]) * 111_000 * math.cos(math.radians(PEAK[0]))
        return 600 - 0.1 * np.maximum(0, np.hypot(dx, dy) - 1100)


def hill_xml():
    nodes, ways, rels = [], [], []

    def node(i, lat, lon, **tags):
        t = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
        nodes.append(f'<node id="{i}" version="1" lat="{lat}" lon="{lon}">{t}</node>')

    node(1, *PEAK, natural="peak", name="Kopec", ele="600", wikipedia="sk:Kopec")
    # a marked trail up from the valley, 2.8 km south
    node(2, 48.47501, 19.50001, tourism="information", information="guidepost", name="Údolie")
    node(3, 48.4752, 19.4995, amenity="parking", name="Parkovisko Údolie")
    for k in range(14):
        node(100 + k, 48.475 + 0.0017857 * k, 19.500)
    # a car park 140 m from the summit, a footway to it
    node(4, 48.4995, 19.5018, amenity="parking", name="Parkovisko pri veži", fee="no")
    node(5, 48.4996, 19.5016)
    node(7, 48.4994, 19.5020, highway="bus_stop", name="Kopec, veža")
    # a bare car park nearer the summit, by the hotel: unnamed, no tags, so likely guests' and staff's only
    node(8, 48.49975, 19.50135, amenity="parking")
    node(9, 48.49978, 19.50140, amenity="restaurant", name="Reštaurácia na kopci")
    # a marked ring path, 500 m round, through the summit
    ring = []
    cy, ry, rx = PEAK[0] + 0.0045, 0.0045, 0.0045 / math.cos(math.radians(PEAK[0]))
    for k in range(1, 20):
        a = -math.pi / 2 + 2 * math.pi * k / 20
        node(300 + k, cy + ry * math.sin(a), PEAK[1] + rx * math.cos(a))
        ring.append(300 + k)
    ways.append('<way id="1000" version="1">' + "".join(f'<nd ref="{100 + k}"/>' for k in range(14))
                + '<nd ref="1"/><tag k="highway" v="path"/></way>')
    ways.append('<way id="1001" version="1"><nd ref="4"/><nd ref="5"/><nd ref="1"/><tag k="highway" v="footway"/></way>')
    ways.append('<way id="1002" version="1"><nd ref="1"/>' + "".join(f'<nd ref="{r}"/>' for r in ring)
                + '<nd ref="1"/><tag k="highway" v="path"/></way>')
    rels.append('<relation id="5000" version="1"><member type="way" ref="1000" role=""/>'
                '<tag k="type" v="route"/><tag k="route" v="hiking"/><tag k="osmc:symbol" v="red:white:red_bar"/></relation>')
    rels.append('<relation id="5001" version="1"><member type="way" ref="1002" role=""/>'
                '<tag k="type" v="route"/><tag k="route" v="hiking"/><tag k="osmc:symbol" v="blue:white:blue_bar"/></relation>')
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="test">\n'
            + "\n".join(nodes + ways + rels) + "\n</osm>\n")


def test_no_loop_that_goes_down_the_hill(tmp_path, monkeypatch):
    # Peter 9 Dec 2026 (Kamzík): a walk round the top, not down the hill and back up. On a steep hill whose
    # only paths round the top drop 50 m below the car park, there is no loop.
    class Steep(SlopeDem):
        def sample(self, lats, lons):
            lats, lons = np.asarray(lats, float), np.asarray(lons, float)
            dy = (lats - PEAK[0]) * 111_000
            dx = (lons - PEAK[1]) * 111_000 * math.cos(math.radians(PEAK[0]))
            return 600 - 0.1 * np.hypot(dx, dy)
    osm = make_root(tmp_path)
    osm.write_text(hill_xml())
    monkeypatch.setattr(run, "Dem", Steep)
    assert run.main(["--pbf", str(osm), "--root", str(tmp_path), "--dem", str(tmp_path)]) == 0
    variants = json.loads((tmp_path / "data" / "trip-variants.json").read_text())["trips"]
    assert not any(t.get("route_label") == "Prechádzka hore" for t in variants)


def test_a_peak_with_a_car_park_at_the_top_gets_a_loop_walk(tmp_path, monkeypatch):
    osm = make_root(tmp_path)
    osm.write_text(hill_xml())
    monkeypatch.setattr(run, "Dem", SlopeDem)
    assert run.main(["--pbf", str(osm), "--root", str(tmp_path), "--dem", str(tmp_path)]) == 0
    index = json.loads((tmp_path / "public" / "data" / "trips" / "index.json").read_text())["trips"]
    variants = json.loads((tmp_path / "data" / "trip-variants.json").read_text())["trips"]
    hill = [t for t in index + variants if t["destination"]["name"] == "Kopec"]
    main = next(t for t in hill if not t.get("variant_of"))
    loop = next(t for t in hill if t.get("route_label") == "Prechádzka hore")
    # the hike from the valley stays the main route; the walk round the top is one of the others
    assert "Údolie" in main["start"]["name"] and main["duration_min"] >= 60  # the car park by the guidepost is the start (12 Dec 2026)
    assert loop["variant_of"] == main["slug"] and loop["slug"] == f"{main['slug']}-prechadzka"
    # from the public car park by the bus stop, not the nearer bare one by the restaurant (Kamzík, Peter 9 Dec 2026),
    # which is likely the restaurant's, for its guests
    # it is still listed as another car park (some by a buffet are fine to use, Peter 9 Dec 2026), just not first
    full = json.loads((tmp_path / "public" / "data" / "trips" / f"{loop['slug']}.json").read_text())
    assert "node/8" in {p["osm"] for p in full["parking_alternatives"]}
    assert loop["route"] == "okruh" and loop["start"]["name"] == "Parkovisko pri veži"
    assert loop["parking"]["name"] == "Parkovisko pri veži"
    assert 2500 < loop["distance_m"] < 4500 and 30 <= loop["duration_min"] <= 120
    # the loop really goes round: its far point is well away from the summit and the car park
    d = json.loads((tmp_path / "public" / "data" / "trips" / f"{loop['slug']}.json").read_text())
    far = max(math.hypot((p[1] - PEAK[0]) * 111_000, (p[0] - PEAK[1]) * 74_000) for p in d["path"])
    assert far > 700
