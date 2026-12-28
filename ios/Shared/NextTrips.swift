import Foundation

/// The next saved trips, as the site's pages hand them to the app for the Home Screen widget (bridge "widget.set",
/// page side lib/widgetFeed.ts). Kept in the app group, so the widget reads them with no signal and without the app
/// running. Compiled into both the app and the widget extension (ios/Shared).
struct NextTrip: Codable, Hashable {
    /// The plan's key, unique among saved plans.
    var key: String
    var name: String
    /// The trip's day in Slovakia, "2026-12-27".
    var date: String
    /// "sobota" / "Saturday", "27. 12." / "27 Dec": written by the page, in the page's language.
    var weekday: String
    var day: String
    /// When to leave home ("07:30", Slovak time), or with no ride the start of the walk.
    var leave: String
    /// `leave` is leaving home, a ride first.
    var ride: Bool
    /// Sunset less the site's safety margin (30 min): the latest to be off the trail.
    var offBy: String?
    var sunset: String?
    /// Our page a tap opens ("/ulozene?otvorit=sitno").
    var url: String
}

struct NextTrips: Codable, Equatable {
    /// Shared by the app and its extensions; registered for both identifiers in the Apple developer account.
    static let appGroup = "group.sk.turuj.ios"
    static let storeKey = "nextTrips"
    /// More than the page sends (6): a bigger list is cut, not refused.
    static let maxTrips = 10

    var v: Int = 1
    var lang: String
    var trips: [NextTrip]

    var english: Bool { lang == "en" }

    /// Every date and time is Slovak wall-clock time, whatever zone the phone is in (the site's rule).
    static let zone = TimeZone(identifier: "Europe/Bratislava")!
    static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }

    // MARK: Store

    private static var store: UserDefaults? { UserDefaults(suiteName: appGroup) }

    static func load() -> NextTrips? {
        guard let data = store?.data(forKey: storeKey) else { return nil }
        return try? JSONDecoder().decode(NextTrips.self, from: data)
    }

    /// Keeps the list for the widget. Returns whether it differs from what was kept, so the widget is redrawn only then.
    @discardableResult
    func save() -> Bool {
        guard let store = Self.store, let data = try? JSONEncoder().encode(self) else { return false }
        if let old = store.data(forKey: Self.storeKey), let kept = try? JSONDecoder().decode(NextTrips.self, from: old), kept == self { return false }
        store.set(data, forKey: Self.storeKey)
        return true
    }

    /// From the page's message; nil when it isn't one. Strings are cut to sane lengths: the page is ours, but the
    /// widget must never be the thing that breaks.
    static func from(_ args: [String: Any]) -> NextTrips? {
        guard JSONSerialization.isValidJSONObject(args), let data = try? JSONSerialization.data(withJSONObject: args),
              var feed = try? JSONDecoder().decode(NextTrips.self, from: data) else { return nil }
        feed.lang = feed.lang == "en" ? "en" : "sk"
        feed.trips = feed.trips.prefix(maxTrips).compactMap { t in
            guard isDate(t.date), t.url.hasPrefix("/"), !t.url.hasPrefix("//") else { return nil }
            var t = t
            t.name = String(t.name.prefix(60))
            t.key = String(t.key.prefix(160))
            t.weekday = String(t.weekday.prefix(20))
            t.day = String(t.day.prefix(12))
            t.leave = String(t.leave.prefix(5))
            t.offBy = t.offBy.map { String($0.prefix(5)) }
            t.sunset = t.sunset.map { String($0.prefix(5)) }
            t.url = String(t.url.prefix(300))
            return t
        }
        return feed
    }

    // MARK: Days

    /// "2026-12-22" for this moment in Slovakia.
    static func isoDay(_ at: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: at)
        return String(format: "%04ld-%02ld-%02ld", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    private static func isDate(_ s: String) -> Bool {
        s.count == 10 && s.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil
    }

    /// Whole days from `at`'s day to the trip's day (0 = today), Slovak calendar.
    static func daysUntil(_ date: String, from at: Date) -> Int? {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let trip = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return nil }
        let today = calendar.startOfDay(for: at)
        return calendar.dateComponents([.day], from: today, to: trip).day
    }

    /// The plan the widget shows at `at`: the first still ahead (the trip's whole day counts, as on the site).
    func next(at: Date) -> NextTrip? {
        let today = Self.isoDay(at)
        return trips.first { $0.date >= today }
    }

    /// The next midnights in Slovakia after `at`: when the day word changes and a passed trip gives way to the next.
    static func midnights(after at: Date, count: Int) -> [Date] {
        var out: [Date] = []
        var day = calendar.startOfDay(for: at)
        for _ in 0..<count {
            guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            out.append(next)
            day = next
        }
        return out
    }

    // MARK: Words

    /// "dnes", "zajtra", "o 3 dni", "o 5 dní" (English "today", "tomorrow", "in 5 days").
    static func countdown(_ days: Int, english: Bool) -> String {
        switch days {
        case ...0: return english ? "today" : "dnes"
        case 1: return english ? "tomorrow" : "zajtra"
        case 2...4: return english ? "in \(days) days" : "o \(days) dni"
        default: return english ? "in \(days) days" : "o \(days) dní"
        }
    }

    /// "v sobotu", "vo štvrtok", "dnes", "zajtra" (English "on Saturday", "today", "tomorrow"): for "V sobotu na Sitno".
    static func onDay(_ trip: NextTrip, at: Date, english: Bool) -> String {
        switch daysUntil(trip.date, from: at) ?? 99 {
        case ...0: return english ? "today" : "dnes"
        case 1: return english ? "tomorrow" : "zajtra"
        default:
            if english { return "on \(trip.weekday)" }
            switch trip.weekday.lowercased() {
            case "streda": return "v stredu"
            case "štvrtok": return "vo štvrtok"
            case "sobota": return "v sobotu"
            case "nedeľa": return "v nedeľu"
            case let w: return "v \(w)"
            }
        }
    }

    /// November to March: the widget's hills get snow on the tops.
    static func isWinter(_ date: String) -> Bool {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return false }
        return parts[1] >= 11 || parts[1] <= 3
    }

    /// The day as the widget names it: "dnes", "zajtra", else the weekday the page wrote.
    static func dayWord(_ trip: NextTrip, at: Date, english: Bool) -> String {
        switch daysUntil(trip.date, from: at) ?? 99 {
        case ...0: return english ? "Today" : "dnes"
        case 1: return english ? "Tomorrow" : "zajtra"
        default: return trip.weekday
        }
    }
}
