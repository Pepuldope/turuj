import SwiftUI

/// Where the app's pages live. Everything the app shows comes from here; the app adds what a browser tab can't do.
enum Site {
    static let host = "turuj.sk"
    static let home = URL(string: "https://turuj.sk/?utm_source=ios")!
}

@main
struct TurujApp: App {
    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
        }
    }
}

struct WebScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebViewController {
        WebViewController()
    }

    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
