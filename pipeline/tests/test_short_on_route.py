"""No "Krátko od auta" that is only the end of a route from a car park that route offers (Rozhľadňa na Kamzíku, Peter 2026-12-10)."""

from types import SimpleNamespace

from pipeline.trips import TripBuilder


def fake():
    # A path is a list of nodes; every step 100 m.
    edges = lambda p: {(min(a, b), max(a, b)): 100.0 for a, b in zip(p[:-1], p[1:])}
    return SimpleNamespace(t={"short_on_route_share": 0.8}, _edge_set=edges)


MAIN = dict(_path=[1, 2, 3, 4, 5, 6], parking=dict(osm="way/lúka"), parking_alternatives=[dict(osm="way/vyhliadka")])


def test_the_end_of_a_route_from_one_of_its_car_parks_is_no_short_visit():
    assert TripBuilder._on_a_route(fake(), [4, 5, 6], "way/vyhliadka", [MAIN])


def test_a_car_park_the_route_does_not_offer_or_another_way_still_counts():
    assert not TripBuilder._on_a_route(fake(), [4, 5, 6], "way/hrad", [MAIN])
    assert not TripBuilder._on_a_route(fake(), [7, 8, 6], "way/vyhliadka", [MAIN])
