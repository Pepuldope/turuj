"""Old trip addresses that still lead somewhere (pipeline/redirects.py)."""

from pipeline import redirects


def test_redirects_rename_retire_and_never_dangle():
    prev = {"volovec-woowiec": None, "volovec-woowiec-x": "volovec-woowiec", "cave": None, "cave-od-auta": "cave",
            "gone": None, "gone-v": "gone"}
    live = {"volovec-zapadne-tatry", "volovec-zapadne-tatry-x", "cave", "other"}
    renames = {"volovec-woowiec": "volovec-zapadne-tatry", "volovec-woowiec-x": "volovec-zapadne-tatry-x"}
    t = redirects.update({"older": "volovec-woowiec", "dead": "nowhere", "cave": "other"}, prev, live, renames)
    assert t["volovec-woowiec"] == "volovec-zapadne-tatry"
    assert t["volovec-woowiec-x"] == "volovec-zapadne-tatry-x"
    assert t["older"] == "volovec-zapadne-tatry"  # chains collapse
    assert t["cave-od-auta"] == "cave"  # a retired variant goes to its place
    assert "gone" not in t and "gone-v" not in t and "dead" not in t  # no live target, no redirect
    assert "cave" not in t  # a live slug never redirects
    assert all(v in live for v in t.values())


def test_apply_renames_moves_variants_too():
    slugs = {"a": "volovec-woowiec", "v|a|b": "volovec-woowiec-razcestie-zverovka", "c": "volovec-woowiecx", "d": "x"}
    redirects.apply_renames(slugs, {"volovec-woowiec": "volovec-zapadne-tatry"})
    assert slugs == {"a": "volovec-zapadne-tatry", "v|a|b": "volovec-zapadne-tatry-razcestie-zverovka",
                     "c": "volovec-woowiecx", "d": "x"}



def test_retired_place_goes_to_nearest_live_trip():
    prev = {"kremeniste-cierna-lehota": None, "far-away": None, "cave-od-auta": "cave"}
    live = {"cave", "kremeniste-novy", "other"}
    prev_where = {"kremeniste-cierna-lehota": (48.90, 20.30), "far-away": (49.50, 21.50), "cave-od-auta": (48.0, 19.0)}
    live_mains = {"kremeniste-novy": (48.91, 20.31), "other": (48.95, 20.40), "cave": (48.0, 19.0)}
    t = redirects.update({}, prev, live, {}, prev_where, live_mains)
    assert t["kremeniste-cierna-lehota"] == "kremeniste-novy"  # ~1.3 km away, nearest
    assert "far-away" not in t  # nothing within NEAR_KM: still a 404 rather than a wrong place
    assert t["cave-od-auta"] == "cave"  # the parent wins over the nearest
    assert all(v in live for v in t.values())


def test_routes_never_published_still_go_to_their_place():
    slugs = {"node/1": "jankova-skala", "v|node/1|node/2": "jankova-skala-ceresnova", "v|node/1|node/2|alt": "jankova-skala-ceresnova-ina-cesta",
             "node/9": "gone-place", "v|node/9|node/3": "gone-place-x"}
    parents = redirects.parents_from_slugs(slugs)
    assert parents["jankova-skala-ceresnova-ina-cesta"] == "jankova-skala"
    t = redirects.update({}, {}, {"jankova-skala", "other"}, {}, parents=parents)
    assert t == {"jankova-skala-ceresnova": "jankova-skala", "jankova-skala-ceresnova-ina-cesta": "jankova-skala"}


def test_a_redirect_to_another_spot_is_temporary_and_stays_so():
    # Outside review, Dec 2026: a retired place sent on through its parent or a rename landed elsewhere for good.
    prev = {"old-place": None, "old-route": "kept-place"}
    live = {"far-place", "kept-place"}
    where = {"old-place": (49.0, 19.0), "old-route": (49.2, 19.2)}
    mains = {"far-place": (49.1, 19.1), "kept-place": (49.2, 19.2)}
    near = set()
    t = redirects.update({}, prev, live, {"old-place": "far-place"}, where, mains, near=near)
    assert t == {"old-place": "far-place", "old-route": "kept-place"}
    assert near == {"old-place"}
    # Next week the old page is no longer in last week's list: the redirect stays temporary.
    again = set(near)
    redirects.update(t, {}, live, {}, {}, mains, near=again)
    assert again == {"old-place"}
