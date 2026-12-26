import SwiftUI
import WidgetKit

/// The Home Screen (and Lock Screen) widget with the next saved trip (Peter, 22 Dec 2026). Look since 25 Dec 2026
/// (https://claude.ai/artifact/XG29PttUFsoud1Q2XzuYhA, "Widget round 2"): C3's postcard hills with the sun, in plain
/// sentences from C1 ("V sobotu na Sitno", "Vyrážate o 7:30") and C2's countdown ("O 2 dni"). It reads what the app keeps in the app group (NextTrips), so it works with
/// no signal; a tap opens the plan in Moje výlety. No verdicts ("stihnete"), only times: the site's rule for saved plans.
struct NextTripWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NextTrip", provider: NextTripProvider()) { entry in
            NextTripView(entry: entry)
                .containerBackground(for: .widget) { Palette.sky }
        }
        .configurationDisplayName("Váš plán")
        .description("Najbližší uložený výlet: kam, kedy a kedy vyraziť.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

struct NextTripEntry: TimelineEntry {
    let date: Date
    let feed: NextTrips?
}

/// One entry now and one at each of the next midnights in Slovakia: the day word changes then ("zajtra" -> "dnes"),
/// and a passed trip gives way to the next. The app asks for a fresh timeline whenever the saved list changes.
struct NextTripProvider: TimelineProvider {
    func placeholder(in context: Context) -> NextTripEntry {
        NextTripEntry(date: Date(), feed: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (NextTripEntry) -> Void) {
        // The widget gallery shows an example when nothing is saved yet.
        let feed = NextTrips.load()
        completion(NextTripEntry(date: Date(), feed: context.isPreview && (feed?.trips.isEmpty ?? true) ? .sample : feed))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NextTripEntry>) -> Void) {
        let now = Date()
        let feed = NextTrips.load()
        let entries = [NextTripEntry(date: now, feed: feed)] + NextTrips.midnights(after: now, count: 8).map { NextTripEntry(date: $0, feed: feed) }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

/// Túruj's own colours ("Jasný deň"), light and dark as the site has them (app/globals.css).
enum Palette {
    static let card = Color(light: 0xFFFFFF, dark: 0x172233)
    static let ink = Color(light: 0x14233B, dark: 0xE8EEF6)
    static let muted = Color(light: 0x556274, dark: 0xA8B6C8)
    static let accent = Color(light: 0x1769D1, dark: 0x6FB0FF)
    static let soft = Color(light: 0xE3EFFC, dark: 0x1B2C47)
    static let sky = Color(light: 0xEAF3FD, dark: 0x13223A)
    static let hillBack = Color(light: 0xBFD8F5, dark: 0x22385A)
    static let hillFront = Color(light: 0x9DC2EE, dark: 0x2C4870)
    static let sun = Color(light: 0xF2B544, dark: 0xF5D488)
    static let sunText = Color(light: 0x8A4A0B, dark: 0xF5D488)
    static let badge = Color(light: 0xFFFFFF, dark: 0x0E1A2C)
    static let badgeSoft = Color(light: 0xFFFFFF, dark: 0x0E1A2C, alpha: 0.72)
}

extension Color {
    init(light: UInt32, dark: UInt32, alpha: CGFloat = 1) {
        self.init(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark, alpha: alpha) : UIColor(hex: light, alpha: alpha) })
    }
}

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }
}

extension NextTrips {
    /// The widget gallery's example (and the placeholder while the widget loads).
    static let sample = NextTrips(lang: "sk", trips: [
        NextTrip(key: "sitno", name: "Sitno", date: NextTrips.isoDay(Date().addingTimeInterval(5 * 86_400)), weekday: "sobota", day: "27. 12.",
                 leave: "07:30", ride: true, offBy: "15:28", sunset: "15:58", url: "/ulozene"),
    ])
}

/// The widget's words, Slovak or English as the page that sent the list.
struct Words {
    let en: Bool
    var plan: String { en ? "Your plan" : "Váš plán" }
    func leave(_ ride: Bool) -> String { ride ? (en ? "leave" : "odchod") : (en ? "start" : "začiatok") }
    /// "Vyrážate o 7:30" (by car or bus, from home) or "Začiatok o 7:30" (walking from the start).
    func leaveAt(_ ride: Bool) -> String { ride ? (en ? "Leave at" : "Vyrážate o") : (en ? "Start at" : "Začiatok o") }
    /// "V sobotu na" above the name.
    func toward(_ onDay: String) -> String {
        let s = en ? "\(onDay) to" : "\(onDay) na"
        return s.prefix(1).uppercased() + s.dropFirst()
    }
    var backBy: String { en ? "back in daylight by" : "späť za svetla do" }
    var offBy: String { en ? "off trail by" : "z trasy do" }
    var sunset: String { en ? "sunset" : "západ slnka" }
    var sunsetShort: String { en ? "sunset" : "západ" }
    var emptyTitle: String { en ? "Where to this weekend?" : "Kam na víkend?" }
    var emptyText: String { en ? "Save a trip and it shows here." : "Uložte si výlet a uvidíte ho tu." }
}

struct NextTripView: View {
    let entry: NextTripEntry
    @Environment(\.widgetFamily) private var family

    private var words: Words { Words(en: entry.feed?.english ?? false) }
    private var trip: NextTrip? { entry.feed?.next(at: entry.date) }

    var body: some View {
        Group {
            if let trip {
                switch family {
                case .systemMedium: medium(trip)
                case .accessoryRectangular: lockLines(trip)
                case .accessoryInline: Text("\(trip.name) · \(words.leave(trip.ride)) \(clock(trip.leave))")
                default: small(trip)
                }
            } else {
                empty
            }
        }
        .widgetURL(link(trip?.url ?? (words.en ? "/en/ulozene" : "/ulozene")))
    }

    private func link(_ path: String) -> URL? {
        var c = URLComponents()
        c.scheme = "turuj"
        c.host = "open"
        c.queryItems = [URLQueryItem(name: "path", value: path)]
        return c.url
    }

    /// "07:30" -> "7:30", as people say it.
    private func clock(_ t: String) -> String { t.hasPrefix("0") ? String(t.dropFirst()) : t }

    /// "O 2 DNI" over the name when the trip is two or more days away (C2); today and tomorrow are in the sentence.
    @ViewBuilder private func countdown(_ trip: NextTrip) -> some View {
        if let days = NextTrips.daysUntil(trip.date, from: entry.date), days > 1 {
            Text(NextTrips.countdown(days, english: words.en).uppercased())
                .font(.caption2.weight(.heavy))
                .foregroundStyle(Palette.accent)
        }
    }

    private func titleBlock(_ trip: NextTrip, size: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(words.toward(NextTrips.onDay(trip, at: entry.date, english: words.en) + " " + trip.day))
                .font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
            Text(trip.name)
                .font(.system(size: size, weight: .heavy))
                .foregroundStyle(Palette.ink)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
        }
    }

    private func badge(_ text: Text, soft: Bool = false) -> some View {
        text.font(.footnote)
            .monospacedDigit()
            .foregroundStyle(Palette.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(soft ? Palette.badgeSoft : Palette.badge, in: Capsule())
    }

    private func leaveBadge(_ trip: NextTrip) -> some View {
        badge(Text(words.leaveAt(trip.ride) + " ") + Text(clock(trip.leave)).bold())
    }

    private func small(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            countdown(trip)
            titleBlock(trip, size: 22)
            Spacer(minLength: 4)
            leaveBadge(trip)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(alignment: .bottom) { Hills(winter: NextTrips.isWinter(trip.date), sunX: 0.75, sunset: trip.sunset.map { clock($0) }).padding(-14).frame(height: 70) }
    }

    private func medium(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            countdown(trip)
            titleBlock(trip, size: 26)
            Spacer(minLength: 4)
            HStack(spacing: 6) {
                leaveBadge(trip)
                if let offBy = trip.offBy {
                    badge(Text(words.backBy + " ") + Text(clock(offBy)).bold(), soft: true)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(alignment: .bottom) { Hills(winter: NextTrips.isWinter(trip.date), sunX: 0.86, sunset: trip.sunset.map { "\(words.sunsetShort) \(clock($0))" }).padding(-14).frame(height: 76) }
    }

    /// Lock Screen: the system tints it, so plain text only.
    private func lockLines(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("\(words.toward(NextTrips.onDay(trip, at: entry.date, english: words.en))) \(trip.name)").font(.headline).lineLimit(1)
            Text("\(words.leaveAt(trip.ride)) \(clock(trip.leave))").monospacedDigit()
            let extra = [trip.offBy.map { "\(words.offBy) \(clock($0))" }, trip.sunset.map { "\(words.sunsetShort) \(clock($0))" }].compactMap { $0 }
            if !extra.isEmpty { Text(extra.joined(separator: " · ")).monospacedDigit() }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var empty: some View {
        switch family {
        case .accessoryRectangular, .accessoryInline:
            Text(words.emptyTitle)
        default:
            VStack(alignment: .leading, spacing: 2) {
                Text(words.emptyTitle).font(.headline.weight(.heavy)).foregroundStyle(Palette.ink)
                Text(words.emptyText).font(.caption).foregroundStyle(Palette.muted)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .background(alignment: .bottom) { Hills(winter: false, sunX: 0.8).padding(-14).frame(height: 66) }
        }
    }
}

/// The widget's picture: two soft hill ridges and the sun, snow on the top peak in winter. Drawn to fit any size.
struct Hills: View {
    let winter: Bool
    /// Where the sun sits, 0 left to 1 right.
    let sunX: CGFloat
    /// Sunset time written under the sun ("15:58", "západ 15:58"); none on the empty widget.
    var sunset: String? = nil

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            ZStack {
                Circle().fill(Palette.sun)
                    .frame(width: h * 0.24, height: h * 0.24)
                    .position(x: w * sunX, y: h * 0.3)
                ridge(w, h, [(0, 0.62), (0.26, 0.32), (0.42, 0.48), (0.62, 0.14), (0.84, 0.5), (1, 0.42)])
                    .fill(Palette.hillBack)
                if winter {
                    Path { p in
                        p.move(to: CGPoint(x: w * 0.555, y: h * 0.235))
                        p.addLine(to: CGPoint(x: w * 0.62, y: h * 0.14))
                        p.addLine(to: CGPoint(x: w * 0.685, y: h * 0.235))
                        p.addLine(to: CGPoint(x: w * 0.65, y: h * 0.215))
                        p.addLine(to: CGPoint(x: w * 0.62, y: h * 0.25))
                        p.addLine(to: CGPoint(x: w * 0.59, y: h * 0.215))
                        p.closeSubpath()
                    }
                    .fill(Color.white.opacity(0.95))
                }
                ridge(w, h, [(0, 0.84), (0.3, 0.62), (0.56, 0.76), (1, 0.6)])
                    .fill(Palette.hillFront)
                // Drawn last, on a soft badge, so no hill ever covers it (Peter 26 Dec: the time at the sun got covered).
                if let sunset {
                    Text(sunset)
                        .font(.caption2.weight(.bold))
                        .monospacedDigit()
                        .foregroundStyle(Palette.sunText)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Palette.badgeSoft, in: Capsule())
                        .fixedSize()
                        // Just left of the sun, so it stays clear of the words above and the badges below.
                        .frame(width: 100, alignment: .trailing)
                        .position(x: w * sunX - h * 0.12 - 6 - 50, y: h * 0.3)
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func ridge(_ w: CGFloat, _ h: CGFloat, _ points: [(CGFloat, CGFloat)]) -> Path {
        Path { p in
            p.move(to: CGPoint(x: 0, y: h))
            for (x, y) in points { p.addLine(to: CGPoint(x: w * x, y: h * y)) }
            p.addLine(to: CGPoint(x: w, y: h))
            p.closeSubpath()
        }
    }
}
