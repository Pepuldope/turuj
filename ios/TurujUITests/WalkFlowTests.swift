import CoreLocation
import XCTest

/// The app's own features, tapped through as a walker would: save a trip, turn on the evening reminder
/// (iPhone's "allow notifications" question included), start the trip, record the walk, keep the screen on,
/// and find the recording in Moje výlety with its GPX file.
///
/// Runs against a site on this Mac (npm run dev -- --port 3210), so page changes are tested before they are live:
///   xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -destination 'platform=iOS Simulator,name=iPhone 17'
/// Another address: TEST_RUNNER_TURUJ_SITE=http://localhost:3000 in front of the command.
final class WalkFlowTests: XCTestCase {
    /// Same as Bridge.recordingOn in the app (a UI test cannot see the app's code): walk recording is off in 1.0.
    static let recordingInThisVersion = false
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private var site: String { ProcessInfo.processInfo.environment["TURUJ_SITE"] ?? "http://localhost:3210" }

    /// The start of the Sitno walk (public/data/trips/sitno.json), a few steps apart. No winter closure there.
    private let walk: [(Double, Double)] = [
        (48.40472, 18.85612), (48.40468, 18.85628), (48.40476, 18.85654), (48.40496, 18.85663),
        (48.40527, 18.85706), (48.40500, 18.85819), (48.40470, 18.85900), (48.40440, 18.85980),
    ]

    override func setUp() {
        continueAfterFailure = false
        standAt(0)
    }

    private func standAt(_ i: Int) {
        let p = walk[min(i, walk.count - 1)]
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: p.0, longitude: p.1))
    }

    private var web: XCUIElement { app.webViews.firstMatch }

    private func button(_ label: String) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
    }

    private func text(_ label: String) -> XCUIElement {
        web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
    }

    /// Waits for the element, brings it on screen if the page is longer than the phone, and taps it.
    private func tap(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 30, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "\(what) did not appear", file: file, line: line)
        // Below the fold: scroll by dragging the page's left edge (a drag in the middle would move the map instead).
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.25))
        let bottom = app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.75))
        let screen = app.frame
        var before = CGFloat.nan
        for _ in 0..<30 {
            let frame = element.frame
            // A drag that didn't move it: it is pinned (the planner's bottom bar), so it is where it should be.
            if abs(frame.midY - before) < 2 { break }
            before = frame.midY
            if frame.midY > screen.height * 0.78 {
                bottom.press(forDuration: 0.05, thenDragTo: top, withVelocity: .slow, thenHoldForDuration: 0.2)
            } else if frame.midY < screen.height * 0.18 {
                top.press(forDuration: 0.05, thenDragTo: bottom, withVelocity: .slow, thenHoldForDuration: 0.2)
            } else {
                break
            }
        }
        XCTAssertTrue(element.isHittable, "\(what) is not on screen (at \(element.frame))", file: file, line: line)
        element.tap()
    }

    /// iPhone's own questions (location, notifications): answered the way a walker would.
    private func allowSystemQuestion(timeout: TimeInterval = 6) -> Bool {
        for label in ["Allow While Using App", "Allow"] {
            let yes = springboard.buttons[label]
            if yes.waitForExistence(timeout: timeout) {
                yes.tap()
                return true
            }
        }
        return false
    }

    private func screenshot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testSaveRemindRecordAndExport() throws {
        app.launchArguments = ["-site", site, "-open", "/trasa/sitno", "-reset"]
        app.launch()

        // 1. The trip page, shown by the app.
        XCTAssertTrue(text("Sitno").waitForExistence(timeout: 90), "the trip page did not load from \(site)")

        // 2. Plan it: the trip page's button, then the steps one by one to "Váš deň", where the trip is saved.
        // It is kept on the phone at once; the map copy for no signal goes on in the background.
        tap(button("Naplánovať výlet"), "Naplánovať výlet", timeout: 60)
        for step in ["Ďalej: 2", "Ďalej: 3", "Ďalej: 4", "Hotovo"] { tap(button(step), step) }
        tap(button("Uložiť výlet"), "Uložiť výlet")
        XCTAssertTrue(web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Výlet je uložený")).firstMatch.waitForExistence(timeout: 30), "the trip was not saved")
        screenshot("1-saved")

        // 3. The evening-before reminder: offered while 19:00 the day before is still ahead. iPhone asks to allow notifications.
        var reminded = false
        let eve = button("Zapnúť pripomienku")
        if eve.waitForExistence(timeout: 8) {
            tap(eve, "Zapnúť pripomienku")
            _ = allowSystemQuestion()
            let onSwitch = web.switches.matching(NSPredicate(format: "label CONTAINS %@", "Pripomenúť večer pred výletom")).firstMatch
            XCTAssertTrue(onSwitch.waitForExistence(timeout: 20), "the evening reminder switch did not appear")
            XCTAssertEqual(onSwitch.value as? String, "1", "the evening reminder is not on")
            reminded = true
            screenshot("2-evening-reminder-on")
        }

        // 4. Moje výlety, then the trail screen.
        tap(web.links.matching(NSPredicate(format: "label CONTAINS %@", "Pozrieť v Mojich výletoch")).firstMatch, "Pozrieť v Mojich výletoch")
        tap(button("Začať výlet"), "Začať výlet", timeout: 40)
        _ = allowSystemQuestion(timeout: 4)

        // The page gets the phone's position without asking a second time, and places it on the walk.
        XCTAssertTrue(text("Cestou tam").waitForExistence(timeout: 60), "the trail screen did not get a position")
        screenshot("3-trail-screen")

        // 5. The walk's own reminders, when something is still ahead today.
        let turnOn = button("Zapnúť")
        if turnOn.waitForExistence(timeout: 5), turnOn.isEnabled {
            tap(turnOn, "Zapnúť")
            _ = allowSystemQuestion(timeout: 4)
            XCTAssertTrue(text("Pripomienky sú zapnuté").waitForExistence(timeout: 20), "the walk reminders did not turn on")
            reminded = true
            screenshot("4-walk-reminders-on")

            // A reminder arrives with Túruj closed, and a tap on it opens the trip's trail screen again.
            tap(button("Poslať skúšobnú"), "Poslať skúšobnú")
            XCUIDevice.shared.press(.home)
            let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Počas výletu vám napíšeme")).firstMatch
            XCTAssertTrue(banner.waitForExistence(timeout: 30), "the trial reminder did not arrive")
            screenshot("4b-reminder-arrived")
            banner.tap()
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), "a tap on the reminder did not open Túruj")
            XCTAssertTrue(text("Pripomienky sú zapnuté").waitForExistence(timeout: 90), "the reminder did not open the trail screen")
        }
        XCTAssertTrue(reminded, "no reminder could be tried at this hour (both the evening and the walk reminders were unavailable)")

        // 1.0 has no walk recording (Peter 22 Dec 2026; Bridge.recordingOn in the app): the trail screen offers none.
        guard Self.recordingInThisVersion else {
            XCTAssertFalse(button("Spustiť záznam").exists, "1.0 should not offer walk recording")
            return
        }

        // 6. Record the walk while the phone moves along it, part of the time with Túruj in the background.
        tap(button("Spustiť záznam"), "Spustiť záznam")
        _ = allowSystemQuestion(timeout: 4)
        XCTAssertTrue(text("Trasa sa zaznamenáva").waitForExistence(timeout: 20), "the recording did not start")
        for i in 1..<4 {
            standAt(i)
            sleep(2)
        }
        XCUIDevice.shared.press(.home)
        for i in 4..<walk.count {
            standAt(i)
            sleep(2)
        }
        app.activate()
        XCTAssertTrue(text("Trasa sa zaznamenáva").waitForExistence(timeout: 20), "the recording was lost in the background")
        screenshot("5-recording")

        // 7. End the recording: it is kept and listed in Moje výlety.
        tap(button("Ukončiť záznam"), "Ukončiť záznam")
        XCTAssertTrue(text("Záznam je uložený v Mojich výletoch").waitForExistence(timeout: 20), "the recording was not kept")
        tap(button("Moje výlety"), "← Moje výlety")
        XCTAssertTrue(text("Zaznamenané trasy").waitForExistence(timeout: 20), "the recorded walk is not listed")
        screenshot("6-recorded-walks")

        // 9. Its GPX file goes to iPhone's share sheet.
        tap(button("Uložiť GPX"), "Uložiť GPX")
        let sheet = app.otherElements["ActivityListView"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 20), "the share sheet with the GPX file did not open")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Sitno")).firstMatch.exists, "the GPX file is not named after the trip")
        screenshot("7-share-gpx")
    }

    /// No connection on the very first start: the app's own screen with a way to try again, not a blank page.
    func testFirstStartWithoutConnection() {
        // An address on this Mac where nothing listens.
        app.launchArguments = ["-site", "http://localhost:9", "-open", "/"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Ste bez signálu"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["Skúsiť znova"].exists)
        app.buttons["Skúsiť znova"].tap()
        XCTAssertTrue(app.staticTexts["Ste bez signálu"].waitForExistence(timeout: 15))
    }
}
