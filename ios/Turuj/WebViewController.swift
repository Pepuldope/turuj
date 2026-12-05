import UIKit
import WebKit

/// The one screen of the app: turuj.sk in a web view that is bound to the site's own domain.
/// Bound means the site's service worker runs here (saved trips open without signal), and the
/// web view refuses to leave the domain, so links to other sites open in Safari.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private(set) var webView: WKWebView!
    /// Called once per finished page load; the test harness waits on it.
    var onFinish: (() -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        // The site reads this to know it runs inside the app (no "Pridať na plochu" guide, native sign-in).
        config.applicationNameForUserAgent = "TurujApp/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")"

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        webView.isInspectable = true
        #endif
        view.addSubview(webView)

        #if DEBUG
        if let spike = SpikeHarness(arguments: ProcessInfo.processInfo.arguments, controller: self) {
            spike.run()
            return
        }
        #endif
        webView.load(URLRequest(url: Site.home))
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        // Our own pages stay in the app. Anything else a person tapped (cp.sk, a map app, a mail link) goes to the system.
        if url.host == Site.host || url.scheme == "about" || url.scheme == "blob" {
            return decisionHandler(.allow)
        }
        if action.targetFrame?.isMainFrame != false {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    /// target="_blank" and window.open: there is one window, so our pages load in it and the rest go to the system.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if url.host == Site.host { webView.load(action.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        onFinish?()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        #if DEBUG
        print("NAV didFail: \(error.localizedDescription)")
        #endif
        onFinish?()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        #if DEBUG
        print("NAV didFailProvisional: \(error.localizedDescription)")
        #endif
        onFinish?()
    }
}
