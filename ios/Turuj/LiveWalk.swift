import ActivityKit
import CoreLocation
import Foundation

/// The walk on the lock screen and in the Dynamic Island while it is recorded (app 1.1 on). Started with the recording when
/// the page sends the walk's plan (Bridge "track.start" with a plan), updated from each recorded GPS point, ended with the
/// recording. Local only: ActivityKit updates from the app itself, no push server.
final class LiveWalk {
    static let shared = LiveWalk()

    private var guide: WalkGuide?
    private var activity: Activity<TrailActivityAttributes>?
    private var shown: TrailActivityAttributes.ContentState?
    private var shownAt = Date.distantPast
    private var lastFix: CLLocation?

    /// Updates come at most this often, unless what is shown changes in a way the walker would notice sooner.
    private static let minGap: TimeInterval = 15
    /// Without an update for this long iPhone dims the Live Activity (no fix in a gorge): the times may be old.
    private static let staleAfter: TimeInterval = 20 * 60

    private init() {
        // A Live Activity left over from a walk whose app was closed: its recording has ended, so end it too.
        for old in Activity<TrailActivityAttributes>.activities {
            Task { await old.end(nil, dismissalPolicy: .immediate) }
        }
    }

    var running: Bool { activity != nil }

    /// Starts the Live Activity for the walk being recorded; false when the plan is unusable or Live Activities are off.
    @discardableResult
    func start(plan json: Any?) -> Bool {
        guard Bridge.liveActivityOn, let plan = LivePlan.from(json) else { return false }
        end()
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        let guide = WalkGuide(plan: plan)
        let attributes = TrailActivityAttributes(slug: plan.slug, name: plan.name, sunset: plan.sunset.map { Date(timeIntervalSince1970: $0 / 1000) })
        // Before the first fix: at the start of the walk.
        let first = guide.state(.init(at: 0, doneM: 0, done: 0, offM: 0, pastGoal: false), now: Date())
        do {
            activity = try Activity.request(attributes: attributes, content: .init(state: first, staleDate: Date().addingTimeInterval(Self.staleAfter)), pushType: nil)
        } catch {
            return false
        }
        self.guide = guide
        shown = first
        shownAt = Date()
        return true
    }

    /// A new recorded point.
    func update(_ fix: CLLocation) {
        guard let guide, let activity else { return }
        lastFix = fix
        let state = guide.state(guide.place(lat: fix.coordinate.latitude, lon: fix.coordinate.longitude), now: Date())
        guard Self.worthShowing(state, over: shown, after: Date().timeIntervalSince(shownAt)) else { return }
        shown = state
        shownAt = Date()
        Task { await activity.update(.init(state: state, staleDate: Date().addingTimeInterval(Self.staleAfter))) }
    }

    /// The group turned back early ("Otočili sme sa" on the trail screen).
    func turned() {
        guard let guide else { return }
        guide.turned()
        if let fix = lastFix {
            shownAt = .distantPast
            update(fix)
        }
    }

    func end() {
        guard let activity else { return }
        self.activity = nil
        guide = nil
        shown = nil
        lastFix = nil
        Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }

    /// Something the walker would notice changed (the marking, the next stop, off the route, the way back), or enough time passed.
    static func worthShowing(_ new: TrailActivityAttributes.ContentState, over old: TrailActivityAttributes.ContentState?, after gap: TimeInterval) -> Bool {
        guard let old else { return true }
        if new.colour != old.colour || new.nextColour != old.nextColour || new.pastGoal != old.pastGoal
            || (new.offRouteM == nil) != (old.offRouteM == nil) || new.stops.first?.name != old.stops.first?.name {
            return true
        }
        return gap >= minGap && new != old
    }
}
