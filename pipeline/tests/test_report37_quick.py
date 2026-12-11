"""Quick fixes from the outside logic check (report 37, 11 Dec 2026)."""

from pipeline.osm import destination_kind
from pipeline.trips import _paid


def test_a_peak_that_is_also_a_guidepost_is_a_goal():
    # Stoh (L11): the summit node carries both tags; destination_kind must still see a peak
    assert destination_kind({"natural": "peak", "tourism": "information", "information": "guidepost", "name": "Stoh"}) == "vrchol"


def test_a_short_valley_stub_with_an_article_is_no_gorge():
    stub = {"natural": "valley", "name": "Vrátna dolina", "wikipedia": "sk:Vrátna dolina", "_len_m": 250}
    assert destination_kind(stub) is None  # L9: 3 nodes at Starý dvor
    gorge = {"natural": "valley", "name": "Sokolia dolina", "wikipedia": "sk:Sokolia dolina", "_len_m": 2800}
    assert destination_kind(gorge) == "roklina"
    assert destination_kind({**stub, "name": "Malá roklina"}) == "roklina"  # a gorge word wins


def test_conditional_and_charged_parking_counts_as_paid():
    assert _paid({"fee": "06:00-18:00"}) is True  # L17: Rysy car park
    assert _paid({"charge": "15 EUR"}) is True
    assert _paid({"fee": "no"}) is False and _paid({}) is None


def test_a_tourist_train_stop_is_no_bus_stop():
    from pipeline.osm import stop_mode
    assert stop_mode({"highway": "bus_stop", "name": "vláčik na Hrad"}) is None
    assert stop_mode({"highway": "bus_stop", "name": "Čachtice, námestie"}) == "autobus"
