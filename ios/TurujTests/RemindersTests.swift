import XCTest
@testable import Turuj

/// Which reminders break through Focus (tester feedback 27 Dec 2026).
final class RemindersTests: XCTestCase {
    func testWalkRemindersAreUrgent() {
        XCTAssertTrue(Reminders.isUrgent(group: "walk:krivan", kind: "turn"))
        XCTAssertTrue(Reminders.isUrgent(group: "walk:krivan", kind: "sunset"))
    }

    func testEveningReminderWaitsForFocus() {
        XCTAssertFalse(Reminders.isUrgent(group: "eve:krivan", kind: "eve"))
        XCTAssertFalse(Reminders.isUrgent(group: "test:krivan", kind: "eve"))
        XCTAssertFalse(Reminders.isUrgent(group: "walk:krivan", kind: "other"))
    }
}

/// The push token goes to the site as plain lowercase hex (lib/apns.ts apnsSubOf).
final class PushTokenTests: XCTestCase {
    func testHex() {
        XCTAssertEqual(PushToken.hex(Data([0x00, 0x0f, 0xab, 0xff])), "000fabff")
    }
}
