import Foundation

/// One recorded point of a walk.
struct TrackPoint: Equatable {
    var lat: Double
    var lon: Double
    /// Metres above sea level; nil when the phone had no height for the fix.
    var ele: Double?
    /// Seconds since 1970.
    var time: TimeInterval
    /// How rough the fix was, in metres.
    var accuracy: Double

    /// One line of the points file: lat,lon,ele,time,accuracy (ele empty when unknown).
    var line: String {
        let e = ele.map { String(format: "%.1f", $0) } ?? ""
        return String(format: "%.6f,%.6f,%@,%.0f,%.0f", lat, lon, e, time, accuracy)
    }

    init(lat: Double, lon: Double, ele: Double?, time: TimeInterval, accuracy: Double) {
        self.lat = lat
        self.lon = lon
        self.ele = ele
        self.time = time
        self.accuracy = accuracy
    }

    init?(line: String) {
        let p = line.split(separator: ",", omittingEmptySubsequences: false)
        guard p.count == 5, let lat = Double(p[0]), let lon = Double(p[1]), let time = Double(p[3]), let acc = Double(p[4]) else { return nil }
        self.init(lat: lat, lon: lon, ele: Double(p[2]), time: time, accuracy: acc)
    }
}

/// What the app keeps about a recorded walk, next to its points file.
struct TrackMeta: Codable, Equatable {
    var id: String
    /// The trip it was recorded on (the site's slug) and its name as shown to the walker.
    var slug: String
    var name: String
    /// Milliseconds since 1970, as the site counts time.
    var startedAt: Double
    var endedAt: Double?
    var points: Int
    var distanceM: Double
    var ascentM: Double

    var json: [String: Any] {
        var out: [String: Any] = ["id": id, "slug": slug, "name": name, "startedAt": startedAt, "points": points, "distanceM": distanceM.rounded(), "ascentM": ascentM.rounded()]
        if let endedAt { out["endedAt"] = endedAt }
        return out
    }
}

enum TrackMath {
    /// A fix rougher than this says too little about where the walker is.
    static let maxAccuracyM = 50.0
    /// Standing still must not add distance: a new point counts only this far from the last one.
    static let minStepM = 5.0
    /// GPS height wobbles by a few metres: climb is counted only in steps at least this big.
    static let ascentStepM = 5.0

    /// Metres between two points on the ground (haversine; fine at walking scale).
    static func distance(_ a: TrackPoint, _ b: TrackPoint) -> Double {
        let r = 6_371_000.0
        let p1 = a.lat * .pi / 180, p2 = b.lat * .pi / 180
        let dp = (b.lat - a.lat) * .pi / 180, dl = (b.lon - a.lon) * .pi / 180
        let h = sin(dp / 2) * sin(dp / 2) + cos(p1) * cos(p2) * sin(dl / 2) * sin(dl / 2)
        return 2 * r * asin(min(1, sqrt(h)))
    }

    /// Should this fix be kept, given the last kept point?
    static func keeps(_ p: TrackPoint, after last: TrackPoint?) -> Bool {
        guard p.accuracy >= 0, p.accuracy <= maxAccuracyM else { return false }
        guard let last else { return true }
        guard p.time > last.time else { return false }
        return distance(last, p) >= minStepM
    }

    static func length(_ points: [TrackPoint]) -> Double {
        zip(points, points.dropFirst()).reduce(0) { $0 + distance($1.0, $1.1) }
    }

    /// Metres climbed, ignoring the wobble of GPS height.
    static func ascent(_ points: [TrackPoint]) -> Double {
        var total = 0.0
        var base: Double?
        for e in points.compactMap(\.ele) {
            guard let b = base else { base = e; continue }
            if e - b >= ascentStepM {
                total += e - b
                base = e
            } else if b - e >= ascentStepM {
                base = e
            }
        }
        return total
    }
}

enum GPX {
    private static let stamp: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func escape(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// A GPX 1.1 file with one track: what Strava, Garmin, mapy.com and others take as an upload.
    static func document(name: String, points: [TrackPoint]) -> String {
        var out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        out += "<gpx version=\"1.1\" creator=\"Túruj\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n"
        out += "  <metadata>\n    <name>\(escape(name))</name>\n"
        if let first = points.first { out += "    <time>\(stamp.string(from: Date(timeIntervalSince1970: first.time)))</time>\n" }
        out += "  </metadata>\n  <trk>\n    <name>\(escape(name))</name>\n    <type>hiking</type>\n    <trkseg>\n"
        for p in points {
            out += String(format: "      <trkpt lat=\"%.6f\" lon=\"%.6f\">", p.lat, p.lon)
            if let e = p.ele { out += String(format: "<ele>%.1f</ele>", e) }
            out += "<time>\(stamp.string(from: Date(timeIntervalSince1970: p.time)))</time></trkpt>\n"
        }
        out += "    </trkseg>\n  </trk>\n</gpx>\n"
        return out
    }

    /// A file name people recognise in a share sheet: "Krivan-2026-12-06.gpx".
    static func fileName(name: String, startedAt: Date) -> String {
        let plain = name.folding(options: [.diacriticInsensitive], locale: Locale(identifier: "sk"))
        let safe = plain.map { $0.isLetter || $0.isNumber ? String($0) : "-" }.joined()
        let squeezed = safe.split(separator: "-").joined(separator: "-")
        let day = DateFormatter()
        day.dateFormat = "yyyy-MM-dd"
        day.timeZone = TimeZone(identifier: "Europe/Bratislava")
        return "\(squeezed.isEmpty ? "trasa" : squeezed)-\(day.string(from: startedAt)).gpx"
    }
}
