import Foundation
import UserNotifications

/// Trip reminders as notifications planned on the phone itself. Unlike a message sent from the server,
/// they come at their time with no signal at all, which is where a walk usually is.
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Reminders()
    private let center = UNUserNotificationCenter.current()
    /// A reminder was tapped: the address (on our site) to open.
    var onOpen: ((String) -> Void)?
    /// Tapped before the web view was ready (the tap started the app): opened as soon as someone listens.
    private(set) var pendingOpen: String?

    func activate() {
        center.delegate = self
    }

    func takePendingOpen() -> String? {
        defer { pendingOpen = nil }
        return pendingOpen
    }

    private static func id(_ group: String, _ kind: String) -> String { "\(group)|\(kind)" }

    /// Only the two reminders during a walk are time sensitive: they are about getting back before dark.
    /// The evening-before reminder can wait for the Focus to end.
    static func isUrgent(group: String, kind: String) -> Bool {
        group.hasPrefix("walk:") && (kind == "turn" || kind == "sunset")
    }

    /// Replaces the group's reminders ("walk:krivan", "eve:krivan"). Each item: kind, at (ms since 1970), title, body, url.
    /// Returns "granted" with the number planned and the time (ms) each kind was really set for, or "denied" when
    /// notifications are off for Túruj. "planned" counts only reminders iPhone took without an error, and is 0 when any
    /// of them failed, so the page says "not planned" rather than promise a reminder that won't come ("failed" = how many).
    func set(group: String, items: [[String: Any]], done: @escaping ([String: Any]) -> Void) {
        center.requestAuthorization(options: [.alert, .sound]) { [center] granted, error in
            #if DEBUG
            print("TURUJ reminders.set group=\(group) items=\(items.count) granted=\(granted) error=\(error.map { "\($0)" } ?? "none") fast=\(ProcessInfo.processInfo.arguments.contains("-fastReminders"))")
            #endif
            guard granted else { return DispatchQueue.main.async { done(["permission": "denied", "planned": 0]) } }
            center.getPendingNotificationRequests { pending in
                let old = pending.map(\.identifier).filter { $0.hasPrefix(group + "|") }
                center.removePendingNotificationRequests(withIdentifiers: old)
                var planned = 0
                var failed = 0
                var setFor: [String: Double] = [:]
                let adding = DispatchGroup()
                let lock = NSLock()
                let now = Date().timeIntervalSince1970
                for item in items {
                    guard let kind = item["kind"] as? String, let at = (item["at"] as? NSNumber)?.doubleValue, let title = item["title"] as? String else {
                        #if DEBUG
                        print("TURUJ reminder skipped, bad item: \(item)")
                        #endif
                        continue
                    }
                    var seconds = at / 1000 - now
                    guard seconds > 1 else {
                        #if DEBUG
                        print("TURUJ reminder \(kind) skipped: its time has passed")
                        #endif
                        continue
                    }
                    #if DEBUG
                    // Testing from Xcode without waiting hours: with "-fastReminders" in the scheme's launch arguments,
                    // every reminder comes 20 s after it is set (the next one 20 s later). Never in a release build.
                    if ProcessInfo.processInfo.arguments.contains("-fastReminders") { seconds = Double(20 * (planned + 1)) }
                    #endif
                    let content = UNMutableNotificationContent()
                    content.title = String(title.prefix(120))
                    content.body = String((item["body"] as? String ?? "").prefix(400))
                    content.sound = .default
                    content.threadIdentifier = group
                    // "Time to turn back" and "sunset is close" come through Focus and Do Not Disturb (people walk with
                    // Focus on: tester feedback 27 Dec 2026). Everything else stays a normal notification. People can
                    // still switch Time Sensitive off for Túruj in Settings.
                    if Self.isUrgent(group: group, kind: kind) { content.interruptionLevel = .timeSensitive }
                    content.userInfo = ["url": item["url"] as? String ?? "/ulozene"]
                    let request = UNNotificationRequest(identifier: Self.id(group, kind), content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false))
                    let delay = Int(seconds)
                    let firesAt = ((now + seconds) * 1000).rounded()
                    adding.enter()
                    center.add(request) { error in
                        #if DEBUG
                        print("TURUJ reminder \(kind) in \(delay) s: \(error.map { "FAILED \($0)" } ?? "planned")")
                        #endif
                        lock.lock()
                        if error == nil { planned += 1; setFor[kind] = firesAt } else { failed += 1 }
                        lock.unlock()
                        adding.leave()
                    }
                }
                adding.notify(queue: .main) {
                    done(["permission": "granted", "planned": failed > 0 ? 0 : planned, "failed": failed, "at": setFor])
                }
            }
        }
    }

    /// Drops one kind of the group's reminders, or all of them.
    func cancel(group: String, kind: String?, done: @escaping () -> Void) {
        center.getPendingNotificationRequests { [center] pending in
            let ids = pending.map(\.identifier).filter { kind == nil ? $0.hasPrefix(group + "|") : $0 == Self.id(group, kind!) }
            center.removePendingNotificationRequests(withIdentifiers: ids)
            DispatchQueue.main.async { done() }
        }
    }

    /// What is planned, for the page to show the switch as it really is: [{group, kind, at}].
    func planned(done: @escaping ([[String: Any]]) -> Void) {
        center.getPendingNotificationRequests { pending in
            let out: [[String: Any]] = pending.compactMap { r in
                let parts = r.identifier.split(separator: "|", maxSplits: 1).map(String.init)
                guard parts.count == 2 else { return nil }
                let at = (r.trigger as? UNTimeIntervalNotificationTrigger)?.nextTriggerDate()?.timeIntervalSince1970
                return ["group": parts[0], "kind": parts[1], "at": ((at ?? 0) * 1000).rounded(), "title": r.content.title]
            }
            DispatchQueue.main.async { done(out) }
        }
    }

    func permission(done: @escaping (String) -> Void) {
        center.getNotificationSettings { settings in
            let text: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: text = "granted"
            case .denied: text = "denied"
            default: text = "default"
            }
            DispatchQueue.main.async { done(text) }
        }
    }

    // MARK: UNUserNotificationCenterDelegate

    /// With the app open the reminder still shows: the walker may be looking at the map, not at the text below it.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let url = response.notification.request.content.userInfo["url"] as? String ?? "/ulozene"
        DispatchQueue.main.async {
            self.open(path: url)
            completionHandler()
        }
    }

    /// Opens one of our pages from outside the app's window: a tapped reminder, or a tap on the Home Screen widget.
    /// Before the web view is ready (the tap started the app) it waits for the first listener. Main thread only.
    func open(path: String) {
        if let open = onOpen { open(path) } else { pendingOpen = path }
    }
}
