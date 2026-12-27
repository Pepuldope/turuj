import AuthenticationServices
import CryptoKit
import UIKit

/// Signing in with Apple and with Google (app 1.2, plan C301; the page side is lib/account.ts signInWithApple and
/// signInWithGoogleInApp). Both come in one build because App Review 4.8 wants a private option such as Apple wherever
/// Google is offered. Nothing here keeps a token: the page sends what Apple or our server gave to turuj.sk, which sets
/// the normal session cookie in the web view.
///
/// Apple: Apple's own sheet (needs the "Sign in with Apple" capability on sk.turuj.ios in Webikon's Apple account and
/// com.apple.developer.applesignin in Turuj.entitlements). Google: Google refuses its sign-in page inside a web view, so
/// our usual Google flow runs in Apple's sign-in sheet (ASWebAuthenticationSession, which shares Safari's Google login)
/// and ends at turuj://signin?ticket=…; the ticket is useless without the verifier kept here (PKCE S256).
final class AppSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    static let shared = AppSignIn()

    private weak var anchor: UIViewController?
    private var appleDone: (([String: Any]) -> Void)?
    private var webSession: ASWebAuthenticationSession?

    // MARK: Apple

    /// Apple's sheet. `nonce` is the page's random value; Apple gets its SHA-256 and puts that in the token.
    /// Answers { identityToken, authorizationCode, name } or { cancelled: true } or { error }.
    func apple(nonce: String, over controller: UIViewController, done: @escaping ([String: Any]) -> Void) {
        guard appleDone == nil else { return done(["error": "busy"]) }
        guard nonce.count >= 16, nonce.count <= 200 else { return done(["error": "nonce"]) }
        anchor = controller
        appleDone = done
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = Self.sha256Hex(nonce)
        let auth = ASAuthorizationController(authorizationRequests: [request])
        auth.delegate = self
        auth.presentationContextProvider = self
        auth.performRequests()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken, let token = String(data: tokenData, encoding: .utf8) else {
            return finishApple(["error": "token"])
        }
        let code = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        // Apple sends the name only the first time a person signs in to Túruj.
        let name = credential.fullName.map { PersonNameComponentsFormatter.localizedString(from: $0, style: .default) } ?? ""
        finishApple(["identityToken": token, "authorizationCode": code, "name": name])
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let code = (error as? ASAuthorizationError)?.code
        finishApple(code == .canceled ? ["cancelled": true] : ["error": "apple-\(code?.rawValue ?? -1)"])
    }

    private func finishApple(_ answer: [String: Any]) {
        let done = appleDone
        appleDone = nil
        done?(answer)
    }

    // MARK: Google

    /// Our Google sign-in in Apple's sheet. Answers { ticket, verifier } or { cancelled: true } or { error }.
    func google(over controller: UIViewController, done: @escaping ([String: Any]) -> Void) {
        guard webSession == nil else { return done(["error": "busy"]) }
        anchor = controller
        let verifier = Self.randomVerifier()
        var parts = URLComponents(url: Site.origin.appendingPathComponent("api/auth/google"), resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "app", value: "1"), URLQueryItem(name: "challenge", value: Self.challenge(verifier))]
        guard let url = parts.url else { return done(["error": "url"]) }

        let finished: (URL?, Error?) -> Void = { [weak self] callback, error in
            self?.webSession = nil
            if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin { return done(["cancelled": true]) }
            guard let callback, let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems else { return done(["error": "google"]) }
            if let ticket = items.first(where: { $0.name == "ticket" })?.value { return done(["ticket": ticket, "verifier": verifier]) }
            done(["error": items.first(where: { $0.name == "error" })?.value ?? "google"])
        }
        let session: ASWebAuthenticationSession
        if #available(iOS 17.4, *) {
            session = ASWebAuthenticationSession(url: url, callback: .customScheme(Site.appScheme), completionHandler: finished)
        } else {
            session = ASWebAuthenticationSession(url: url, callbackURLScheme: Site.appScheme, completionHandler: finished)
        }
        session.presentationContextProvider = self
        // Shares Safari's cookies, so someone signed in to Google in Safari only picks the account.
        session.prefersEphemeralWebBrowserSession = false
        webSession = session
        if !session.start() {
            webSession = nil
            done(["error": "start"])
        }
    }

    // MARK: Where the sheets show

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { window }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }
    private var window: UIWindow { anchor?.view.window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? UIWindow() }

    // MARK: Helpers (tested in TurujTests/AppSignInTests.swift)

    static func sha256Hex(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// 32 random bytes, 43 characters: what the server's okChallenge takes.
    static func randomVerifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64url(Data(bytes))
    }

    /// PKCE S256, the same as lib/auth.ts challengeOf.
    static func challenge(_ verifier: String) -> String {
        base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
    }
}
