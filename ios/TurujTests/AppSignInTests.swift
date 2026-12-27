import XCTest
@testable import Turuj

/// The parts of Apple and Google sign-in that run without a sheet: they must match the server (lib/auth.ts challengeOf,
/// lib/appleSignIn.ts nonce check).
final class AppSignInTests: XCTestCase {
    func testChallengeIsPkceS256() {
        // RFC 7636, appendix B.
        XCTAssertEqual(AppSignIn.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }

    func testVerifierFitsTheServer() {
        let v = AppSignIn.randomVerifier()
        XCTAssertEqual(v.count, 43)
        XCTAssertNotNil(v.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression))
        XCTAssertNotEqual(v, AppSignIn.randomVerifier())
    }

    func testNonceHashIsHexSha256() {
        XCTAssertEqual(AppSignIn.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    }

    func testSignInIsAFeature() {
        XCTAssertEqual(Bridge.features.contains("signin"), Bridge.signInOn)
        XCTAssertGreaterThanOrEqual(Bridge.api, 4)
    }
}
