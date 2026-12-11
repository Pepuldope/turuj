"""No via ferrata as a goal (outside logic check L3 and report 38 J14, 11 Dec 2026)."""

import numpy as np

from pipeline.osm import Feature, destination_kind, drop_on_ferrata


def test_a_viewpoint_named_after_a_ferrata_is_no_goal():
    assert destination_kind({"tourism": "viewpoint", "name": "Via ferrata Sokolie skaly"}) is None
    assert destination_kind({"tourism": "viewpoint", "name": "Sokolie skaly"}) == "vyhliadka"


def test_a_gorge_on_a_via_ferrata_route_is_dropped():
    # Kyseľ: the ferrata runs up the gorge; its lower end is on the ferrata
    ferrata = [(np.array([48.9380, 48.9390]), np.array([20.4080, 20.4090]))]
    kysel = Feature("way/593444121", "Kyseľ", 48.9386, 20.4100, {"_ends": ((48.9380, 20.4081), (48.9392, 20.4120))})
    sucha_bela = Feature("way/2", "Suchá Belá", 48.95, 20.36, {"_ends": ((48.94, 20.35), (48.96, 20.37))})
    kept, dropped = drop_on_ferrata([("roklina", kysel), ("roklina", sucha_bela)], ferrata)
    assert [f.name for _, f in dropped] == ["Kyseľ"] and [f.name for _, f in kept] == ["Suchá Belá"]
