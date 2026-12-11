"""Car parks a visitor may legally drive to (Bratislavský hrad, Peter 8 Dec 2026)."""

from pipeline.osm import Feature, car_closed, drop_behind_closed_roads, parking_ok


def lot(osm, lat, lon, **tags):
    return Feature(osm, tags.get("name"), lat, lon, {"amenity": "parking", **tags})


def test_parking_tags_that_keep_visitors_out():
    assert parking_ok({"amenity": "parking"})
    assert not parking_ok({"amenity": "parking", "access": "private"})
    assert not parking_ok({"amenity": "parking", "vehicle": "customers"})  # Most SNP lot under the bridge
    assert not parking_ok({"amenity": "parking", "access": "official"})
    # the most specific key wins: open to cars although the area is private
    assert parking_ok({"amenity": "parking", "access": "private", "motorcar": "yes"})
    assert car_closed({"vehicle": "private"}) and not car_closed({"motor_vehicle": "destination"})


def test_lots_reached_only_over_closed_roads_are_dropped():
    # a public street along lat 48.1400, a closed castle road along lat 48.1425 (vehicle=private)
    open_road = ([48.1400] * 11, [17.0990 + 0.0002 * i for i in range(11)])
    closed_road = ([48.1425] * 11, [17.0990 + 0.0002 * i for i in range(11)])
    castle = lot("way/621811985", 48.14265, 17.1000)  # 17 m from the closed road, ~290 m from the street
    street = lot("way/1", 48.14015, 17.1000)  # beside the public street
    garage = lot("node/12123248118", 48.14265, 17.1005, access="yes", fee="yes", name="Garáž Hrad")
    kept, dropped = drop_behind_closed_roads([castle, street, garage], open_road, closed_road)
    assert [f.osm for f in dropped] == ["way/621811985"]
    assert {f.osm for f in kept} == {"way/1", "node/12123248118"}


def test_a_lot_between_an_open_and_a_closed_road_stays():
    open_road = ([48.1400] * 3, [17.0990, 17.1000, 17.1010])
    closed_road = ([48.1403] * 3, [17.0990, 17.1000, 17.1010])
    mid = lot("way/2", 48.14018, 17.1000)  # ~13 m from the closed road, ~20 m from the open one
    kept, dropped = drop_behind_closed_roads([mid], open_road, closed_road)
    assert kept == [mid] and dropped == []


def test_a_lot_that_only_says_access_yes_behind_closed_roads_is_dropped():
    # Biely kríž: the lot polygon says access=yes, but every road to it is motor_vehicle=private (report 37 L4)
    open_road = ([48.1400] * 11, [17.0990 + 0.0002 * i for i in range(11)])
    closed_road = ([48.1425] * 11, [17.0990 + 0.0002 * i for i in range(11)])
    bare = lot("way/1109742927", 48.14265, 17.1000, access="yes")
    run = lot("way/3", 48.14265, 17.1010, access="yes", operator="Lesy SR")
    kept, dropped = drop_behind_closed_roads([bare, run], open_road, closed_road)
    assert [f.osm for f in dropped] == ["way/1109742927"] and [f.osm for f in kept] == ["way/3"]
