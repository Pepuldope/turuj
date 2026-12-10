"""Temporary C283 (Peter 10 Dec 2026): a small sight whose every route is a long hike also gets a walk from a car park near it."""

from types import SimpleNamespace

from pipeline.trips import TripBuilder

B = SimpleNamespace(t={"far_sight_min": 150})
far = lambda main, routes, kind: TripBuilder._far_sight(B, dict(duration_min=main), [dict(duration_min=m) for m in routes], dict(kind=kind))


def test_a_waterfall_with_only_long_hikes_gets_a_near_walk():
    assert far(390, [510], "vodopad")  # Hrhovský vodopád


def test_a_waterfall_with_a_reasonable_route_or_a_peak_does_not():
    assert not far(390, [90], "vodopad")
    assert not far(390, [510], "vrchol")
    assert not far(390, [510], "chata")
