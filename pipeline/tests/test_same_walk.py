"""Two routes of a place that walk the same paths are one route (Peter, 2026-12-10: Abrazná, Trojkráľová skala)."""

from pipeline.trips import TripBuilder


def builder():
    tb = object.__new__(TripBuilder)
    tb.t, tb.report = {"twin_route_m": 30, "twin_route_share": 0.7, "short_on_route_share": 0.8}, {}
    return tb


def route(start, pts, route="tam-a-spat", **kw):
    path = [[lon, lat, 300] for lon, lat in pts]
    return dict(start=dict(name=start), destination=dict(name="Kopec"), route=route, path=path, turnaround_index=len(path) - 1, **kw)


LINE = [(17.0 + i * 0.001, 48.0) for i in range(20)]  # 1.5 km due east


def test_a_way_a_few_metres_beside_another_is_the_same_walk_and_a_different_way_is_not():
    tb = builder()
    main = route("Obec", LINE)
    beside = route("Obec", [(x, y + 0.0001) for x, y in LINE])  # 11 m north
    other = route("Obec", [(17.0 + i * 0.001, 48.0 + i * 0.0005) for i in range(20)])  # climbs away to the north-east
    assert tb._distinct([main], [beside, other]) == [other]
    assert tb.report["same_walk"] == [("Kopec", "Obec", "Obec")]


def test_a_short_visit_along_a_route_from_a_car_park_it_offers_goes_but_from_its_own_car_park_stays():
    tb = builder()
    main = route("Obec", LINE, parking=dict(osm="way/1"), parking_alternatives=[dict(osm="way/2")])
    end = LINE[-6:]  # the last 400 m
    offered = route("Parkovisko", [(x, y + 0.0001) for x, y in end], parking=dict(osm="way/2"), _short=True)
    own = route("Parkovisko", [(x, y + 0.0001) for x, y in end], parking=dict(osm="way/9"), _short=True)
    assert tb._distinct([main], [offered]) == []
    assert tb._distinct([main], [own]) == [own]
