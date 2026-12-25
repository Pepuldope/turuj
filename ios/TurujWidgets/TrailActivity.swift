import ActivityKit
import SwiftUI
import WidgetKit

/// How the walk looks on the lock screen and in the Dynamic Island (design: https://claude.ai/artifact/PmPWQY9PCdmCWdB6A4BT8K,
/// board "Cesta vpred"). Layout A, "Najbližšia značka": the next change of trail marking is the biggest line, the next stop
/// and the times under it. The app fills it in (Turuj/LiveWalk.swift); this only draws.
struct TrailActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TrailActivityAttributes.self) { context in
            TrailLockView(name: context.attributes.name, sunset: context.attributes.sunset, state: context.state)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .activityBackgroundTint(Color(red: 0.07, green: 0.11, blue: 0.16).opacity(0.85))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(TrailLinks.trip(context.attributes.slug))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    TrailSign(code: s.nextColour ?? s.colour, width: 34)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    TrailHeadline(state: s)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    TrailFooter(state: s, sunset: context.attributes.sunset)
                        .font(.caption)
                }
            } compactLeading: {
                HStack(spacing: 4) {
                    TrailSign(code: s.colour, width: 16)
                    if let next = s.nextColour {
                        Image(systemName: "arrow.right").font(.system(size: 9, weight: .bold)).foregroundStyle(.secondary)
                        TrailSign(code: next, width: 16)
                    }
                }
            } compactTrailing: {
                Text(TrailText.short(s))
                    .font(.system(.callout, design: .rounded).weight(.semibold))
                    .monospacedDigit()
            } minimal: {
                TrailSign(code: s.nextColour ?? s.colour, width: 16)
            }
            .widgetURL(TrailLinks.trip(context.attributes.slug))
            .keylineTint(.blue)
        }
    }
}

/// Lock screen: name, the next marking big, now + next stop, then the times (Apple keeps it under about 160 pt).
struct TrailLockView: View {
    let name: String
    let sunset: Date?
    let state: TrailActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "mountain.2.fill").font(.footnote).foregroundStyle(.white)
                    .frame(width: 24, height: 24).background(Color.blue, in: RoundedRectangle(cornerRadius: 7))
                Text(name).font(.subheadline.weight(.bold)).lineLimit(1)
                Spacer(minLength: 4)
                HStack(spacing: 4) {
                    Circle().fill(Color.red).frame(width: 7, height: 7)
                    Text("Záznam").font(.caption2)
                }
                .foregroundStyle(Color(red: 1, green: 0.7, blue: 0.67))
            }
            HStack(spacing: 12) {
                TrailSign(code: state.offRouteM == nil ? (state.nextColour ?? state.colour) : 0, width: 40)
                TrailHeadline(state: state)
            }
            Text(TrailText.nowAndNextStop(state)).font(.caption).foregroundStyle(.white.opacity(0.8)).lineLimit(1)
            Divider().overlay(Color.white.opacity(0.15))
            TrailFooter(state: state, sunset: sunset).font(.caption)
        }
        .foregroundStyle(.white)
    }
}

/// "o 650 m prejdite na / zelenú značku", or the way to the end, or off the route.
struct TrailHeadline: View {
    let state: TrailActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let off = state.offRouteM {
                Text("Ste mimo trasy").font(.caption).foregroundStyle(.white.opacity(0.75))
                Text("asi \(TrailText.distance(off)) od nej").font(.title3.weight(.heavy))
            } else if let next = state.nextColour, let inM = state.nextInM {
                Text("o \(TrailText.distance(inM)) prejdite na").font(.caption).foregroundStyle(.white.opacity(0.75))
                Text(next == 0 ? "úsek bez značky" : "\(TrailColour.onto(next)) značku").font(.title3.weight(.heavy)).lineLimit(1)
            } else {
                Text("do konca").font(.caption).foregroundStyle(.white.opacity(0.75))
                Text(TrailColour.name(state.colour).map { "stále \($0)" } ?? "bez zmeny značky").font(.title3.weight(.heavy)).lineLimit(1)
            }
        }
        .minimumScaleFactor(0.8)
    }
}

/// "Otočte sa o 13:40" on the way there, "Späť za svetla do 15:28" on the way back; sunset on the right.
struct TrailFooter: View {
    let state: TrailActivityAttributes.ContentState
    let sunset: Date?

    var body: some View {
        HStack(spacing: 6) {
            if let turn = state.turnBy {
                Text("Pri cieli najneskôr o ") + Text(turn, style: .time).bold()
            } else if let back = state.backBy {
                Text("Späť za svetla do ") + Text(back, style: .time).bold()
            }
            Spacer(minLength: 4)
            if let sunset {
                HStack(spacing: 4) {
                    Image(systemName: "sunset.fill")
                    Text("Západ ") + Text(sunset, style: .time)
                }
                .foregroundStyle(Color(red: 1, green: 0.85, blue: 0.6))
            }
        }
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
}

/// A KST trail sign: a stripe of the colour between two white ones. Grey with no stripe for "no marking".
struct TrailSign: View {
    let code: Int
    let width: CGFloat

    static func colour(_ code: Int) -> Color {
        switch code {
        case 1: return Color(red: 0.84, green: 0.2, blue: 0.17)
        case 2: return Color(red: 0.12, green: 0.44, blue: 0.82)
        case 3: return Color(red: 0.12, green: 0.6, blue: 0.29)
        case 4: return Color(red: 0.95, green: 0.76, blue: 0)
        case 5: return .black
        default: return .clear
        }
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: width / 11).fill(code == 0 ? Color.gray.opacity(0.6) : .white)
            if code != 0 { Rectangle().fill(Self.colour(code)).frame(height: width * 0.23) }
        }
        .frame(width: width, height: width * 0.73)
        .accessibilityLabel(TrailColour.name(code).map { "\($0) značka" } ?? "bez značky")
    }
}

enum TrailText {
    /// "650 m", "1,2 km"
    static func distance(_ m: Int) -> String {
        if m < 1000 { return "\(m) m" }
        return String(format: "%.1f km", Double(m) / 1000).replacingOccurrences(of: ".", with: ",")
    }

    /// For the small Dynamic Island: the distance to the next change, or to the next stop.
    static func short(_ s: TrailActivityAttributes.ContentState) -> String {
        if let off = s.offRouteM { return "± \(distance(off))" }
        if let inM = s.nextInM { return distance(inM) }
        if let stop = s.stops.first { return distance(stop.inM) }
        return distance(max(10, s.totalM - s.doneM))
    }

    /// "Teraz modrá · Ďalej: Chata A. Kmeťa 1,1 km"
    static func nowAndNextStop(_ s: TrailActivityAttributes.ContentState) -> String {
        let now = TrailColour.name(s.colour).map { "Teraz \($0)" } ?? "Teraz bez značky"
        guard let stop = s.stops.first else { return now }
        return "\(now) · Ďalej: \(stop.name) \(distance(stop.inM))"
    }
}

/// Taps open the trip's trail screen in the app (the app's turuj://open link, Site.path(fromAppLink:)).
enum TrailLinks {
    static func trip(_ slug: String) -> URL? {
        var page = URLComponents()
        page.path = "/ulozene"
        page.queryItems = [URLQueryItem(name: "na-trase", value: slug)]
        var c = URLComponents()
        c.scheme = "turuj"
        c.host = "open"
        c.queryItems = [URLQueryItem(name: "path", value: page.string)]
        return c.url
    }
}
