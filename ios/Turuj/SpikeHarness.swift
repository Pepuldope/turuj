#if DEBUG
import Network
import UIKit
import UserNotifications
import WebKit

/// Debug-only checks run from the command line, so the app can be tested in the simulator without tapping:
///   xcrun simctl launch --console-pty <device> sk.turuj.ios -spike save -slug krivan
/// Modes: save, cold, bridge, track, shot, page, remind (see ios/README.md). Add "-site http://localhost:3210" for a site on this Mac.
/// Every result line starts with "SPIKE " and the app quits when the run is over.
final class SpikeHarness {
    private let controller: WebViewController
    private let mode: String
    private let slug: String
    private let path: String
    private let seconds: Double
    private var web: WKWebView { controller.webView }

    init?(arguments: [String], controller: WebViewController) {
        func value(_ flag: String) -> String? {
            guard let i = arguments.firstIndex(of: flag), i + 1 < arguments.count else { return nil }
            return arguments[i + 1]
        }
        guard let mode = value("-spike") else { return nil }
        self.mode = mode
        self.slug = value("-slug") ?? "krivan"
        self.path = value("-path") ?? "/"
        self.seconds = Double(value("-seconds") ?? "") ?? 20
        self.controller = controller
    }

    func run() {
        Task { @MainActor in
            do {
                switch mode {
                case "save": try await save()
                case "cold": try await coldWithoutNetwork()
                case "bridge": try await bridge()
                case "track": try await track()
                case "shot": try await shot()
                case "page": try await page()
                case "remind": try await remind()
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

    private func address(_ path: String) -> String {
        URL(string: path, relativeTo: Site.origin)!.absoluteString
    }

    // MARK: Steps

    /// Does this phone really deliver a reminder? Plans one 6 s ahead the way a page does, then asks iPhone for its
    /// notification settings and for what it has delivered. For a phone where reminders are planned but never seen.
    private func remind() async throws {
        let center = UNUserNotificationCenter.current()
        // Ask first: the 6 s must not run out while the person reads iPhone's question.
        log("allowed \(try await center.requestAuthorization(options: [.alert, .sound]))")
        let at = (Date().timeIntervalSince1970 + 6) * 1000
        let item: [String: Any] = ["kind": "try", "at": at, "title": "Skúška pripomienky", "body": "Ak toto vidíte, pripomienky fungujú.", "url": "/ulozene"]
        let set = await withCheckedContinuation { done in Reminders.shared.set(group: "spike", items: [item]) { done.resume(returning: "\($0)") } }
        log("reminders.set \(set)")

        // 0 not supported, 1 off, 2 on. alertStyle: 0 none, 1 banner, 2 stays until dismissed.
        let s = await center.notificationSettings()
        log("settings status=\(s.authorizationStatus.rawValue) alert=\(s.alertSetting.rawValue) style=\(s.alertStyle.rawValue) lockScreen=\(s.lockScreenSetting.rawValue) centre=\(s.notificationCenterSetting.rawValue) sound=\(s.soundSetting.rawValue) summary=\(s.scheduledDeliverySetting.rawValue)")
        log("pending \(await center.pendingNotificationRequests().map(\.identifier))")
        try await pause(12)
        log("still pending \(await center.pendingNotificationRequests().map(\.identifier))")
        log("delivered \(await center.deliveredNotifications().map { "\($0.request.identifier) at \($0.date)" })")
    }

    /// Does the site's offline copy work in the app's web view? Part 1, with network: save a trip the way the page does it.
    @MainActor
    private func save() async throws {
        try await load(address("/trasa/\(slug)"))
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
        let dead = ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: 9))
        web.configuration.websiteDataStore.proxyConfigurations = [dead]
        log("network cut")

        try await load(address("/trasa/\(slug)"))
        try await pause(8)
        log("offline trip \(try await js(Self.pageStateJS))")
        try await snapshot("2-offline-trip")

        try await load(address("/ulozene"))
        try await pause(3)
        log("offline saved list \(try await js(Self.pageStateJS))")
        try await snapshot("3-offline-saved")

        try await load(address("/trasa/chopok"))
        try await pause(3)
        log("offline unsaved page \(try await js(Self.pageStateJS))")
        try await snapshot("4-offline-unsaved")
    }

    /// The page ↔ app bridge: what the page sees, and reminders planned, listed and dropped.
    /// Grant notifications first: xcrun simctl privacy can't, so the run answers the system prompt itself only when already granted.
    @MainActor
    private func bridge() async throws {
        try await load(address(path))
        log("app \(try await js("return JSON.stringify({ app: window.TurujApp || null, standalone: navigator.standalone })"))")
        log("info \(try await js("return JSON.stringify(await window.TurujApp.call('info'))"))")
        log("unknown \(try await js("try { await window.TurujApp.call('nope'); return 'answered'; } catch (e) { return 'refused: ' + e.message; }"))")
        let soon = (Date().timeIntervalSince1970 + 3600) * 1000
        let set = """
        const r = await window.TurujApp.call('reminders.set', { group: 'walk:' + slug, items: [
          { kind: 'turn', at: at, title: 'Čas na návrat · Kriváň', body: 'Skúška', url: '/ulozene?na-trase=' + slug },
          { kind: 'sunset', at: at + 600000, title: 'Slnko zapadá o 16:00', body: 'Skúška', url: '/ulozene?na-trase=' + slug },
          { kind: 'past', at: at - 7200000, title: 'V minulosti', body: '', url: '/' },
        ] });
        return JSON.stringify(r);
        """
        log("reminders.set \(try await js(set, ["slug": slug, "at": soon]))")
        log("reminders.planned \(try await js("return JSON.stringify(await window.TurujApp.call('reminders.planned'))"))")
        log("reminders.cancel turn \(try await js("await window.TurujApp.call('reminders.cancel', { group: 'walk:' + slug, kind: 'turn' }); return JSON.stringify(await window.TurujApp.call('reminders.planned'))", ["slug": slug]))")
        log("reminders.cancel all \(try await js("await window.TurujApp.call('reminders.cancel', { group: 'walk:' + slug }); return JSON.stringify(await window.TurujApp.call('reminders.planned'))", ["slug": slug]))")
        log("keepOn \(try await js("return JSON.stringify([await window.TurujApp.call('screen.keepOn', { on: true }), await window.TurujApp.call('screen.keepOn', { on: false })])"))")
    }

    /// Records a walk for -seconds while the simulator is fed a route (xcrun simctl location … start), part of it
    /// with the app in the background, then stops and reads the GPX back.
    @MainActor
    private func track() async throws {
        try await load(address(path))
        var events = 0
        let listen = """
        window.__events = 0;
        window.addEventListener('turujapp', (e) => { if (e.detail.type === 'track') window.__events++; });
        return 'listening';
        """
        log(try await js(listen))
        log("track.start \(try await js("return JSON.stringify(await window.TurujApp.call('track.start', { slug, name: 'Kriváň' }))", ["slug": slug]))")
        try await pause(seconds / 2)
        log("half \(try await js("return JSON.stringify(await window.TurujApp.call('track.status'))"))")
        log("app state \(UIApplication.shared.applicationState == .active ? "front" : "background")")
        try await pause(seconds / 2)
        log("app state \(UIApplication.shared.applicationState == .active ? "front" : "background")")
        events = Int(try await js("return String(window.__events)")) ?? -1
        log("events seen by the page \(events)")
        let stopped = try await js("return JSON.stringify(await window.TurujApp.call('track.stop'))")
        log("track.stop \(stopped)")
        log("track.list \(try await js("return JSON.stringify(await window.TurujApp.call('track.list'))"))")
        if let newest = TrackRecorder.shared.store.all().first, let file = TrackRecorder.shared.store.gpxFile(newest.id) {
            let text = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
            log("gpx \(file.lastPathComponent) \(text.count) characters, \(text.components(separatedBy: "<trkpt").count - 1) points")
            log("gpx head \(text.prefix(420).replacingOccurrences(of: "\n", with: " "))")
        } else {
            log("gpx none")
        }
    }

    /// A picture of one page after it settled: -path /ulozene -seconds 6.
    @MainActor
    private func shot() async throws {
        try await load(address(path))
        try await pause(seconds)
        log("page \(try await js(Self.pageStateJS))")
        try await snapshot("shot")
    }

    /// Runs the script in the file named by TURUJ_SCRIPT's sibling: -path to open, then the JS in the app's Documents/spike.js.
    /// Lets a test drive the page (tap, wait, read) without rebuilding the app.
    @MainActor
    private func page() async throws {
        try await load(address(path))
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        guard let script = try? String(contentsOf: folder.appendingPathComponent("spike.js"), encoding: .utf8) else { return log("no Documents/spike.js") }
        log("result \(try await js(script, ["slug": slug]))")
        try await pause(seconds)
        try await snapshot("page")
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
    const probe = await fetch(location.origin + '/api/auth/me?probe=' + Date.now(), { cache: 'no-store' }).then((r) => 'answered ' + r.status, (e) => 'failed');
    return JSON.stringify({
      network: probe,
      canvases: document.querySelectorAll('canvas').length,
      url: location.href,
      title: document.title,
      h1: (document.querySelector('h1') || {}).textContent || null,
      controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      map: canvas ? canvas.width + 'x' + canvas.height : null,
      buttons: [...document.querySelectorAll('button')].length,
      textLength: document.body ? document.body.innerText.length : 0,
    });
    """
}
#endif
