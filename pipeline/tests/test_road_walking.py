"""Routes on car roads (Peter 11 Dec 2026): road kinds and the configurable walking cost."""
import numpy as np

from pipeline.graph import FOOTPATH, MARKED, ROAD, way_cost
from pipeline.osm import Way, road_class


def way(hw, routes=(), tags=()):
    return Way(id=1, nodes=np.array([1, 2]), lats=np.zeros(2), lons=np.zeros(2), highway=hw, sac=0,
               oneway=0, routes=list(routes), tags=frozenset(tags))


def test_road_class():
    assert road_class(way("tertiary")) == "tertiary"
    assert road_class(way("unclassified")) == "minor"
    assert road_class(way("residential")) == "street"
    assert road_class(way("service")) == "service"
    assert road_class(way("track", tags={"surface=asphalt"})) == "paved"
    assert road_class(way("track", tags={"tracktype=grade1"})) == "paved"
    assert road_class(way("track", tags={"tracktype=grade2"})) == "gravel"
    assert road_class(way("track", tags={"tracktype=grade3"})) == "forest_road"
    assert road_class(way("track")) == "track"
    assert road_class(way("track", tags={"tracktype=grade4"})) is None
    assert road_class(way("track", tags={"tracktype=grade5"})) is None
    assert road_class(way("path")) is None


def test_old_costs_without_config():
    assert way_cost(way("unclassified", routes=[0])) == MARKED
    assert way_cost(way("path")) == FOOTPATH
    assert way_cost(way("residential")) == ROAD


def test_marked_road_keeps_road_cost():
    costs = {"marked_path": 1.0, "path": 1.25, "minor": 3.0, "marked_road_factor": 0.8}
    assert way_cost(way("unclassified", routes=[0]), costs) == 3.0 * 0.8
    assert way_cost(way("path", routes=[0]), costs) == 1.0
    assert way_cost(way("unclassified"), costs) == 3.0
    assert way_cost(way("service"), costs) == ROAD  # a kind left out keeps the old road cost


def test_road_closed_to_cars():
    assert road_class(way("service", tags={"access=no"})) == "closed"
    assert road_class(way("unclassified", tags={"motor_vehicle=forestry"})) == "closed"
    assert road_class(way("tertiary", tags={"motor_vehicle=yes", "access=no"})) == "tertiary"  # most specific wins


def test_road_with_sidewalk():
    assert road_class(way("tertiary", tags={"sidewalk=both"})) == "sidewalk"
    assert road_class(way("residential", tags={"sidewalk:left=yes"})) == "sidewalk"
    assert road_class(way("tertiary", tags={"sidewalk=no"})) == "tertiary"



def test_a_road_marked_safe_for_walkers_is_no_danger():
    """foot=designated or a 30 km/h limit counts as safe, like a pavement (Peter 15 Dec 2026)."""
    from types import SimpleNamespace as W
    from pipeline.osm import road_class
    assert road_class(W(highway="tertiary", tags={"foot=designated"})) == "sidewalk"
    assert road_class(W(highway="tertiary", tags={"maxspeed=30"})) == "sidewalk"
    assert road_class(W(highway="tertiary", tags={"maxspeed=50"})) == "tertiary"


def test_safe_road_tags_survive_loading():
    # Outside review, Dec 2026: foot and maxspeed were dropped on load, so the "confirmed safe road" rule never ran.
    from pipeline.osm import WATCH_TAGS
    assert {"foot", "maxspeed"} <= WATCH_TAGS


def test_lost_places_lists_well_ranked_places_without_a_trip_now():
    from pipeline.run import lost_places
    def trip(slug, rank, osm):
        return {"slug": slug, "name": slug, "rank": rank, "destination": {"osm": osm, "name": slug}}
    prev = [trip("vychodna-vysoka", 88, "node/1"), trip("sitno", 95, "node/2"), trip("kopec", 10, "node/3")]
    assert lost_places(prev, [trip("sitno", 95, "node/2")], top=2) == [("vychodna-vysoka", 88, "vychodna-vysoka")]
