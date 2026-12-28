import SwiftUI

/// Where the app's pages live. Everything the app shows comes from here; the app adds what a browser tab can't do.
enum Site {
    static let host = "turuj.sk"

    /// Debug builds can be pointed at a site running on this Mac ("-site http://localhost:3210"), to try
    /// page changes before they are live. Release builds always use turuj.sk.
    static let origin: URL = {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-site"), i + 1 < args.count, let url = URL(string: args[i + 1]), isDevHost(url.host ?? "") { return url }
        #endif
        return URL(string: "https://\(host)")!
    }()

    static var home: URL { URL(string: "/?utm_source=ios", relativeTo: origin)!.absoluteURL }

    /// Debug builds can start on another page ("-open /trasa/krivan"), for tests.
    static var firstPath: String? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-open"), i + 1 < args.count { return args[i + 1] }
        #endif
        return nil
    }

    static func isDevHost(_ name: String) -> Bool {
        #if DEBUG
        return name == "localhost"
        #else
        return false
        #endif
    }

    /// Links into the app from outside its window (the widget): turuj://open?path=<a path on our site>.
    static let appScheme = "turuj"

    /// The page a turuj://open link names, or nil when it names none of ours.
    static func path(fromAppLink url: URL) -> String? {
        guard url.scheme == appScheme, url.host == "open",
              let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "path" })?.value,
              path.hasPrefix("/"), !path.hasPrefix("//") else { return nil }
        return path
    }

    /// Is this address one of our own pages (shown in the app) or someone else's (opened by the system)?
    static func owns(_ url: URL) -> Bool {
        guard let name = url.host else { return false }
        return name == host || isDevHost(name)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        #if DEBUG
        // Log line by line, so nothing is lost when the app is swiped away (devicectl --console reads through a pipe).
        setvbuf(stdout, nil, _IOLBF, 0)
        #endif
        // Before the first screen: a reminder tapped while the app was closed is delivered right after launch.
        Reminders.shared.activate()
        return true
    }

    // The push token for weather alerts (PushToken): asked for only once notifications are allowed.
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushToken.shared.got(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        #if DEBUG
        print("TURUJ push token failed: \(error)")
        #endif
        PushToken.shared.failed()
    }
}

@main
struct TurujApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
                // A tap on the Home Screen widget: turuj://open?path=/ulozene?otvorit=sitno opens that page of ours.
                .onOpenURL { url in
                    if let path = Site.path(fromAppLink: url) { Reminders.shared.open(path: path) }
                }
        }
    }
}

struct WebScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebViewController {
        WebViewController()
    }

    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
