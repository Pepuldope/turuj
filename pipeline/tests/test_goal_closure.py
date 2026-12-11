"""A closed place (a show cave in winter) closes the trips to it, not trips passing by (report 37 L1)."""

import numpy as np

from pipeline.rules import RuleMatcher

RULE = {"id": "ssj-x", "selector": {"bbox": [20.27, 48.83, 20.34, 48.90], "goal_names": ["Dobšinská ľadová jaskyňa"]}}


def test_a_trip_to_the_cave_gets_the_rule_and_one_passing_by_does_not():
    m = RuleMatcher([RULE], {})
    lats, lons = np.array([48.860, 48.8679]), np.array([20.300, 20.3042])
    goal = (48.8679, 20.3042)
    assert m.match(lats, lons, set(), set(), goal, "Dobsinska ladova jaskyna") == ["ssj-x"]
    assert m.match(lats, lons, set(), set(), goal, "Stratenská dolina") == []
    # a namesake outside the bbox
    assert m.match(lats + 1, lons, set(), set(), (49.8679, 20.3042), "Dobšinská ľadová jaskyňa") == []
