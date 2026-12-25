import SwiftUI
import WidgetKit

/// The Home Screen (and Lock Screen) widget with the next saved trip: its day, when to leave, the latest to be off the
/// trail and sunset (Peter, 22 Dec 2026). It reads what the app keeps in the app group (NextTrips), so it works with
/// no signal; a tap opens the plan in Moje výlety. No verdicts ("stihnete"), only times: the site's rule for saved plans.
struct NextTripWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NextTrip", provider: NextTripProvider()) { entry in
            NextTripView(entry: entry)
                .containerBackground(for: .widget) { Palette.card }
        }
        .configurationDisplayName("Váš plán")
        .description("Najbližší uložený výlet: kedy vyraziť a kedy zapadá slnko.")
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
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        self.init(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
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
                case .accessoryInline: Text("\(trip.name) · \(words.leave(trip.ride)) \(trip.leave)")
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

    private func dayLine(_ trip: NextTrip) -> some View {
        (Text(NextTrips.dayWord(trip, at: entry.date, english: words.en)).foregroundStyle(Palette.muted)
            + Text(" ") + Text(trip.day).fontWeight(.semibold).foregroundStyle(Palette.ink))
            .font(.footnote)
            .lineLimit(1)
    }

    private var header: some View {
        HStack(spacing: 5) {
            Image(systemName: "mountain.2.fill").imageScale(.small)
            Text(words.plan)
        }
        .font(.caption.weight(.bold))
        .foregroundStyle(Palette.accent)
    }

    private func small(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            Spacer(minLength: 4)
            Text(trip.name).font(.title3.weight(.heavy)).foregroundStyle(Palette.ink).lineLimit(2).minimumScaleFactor(0.8)
            dayLine(trip)
            Spacer(minLength: 4)
            timeLine(words.leave(trip.ride), trip.leave)
            if let sunset = trip.sunset { timeLine(words.sunsetShort, sunset) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func timeLine(_ label: String, _ time: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(Palette.muted)
            Text(time).font(.callout.weight(.bold)).monospacedDigit().foregroundStyle(Palette.ink)
        }
    }

    private func medium(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                header
                Spacer()
                if let days = NextTrips.daysUntil(trip.date, from: entry.date), days > 1 {
                    Text(NextTrips.countdown(days, english: words.en)).font(.caption).foregroundStyle(Palette.muted)
                }
            }
            Spacer(minLength: 4)
            Text(trip.name).font(.title2.weight(.heavy)).foregroundStyle(Palette.ink).lineLimit(1).minimumScaleFactor(0.7)
            dayLine(trip)
            Spacer(minLength: 6)
            HStack(spacing: 8) {
                tile(words.leave(trip.ride), trip.leave)
                if let offBy = trip.offBy { tile(words.offBy, offBy) }
                if let sunset = trip.sunset { tile(words.sunset, sunset) }
            }
        }
    }

    private func tile(_ label: String, _ time: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1).minimumScaleFactor(0.8)
            Text(time).font(.title3.weight(.bold)).monospacedDigit().foregroundStyle(Palette.ink)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.soft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    /// Lock Screen: the system tints it, so plain text only.
    private func lockLines(_ trip: NextTrip) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("\(trip.name) · \(NextTrips.dayWord(trip, at: entry.date, english: words.en)) \(trip.day)").font(.headline).lineLimit(1)
            Text("\(words.leave(trip.ride)) \(trip.leave)").monospacedDigit()
            if let sunset = trip.sunset { Text("\(words.sunsetShort) \(sunset)").monospacedDigit() }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var empty: some View {
        switch family {
        case .accessoryRectangular, .accessoryInline:
            Text(words.emptyTitle)
        default:
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 5) {
                    Image(systemName: "mountain.2.fill").imageScale(.small)
                    Text("Túruj")
                }
                .font(.caption.weight(.bold))
                .foregroundStyle(Palette.accent)
                Spacer(minLength: 4)
                Text(words.emptyTitle).font(.headline).foregroundStyle(Palette.ink)
                Spacer(minLength: 4)
                Text(words.emptyText).font(.caption).foregroundStyle(Palette.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
