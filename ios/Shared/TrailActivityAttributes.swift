import ActivityKit
import Foundation

/// The walk on the lock screen and in the Dynamic Island (a Live Activity, app 1.1 on; Peter 22 Dec 2026: "more about
/// the way ahead": where the trail marking changes colour and the next stops). Compiled by both targets: the app starts and
/// updates it (Turuj/LiveWalk.swift), the TurujWidgets extension draws it (TurujWidgets/TrailActivity.swift).
/// Nothing leaves the phone: no server, no push; the app updates it from the GPS while it records the walk.
struct TrailActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// The marking to follow now: 0 none, 1 red, 2 blue, 3 green, 4 yellow, 5 black (lib/wayAhead.ts COLOURS).
        var colour: Int
        /// The next change of marking, if any: its colour and how far ahead (metres, rounded).
        var nextColour: Int?
        var nextInM: Int?
        /// The next stops, nearest first, at most 3.
        var stops: [Stop]
        var doneM: Int
        var totalM: Int
        /// On the way back (or past the goal of a loop).
        var pastGoal: Bool
        /// Set when the walker is more than 150 m from the route: how far, metres.
        var offRouteM: Int?
        /// Be at the goal by this time to be back 30 min before sunset (nil on a loop, past the goal, or no sunset).
        var turnBy: Date?
        /// Back by this time: 30 min before sunset (SAFE_MARGIN_MIN).
        var backBy: Date?
    }

    struct Stop: Codable, Hashable {
        var name: String
        /// "chata", "utulna", "pramen", "obcerstvenie", "hrad", "vyhliadka", "ihrisko", or "ciel" for the goal.
        var kind: String
        var inM: Int
        /// When it is reached at the group's pace.
        var at: Date
    }

    /// The trip (the site's slug: a tap opens it) and its name.
    var slug: String
    var name: String
    var sunset: Date?
}

/// The KST marking colours, for both targets.
enum TrailColour {
    /// Short Slovak name for each code ("modrá"); nil for "no marking".
    static func name(_ code: Int) -> String? {
        switch code {
        case 1: return "červená"
        case 2: return "modrá"
        case 3: return "zelená"
        case 4: return "žltá"
        case 5: return "čierna"
        default: return nil
        }
    }

    /// The same in the accusative, for "prejdite na zelenú".
    static func onto(_ code: Int) -> String {
        switch code {
        case 1: return "červenú"
        case 2: return "modrú"
        case 3: return "zelenú"
        case 4: return "žltú"
        case 5: return "čiernu"
        default: return "úsek bez značky"
        }
    }
}
