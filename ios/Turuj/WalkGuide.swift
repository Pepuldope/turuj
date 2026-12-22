import Foundation

/// The walk's plan as the page sends it with "track.start" (lib/wayAhead.ts livePlan). Points are [lat, lon] in walking
/// order (there and back for a there-and-back trip), m metres and h the share of the walking time before each point,
/// c the marking of each stretch (TrailColour codes). Times are ms since 1970.
struct LivePlan: Decodable {
    struct Stop: Decodable {
        var name: String
        var kind: String
        var m: Double
        var h: Double
    }

    var v: Int
    var slug: String
    var name: String
    var goal: Int
    var loop: Bool
    var points: [[Double]]
    var m: [Double]
    var h: [Double]
    var c: [Int]
    var stops: [Stop]
    var walkMin: Double
    var turnBy: Double?
    var backBy: Double?
    var sunset: Double?

    /// From the page's JSON; nil when it is not a plan this app understands.
    static func from(_ json: Any?) -> LivePlan? {
        guard let json, JSONSerialization.isValidJSONObject(json), let data = try? JSONSerialization.data(withJSONObject: json),
              let plan = try? JSONDecoder().decode(LivePlan.self, from: data) else { return nil }
        let n = plan.points.count
        guard plan.v == 1, n >= 2, n <= 20000, plan.m.count == n, plan.h.count == n, plan.c.count == n - 1,
              plan.points.allSatisfy({ $0.count == 2 }), plan.goal >= 0, plan.goal < n, plan.walkMin > 0 else { return nil }
        return plan
    }
}

/// Places GPS fixes on the planned walk and says what comes next. The same rules as the page's trail screen
/// (lib/onTrail.ts locate, lib/wayAhead.ts ahead): keep the three in step.
final class WalkGuide {
    /// Further than this from the route, the walker is off it.
    static let offRouteM = 150.0
    /// This close to the goal counts as having reached it.
    static let atGoalM = 80.0
    /// A fix this close to another stretch of the walk may be either: the one next in walking order wins.
    static let sameSpotM = 30.0

    let plan: LivePlan
    /// Where the last fix was along the walk (segment index plus the part of it), for the next one.
    private(set) var memo: Double?
    private var lastAt: Double?

    init(plan: LivePlan) {
        self.plan = plan
    }

    struct Position: Equatable {
        var at: Double
        var doneM: Double
        /// Share of the walking time behind the walker, 0..1.
        var done: Double
        var offM: Double
        var pastGoal: Bool
    }

    private static func metres(_ a: [Double], _ lat: Double, _ lon: Double) -> Double {
        let kx = 111320 * cos(lat * .pi / 180)
        return hypot((a[1] - lon) * kx, (a[0] - lat) * 111320)
    }

    /// Where a fix lies on the walk; remembers it, so a there-and-back walk is followed down once the goal was reached.
    @discardableResult
    func place(lat: Double, lon: Double) -> Position {
        let p = plan.points
        let kx = 111320 * cos(lat * .pi / 180)
        let ky = 110540.0
        struct Hit { var k: Int; var t: Double; var d: Double }
        var hits: [Hit] = []
        hits.reserveCapacity(p.count)
        for k in 0..<(p.count - 1) {
            let ax = (p[k][1] - lon) * kx, ay = (p[k][0] - lat) * ky
            let bx = (p[k + 1][1] - lon) * kx, by = (p[k + 1][0] - lat) * ky
            let dx = bx - ax, dy = by - ay
            let len2 = dx * dx + dy * dy
            let t = len2 > 0 ? min(1, max(0, -(ax * dx + ay * dy) / len2)) : 0
            hits.append(Hit(k: k, t: t, d: hypot(ax + t * dx, ay + t * dy)))
        }
        let best = hits.map(\.d).min() ?? 0
        // Each pass of the walk by this spot counts once, at its closest.
        var near: [Hit] = []
        var runEnd = -2
        for h in hits where h.d <= best + Self.sameSpotM {
            if h.k == runEnd + 1, let lastNear = near.last {
                if h.d < lastNear.d { near[near.count - 1] = h }
            } else {
                near.append(h)
            }
            runEnd = h.k
        }
        // Walking on: the first close stretch not behind the last fix (a little slack for GPS jitter back).
        let from = memo.map { max(0, $0 - 1) } ?? 0
        let ahead = near.filter { Double($0.k) + $0.t >= from }
        let pool = ahead.isEmpty ? near : ahead
        let pick = pool.min { Double($0.k) + $0.t < Double($1.k) + $1.t }!
        let at = Double(pick.k) + pick.t
        let doneM = plan.m[pick.k] + (plan.m[pick.k + 1] - plan.m[pick.k]) * pick.t
        let done = plan.h[pick.k] + (plan.h[pick.k + 1] - plan.h[pick.k]) * pick.t
        let pastGoal = at >= Double(plan.goal) || Self.metres(p[plan.goal], lat, lon) < Self.atGoalM
        memo = pastGoal ? max(at, Double(plan.goal)) : at
        lastAt = at
        return Position(at: at, doneM: doneM, done: done, offM: pick.d, pastGoal: pastGoal)
    }

    /// "Otočili sme sa": from here on the walker is on the way back of a there-and-back walk.
    func turned() {
        guard !plan.loop, let at = lastAt, at < Double(plan.goal) else { return }
        memo = 2 * Double(plan.goal) - at
    }

    /// What the Live Activity shows for this position.
    func state(_ pos: Position, now: Date) -> TrailActivityAttributes.ContentState {
        let k = min(max(Int(pos.at), 0), plan.c.count - 1)
        let colour = plan.c[k]
        var nextColour: Int?
        var nextInM: Int?
        if k + 1 < plan.c.count {
            for j in (k + 1)..<plan.c.count where plan.c[j] != plan.c[j - 1] {
                nextColour = plan.c[j]
                nextInM = Self.rounded(plan.m[j] - pos.doneM)
                break
            }
        }
        var stops: [TrailActivityAttributes.Stop] = []
        for s in plan.stops where s.m - pos.doneM > 0 {
            if stops.count >= 3 { break }
            let minutes = max(0, (plan.walkMin * (s.h - pos.done)).rounded())
            stops.append(.init(name: s.name, kind: s.kind, inM: Self.rounded(s.m - pos.doneM), at: now.addingTimeInterval(minutes * 60)))
        }
        let date = { (ms: Double?) in ms.map { Date(timeIntervalSince1970: $0 / 1000) } }
        return .init(
            colour: colour,
            nextColour: nextColour,
            nextInM: nextInM,
            stops: stops,
            doneM: Int(pos.doneM.rounded()),
            totalM: Int((plan.m.last ?? 0).rounded()),
            pastGoal: pos.pastGoal,
            offRouteM: pos.offM > Self.offRouteM ? Self.rounded(pos.offM) : nil,
            turnBy: pos.pastGoal || plan.loop ? nil : date(plan.turnBy),
            backBy: date(plan.backBy)
        )
    }

    /// Metres as shown: to 10 m under 1 km, to 50 m above, never 0 (a change "in 0 m" reads as a bug).
    static func rounded(_ m: Double) -> Int {
        let step = m < 1000 ? 10.0 : 50.0
        return max(10, Int((m / step).rounded() * step))
    }
}
