import UIKit
import UserNotifications

/// The app's Apple push token, for the one kind of message the site sends the app itself: "the forecast for your
/// saved trip got worse" (lib/weatherWatch.ts, lib/apns.ts). Every other reminder is planned on the phone (Reminders).
/// Asked for only when notifications are already allowed for Túruj, so it never shows a question of its own.
final class PushToken {
    static let shared = PushToken()
    /// Builds run from Xcode talk to Apple's test server; TestFlight and App Store builds to the real one.
    #if DEBUG
    static let env = "sandbox"
    #else
    static let env = "production"
    #endif
    /// iPhone usually answers in a second; with no signal it may never.
    private static let waitSeconds: TimeInterval = 10

    private var token: String?
    private var waiting: [(String?) -> Void] = []

    /// The token as hex, or nil when notifications are off or iPhone did not give one in time. Main thread.
    func get(done: @escaping (String?) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            DispatchQueue.main.async {
                let allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
                guard allowed else { return done(nil) }
                // Asked every time: iPhone answers from memory, and a token can change (restore, new phone).
                self.waiting.append(done)
                UIApplication.shared.registerForRemoteNotifications()
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.waitSeconds) { self.answer(self.token) }
            }
        }
    }

    /// From the app delegate.
    func got(_ data: Data) {
        token = Self.hex(data)
        answer(token)
    }

    func failed() {
        answer(nil)
    }

    private func answer(_ value: String?) {
        let all = waiting
        waiting = []
        all.forEach { $0(value) }
    }

    static func hex(_ data: Data) -> String {
        data.map { String(format: "%02x", $0) }.joined()
    }
}
