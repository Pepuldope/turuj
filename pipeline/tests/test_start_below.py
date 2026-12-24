"""A main route that walks down to a lower hill gives way to a start below it (Peter 23 Dec 2026, trip audit B)."""

from pipeline.trips import TripBuilder


def builder():
    tb = object.__new__(TripBuilder)
    tb.t, tb.report = {"start_above_goal_m": 100}, {}
    return tb


def route(start, start_ele, mins, kind="vrchol", goal_ele=809, known=1):
    return dict(start=dict(name=start, ele_m=start_ele), destination=dict(name="Dolný chlm", kind=kind, ele_m=goal_ele),
                duration_min=mins, parking={"walk_m": 100}, _known=known)


def test_a_start_below_wins_over_one_high_above():
    top = route("Skalka", 1195, 300, known=3)
    low = route("Kremnické Bane", 600, 420)
    assert builder()._pick_main([top, low], None) is low


def test_with_no_start_below_the_place_keeps_its_route():
    top = route("Skalka", 1195, 300)
    other = route("Hrabová", 1100, 330)
    assert builder()._pick_main([top, other], None) in (top, other)


def test_a_start_below_much_longer_does_not_win():
    top = route("Skalka", 1195, 120)
    low = route("Kremnica", 560, 300)  # over 2 h longer
    assert builder()._pick_main([top, low], None) is top


def test_a_waterfall_or_tarn_below_the_start_is_normal():
    top = route("Štrbské Pleso", 1350, 120, kind="pleso", goal_ele=1200)
    low = route("Tatranská Štrba", 900, 200, kind="pleso", goal_ele=1200)
    assert builder()._pick_main([top, low], None) is top
