"""A 6 h hike is not the main route of a waterfall 15 min from its car park (Peter, 2026-12-10)."""

from pipeline.trips import PENDING, TripBuilder


def builder():
    tb = object.__new__(TripBuilder)
    tb.t, tb.report, tb.main_start = {"short_main_ratio": 3, "short_main_gap_min": 120, "short_main_min_min": 60}, {}, {}
    return tb


def trips(hike_min, short_min):
    short = dict(slug=PENDING, duration_min=short_min, _short=True)
    hike = dict(slug="vodopad", duration_min=hike_min, _known=2, _others=[short, dict(slug=PENDING, duration_min=hike_min + 30)])
    return hike, short


def test_a_15_minute_look_never_becomes_the_main_route():
    hike, short = trips(390, 15)
    assert builder()._short_main(hike, dict(osm="node/1"), 7) is hike


def test_the_walk_round_the_top_becomes_the_main_route_and_keeps_the_place_address():
    hike, short = trips(390, 75)
    main = builder()._short_main(hike, dict(osm="node/1"), 7)
    assert main is short and main["slug"] == "vodopad" and "_short" not in main
    assert hike["slug"] == PENDING and hike in main["_others"] and short not in main["_others"]
    assert main["_score"] == 7 and main["_known"] == 2


def test_a_hike_not_that_much_longer_stays_main_and_a_named_main_start_always_does():
    hike, short = trips(150, 45)  # 3.3 times but only 1 h 45 more
    assert builder()._short_main(hike, dict(osm="node/1"), 7) is hike
    hike, short = trips(390, 75)
    tb = builder()
    tb.main_start = {"node/1": "node/9"}
    assert tb._short_main(hike, dict(osm="node/1"), 7) is hike


def test_short_visit_only_where_the_place_fills_an_hour():
    # Peter 10 Dec 2026: a 15-minute look at a waterfall or viewpoint is not a day out
    from pipeline.trips import SHORT_KINDS
    assert SHORT_KINDS == {"hrad", "jaskyna"}


def test_a_castle_or_cave_main_is_the_visit_from_its_own_car_park():
    # report 37 L5-L7 (Domica: 2 h 20 min from Kečovo, the car park is in front of the entrance)
    tb = builder()
    tb.t |= {"own_parking_main_kinds": ["hrad", "jaskyna"], "own_parking_main_min": 120}
    hike, short = trips(140, 15)
    assert tb._short_main(hike, dict(osm="node/1", kind="jaskyna"), 7) is short
    hike, short = trips(100, 15)  # a hike under 2 h stays main
    assert tb._short_main(hike, dict(osm="node/1", kind="hrad"), 7) is hike
    hike, short = trips(390, 15)  # a waterfall still keeps its hike
    assert tb._short_main(hike, dict(osm="node/1", kind="vodopad"), 7) is hike


def test_a_small_sight_with_only_long_hikes_gets_its_car_park_visit_as_main():
    # Peter 23 Dec 2026 (trip audit A): Hrhovský vodopád showed 8 h 30 min, 30 min from its car park
    tb = builder()
    tb.t |= {"lone_sight_min": 240}
    hike, short = trips(510, 30)
    assert tb._short_main(hike, dict(osm="node/1", kind="vodopad"), 7) is short
    assert tb.report["lone_sight"]
    hike, short = trips(510, 30)  # a peak keeps its hike: the climb is the trip
    assert tb._short_main(hike, dict(osm="node/1", kind="vrchol"), 7) is hike
    hike, short = trips(200, 30)  # a 3 h 20 min hike is a real day out: stays main
    assert tb._short_main(hike, dict(osm="node/1", kind="vodopad"), 7) is hike


def test_a_walk_round_the_place_beats_the_short_look_for_a_lone_sight():
    tb = builder()
    tb.t |= {"lone_sight_min": 240}
    short = dict(slug=PENDING, duration_min=30, _short=True)
    loop = dict(slug=PENDING, duration_min=120, _loop=True)
    hike = dict(slug="vyhliadka", duration_min=315, _known=1, _others=[short, loop])
    assert tb._short_main(hike, dict(osm="node/1", kind="vyhliadka"), 7) is loop  # Liptovské Revúce
