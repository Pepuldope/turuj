import XCTest
@testable import Turuj

final class TrackTests: XCTestCase {
    private func point(_ lat: Double, _ lon: Double, ele: Double? = nil, time: TimeInterval = 0, accuracy: Double = 5) -> TrackPoint {
        TrackPoint(lat: lat, lon: lon, ele: ele, time: time, accuracy: accuracy)
    }

    func testDistanceOfOneThousandthOfADegreeNorth() {
        // 0.001° of latitude is 111.2 m anywhere on Earth.
        let d = TrackMath.distance(point(49.169, 19.959), point(49.170, 19.959))
        XCTAssertEqual(d, 111.2, accuracy: 0.5)
    }

    func testRoughFixIsDropped() {
        XCTAssertFalse(TrackMath.keeps(point(49.169, 19.959, accuracy: 80), after: nil))
        XCTAssertFalse(TrackMath.keeps(point(49.169, 19.959, accuracy: -1), after: nil))
        XCTAssertTrue(TrackMath.keeps(point(49.169, 19.959, accuracy: 50), after: nil))
    }

    func testStandingStillAddsNoPoints() {
        let first = point(49.169, 19.959, time: 10)
        // 2 m away: GPS wobble, not a step.
        XCTAssertFalse(TrackMath.keeps(point(49.16902, 19.959, time: 12), after: first))
        // 11 m away.
        XCTAssertTrue(TrackMath.keeps(point(49.1691, 19.959, time: 14), after: first))
    }

    func testAFixOlderThanTheLastOneIsDropped() {
        let last = point(49.169, 19.959, time: 100)
        XCTAssertFalse(TrackMath.keeps(point(49.170, 19.959, time: 90), after: last))
    }

    func testAscentIgnoresWobbleAndCountsRealClimb() {
        let wobble = [1000.0, 1002, 999, 1003, 1001].enumerated().map { point(49, 19, ele: $0.element, time: Double($0.offset)) }
        XCTAssertEqual(TrackMath.ascent(wobble), 0)
        let climb = [1000.0, 1010, 1020, 1015, 1040].enumerated().map { point(49, 19, ele: $0.element, time: Double($0.offset)) }
        // 1000 → 1020 (20), down to 1015, then 1015 → 1040 (25).
        XCTAssertEqual(TrackMath.ascent(climb), 45)
    }

    func testPointLineRoundTrip() {
        let p = point(49.169123, 19.959456, ele: 1234.5, time: 1_796_500_000, accuracy: 7)
        XCTAssertEqual(TrackPoint(line: p.line), p)
        let flat = point(49.169123, 19.959456, ele: nil, time: 1_796_500_000, accuracy: 7)
        XCTAssertEqual(TrackPoint(line: flat.line), flat)
        XCTAssertNil(TrackPoint(line: "not,a,point"))
    }

    func testGpxHasEveryPointTimeAndEscapedName() {
        let pts = [point(49.169, 19.959, ele: 1100, time: 1_796_500_000), point(49.170, 19.960, ele: nil, time: 1_796_500_060)]
        let gpx = GPX.document(name: "Kriváň & <späť>", points: pts)
        XCTAssertTrue(gpx.hasPrefix("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"))
        XCTAssertTrue(gpx.contains("<name>Kriváň &amp; &lt;späť&gt;</name>"))
        XCTAssertEqual(gpx.components(separatedBy: "<trkpt").count - 1, 2)
        XCTAssertTrue(gpx.contains("<trkpt lat=\"49.169000\" lon=\"19.959000\"><ele>1100.0</ele><time>2026-12-05T"))
        // No height for the second point: no <ele>, still a time.
        XCTAssertTrue(gpx.contains("<trkpt lat=\"49.170000\" lon=\"19.960000\"><time>"))
        // Well-formed for a parser.
        let parser = XMLParser(data: Data(gpx.utf8))
        XCTAssertTrue(parser.parse())
    }

    func testGpxFileName() {
        // 5 Dec 2026 23:30 UTC is already 6 Dec in Slovakia.
        let late = Date(timeIntervalSince1970: 1_796_513_400)
        XCTAssertEqual(GPX.fileName(name: "Kriváň", startedAt: late), "Krivan-2026-12-06.gpx")
        XCTAssertEqual(GPX.fileName(name: "Veľký Rozsutec / z Bieleho potoka", startedAt: late), "Velky-Rozsutec-z-Bieleho-potoka-2026-12-06.gpx")
        XCTAssertEqual(GPX.fileName(name: "///", startedAt: late), "trasa-2026-12-06.gpx")
    }
}

final class TrackStoreTests: XCTestCase {
    private var folder: URL!
    private var store: TrackStore!

    override func setUp() {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("tracks-\(UUID().uuidString)", isDirectory: true)
        store = TrackStore(folder: folder)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: folder)
    }

    private func meta(_ id: String, started: Double, ended: Double? = nil) -> TrackMeta {
        TrackMeta(id: id, slug: "krivan", name: "Kriváň", startedAt: started, endedAt: ended, points: 0, distanceM: 0, ascentM: 0)
    }

    func testPointsAreAppendedAndReadBack() {
        store.write(meta("t1", started: 1000))
        let a = TrackPoint(lat: 49.169, lon: 19.959, ele: 1100, time: 100, accuracy: 5)
        let b = TrackPoint(lat: 49.170, lon: 19.959, ele: 1110, time: 160, accuracy: 5)
        store.append(a, to: "t1")
        store.append(b, to: "t1")
        XCTAssertEqual(store.points("t1"), [a, b])
    }

    func testListIsNewestFirstAndDeleteRemovesBothFiles() {
        store.write(meta("t1", started: 1000, ended: 2000))
        store.write(meta("t2", started: 5000, ended: 6000))
        XCTAssertEqual(store.all().map(\.id), ["t2", "t1"])
        store.append(TrackPoint(lat: 49, lon: 19, ele: nil, time: 1, accuracy: 5), to: "t1")
        store.delete("t1")
        XCTAssertEqual(store.all().map(\.id), ["t2"])
        XCTAssertEqual(store.points("t1"), [])
    }

    func testAnIdFromThePageCannotLeaveTheFolder() {
        XCTAssertFalse(TrackStore.valid("../secret"))
        XCTAssertFalse(TrackStore.valid("a/b"))
        XCTAssertFalse(TrackStore.valid(""))
        XCTAssertTrue(TrackStore.valid("t20261205-181500"))
        XCTAssertNil(store.meta("../secret"))
        XCTAssertNil(store.gpxFile("../secret"))
    }

    func testAWalkLeftOpenIsClosedAtItsLastPoint() {
        store.write(meta("t1", started: 100_000))
        store.append(TrackPoint(lat: 49.169, lon: 19.959, ele: 1100, time: 100, accuracy: 5), to: "t1")
        store.append(TrackPoint(lat: 49.170, lon: 19.959, ele: 1120, time: 200, accuracy: 5), to: "t1")
        // One point only: nothing worth keeping.
        store.write(meta("t2", started: 300_000))
        store.append(TrackPoint(lat: 49.169, lon: 19.959, ele: nil, time: 300, accuracy: 5), to: "t2")
        // Still running: left alone.
        store.write(meta("t3", started: 400_000))

        store.closeUnfinished(except: "t3")

        let closed = store.meta("t1")
        XCTAssertEqual(closed?.endedAt, 200_000)
        XCTAssertEqual(closed?.points, 2)
        XCTAssertEqual(closed?.distanceM ?? 0, 111.2, accuracy: 0.5)
        XCTAssertEqual(closed?.ascentM, 20)
        XCTAssertNil(store.meta("t2"))
        XCTAssertNil(store.meta("t3")?.endedAt)
    }

    func testGpxFileIsWrittenForARecordedWalk() throws {
        store.write(meta("t1", started: 1_796_500_000_000, ended: 1_796_503_600_000))
        store.append(TrackPoint(lat: 49.169, lon: 19.959, ele: 1100, time: 1_796_500_000, accuracy: 5), to: "t1")
        store.append(TrackPoint(lat: 49.170, lon: 19.959, ele: 1120, time: 1_796_500_100, accuracy: 5), to: "t1")
        let file = try XCTUnwrap(store.gpxFile("t1"))
        XCTAssertEqual(file.pathExtension, "gpx")
        XCTAssertTrue(file.lastPathComponent.hasPrefix("Krivan-2026-12-0"))
        let text = try String(contentsOf: file, encoding: .utf8)
        XCTAssertEqual(text.components(separatedBy: "<trkpt").count - 1, 2)
        // No points, no file.
        store.write(meta("t9", started: 1))
        XCTAssertNil(store.gpxFile("t9"))
    }
}
