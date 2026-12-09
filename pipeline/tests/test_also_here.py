"""Trips of other places that walk by a place's goal are offered under its routes (Peter, 2026-12-09)."""

from pipeline.publish import _attach_also_here


def trip(slug, goal, path, variant_of=None, label=None, minutes=60):
    t = dict(slug=slug, name=slug.title(), destination=dict(location=dict(lat=goal[1], lon=goal[0])),
             path=[[x, y, 400] for x, y in path], duration_min=minutes, distance_m=1000)
    if variant_of:
        t["variant_of"] = variant_of
    if label:
        t["route_label"] = label
    return t


TOP = (17.0934, 48.1818)


def test_a_walk_by_the_goal_is_offered_and_a_trip_that_stops_short_is_not():
    trips = [
        trip("kopec", TOP, [(17.08, 48.17), TOP]),
        trip("kopec-figaro", TOP, [(17.07, 48.18), TOP], variant_of="kopec", label="Dlhšia"),
        # Posed's walk round the top passes 100 m from Kamzík's goal.
        trip("posed", (17.0959, 48.1871), [(17.0977, 48.1816), (17.0947, 48.1823), (17.0959, 48.1871)]),
        trip("posed-prechadzka", (17.0959, 48.1871), [(17.0977, 48.1816), (17.0947, 48.1823), (17.0959, 48.1871), (17.0977, 48.1816)],
             variant_of="posed", label="Prechádzka hore", minutes=75),
        # A place on the way up that ends 900 m short of the goal is not another way to walk there.
        trip("lucka", (17.085, 48.176), [(17.08, 48.17), (17.085, 48.176)]),
    ]
    _attach_also_here(trips)
    by = {t["slug"]: t for t in trips}
    assert [b["slug"] for b in by["kopec"]["also_here"]] == ["posed-prechadzka"]
    assert "also_here" not in by["lucka"]
    # Every route of the place carries the same list.
    assert by["kopec-figaro"]["also_here"] == by["kopec"]["also_here"]
