import XCTest
@testable import Turuj

/// The same straight walk as lib/onTrail.test.ts and lib/wayAhead.test.ts: north, a point every ~11 m, 1.1 km,
/// red then blue, there and back. The app's guide must say what the page says.
final class WalkGuideTests: XCTestCase {
    private func plan(stops: [[String: Any]] = [], turnBy: Double? = nil) -> LivePlan {
        let up = (0...100).map { [48 + Double($0) * 0.0001, 19.0] }
        let points = up + up.reversed().dropFirst()
        var m: [Double] = [0]
        for k in 1..<points.count { m.append(m[k - 1] + abs(points[k][0] - points[k - 1][0]) * 111320) }
        let h = m.map { $0 / m.last! }
        let c = (0..<(points.count - 1)).map { k -> Int in
            let i = k < 100 ? k : 199 - k
            return i < 40 ? 1 : 2
        }
        let goal: [String: Any] = ["name": "Vrch", "kind": "ciel", "m": m[100], "h": 0.5]
        let all = ([goal] + stops).sorted { ($0["m"] as! Double) < ($1["m"] as! Double) }
        var json: [String: Any] = ["v": 1, "slug": "vrch", "name": "Vrch", "goal": 100, "loop": false, "points": points, "m": m, "h": h, "c": c,
                                   "stops": all, "walkMin": 60]
        if let turnBy { json["turnBy"] = turnBy }
        return LivePlan.from(json)!
    }

    func testRefusesAPlanItCannotUse() {
        XCTAssertNil(LivePlan.from(["v": 2]))
        XCTAssertNil(LivePlan.from(nil))
    }

    func testNextMarkingAndStopsOnTheWayUp() {
        let p = plan(stops: [["name": "Chata", "kind": "chata", "m": 670.0, "h": 0.3]])
        let guide = WalkGuide(plan: p)
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let state = guide.state(guide.place(lat: 48.002, lon: 19.0), now: now)
        XCTAssertEqual(state.colour, 1)
        XCTAssertEqual(state.nextColour, 2)
        XCTAssertEqual(state.nextInM, 220)
        XCTAssertEqual(state.stops.map(\.name), ["Chata", "Vrch"])
        XCTAssertNil(state.offRouteM)
        XCTAssertFalse(state.pastGoal)
        // The goal is half of a 60-minute walk; from 10 % of the way that is 24 minutes on.
        XCTAssertEqual(state.stops[1].at.timeIntervalSince(now), 24 * 60, accuracy: 1)
    }

    func testFollowsTheWayBackAfterTheGoal() {
        let guide = WalkGuide(plan: plan())
        guide.place(lat: 48.0090, lon: 19.0)
        let top = guide.place(lat: 48.0099, lon: 19.0)
        XCTAssertTrue(top.pastGoal)
        let down = guide.place(lat: 48.006, lon: 19.0)
        XCTAssertEqual(down.at, 140, accuracy: 0.5)
        let state = guide.state(down, now: Date())
        XCTAssertEqual(state.colour, 2)
        XCTAssertEqual(state.nextColour, 1)
        XCTAssertTrue(state.stops.isEmpty)
        XCTAssertNil(state.turnBy)
    }

    func testTurningBackEarly() {
        let guide = WalkGuide(plan: plan(turnBy: 1_800_000_000_000))
        let first = guide.state(guide.place(lat: 48.003, lon: 19.0), now: Date())
        XCTAssertNotNil(first.turnBy)
        guide.turned()
        let back = guide.place(lat: 48.003, lon: 19.0)
        XCTAssertEqual(back.at, 170, accuracy: 0.5)
        XCTAssertNil(guide.state(back, now: Date()).nextColour)
    }

    func testOffTheRoute() {
        let guide = WalkGuide(plan: plan())
        let state = guide.state(guide.place(lat: 48.005, lon: 19.003), now: Date()) // ~220 m east
        XCTAssertEqual(state.offRouteM, 220)
    }

    func testRoundsDistancesTheWayTheyAreShown() {
        XCTAssertEqual(WalkGuide.rounded(3), 10)
        XCTAssertEqual(WalkGuide.rounded(644), 640)
        XCTAssertEqual(WalkGuide.rounded(1180), 1200)
    }

    func testOnlyNoticeableChangesAreShownAtOnce() {
        let a = TrailActivityAttributes.ContentState(colour: 1, nextColour: 2, nextInM: 600, stops: [], doneM: 100, totalM: 2000, pastGoal: false, offRouteM: nil, turnBy: nil, backBy: nil)
        var b = a
        b.nextInM = 590
        XCTAssertFalse(LiveWalk.worthShowing(b, over: a, after: 5))
        XCTAssertTrue(LiveWalk.worthShowing(b, over: a, after: 20))
        b.colour = 2
        XCTAssertTrue(LiveWalk.worthShowing(b, over: a, after: 1))
    }
}
