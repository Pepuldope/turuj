import CoreLocation
import SwiftUI
import UIKit
import UserNotifications

/// "Pred prvou túrou": one screen before the first recorded walk with the three things the walk needs (Peter 25 Dec 2026
/// picked option B on https://claude.ai/artifact/XG29PttUFsoud1Q2XzuYhA). Each row asks only when its button is tapped, so
/// Apple's popup always follows a tap that says what it is for; a "no" shows the way to Settings, never an error.
/// Shown once (the first track.start); after it the walk starts as before.
enum FirstTripSetup {
    private static let shownKey = "firstTripSetupShown"

    static var needed: Bool { !UserDefaults.standard.bool(forKey: shownKey) }

    /// Presents the screen over `controller` and calls `done` when it is closed.
    static func present(over controller: UIViewController, english: Bool, done: @escaping () -> Void) {
        UserDefaults.standard.set(true, forKey: shownKey)
        let model = SetupModel()
        var host: UIHostingController<SetupView>?
        let view = SetupView(model: model, words: SetupWords(en: english), showHealth: Bridge.recordingOn && Bridge.healthOn) {
            host?.dismiss(animated: true, completion: done)
        }
        let h = UIHostingController(rootView: view)
        h.modalPresentationStyle = .pageSheet
        h.isModalInPresentation = true
        host = h
        controller.present(h, animated: true)
    }
}

enum SetupState { case ask, on, off }

final class SetupModel: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var location: SetupState = .ask
    @Published var notifications: SetupState = .ask
    @Published var health: SetupState = .ask
    private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        readLocation()
        UNUserNotificationCenter.current().getNotificationSettings { s in
            let state: SetupState = switch s.authorizationStatus {
            case .authorized, .provisional, .ephemeral: .on
            case .denied: .off
            default: .ask
            }
            DispatchQueue.main.async { self.notifications = state }
        }
    }

    private func readLocation() {
        location = switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: .on
        case .denied, .restricted: .off
        default: .ask
        }
    }

    func askLocation() { manager.requestWhenInUseAuthorization() }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        DispatchQueue.main.async { self.readLocation() }
    }

    func askNotifications() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            DispatchQueue.main.async { self.notifications = granted ? .on : .off }
        }
    }

    func askHealth() {
        HealthExport.shared.askAccess { granted in self.health = granted ? .on : .off }
    }

    func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }
}

struct SetupWords {
    let en: Bool
    var kicker: String { en ? "BEFORE YOUR FIRST HIKE" : "PRED PRVOU TÚROU" }
    var title: String { en ? "Three things so Túruj can guide you with the phone locked" : "Tri veci, aby vás Túruj viedol aj so zamknutým mobilom" }
    var location: String { en ? "Location" : "Poloha" }
    var locationWhy: String { en ? "where you are on the trail; the recording stays on your phone" : "kde ste na trase; záznam ostáva vo vašom mobile" }
    var notifications: String { en ? "Notifications" : "Upozornenia" }
    var notificationsWhy: String { en ? "when to leave and when to head back" : "kedy vyraziť a kedy sa vrátiť" }
    var health: String { en ? "Health" : "Zdravie" }
    var healthWhy: String { en ? "save the hike to Health; optional" : "uložiť túru do Zdravia; nepovinné" }
    var allow: String { en ? "Allow" : "Povoliť" }
    var on: String { en ? "On" : "Zapnuté" }
    var settings: String { en ? "Settings" : "Nastavenia" }
    var offNote: String { en ? "Turned off? Switch it on in Settings › Túruj." : "Vypnuté? Zapnete v Nastaveniach › Túruj." }
    var done: String { en ? "Done" : "Hotovo" }
}

struct SetupView: View {
    @ObservedObject var model: SetupModel
    let words: SetupWords
    let showHealth: Bool
    let close: () -> Void

    private let blue = Color(red: 0.09, green: 0.41, blue: 0.82)

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(words.kicker).font(.caption.weight(.bold)).foregroundStyle(blue).padding(.top, 28)
            Text(words.title).font(.title2.weight(.heavy)).fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 0) {
                row(icon: "location.fill", tint: blue, title: words.location, why: words.locationWhy, state: model.location, ask: model.askLocation)
                Divider().padding(.leading, 58)
                row(icon: "bell.fill", tint: Color(red: 0.96, green: 0.62, blue: 0.04), title: words.notifications, why: words.notificationsWhy, state: model.notifications, ask: model.askNotifications)
                if showHealth {
                    Divider().padding(.leading, 58)
                    row(icon: "heart.fill", tint: Color(red: 0.9, green: 0.28, blue: 0.3), title: words.health, why: words.healthWhy, state: model.health, ask: model.askHealth)
                }
            }
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color(.separator)))
            if [model.location, model.notifications, model.health].contains(.off) {
                Text(words.offNote).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            Button(action: close) {
                Text(words.done).font(.headline).frame(maxWidth: .infinity).padding(.vertical, 14)
            }
            .buttonStyle(.borderedProminent)
            .tint(blue)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .padding(.bottom, 8)
        }
        .padding(.horizontal, 20)
    }

    private func row(icon: String, tint: Color, title: String, why: String, state: SetupState, ask: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 34, height: 34)
                .background(tint, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.subheadline.weight(.semibold))
                Text(why).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            switch state {
            case .on:
                Label(words.on, systemImage: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Color(red: 0.09, green: 0.47, blue: 0.23))
            case .ask:
                pill(words.allow, action: ask)
            case .off:
                pill(words.settings, action: model.openSettings)
            }
        }
        .padding(12)
    }

    private func pill(_ text: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).font(.footnote.weight(.bold)).padding(.horizontal, 12).padding(.vertical, 7)
        }
        .foregroundStyle(blue)
        .background(Color(red: 0.89, green: 0.94, blue: 0.99), in: Capsule())
        .frame(minHeight: 44)
    }
}
