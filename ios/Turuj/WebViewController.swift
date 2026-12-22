import UIKit
import UserNotifications
import WebKit

/// The one screen of the app: turuj.sk in a web view that is bound to the site's own domain.
/// Bound means the site's service worker runs here (saved trips open without signal), and the
/// web view refuses to leave the domain, so links to other sites open in Safari.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private(set) var webView: WKWebView!
    private var bridge: Bridge!
    private var noSignal: NoSignalView?
    /// Files being downloaded (a GPX, a calendar entry) and where each one lands.
    private var downloads: [ObjectIdentifier: URL] = [:]
    /// Called once per finished page load; the test harness waits on it.
    var onFinish: (() -> Void)?
    private var urlWatch: NSKeyValueObservation?
    /// The web view's top edge, kept just below the status bar (the screen is shown by SwiftUI with the safe area
    /// ignored, so the window's own inset is read rather than this view's).
    private var topEdge: NSLayoutConstraint!

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let top = max(view.window?.safeAreaInsets.top ?? 0, view.safeAreaInsets.top)
        if topEdge.constant != top { topEdge.constant = top }
    }

    /// The colour at the top of the page: the home page's sky band (.sky-edge) when it shows, else the first
    /// element under the top edge with a background colour, else the page's own background. "rgb(r, g, b)".
    private static let topColorScript = """
    (function () {
      var band = document.querySelector('.sky-edge');
      if (band && getComputedStyle(band).display !== 'none' && getComputedStyle(band).visibility !== 'hidden') {
        var b = getComputedStyle(band).backgroundColor;
        if (b && b !== 'rgba(0, 0, 0, 0)') return b;
      }
      var e = document.elementFromPoint(window.innerWidth / 2, 1);
      while (e) {
        var c = getComputedStyle(e).backgroundColor;
        if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        e = e.parentElement;
      }
      return getComputedStyle(document.body).backgroundColor;
    })()
    """

    /// Paints the strip behind the clock in the colour of the page's top.
    private func matchTopColor() {
        webView.evaluateJavaScript(Self.topColorScript) { [weak self] result, _ in
            guard let self, let css = result as? String else { return }
            let parts = css.drop(while: { $0 != "(" }).dropFirst().prefix(while: { $0 != ")" })
                .split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            guard parts.count >= 3 else { return }
            let (r, g, b) = (parts[0] / 255, parts[1] / 255, parts[2] / 255)
            self.view.backgroundColor = UIColor(red: r, green: g, blue: b, alpha: 1)
        }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "LaunchBackground") ?? .systemBackground

        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        // The site reads this to know it runs inside the app.
        config.applicationNameForUserAgent = "TurujApp/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")"

        bridge = Bridge(controller: self)
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: Bridge.name)
        config.userContentController.addUserScript(WKUserScript(source: Bridge.pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = .clear
        #if DEBUG
        webView.isInspectable = true
        #endif
        view.addSubview(webView)
        // The pages are made for Safari, where they start below the clock (env(safe-area-inset-top) is 0 there).
        // So the web view starts below the status bar too, and the strip behind the clock takes the colour of the
        // page's top (topColorScript), as Safari paints it. The bottom stays edge to edge: the pages pad it themselves.
        webView.translatesAutoresizingMaskIntoConstraints = false
        topEdge = webView.topAnchor.constraint(equalTo: view.topAnchor)
        NSLayoutConstraint.activate([
            topEdge,
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        // Pages change without a new load (the site moves between pages in place), so follow the address too.
        urlWatch = webView.observe(\.url, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self?.matchTopColor() }
        }

        // A tapped reminder opens its trip's trail screen.
        Reminders.shared.onOpen = { [weak self] path in self?.open(path: path) }
        NotificationCenter.default.addObserver(self, selector: #selector(cameToFront), name: UIApplication.didBecomeActiveNotification, object: nil)

        #if DEBUG
        if let spike = SpikeHarness(arguments: ProcessInfo.processInfo.arguments, controller: self) {
            spike.run()
            return
        }
        #endif
        #if DEBUG
        // "-reset": a test starts as a freshly installed app (no saved trips, no recorded walks, no reminders).
        if ProcessInfo.processInfo.arguments.contains("-reset") {
            UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
            TrackRecorder.shared.stop()
            TrackRecorder.shared.store.all().forEach { TrackRecorder.shared.store.delete($0.id) }
            webView.configuration.websiteDataStore.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { [weak self] in
                self?.loadFirstPage()
            }
            return
        }
        #endif
        loadFirstPage()
    }

    private func loadFirstPage() {
        if let path = Reminders.shared.takePendingOpen() ?? Site.firstPath { open(path: path) } else { webView.load(URLRequest(url: Site.home)) }
    }

    /// Opens a page of our site by its path ("/ulozene?na-trase=krivan"). Anything that isn't a path on the site is ignored.
    func open(path: String) {
        guard path.hasPrefix("/"), !path.hasPrefix("//"), let url = URL(string: path, relativeTo: Site.origin) else { return }
        webView.load(URLRequest(url: url))
    }

    /// The share sheet, for a recorded walk's GPX file or a downloaded file.
    func share(_ items: [Any]) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        // iPad shows it as a bubble and needs to know where from.
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
        present(sheet, animated: true)
    }

    @objc private func cameToFront() {
        // The page takes a fresh look at the walk being recorded and at the time.
        bridge.emit("front")
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        // Our own pages stay in the app. Anything else a person tapped (cp.sk, a map app, a mail link) goes to the system.
        if Site.owns(url) || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
            return decisionHandler(.allow)
        }
        if action.targetFrame?.isMainFrame != false {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // A file the web view can't show (GPX, a calendar entry) is downloaded and handed to the share sheet.
        let attachment = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        decisionHandler(response.canShowMIMEType && !attachment ? .allow : .download)
    }

    /// target="_blank" and window.open: there is one window, so our pages load in it and the rest go to the system.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if Site.owns(url) { webView.load(action.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        noSignal?.removeFromSuperview()
        noSignal = nil
        matchTopColor()
        onFinish?()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onFinish?()
    }

    /// The page could not be loaded at all. With a saved copy the site's own "no signal" page shows instead;
    /// this is for the very first start without signal, before the site had a chance to keep anything.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        #if DEBUG
        print("NAV failed before loading: \(code) \(error.localizedDescription)")
        #endif
        // A download or a link handed to the system "fails" the page load on purpose.
        if code == NSURLErrorCancelled || code == 102 { return }
        if noSignal == nil {
            let panel = NoSignalView { [weak self] in
                guard let self else { return }
                self.webView.load(URLRequest(url: self.webView.url ?? Site.home))
            }
            panel.frame = view.bounds
            panel.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(panel)
            noSignal = panel
        }
        noSignal?.stopSpinning()
        onFinish?()
    }

    /// The web content process was closed by the system (memory): load the page again instead of showing a blank screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: Location

    /// iPhone has already asked "Allow Túruj to use your location?". Without this the web view asks a second
    /// time, naming the website. Our own pages get what the person allowed the app; nothing else gets it.
    /// (Before iOS 27 the web view has no such hook and asks its own question once more.)
    @available(iOS 27.0, *)
    func webView(_ webView: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let ours = frame.isMainFrame && (origin.host == Site.host || Site.isDevHost(origin.host))
        decisionHandler(ours ? .grant : .deny)
    }

    // MARK: Dialogs the page asks for (alert, confirm)

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: NSLocalizedString("Zrušiť", comment: "cancel"), style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    // MARK: Downloads

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // The name comes from the page or the server: keep only its last part.
        let name = (suggestedFilename as NSString).lastPathComponent
        let file = folder.appendingPathComponent(name.isEmpty ? "subor" : name)
        downloads[ObjectIdentifier(download)] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        share([file])
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
    }
}

/// Shown when the very first page can't be loaded: the app has nothing saved yet to show instead.
final class NoSignalView: UIView {
    private let retry: () -> Void
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let button = UIButton(type: .system)

    init(retry: @escaping () -> Void) {
        self.retry = retry
        super.init(frame: .zero)
        backgroundColor = UIColor(named: "LaunchBackground") ?? .systemBackground

        let title = UILabel()
        title.text = NSLocalizedString("Ste bez signálu", comment: "no signal title")
        title.font = .preferredFont(forTextStyle: .title2).bold()
        title.adjustsFontForContentSizeCategory = true
        title.textAlignment = .center

        let text = UILabel()
        text.text = NSLocalizedString("Túruj sa nepodarilo načítať. Uložené výlety fungujú aj bez signálu, prvýkrát ho však treba otvoriť s pripojením.", comment: "no signal text")
        text.font = .preferredFont(forTextStyle: .body)
        text.adjustsFontForContentSizeCategory = true
        text.textColor = .secondaryLabel
        text.numberOfLines = 0
        text.textAlignment = .center

        var look = UIButton.Configuration.filled()
        look.title = NSLocalizedString("Skúsiť znova", comment: "retry")
        look.cornerStyle = .capsule
        look.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24)
        button.configuration = look
        button.addTarget(self, action: #selector(tapped), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [title, text, button, spinner])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: layoutMarginsGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: layoutMarginsGuide.trailingAnchor, constant: -16),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    @objc private func tapped() {
        spinner.startAnimating()
        button.isEnabled = false
        retry()
    }

    func stopSpinning() {
        spinner.stopAnimating()
        button.isEnabled = true
    }
}

private extension UIFont {
    func bold() -> UIFont {
        guard let descriptor = fontDescriptor.withSymbolicTraits(.traitBold) else { return self }
        return UIFont(descriptor: descriptor, size: 0)
    }
}
