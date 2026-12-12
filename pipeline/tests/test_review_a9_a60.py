"""Outside review A9, A10, A59, A60 (6 Dec 2026): guards of the weekly trip build."""
import json

from pipeline import osm, redirects, run, stops
from pipeline.tests.test_pipeline import osm_xml


def _trip(name, variant_of=None, dest=None):
    return {"slug": name.lower(), "name": name, "variant_of": variant_of, "destination": {"name": dest or name}}


def test_a9_watched_place_that_loses_its_trip_is_named():
    watch = ["Rysy", "Kriváň", "Sitno"]
    prev = [_trip("Rysy"), _trip("Kriváň"), _trip("Other")]
    # Kriváň is now only a route of another place: that does not count as its trip.
    new = [_trip("Rysy"), _trip("Krivan-x", variant_of="other", dest="Kriváň"), _trip("Other")]
    assert run.lost_watched(prev, new, watch) == ["Kriváň"]
    # A renamed trip still found by its goal's name, and a watched place that never had a trip: no alarm.
    renamed = [_trip("Rysy (2501 m)", dest="Rysy"), _trip("Kriváň")]
    assert run.lost_watched(prev, renamed, watch) == []


def test_a9_nearest_place_redirects_are_listed_as_guesses():
    prev = {"kremeniste-cierna-lehota": None, "cave-od-auta": "cave", "old-name": None}
    live = {"kremeniste-novy", "cave", "new-name"}
    prev_where = {"kremeniste-cierna-lehota": (48.90, 20.30), "cave-od-auta": (48.0, 19.0)}
    live_mains = {"kremeniste-novy": (48.91, 20.31), "cave": (48.0, 19.0)}
    near = {"was-guess"}
    table = {"was-guess": "kremeniste-cierna-lehota"}
    t = redirects.update(table, prev, live, {"old-name": "new-name"}, prev_where, live_mains, None, near)
    assert t["kremeniste-cierna-lehota"] == "kremeniste-novy"
    assert t["was-guess"] == "kremeniste-novy"
    # A guess anywhere on the chain makes the redirect a guess; renames and retired routes are not.
    assert near == {"kremeniste-cierna-lehota", "was-guess"}
    assert t["old-name"] == "new-name" and t["cave-od-auta"] == "cave"


def test_a9_near_list_round_trips(tmp_path):
    redirects.write(tmp_path, {"a": "b"}, {"a"})
    assert redirects.load(tmp_path) == {"a": "b"}
    assert redirects.load_near(tmp_path) == {"a"}


def test_a10_failed_wikidata_batches_use_last_weeks_answers(tmp_path, monkeypatch):
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "wikidata-sitelinks.json").write_text(json.dumps({"Q1": 40, "Q2": 3}))

    def outage(qids, stats=None):
        stats.update(batches=1, failed=1, missed=sorted(set(qids)))
        return {}

    monkeypatch.setattr(run, "sitelinks", outage)
    links, ok = run.sitelinks_with_cache(["Q1", "Q2"], tmp_path)
    assert ok and links == {"Q1": 40, "Q2": 3}
    # Nothing known from last week: the build stops rather than drop the places.
    links, ok = run.sitelinks_with_cache(["Q1", "Q2", "Q3", "Q4", "Q5"], tmp_path)
    assert not ok
    assert run.sitelinks_with_cache(["Q1", "Q2", "Q3", "Q4", "Q5"], tmp_path, force=True)[1]


def test_a10_fresh_answers_replace_the_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(run, "sitelinks", lambda qids, stats=None: (stats.update(batches=1, failed=0, missed=[]), {"Q1": 7})[1])
    links, ok = run.sitelinks_with_cache(["Q1"], tmp_path)
    assert ok and links == {"Q1": 7}
    assert json.loads((tmp_path / "data" / "wikidata-sitelinks.json").read_text()) == {"Q1": 7}


def test_a59_stops_refuse_a_big_drop(tmp_path):
    pbf = tmp_path / "t.osm"
    pbf.write_text(osm_xml())
    meta = tmp_path / "public" / "data" / "stops"
    meta.mkdir(parents=True)
    (meta / "meta.json").write_text(json.dumps({"counts": {"autobus": 900, "vlak": 100, "with_lines": 500}}))
    assert stops.main(["--pbf", str(pbf), "--root", str(tmp_path)]) == 1
    assert stops.main(["--pbf", str(pbf), "--root", str(tmp_path), "--force"]) == 0


def test_a60_plain_oneway_binds_walkers_only_on_footpaths():
    assert osm.ONEWAY_FOR_WALKERS == {"path", "footway", "steps"}
    for hw in ("cycleway", "track", "bridleway", "pedestrian"):
        assert hw in osm.FOOTPATHS and hw not in osm.ONEWAY_FOR_WALKERS
