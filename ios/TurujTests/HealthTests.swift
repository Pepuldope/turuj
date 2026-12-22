import XCTest
@testable import Turuj

final class HealthTests: XCTestCase {
    /// A walk north along a meridian: one point every `step` seconds, 0.001° (111.2 m) apart, climbing 10 m each time.
    private func walk(_ count: Int, step: TimeInterval = 30, from t0: TimeInterval = 1_000_000) -> [TrackPoint] {
        (0..<count).map { i in
            TrackPoint(lat: 49.0 + Double(i) * 0.001, lon: 19.0, ele: 800 + Double(i) * 10, time: t0 + Double(i) * step, accuracy: 5)
        }
    }

    private func meta(_ points: [TrackPoint], ended: Bool = true) -> TrackMeta {
        TrackMeta(id: "t20261222-090000", slug: "sitno", name: "Sitno", startedAt: (points.first?.time ?? 0) * 1000 - 5000,
                  endedAt: ended ? (points.last?.time ?? 0) * 1000 + 5000 : nil, points: points.count,
                  distanceM: TrackMath.length(points), ascentM: TrackMath.ascent(points))
    }

    func testSlicesAddUpToTheWalksLength() {
        let pts = walk(21)
        let total = HealthMath.slices(pts).reduce(0) { $0 + $1.meters }
        XCTAssertEqual(total, TrackMath.length(pts), accuracy: 0.001)
    }

    func testSlicesAreAboutAMinuteAndDoNotOverlap() {
        let slices = HealthMath.slices(walk(21))
        // 20 steps of 30 s = 10 minutes, in pieces of 60 s.
        XCTAssertEqual(slices.count, 10)
        for (a, b) in zip(slices, slices.dropFirst()) { XCTAssertLessThanOrEqual(a.end, b.start) }
        XCTAssertTrue(slices.allSatisfy { $0.end.timeIntervalSince($0.start) >= 60 })
    }

    func testALeftoverPieceIsKept() {
        // 3 steps of 30 s: one full minute, then 30 s left over.
        let slices = HealthMath.slices(walk(4))
        XCTAssertEqual(slices.count, 2)
        XCTAssertEqual(slices[1].end.timeIntervalSince(slices[1].start), 30, accuracy: 0.001)
    }

    func testPlanSpansTheTapsAndCarriesTheClimb() {
        let pts = walk(11)
        let plan = HealthMath.plan(meta: meta(pts), points: pts)
        XCTAssertNotNil(plan)
        XCTAssertEqual(plan!.start.timeIntervalSince1970, pts[0].time - 5, accuracy: 0.001)
        XCTAssertEqual(plan!.end.timeIntervalSince1970, pts[10].time + 5, accuracy: 0.001)
        XCTAssertEqual(plan!.ascentM, 100, accuracy: 0.5)
    }

    func testNoPlanForAWalkStillRunningOrTooShort() {
        let pts = walk(11)
        XCTAssertNil(HealthMath.plan(meta: meta(pts, ended: false), points: pts))
        XCTAssertNil(HealthMath.plan(meta: meta(Array(pts.prefix(1))), points: Array(pts.prefix(1))))
        // Under 100 m: not a hike.
        let short = [pts[0], TrackPoint(lat: 49.0005, lon: 19.0, ele: nil, time: pts[0].time + 60, accuracy: 5)]
        XCTAssertNil(HealthMath.plan(meta: meta(short), points: short))
    }
}
