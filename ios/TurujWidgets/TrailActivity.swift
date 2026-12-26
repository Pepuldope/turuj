import ActivityKit
import SwiftUI
import WidgetKit

/// How the walk looks on the lock screen and in the Dynamic Island (design: https://claude.ai/artifact/PmPWQY9PCdmCWdB6A4BT8K,
/// board "Cesta vpred", layout A "Najbližšia značka"; look polished 25 Dec 2026 on https://claude.ai/artifact/XG29PttUFsoud1Q2XzuYhA:
/// Peter liked options A and C, so the lock screen card is C (white, Túruj blue) when the iPhone is in light mode and A
/// (dark glass) in dark mode). The big line is how far to the next change of trail marking, with a big trail sign; under
/// it the progress bar, the next stop and the time to be at the goal. The app fills it in (Turuj/LiveWalk.swift); this only draws.
struct TrailActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TrailActivityAttributes.self) { context in
            TrailLockScreen(name: context.attributes.name, state: context.state)
                .widgetURL(TrailLinks.trip(context.attributes.slug))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    TrailSign(code: TrailText.signCode(s), width: 48)
                        .padding(.leading, 6)
                        .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    TrailBigLine(state: s, look: .dark)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let d = TrailText.deadline(s) {
                        VStack(alignment: .trailing, spacing: 0) {
                            Text(d.label).font(.caption2).foregroundStyle(.white.opacity(0.75))
                            Text(d.time, style: .time).font(.subheadline.weight(.bold)).monospacedDigit()
                        }
                        .padding(.trailing, 6)
                        .padding(.top, 4)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    TrailProgress(state: s, look: .dark)
                        .padding(.horizontal, 6)
                        .padding(.top, 2)
                }
            } compactLeading: {
                TrailSign(code: TrailText.signCode(s), width: 20)
            } compactTrailing: {
                Text(TrailText.short(s))
                    .font(.system(.callout, design: .rounded).weight(.semibold))
                    .monospacedDigit()
            } minimal: {
                TrailSign(code: TrailText.signCode(s), width: 16)
            }
            .widgetURL(TrailLinks.trip(context.attributes.slug))
            .keylineTint(Color(red: 0.43, green: 0.69, blue: 1))
        }
    }
}

/// The two looks of the lock screen card: light (option C) and dark (option A). The Dynamic Island is always dark.
struct TrailLook {
    let ink: Color
    let muted: Color
    let accent: Color
    let track: Color
    let bar: Color
    let isDark: Bool

    static let dark = TrailLook(ink: .white, muted: .white.opacity(0.78), accent: .white.opacity(0.85),
                                track: .white.opacity(0.18), bar: Color(red: 0.43, green: 0.69, blue: 1), isDark: true)
    static let light = TrailLook(ink: Color(red: 0.08, green: 0.14, blue: 0.23), muted: Color(red: 0.24, green: 0.29, blue: 0.37),
                                 accent: Color(red: 0.09, green: 0.41, blue: 0.82), track: Color(red: 0.89, green: 0.94, blue: 0.99),
                                 bar: Color(red: 0.09, green: 0.41, blue: 0.82), isDark: false)
}

/// Lock screen: name and km, the big sign and distance, the progress bar, then the next stop and the time to keep
/// (Apple keeps the card under about 160 pt).
struct TrailLockScreen: View {
    let name: String
    let state: TrailActivityAttributes.ContentState
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let look: TrailLook = scheme == .dark ? .dark : .light
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 6) {
                Image(systemName: "mountain.2.fill")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 20, height: 20)
                    .background(Color(red: 0.09, green: 0.41, blue: 0.82), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                Text(name).lineLimit(1)
                Spacer(minLength: 6)
                Text(TrailText.progress(state)).monospacedDigit().foregroundStyle(look.muted)
            }
            .font(.caption.weight(.semibold))
            .foregroundStyle(look.accent)
            HStack(spacing: 14) {
                TrailSign(code: TrailText.signCode(state), width: 56, outlined: !look.isDark)
                TrailBigLine(state: state, look: look)
            }
            TrailProgress(state: state, look: look)
            HStack(spacing: 6) {
                if let stop = state.stops.first {
                    Text("\(stop.name) · \(TrailText.distance(stop.inM))").lineLimit(1)
                }
                Spacer(minLength: 6)
                if let d = TrailText.deadline(state) {
                    (Text(d.label + " ") + Text(d.time, style: .time).bold().foregroundColor(look.ink))
                        .lineLimit(1)
                }
            }
            .font(.caption)
            .monospacedDigit()
            .foregroundStyle(look.muted)
            .minimumScaleFactor(0.8)
        }
        .foregroundStyle(look.ink)
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        // A touch of Túruj blue in both looks (Peter 26 Dec: "could use a bit of color").
        .activityBackgroundTint(look.isDark ? Color(red: 0.06, green: 0.15, blue: 0.29).opacity(0.9) : Color(red: 0.91, green: 0.95, blue: 0.99).opacity(0.96))
        .activitySystemActionForegroundColor(look.isDark ? .white : look.accent)
    }
}

/// "650 m" big, "potom zelená značka" under it; off the route "asi 180 m" / "od trasy"; with no change left, the way
/// to the end on the same marking.
struct TrailBigLine: View {
    let state: TrailActivityAttributes.ContentState
    let look: TrailLook

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(TrailText.bigDistance(state))
                .font(.system(size: 28, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
            line.font(.subheadline).lineLimit(1)
        }
        .minimumScaleFactor(0.75)
    }

    private var line: Text {
        if state.offRouteM != nil { return Text("späť k trase").foregroundColor(look.muted) }
        if let next = state.nextColour, state.nextInM != nil {
            if next == 0 { return Text("potom ").foregroundColor(look.muted) + Text("úsek bez značky").bold() }
            return Text("potom ").foregroundColor(look.muted)
                + Text(TrailColour.name(next) ?? "").bold().foregroundColor(TrailSign.textColour(next, dark: look.isDark))
                + Text(" značka").foregroundColor(look.muted)
        }
        if let now = TrailColour.name(state.colour) {
            return Text("do konca, stále ").foregroundColor(look.muted) + Text(now).bold().foregroundColor(TrailSign.textColour(state.colour, dark: look.isDark))
        }
        return Text("do konca").foregroundColor(look.muted)
    }
}

/// How much of the walk is done, as a thin bar.
struct TrailProgress: View {
    let state: TrailActivityAttributes.ContentState
    let look: TrailLook

    var body: some View {
        let done = state.totalM > 0 ? min(1, max(0, Double(state.doneM) / Double(state.totalM))) : 0
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(look.track)
                Capsule().fill(TrailSign.barColour(TrailText.signCode(state)) ?? look.bar).frame(width: max(5, g.size.width * done))
            }
        }
        .frame(height: 5)
        .accessibilityLabel("Prejdené \(TrailText.progress(state))")
    }
}

/// A KST trail sign: a stripe of the colour between two white ones. Grey with no stripe for "no marking".
struct TrailSign: View {
    let code: Int
    let width: CGFloat
    /// A thin grey edge, so the white of the sign shows on a white card.
    var outlined = false

    /// The colour's name in text: lighter on dark, deeper on light, so it stays readable.
    static func textColour(_ code: Int, dark: Bool) -> Color {
        switch code {
        case 1: return dark ? Color(red: 1, green: 0.55, blue: 0.5) : Color(red: 0.72, green: 0.13, blue: 0.11)
        case 2: return dark ? Color(red: 0.5, green: 0.72, blue: 1) : Color(red: 0.08, green: 0.35, blue: 0.72)
        case 3: return dark ? Color(red: 0.48, green: 0.89, blue: 0.61) : Color(red: 0.09, green: 0.47, blue: 0.23)
        case 4: return dark ? Color(red: 1, green: 0.85, blue: 0.35) : Color(red: 0.55, green: 0.42, blue: 0)
        default: return dark ? .white : .black
        }
    }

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

    /// The progress bar takes the marking's colour; none for unmarked or off the route.
    static func barColour(_ code: Int) -> Color? {
        (1...5).contains(code) ? (code == 5 ? Color(white: 0.55) : colour(code)) : nil
    }

    /// Never an empty box (Peter 26 Dec): an unmarked stretch shows a walker on a white sign, off the route a blue sign
    /// with a turn-back arrow (TrailText.offRoute).
    var body: some View {
        ZStack {
            switch code {
            case TrailText.offRoute:
                // Calm, not a warning (Peter 26 Dec, option A): Túruj blue with a turn-back arrow; lighter blue on dark cards.
                RoundedRectangle(cornerRadius: width / 11)
                    .fill(outlined ? Color(red: 0.09, green: 0.41, blue: 0.82) : Color(red: 0.24, green: 0.55, blue: 0.94))
                Image(systemName: "arrow.uturn.backward").font(.system(size: width * 0.36, weight: .bold)).foregroundStyle(.white)
            case 1...5:
                RoundedRectangle(cornerRadius: width / 11).fill(.white)
                if outlined { RoundedRectangle(cornerRadius: width / 11).strokeBorder(Color(red: 0.84, green: 0.87, blue: 0.91), lineWidth: 1) }
                Rectangle().fill(Self.colour(code)).frame(height: width * 0.23)
            default:
                RoundedRectangle(cornerRadius: width / 11).fill(.white)
                RoundedRectangle(cornerRadius: width / 11).strokeBorder(Color(white: 0.6), style: StrokeStyle(lineWidth: max(1, width / 28), dash: [width / 10, width / 14]))
                Image(systemName: "figure.walk").font(.system(size: width * 0.42, weight: .bold)).foregroundStyle(Color(white: 0.4))
            }
        }
        .frame(width: width, height: width * 0.73)
        .accessibilityLabel(code == TrailText.offRoute ? "späť k trase" : TrailColour.name(code).map { "\($0) značka" } ?? "bez značky")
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
        if let off = s.offRouteM { return distance(off) }
        if let inM = s.nextInM { return distance(inM) }
        if let stop = s.stops.first { return distance(stop.inM) }
        return distance(max(10, s.totalM - s.doneM))
    }

    /// The sign code for "off the route" (not a marking colour).
    static let offRoute = -1

    /// The sign to show: the next marking, or the one to keep; the blue "back to the route" sign off the route.
    static func signCode(_ s: TrailActivityAttributes.ContentState) -> Int {
        if s.offRouteM != nil { return offRoute }
        return s.nextColour ?? s.colour
    }

    /// The big number: off the route how far from it, else how far to the next change, else to the end.
    static func bigDistance(_ s: TrailActivityAttributes.ContentState) -> String {
        if let off = s.offRouteM { return distance(off) }
        if let inM = s.nextInM { return distance(inM) }
        return distance(max(10, s.totalM - s.doneM))
    }

    /// "2,1 / 5,4 km"
    static func progress(_ s: TrailActivityAttributes.ContentState) -> String {
        let km = { (m: Int) in String(format: "%.1f", Double(m) / 1000).replacingOccurrences(of: ".", with: ",") }
        return "\(km(s.doneM)) / \(km(s.totalM)) km"
    }

    /// The time to keep: be at the goal by it on the way there, back by it on the way back (both keep 30 min before sunset).
    static func deadline(_ s: TrailActivityAttributes.ContentState) -> (label: String, time: Date)? {
        if let turn = s.turnBy { return ("v cieli do", turn) }
        if let back = s.backBy { return ("späť za svetla do", back) }
        return nil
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
