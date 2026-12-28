import XCTest
@testable import Turuj

/// The widget's list (ios/Shared/NextTrips.swift): what the page sends, and which trip shows on which day.
final class NextTripsTests: XCTestCase {
    private func at(_ y: Int, _ mo: Int, _ d: Int, _ h: Int = 12) -> Date {
        NextTrips.calendar.date(from: DateComponents(year: y, month: mo, day: d, hour: h))!
    }

    private func trip(_ key: String, _ date: String) -> [String: Any] {
        ["key": key, "name": key.capitalized, "date": date, "weekday": "sobota", "day": "27. 12.", "leave": "07:30", "ride": true,
         "offBy": "15:28", "sunset": "15:58", "url": "/ulozene?otvorit=\(key)"]
    }

    func testReadsWhatThePageSends() throws {
        let feed = try XCTUnwrap(NextTrips.from(["v": 1, "lang": "sk", "trips": [trip("sitno", "2026-12-27")]]))
        XCTAssertEqual(feed.trips.first?.name, "Sitno")
        XCTAssertEqual(feed.trips.first?.offBy, "15:28")
    }

    func testDropsTripsThatPointOffOurSite() throws {
        var bad = trip("x", "2026-12-27")
        bad["url"] = "https://example.com"
        var noDate = trip("y", "27.12.")
        noDate["url"] = "/ulozene"
        let feed = try XCTUnwrap(NextTrips.from(["v": 1, "lang": "xx", "trips": [bad, noDate, trip("sitno", "2026-12-27")]]))
        XCTAssertEqual(feed.trips.map(\.key), ["sitno"])
        XCTAssertEqual(feed.lang, "sk")
    }

    func testRefusesSomethingElse() {
        XCTAssertNil(NextTrips.from(["trips": "no"]))
    }

    func testShowsTheTripAllItsDayThenTheNextOne() throws {
        let feed = try XCTUnwrap(NextTrips.from(["v": 1, "lang": "sk", "trips": [trip("a", "2026-12-24"), trip("b", "2026-12-27")]]))
        XCTAssertEqual(feed.next(at: at(2026, 12, 24, 23))?.key, "a")
        XCTAssertEqual(feed.next(at: at(2026, 12, 25, 0))?.key, "b")
        XCTAssertNil(feed.next(at: at(2026, 12, 28)))
    }

    func testDaysCountInSlovakiaWhateverThePhonesZone() {
        // 23:30 on 26 Dec in Slovakia is still the day before the trip.
        XCTAssertEqual(NextTrips.daysUntil("2026-12-27", from: at(2026, 12, 26, 23)), 1)
        XCTAssertEqual(NextTrips.daysUntil("2026-12-27", from: at(2026, 12, 27, 0)), 0)
        XCTAssertEqual(NextTrips.isoDay(at(2026, 12, 27, 0)), "2026-12-27")
    }

    func testDayWords() {
        XCTAssertEqual(NextTrips.countdown(0, english: false), "dnes")
        XCTAssertEqual(NextTrips.countdown(1, english: false), "zajtra")
        XCTAssertEqual(NextTrips.countdown(3, english: false), "o 3 dni")
        XCTAssertEqual(NextTrips.countdown(5, english: false), "o 5 dní")
        XCTAssertEqual(NextTrips.countdown(5, english: true), "in 5 days")
    }

    func testMidnightsAreSlovakMidnights() {
        let next = NextTrips.midnights(after: at(2026, 12, 22, 18), count: 2)
        XCTAssertEqual(next.count, 2)
        XCTAssertEqual(NextTrips.calendar.component(.hour, from: next[0]), 0)
        XCTAssertEqual(NextTrips.isoDay(next[0]), "2026-12-23")
    }

    func testAppLinkOpensOnlyOurPages() {
        XCTAssertEqual(Site.path(fromAppLink: URL(string: "turuj://open?path=%2Fulozene%3Fotvorit%3Dsitno")!), "/ulozene?otvorit=sitno")
        XCTAssertNil(Site.path(fromAppLink: URL(string: "turuj://open?path=https://example.com")!))
        XCTAssertNil(Site.path(fromAppLink: URL(string: "turuj://open?path=//example.com")!))
        XCTAssertNil(Site.path(fromAppLink: URL(string: "https://turuj.sk/")!))
    }

    func testDayPhraseForTheSentence() throws {
        let feed = try XCTUnwrap(NextTrips.from(["v": 1, "lang": "sk", "trips": [trip("sitno", "2026-12-27")]]))
        let t = try XCTUnwrap(feed.trips.first)
        XCTAssertEqual(NextTrips.onDay(t, at: at(2026, 12, 25), english: false), "v sobotu")
        XCTAssertEqual(NextTrips.onDay(t, at: at(2026, 12, 26), english: false), "zajtra")
        XCTAssertEqual(NextTrips.onDay(t, at: at(2026, 12, 27, 6), english: false), "dnes")
        var thu = t
        thu.weekday = "štvrtok"
        thu.date = "2027-01-07"
        XCTAssertEqual(NextTrips.onDay(thu, at: at(2026, 12, 25), english: false), "vo štvrtok")
        XCTAssertTrue(NextTrips.isWinter("2026-12-27"))
        XCTAssertFalse(NextTrips.isWinter("2027-06-12"))
    }
}
