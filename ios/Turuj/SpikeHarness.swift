#if DEBUG
import Network
import UIKit
import WebKit

/// Debug-only checks run from the command line, so the app can be tested in the simulator without tapping:
///   xcrun simctl launch --console-pty <device> sk.turuj.app -spike save -slug krivan
///   xcrun simctl launch --console-pty <device> sk.turuj.app -spike cold -slug krivan
/// Every result line starts with "SPIKE " and the app quits when the run is over.
final class SpikeHarness {
    private let controller: WebViewController
    private let mode: String
    private let slug: String
    private var web: WKWebView { controller.webView }

    init?(arguments: [String], controller: WebViewController) {
        guard let i = arguments.firstIndex(of: "-spike"), i + 1 < arguments.count else { return nil }
        self.mode = arguments[i + 1]
        if let s = arguments.firstIndex(of: "-slug"), s + 1 < arguments.count { self.slug = arguments[s + 1] } else { self.slug = "krivan" }
        self.controller = controller
    }

    func run() {
        Task { @MainActor in
            do {
                switch mode {
                case "save": try await save()
                case "cold": try await coldWithoutNetwork()
                default: log("unknown mode \(mode)")
                }
            } catch {
                log("ERROR \(error)")
            }
            log("END")
            exit(0)
        }
    }

    private func log(_ text: String) {
        print("SPIKE \(text)")
        fflush(stdout)
    }

    // MARK: Steps

    /// Does the site's offline copy work in the app's web view? Part 1, with network: save a trip the way the page does it.
    @MainActor
    private func save() async throws {
        let trip = "https://\(Site.host)/trasa/\(slug)"
        try await load(trip)
        log("features \(try await js(Self.featuresJS))")

        // The page registers the service worker after load; the first visit is not controlled until it claims the page.
        log("serviceWorker \(try await js(Self.waitForWorkerJS))")

        log("save \(try await js(Self.saveJS, ["slug": slug]))")
        log("caches \(try await js(Self.cachesJS))")
        try await snapshot("1-online")
    }

    /// Part 2, a fresh start with no network at all (every request goes to a proxy nobody listens on, set before
    /// the first load so no open connection is reused): the saved trip, the saved-trips page, a page never saved.
    @MainActor
    private func coldWithoutNetwork() async throws {
        let trip = "https://\(Site.host)/trasa/\(slug)"
        let dead = ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: 9))
        web.configuration.websiteDataStore.proxyConfigurations = [dead]
        log("network cut")

        try await load(trip)
        try await pause(8)
        log("offline trip \(try await js(Self.pageStateJS))")
        try await snapshot("2-offline-trip")

        try await load("https://\(Site.host)/ulozene")
        try await pause(3)
        log("offline saved list \(try await js(Self.pageStateJS))")
        try await snapshot("3-offline-saved")

        try await load("https://\(Site.host)/trasa/chopok")
        try await pause(3)
        log("offline unsaved page \(try await js(Self.pageStateJS))")
        try await snapshot("4-offline-unsaved")
    }

    // MARK: Helpers

    @MainActor
    private func load(_ address: String) async throws {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            var resumed = false
            controller.onFinish = {
                if resumed { return }
                resumed = true
                done.resume()
            }
            web.load(URLRequest(url: URL(string: address)!))
        }
        controller.onFinish = nil
    }

    @MainActor
    private func js(_ body: String, _ arguments: [String: Any] = [:]) async throws -> String {
        let result = try await web.callAsyncJavaScript(body, arguments: arguments, in: nil, contentWorld: .page)
        return (result as? String) ?? String(describing: result)
    }

    private func pause(_ seconds: Double) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }

    /// A picture of the page, written to the app's Documents folder (read it with `simctl get_app_container`).
    @MainActor
    private func snapshot(_ name: String) async throws {
        let image = try await web.takeSnapshot(configuration: nil)
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let file = folder.appendingPathComponent("spike-\(name).png")
        try image.pngData()?.write(to: file)
        log("snapshot \(file.path)")
    }

    // MARK: Page scripts

    private static let featuresJS = """
    return JSON.stringify({
      serviceWorker: 'serviceWorker' in navigator,
      cacheStorage: 'caches' in window,
      push: 'PushManager' in window,
      notification: 'Notification' in window,
      wakeLock: 'wakeLock' in navigator,
      persist: !!(navigator.storage && navigator.storage.persist),
      geolocation: 'geolocation' in navigator,
      displayStandalone: matchMedia('(display-mode: standalone)').matches,
      navigatorStandalone: navigator.standalone === true,
      share: 'share' in navigator,
      userAgent: navigator.userAgent,
    });
    """

    private static let waitForWorkerJS = """
    if (!('serviceWorker' in navigator)) return 'none';
    const ready = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 20000))]);
    if (!ready) return JSON.stringify({ ready: false });
    for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 200));
    return JSON.stringify({ ready: true, scope: ready.scope, active: ready.active && ready.active.state, controlled: !!navigator.serviceWorker.controller });
    """

    /// Taps the page's own "Uložiť výlet" and waits for the saved copy, as a person would.
    private static let saveJS = """
    const find = () => [...document.querySelectorAll('button')].find((b) => /Uložiť výlet|Uložiť zmeny|Uložiť aj na/.test(b.textContent || ''));
    let button = null;
    for (let i = 0; i < 100; i++) {
      button = find();
      if (button && !button.disabled) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!button) return JSON.stringify({ tapped: false, why: 'no save button' });
    if (button.disabled) return JSON.stringify({ tapped: false, why: 'save button stays disabled' });
    button.scrollIntoView({ block: 'center' });
    button.click();
    const started = Date.now();
    let last = '';
    while (Date.now() - started < 150000) {
      await new Promise((r) => setTimeout(r, 500));
      const saving = [...document.querySelectorAll('button')].find((b) => /Ukladám/.test(b.textContent || ''));
      if (saving) { last = saving.textContent.trim(); continue; }
      if (Date.now() - started > 3000) break;
    }
    const names = await caches.keys();
    const own = names.find((n) => n === 'turuj-trip-' + slug);
    const entries = own ? (await (await caches.open(own)).keys()).length : 0;
    let stored = null;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const v = localStorage.getItem(k) || '';
      if (v.includes('"offline"')) stored = { key: k, offline: [...v.matchAll(/"offline":"([a-z]+)"/g)].map((m) => m[1]) };
    }
    return JSON.stringify({ tapped: true, seconds: Math.round((Date.now() - started) / 1000), lastProgress: last, tripCache: own || null, entries, stored });
    """

    private static let cachesJS = """
    const out = {};
    for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).length;
    const estimate = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    return JSON.stringify({ caches: out, usageMB: estimate ? Math.round(estimate.usage / 1048576 * 10) / 10 : null, quotaMB: estimate ? Math.round(estimate.quota / 1048576) : null });
    """

    private static let pageStateJS = """
    const canvas = document.querySelector('canvas');
    const probe = await fetch('https://turuj.sk/api/health?probe=' + Date.now(), { cache: 'no-store' }).then((r) => 'answered ' + r.status, (e) => 'failed');
    return JSON.stringify({
      network: probe,
      canvases: document.querySelectorAll('canvas').length,
      url: location.href,
      title: document.title,
      h1: (document.querySelector('h1') || {}).textContent || null,
      controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      onLine: navigator.onLine,
      map: canvas ? canvas.width + 'x' + canvas.height : null,
      hydrated: [...document.querySelectorAll('button')].length,
      textLength: document.body ? document.body.innerText.length : 0,
    });
    """
}
#endif
