import CoreLocation
import Foundation

/// Records the walk with the phone locked or the app in the background: the one thing the website can't do.
/// Started only by the walker's tap; iOS shows its blue location mark the whole time it runs.
final class TrackRecorder: NSObject, CLLocationManagerDelegate {
    static let shared = TrackRecorder()

    let store: TrackStore
    private let manager = CLLocationManager()
    private var meta: TrackMeta?
    private var last: TrackPoint?
    private var ascentBase: Double?
    private var waiting: [(CLAuthorizationStatus) -> Void] = []
    /// Called on the main thread after every kept point and on start and stop.
    var onChange: (([String: Any]) -> Void)?

    init(store: TrackStore = TrackStore()) {
        self.store = store
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = TrackMath.minStepM
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false
        store.closeUnfinished()
        // A Live Activity left from a walk whose app was closed ends with it (LiveWalk's first use does that).
        _ = LiveWalk.shared
    }

    var status: [String: Any] {
        guard let meta else { return ["recording": false] }
        var out = meta.json
        out["recording"] = true
        if let last { out["last"] = ["lat": last.lat, "lon": last.lon, "accuracy": last.accuracy, "time": last.time * 1000] }
        return out
    }

    /// "recording", or why not: "denied" (location is off for Túruj), "busy" (another walk is being recorded).
    func start(slug: String, name: String, done: @escaping (String) -> Void) {
        if let meta { return done(meta.slug == slug ? "recording" : "busy") }
        authorize { [weak self] status in
            guard let self else { return }
            guard status == .authorizedWhenInUse || status == .authorizedAlways else { return done("denied") }
            if self.meta != nil { return done("recording") }
            let now = Date()
            let stamp = DateFormatter()
            stamp.dateFormat = "yyyyMMdd-HHmmss"
            stamp.timeZone = TimeZone(identifier: "UTC")
            let m = TrackMeta(id: "t\(stamp.string(from: now))", slug: slug, name: name, startedAt: (now.timeIntervalSince1970 * 1000).rounded(), endedAt: nil, points: 0, distanceM: 0, ascentM: 0)
            self.meta = m
            self.last = nil
            self.ascentBase = nil
            self.store.write(m)
            self.manager.allowsBackgroundLocationUpdates = true
            self.manager.showsBackgroundLocationIndicator = true
            self.manager.startUpdatingLocation()
            self.onChange?(self.status)
            done("recording")
        }
    }

    /// Ends the walk and returns what was recorded; nil when nothing was running. A walk with under two points is not kept.
    @discardableResult
    func stop() -> [String: Any]? {
        guard var m = meta else { return nil }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        LiveWalk.shared.end()
        meta = nil
        last = nil
        var out: [String: Any]
        if m.points < 2 {
            store.delete(m.id)
            out = ["kept": false]
        } else {
            m.endedAt = (Date().timeIntervalSince1970 * 1000).rounded()
            store.write(m)
            out = m.json
            out["kept"] = true
        }
        onChange?(status)
        return out
    }

    private func authorize(_ done: @escaping (CLAuthorizationStatus) -> Void) {
        let now = manager.authorizationStatus
        if now != .notDetermined { return done(now) }
        waiting.append(done)
        manager.requestWhenInUseAuthorization()
    }

    // MARK: CLLocationManagerDelegate

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        guard status != .notDetermined else { return }
        let callbacks = waiting
        waiting = []
        callbacks.forEach { $0(status) }
        // Location was switched off in Settings mid-walk: keep what there is.
        if meta != nil, status == .denied || status == .restricted { stop() }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard var m = meta else { return }
        var changed = false
        var kept: CLLocation?
        for loc in locations {
            let p = TrackPoint(lat: loc.coordinate.latitude, lon: loc.coordinate.longitude, ele: loc.verticalAccuracy > 0 ? loc.altitude : nil, time: loc.timestamp.timeIntervalSince1970, accuracy: loc.horizontalAccuracy)
            guard TrackMath.keeps(p, after: last) else { continue }
            if let last { m.distanceM += TrackMath.distance(last, p) }
            if let e = p.ele {
                if let base = ascentBase {
                    if e - base >= TrackMath.ascentStepM {
                        m.ascentM += e - base
                        ascentBase = e
                    } else if base - e >= TrackMath.ascentStepM {
                        ascentBase = e
                    }
                } else {
                    ascentBase = e
                }
            }
            m.points += 1
            last = p
            store.append(p, to: m.id)
            kept = loc
            changed = true
        }
        guard changed else { return }
        meta = m
        // The small file is rewritten now and then, so a closed app loses little of the totals (the points are all kept).
        if m.points % 20 == 0 || m.points <= 2 { store.write(m) }
        onChange?(status)
        if let kept { LiveWalk.shared.update(kept) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // No fix for a while (a gorge, a tunnel): the manager keeps trying on its own.
    }
}
