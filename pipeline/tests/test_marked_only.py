"""Routes keep to marked trails in TANAP, Pieniny and nature reserves (report 48 B8, 28 Dec 2026), and the small
pipeline fixes from the same review (B47 re-mapped places, B49 shrunk closure rules)."""
import numpy as np
from shapely.geometry import box

from pipeline.graph import Graph, off_limits
from pipeline.run import shrunk_rules
from pipeline.tests.test_pathmaps import LAT0, LON0, M, square_osm, way


def park(x0=-100, y0=-100, x1=1100, y1=1100):
    k = M / np.cos(np.radians(LAT0))
    return box(LON0 + x0 * k, LAT0 + y0 * M, LON0 + x1 * k, LAT0 + y1 * M)


def test_unmarked_paths_and_forest_roads_inside_a_park_are_off_limits():
    o = square_osm()
    o.ways[0] = way(10, [1, 2], [(0, 0), (1000, 0)], routes=[0])  # the marked side
    o.ways.append(way(31, [2, 5], [(1000, 0), (1000, -50)], hw="track", tags=["tracktype=grade3"]))
    o.ways.append(way(32, [3, 6], [(1000, 1000), (1050, 1050)], hw="residential"))  # a village street stays
    banned = off_limits(o, park())
    names = {o.ways[i].id for i in banned}
    assert names == {11, 12, 13, 20, 31}


def test_nothing_is_off_limits_outside_the_parks():
    o = square_osm()
    assert off_limits(o, park(5000, 5000, 6000, 6000)) == set()
    assert off_limits(o, None) == set()


def test_the_graph_routes_round_on_the_marked_trail_only():
    o = square_osm()
    o.ways[0] = way(10, [1, 2], [(0, 0), (1000, 0)], routes=[0])
    o.ways[1] = way(11, [2, 3], [(1000, 0), (1000, 1000)], routes=[0])
    free = Graph(o)
    kept = Graph(o, keep_only=park())
    assert kept.off_limits == 3
    assert kept.marked_only_at(LAT0 + 500 * M, LON0) and not free.marked_only_at(LAT0, LON0)
    a, b = (int(np.searchsorted(free.node_ids, n)) for n in (1, 3))
    d_free = free.costs_from(a, 1e9)[0][b]
    d_kept = kept.costs_from(a, 1e9)[0][b]
    assert d_free < 1800 and abs(d_kept - 2000) < 5  # no diagonal shortcut: round two marked sides of the square


def test_a_rule_that_lost_most_of_its_places_is_listed():
    t = lambda rid, v=None: {"closure_rule_ids": [rid], "variant_of": v}
    before = [t("tanap-zima")] * 10 + [t("small")] * 2
    after = [t("tanap-zima")] * 4 + [t("small")] + [t("tanap-zima", "x")] * 9
    assert shrunk_rules(before, after) == [("tanap-zima", 10, 4)]
    assert shrunk_rules(before, before) == []
