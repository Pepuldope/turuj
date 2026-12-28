import CoreLocation
import Foundation
import HealthKit

/// Saves a recorded walk to the iPhone's Health app as a hiking workout: its time, distance, climb and route.
///
/// Off until `Bridge.healthOn` is true. Write only: Túruj never reads anything from Health, and nothing written
/// here leaves the phone through Túruj (Apple 5.1.3: no Health data in iCloud, ads or analytics).
/// Needs the HealthKit capability on the app's identifier in Webikon's account and `Turuj.entitlements`
/// wired into the project (see ios/HEALTH.md).
final class HealthExport {
    static let shared = HealthExport()

    private let health = HKHealthStore()
    private let defaults: UserDefaults
    /// Walks already in Health, so a second tap doesn't add the same hike twice.
    private static let savedKey = "healthSavedTracks"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    /// What Túruj asks to write. No reading types: the permission sheet shows only "Allow Túruj to write".
    private var writeTypes: Set<HKSampleType> {
        [HKObjectType.workoutType(), HKSeriesType.workoutRoute(), HKQuantityType(.distanceWalkingRunning)]
    }

    /// "unavailable" (no Health on this device, e.g. iPad), "ask" (not asked yet), "allowed" or "denied".
    var permission: String {
        guard HKHealthStore.isHealthDataAvailable() else { return "unavailable" }
        switch health.authorizationStatus(for: HKObjectType.workoutType()) {
        case .sharingAuthorized: return "allowed"
        case .sharingDenied: return "denied"
        default: return "ask"
        }
    }

    func isSaved(_ id: String) -> Bool {
        (defaults.stringArray(forKey: Self.savedKey) ?? []).contains(id)
    }

    private func markSaved(_ id: String) {
        var ids = defaults.stringArray(forKey: Self.savedKey) ?? []
        guard !ids.contains(id) else { return }
        ids.append(id)
        defaults.set(Array(ids.suffix(500)), forKey: Self.savedKey)
    }

    /// Answers on the main thread: "saved", "already", "denied", "unavailable", "empty" (no such walk or too short),
    /// "running" (the walk is still being recorded) or "error".
    func save(meta: TrackMeta, points: [TrackPoint], done: @escaping (String) -> Void) {
        let answer = { (state: String) in DispatchQueue.main.async { done(state) } }
        guard HKHealthStore.isHealthDataAvailable() else { return answer("unavailable") }
        guard meta.endedAt != nil else { return answer("running") }
        guard let plan = HealthMath.plan(meta: meta, points: points) else { return answer("empty") }
        if isSaved(meta.id) { return answer("already") }
        // The app's own save after track.stop and the page's can meet: one workout only.
        guard !saving.contains(meta.id) else { return answer("already") }
        saving.insert(meta.id)
        let id = meta.id
        let finish = { (state: String) in DispatchQueue.main.async { self.saving.remove(id); done(state) } }

        Task {
            do {
                try await self.authorize()
                // iOS never says whether writing was refused before the first save; a refusal shows up here.
                guard self.health.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized else {
                    return finish("denied")
                }
                try await self.write(plan)
                self.markSaved(meta.id)
                finish("saved")
            } catch {
                finish("error")
            }
        }
    }

    /// Walks being written now (touched on the main thread only: the bridge calls save there, answers come back there).
    private var saving = Set<String>()

    /// Every finished walk goes into Health by itself (Nastavenia "Ukladať túry do Zdravia", or "Áno" after the first walk).
    var auto: Bool {
        get { UserDefaults.standard.bool(forKey: "healthAuto") }
        set { UserDefaults.standard.set(newValue, forKey: "healthAuto") }
    }

    /// Asks for Health access ahead of the first save (the "Pred prvou túrou" screen, FirstTripSetup); true when writing
    /// hikes is allowed. iOS shows its sheet only once; later calls answer at once.
    func askAccess(done: @escaping (Bool) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { return done(false) }
        Task {
            let ok = (try? await self.authorize()) != nil
                && self.health.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized
            await MainActor.run { done(ok) }
        }
    }

    private func authorize() async throws {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            health.requestAuthorization(toShare: writeTypes, read: []) { _, error in
                if let error { c.resume(throwing: error) } else { c.resume() }
            }
        }
    }

    private func write(_ plan: HealthMath.Plan) async throws {
        let config = HKWorkoutConfiguration()
        config.activityType = .hiking
        config.locationType = .outdoor
        let builder = HKWorkoutBuilder(healthStore: health, configuration: config, device: .local())
        let route = builder.seriesBuilder(for: HKSeriesType.workoutRoute()) as? HKWorkoutRouteBuilder

        try await step { builder.beginCollection(withStart: plan.start, completion: $0) }

        let distanceType = HKQuantityType(.distanceWalkingRunning)
        let samples: [HKSample] = plan.slices.map {
            HKQuantitySample(type: distanceType, quantity: HKQuantity(unit: .meter(), doubleValue: $0.meters), start: $0.start, end: $0.end)
        }
        if !samples.isEmpty { try await step { builder.add(samples, completion: $0) } }

        var metadata: [String: Any] = [
            HKMetadataKeyIndoorWorkout: false,
            // A second save of the same walk (another phone, a reinstall) carries the same id, so Health keeps one hike.
            HKMetadataKeySyncIdentifier: "turuj-\(plan.id)",
            HKMetadataKeySyncVersion: 1,
            HKMetadataKeyWorkoutBrandName: "Túruj",
        ]
        if plan.ascentM > 0 { metadata[HKMetadataKeyElevationAscended] = HKQuantity(unit: .meter(), doubleValue: plan.ascentM) }
        try await step { builder.addMetadata(metadata, completion: $0) }

        if let route, !plan.points.isEmpty {
            let locations = plan.points.map { p in
                CLLocation(
                    coordinate: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lon),
                    altitude: p.ele ?? 0,
                    horizontalAccuracy: p.accuracy,
                    verticalAccuracy: p.ele == nil ? -1 : 10,
                    timestamp: Date(timeIntervalSince1970: p.time)
                )
            }
            // Large walks in parts, as Apple's sample does.
            var from = 0
            while from < locations.count {
                let part = Array(locations[from..<min(from + 500, locations.count)])
                try await step { route.insertRouteData(part, completion: $0) }
                from += 500
            }
        }

        try await step { builder.endCollection(withEnd: plan.end, completion: $0) }
        let workout: HKWorkout? = try await withCheckedThrowingContinuation { c in
            builder.finishWorkout { workout, error in
                if let error { c.resume(throwing: error) } else { c.resume(returning: workout) }
            }
        }
        if let route, let workout, !plan.points.isEmpty {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
                route.finishRoute(with: workout, metadata: nil) { _, error in
                    if let error { c.resume(throwing: error) } else { c.resume() }
                }
            }
        }
    }

    /// Turns HealthKit's (Bool, Error?) completion into async/await.
    private func step(_ call: (@escaping @Sendable (Bool, Error?) -> Void) -> Void) async throws {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            call { ok, error in
                if let error { c.resume(throwing: error) } else if !ok { c.resume(throwing: HealthMath.Failed()) } else { c.resume() }
            }
        }
    }
}

/// The plain arithmetic behind a Health workout, kept apart from HealthKit so it can be tested.
enum HealthMath {
    struct Failed: Error {}

    struct Slice: Equatable {
        var start: Date
        var end: Date
        var meters: Double
    }

    struct Plan {
        var id: String
        var start: Date
        var end: Date
        var ascentM: Double
        var slices: [Slice]
        var points: [TrackPoint]
    }

    /// Distance in pieces of about a minute, so Health can draw the pace over the walk.
    /// The pieces add up to exactly the walk's length as Túruj counts it (TrackMath.length).
    static func slices(_ points: [TrackPoint], seconds: TimeInterval = 60) -> [Slice] {
        var out: [Slice] = []
        var start: TrackPoint?
        var meters = 0.0
        var prev: TrackPoint?
        for p in points {
            guard let last = prev else {
                prev = p
                start = p
                continue
            }
            meters += TrackMath.distance(last, p)
            prev = p
            if let s = start, p.time - s.time >= seconds {
                out.append(Slice(start: Date(timeIntervalSince1970: s.time), end: Date(timeIntervalSince1970: p.time), meters: meters))
                start = p
                meters = 0
            }
        }
        if let s = start, let last = prev, last.time > s.time, meters > 0 {
            out.append(Slice(start: Date(timeIntervalSince1970: s.time), end: Date(timeIntervalSince1970: last.time), meters: meters))
        }
        return out
    }

    /// Everything a Health workout needs, or nil for a walk too short to be worth one (under 2 points or 100 m).
    /// Start and end are the walker's taps (startedAt / endedAt), widened to cover every point.
    static func plan(meta: TrackMeta, points: [TrackPoint]) -> Plan? {
        guard let endedAt = meta.endedAt, points.count >= 2, let first = points.first, let last = points.last else { return nil }
        guard TrackMath.length(points) >= 100 else { return nil }
        let start = min(meta.startedAt / 1000, first.time)
        let end = max(endedAt / 1000, last.time)
        guard end > start else { return nil }
        return Plan(
            id: meta.id,
            start: Date(timeIntervalSince1970: start),
            end: Date(timeIntervalSince1970: end),
            ascentM: TrackMath.ascent(points).rounded(),
            slices: slices(points),
            points: points
        )
    }
}
