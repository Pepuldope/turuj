import UIKit
import WebKit
import WidgetKit

/// What the site's pages can ask of the app. A page calls
///   await window.TurujApp.call("track.start", { slug, name })
/// and gets the answer back as the promise's value. The app tells the page about changes with a
/// "turujapp" event on window (detail: { type, ... }). Only pages on our own domain can reach this.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "turuj"
    /// Bump when a command is added, so the site can tell what an older app can't do.
    /// 2: "widget.set" (the Home Screen widget with the next saved trip).
    /// 3: "track.start" takes the walk's plan for the Live Activity, and "live.turned".
    /// 4: "signin.apple" and "signin.google" (AppSignIn.swift).
    /// 5: "push.token" (forecast-got-worse alerts by Apple push).
    static let api = 5
    /// Walk recording (background GPS). Off in 1.0; on for everyone from 1.1 (Peter 26 Dec 2026, without a test walk).
    /// Switching it off again means taking "location" out of UIBackgroundModes in Info.plist too (App Review 2.5.4).
    static let recordingOn = true
    /// True in TestFlight builds and in Debug builds started with "-walkTest". Recording and the Live Activity used it
    /// until 1.1 shipped them to everyone; kept for the next feature tested the same way.
    static let walkTest: Bool = {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-walkTest") { return true }
        #endif
        return isTestFlight
    }()
    /// Installed from TestFlight: its receipt is a sandbox one ("sandboxReceipt"); App Store installs have "receipt",
    /// and a build run from Xcode has none.
    static let isTestFlight: Bool = Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    /// The walk on the lock screen and in the Dynamic Island while it is recorded (Live Activity, ios/Turuj/LiveWalk.swift),
    /// with the way ahead: the next change of trail marking and the next stops. On from 1.1; it needs recordingOn too,
    /// because only a recording app gets GPS with the phone locked.
    static let liveActivityOn = true
    /// Saving a finished walk to Apple Health (HealthExport), from 1.3. Needs the HealthKit capability on sk.turuj.ios in
    /// Webikon's account (the keys in Turuj.entitlements make signing fail without it) and recordingOn (ios/HEALTH.md).
    static let healthOn = true
    /// Sign in with Apple and Google (AppSignIn.swift, plan C301). Needs the "Sign in with Apple" capability on sk.turuj.ios
    /// in Webikon's Apple account: com.apple.developer.applesignin in Turuj.entitlements makes signing fail without it.
    static let signInOn = true
    /// Forecast-got-worse alerts for saved trips (C314): the page hands the server the plan with this app's push token
    /// ("push.token"). Needs Push Notifications on sk.turuj.ios and aps-environment in Turuj.entitlements; the site
    /// sends nothing until its APNS_KEY secret is set.
    static let weatherAlertsOn = true
    /// What this app can do, for the page (window.TurujApp.features).
    static var features: [String] {
        var out = ["reminders", "widget"]
        if recordingOn { out.append("track") }
        if recordingOn && liveActivityOn { out.append("liveActivity") }
        if recordingOn && healthOn { out.append("health"); out.append("healthAuto") }
        if signInOn { out.append("signin") }
        if weatherAlertsOn { out.append("weatherAlerts") }
        return out
    }
    private static var featuresJSON: String { "[" + features.map { "\"\($0)\"" }.joined(separator: ", ") + "]" }

    private weak var controller: WebViewController?
    private let recorder = TrackRecorder.shared
    private let reminders = Reminders.shared
    private let health = HealthExport.shared

    init(controller: WebViewController) {
        self.controller = controller
        super.init()
        recorder.onChange = { [weak self] status in self?.emit("track", status) }
    }

    /// Run in every page before its own scripts: the page finds the app at window.TurujApp.
    static var pageScript: String {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0"
        return """
        (() => {
          const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(name);
          if (!handler || window.TurujApp) return;
          window.TurujApp = Object.freeze({
            platform: "ios",
            version: "\(version)",
            api: \(api),
            features: Object.freeze(\(featuresJSON)),
            call: (cmd, args) => handler.postMessage({ cmd: String(cmd), args: args || {} }),
          });
          // The site's "opened from the home screen" checks hold for the app too.
          try { Object.defineProperty(navigator, "standalone", { get: () => true, configurable: true }); } catch (e) {}
        })();
        """
    }

    /// Tells the page something changed (a new point of the walk, the app came back to the front).
    func emit(_ type: String, _ detail: [String: Any] = [:]) {
        var body = detail
        body["type"] = type
        guard let data = try? JSONSerialization.data(withJSONObject: body), let json = String(data: data, encoding: .utf8) else { return }
        controller?.webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('turujapp', { detail: \(json) }))", completionHandler: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        // Only our own pages, and only the page itself (not a frame inside it).
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == Site.host || Site.isDevHost(message.frameInfo.securityOrigin.host) else {
            return replyHandler(nil, "not allowed")
        }
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return replyHandler(nil, "bad message") }
        let args = body["args"] as? [String: Any] ?? [:]
        let text = { (key: String) -> String in (args[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

        if (cmd.hasPrefix("track.") || cmd.hasPrefix("live.")) && !Self.recordingOn { return replyHandler(nil, "recording is off in this version") }
        if cmd.hasPrefix("health.") && !(Self.recordingOn && Self.healthOn) { return replyHandler(nil, "health is off in this version") }
        if cmd.hasPrefix("signin.") && !Self.signInOn { return replyHandler(nil, "sign-in is off in this version") }

        switch cmd {
        case "info":
            reminders.permission { permission in
                replyHandler(["platform": "ios", "api": Self.api, "notifications": permission, "recording": self.recorder.status], nil)
            }

        // Recording the walk (off in 1.0: see recordingOn and the check above the switch).
        case "track.start":
            let slug = text("slug")
            guard !slug.isEmpty, slug.count <= 120 else { return replyHandler(nil, "no trip") }
            // The first walk: the "Pred prvou túrou" screen comes first, so each permission follows a tap that says why.
            if FirstTripSetup.needed, let controller {
                let english = controller.webView.url?.path.hasPrefix("/en") ?? false
                return FirstTripSetup.present(over: controller, english: english) {
                    self.userContentController(userContentController, didReceive: message, replyHandler: replyHandler)
                }
            }
            recorder.start(slug: slug, name: String(text("name").prefix(80))) { state in
                // With the walk's plan (lib/wayAhead.ts livePlan) the walk also shows on the lock screen.
                let live = state == "recording" && !LiveWalk.shared.running && LiveWalk.shared.start(plan: args["plan"])
                replyHandler(["state": state, "status": self.recorder.status, "live": live || LiveWalk.shared.running], nil)
            }
        case "track.stop":
            let got = recorder.stop() ?? ["kept": false]
            // "Ukladať túry do Zdravia" on (health.auto): the walk goes into Health here, so it is saved even when the
            // page is gone before its own save. A second save of the same walk answers "already" (HealthExport).
            if Self.healthOn, health.auto, got["kept"] as? Bool == true, let id = got["id"] as? String, let meta = recorder.store.meta(id) {
                health.save(meta: meta, points: recorder.store.points(id)) { _ in }
            }
            replyHandler(got, nil)
        case "live.turned":
            LiveWalk.shared.turned()
            replyHandler(true, nil)
        case "track.status":
            replyHandler(recorder.status, nil)
        case "track.list":
            let running = recorder.status["id"] as? String
            replyHandler(recorder.store.all().filter { $0.id != running }.map(\.json), nil)
        case "track.delete":
            recorder.store.delete(text("id"))
            replyHandler(true, nil)
        case "track.share":
            guard let file = recorder.store.gpxFile(text("id")) else { return replyHandler(false, nil) }
            controller?.share([file])
            replyHandler(true, nil)

        // A finished walk into Apple Health as a hiking workout (off unless healthOn; write only, never read).
        case "health.status":
            let id = text("id")
            replyHandler(["permission": health.permission, "saved": TrackStore.valid(id) && health.isSaved(id)], nil)
        // The Nastavenia switch and the question after the first walk (build 12, Peter 28 Dec 2026: "I was not able to
        // test it"): Apple's Health sheet comes at once, without a walk; health.auto then saves every finished walk.
        case "health.ask":
            health.askAccess { _ in replyHandler(["permission": self.health.permission], nil) }
        case "health.auto":
            if let on = args["on"] as? Bool { health.auto = on }
            replyHandler(["auto": health.auto], nil)
        case "health.save":
            let id = text("id")
            guard let meta = recorder.store.meta(id) else { return replyHandler(["state": "empty"], nil) }
            if meta.id == recorder.status["id"] as? String { return replyHandler(["state": "running"], nil) }
            health.save(meta: meta, points: recorder.store.points(id)) { replyHandler(["state": $0], nil) }

        // Signing in with Apple or Google: the page posts the answer to turuj.sk itself (lib/account.ts).
        case "signin.apple":
            guard let controller else { return replyHandler(nil, "no window") }
            AppSignIn.shared.apple(nonce: text("nonce"), over: controller) { replyHandler($0, nil) }
        case "signin.google":
            guard let controller else { return replyHandler(nil, "no window") }
            AppSignIn.shared.google(over: controller) { replyHandler($0, nil) }

        // Reminders planned on the phone.
        case "reminders.set":
            let group = text("group")
            guard Self.validGroup(group) else { return replyHandler(nil, "bad group") }
            let items = (args["items"] as? [[String: Any]] ?? []).prefix(4)
            reminders.set(group: group, items: Array(items)) { replyHandler($0, nil) }
        case "reminders.cancel":
            let group = text("group")
            guard Self.validGroup(group) else { return replyHandler(nil, "bad group") }
            let kind = text("kind")
            reminders.cancel(group: group, kind: kind.isEmpty ? nil : kind) { replyHandler(true, nil) }
        case "reminders.planned":
            reminders.planned { replyHandler($0, nil) }

        // The push token for weather alerts: nil (null) when notifications are off or iPhone gave none.
        case "push.token":
            guard Self.weatherAlertsOn else { return replyHandler(nil, "weather alerts are off in this version") }
            PushToken.shared.get { token in
                replyHandler(token.map { ["token": $0, "env": PushToken.env] }, nil)
            }

        // The Home Screen widget's next trips (ios/TurujWidgets): the page sends them each time the saved list changes,
        // the app keeps them in the app group, and the widget reads them there with no signal.
        case "widget.set":
            guard let feed = NextTrips.from(args) else { return replyHandler(nil, "bad list") }
            if feed.save() { WidgetCenter.shared.reloadAllTimelines() }
            replyHandler(feed.trips.count, nil)

        // The screen stays on while the walker follows the map.
        case "screen.keepOn":
            UIApplication.shared.isIdleTimerDisabled = args["on"] as? Bool ?? false
            replyHandler(UIApplication.shared.isIdleTimerDisabled, nil)

        // iPhone settings for Túruj (location or notifications were turned off there).
        case "settings.open":
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            replyHandler(true, nil)

        default:
            replyHandler(nil, "unknown command")
        }
    }

    private static func validGroup(_ group: String) -> Bool {
        !group.isEmpty && group.count <= 160 && !group.contains("|")
    }
}
