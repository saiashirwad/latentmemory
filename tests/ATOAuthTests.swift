#if DEBUG && targetEnvironment(simulator)
import XCTest
@testable import LatentMemory

final class ATOAuthTests: XCTestCase {
    private struct Fixture: Decodable {
        let identifier, did, service: String
        let consentURL: URL?
    }

    func testPublicAccountDiscovery() async throws {
        guard ProcessInfo.processInfo.environment["LM_AT_DISCOVERY"] == "1" else {
            throw XCTSkip("Set LM_AT_DISCOVERY=1 to resolve Bluesky’s public handle.")
        }
        let account = try await ATAccount.discover(handle: "@bsky.app")
        XCTAssertEqual(account.handle, "bsky.app")
        XCTAssertTrue(account.pds.hasPrefix("https://"))
        XCTAssertTrue(account.server.issuer.hasPrefix("https://"))
    }

    @MainActor
    func testPublicRegistrationStopsBeforeConsent() async throws {
        guard ProcessInfo.processInfo.environment["LM_AT_DISCOVERY"] == "1" else {
            throw XCTSkip("Set LM_AT_DISCOVERY=1 to check the published client.")
        }
        let endpoint = try XCTUnwrap(URL(string: "https://bsky.social/.well-known/oauth-authorization-server"))
        let data = try await ATHTTP.data(URLRequest(url: endpoint))
        let server = try JSONDecoder().decode(ATAccount.Issuer.self, from: data)
        XCTAssertEqual(server.issuer, "https://bsky.social")
        let browser = try ATBrowser(issuer: server.issuer)
        enum Stop: Error { case beforeConsent }
        browser.testConsent = { url in
            let items = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
            XCTAssertEqual(items.first { $0.name == "client_id" }?.value, ATOAuth.clientID)
            XCTAssertFalse(items.first { $0.name == "request_uri" }?.value?.isEmpty ?? true)
            throw Stop.beforeConsent
        }
        let anonymous = ATAccount(did: "", handle: "", pds: "", server: server)
        do {
            _ = try await ATOAuth.login(anonymous, browser: browser)
            XCTFail("The probe must stop before opening Safari.")
        } catch Stop.beforeConsent {}
    }

    @MainActor
    func testSafariLoopback() async throws {
        guard ProcessInfo.processInfo.environment["LM_AT_FIXTURE_JSON"] != nil else {
            throw XCTSkip("Run in the Spaces simulator suite.")
        }
        let browser = try ATBrowser(issuer: "https://example.org")
        defer { browser.close() }
        let address = try await browser.redirect()
        let callback = try XCTUnwrap(URL(string: address + "?code=fixture&state=sample&iss=https%3A%2F%2Fexample.org"))
        let auth = Task { try await browser.authorize(callback, state: "sample") }
        let timeout = Task {
            try await Task.sleep(for: .seconds(8))
            auth.cancel()
        }
        defer { timeout.cancel() }
        let code = try await auth.value
        XCTAssertEqual(code, "fixture")
    }

    @MainActor
    func testPersonalSpaceOAuth() async throws {
        guard let raw = ProcessInfo.processInfo.environment["LM_AT_FIXTURE_JSON"] else {
            throw XCTSkip("Run the Spaces simulator test with a local PDS.")
        }
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(raw.utf8))
        guard let consentURL = fixture.consentURL else { throw XCTSkip("Set LM_TEST_PDS_OAUTH=1.") }
        let port = try XCTUnwrap(URL(string: fixture.service)?.port)
        guard fixture.service == "http://127.0.0.1:\(port)", consentURL.host == "127.0.0.1",
              consentURL.scheme == "http" else { return XCTFail("Expected a local fixture.") }

        // The disposable DID is absent from public PLC. Supply the local issuer
        // and have the test account accept consent where a person would tap.
        let pds = "http://localhost:\(port)"
        let metadata = try XCTUnwrap(URL(string: pds + "/.well-known/oauth-authorization-server"))
        let data = try await ATHTTP.data(URLRequest(url: metadata))
        let server = try JSONDecoder().decode(ATAccount.Issuer.self, from: data)
        guard server.issuer == pds, server.token_endpoint.absoluteString.hasPrefix(pds + "/"),
              server.pushed_authorization_request_endpoint.absoluteString.hasPrefix(pds + "/")
        else { return XCTFail("Expected local OAuth endpoints.") }
        let account = ATAccount(did: fixture.did, handle: fixture.identifier, pds: pds, server: server)
        let browser = try ATBrowser(issuer: pds)
        browser.testConsent = { url in
            struct Approved: Decodable { let redirect: URL }
            let body = try JSONEncoder().encode(["url": url.absoluteString])
            let response = try await ATHTTP.data(ATHTTP.json(consentURL, body))
            let callback = try JSONDecoder().decode(Approved.self, from: response).redirect
            guard callback.host == "127.0.0.1", callback.scheme == "http"
            else { throw ATError(code: "Browser") }
            _ = try await ATHTTP.data(URLRequest(url: callback))
        }
        let auth = try await ATAuth.login(account, browser: browser)
        defer { try? ATAuth.forget(did: auth.did) }
        XCTAssertEqual(auth.did, fixture.did)
        let space = PersonalSpace(auth: auth)
        try await space.connect()
        _ = try await space.snapshot()

        // Simulate relaunch after token expiry. The first two requests share a
        // single refresh and must both succeed with the same rotated credential.
        let key = "at:" + auth.did
        let text = try KeychainTokens().read(for: key)
        var saved = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        saved["access"] = "expired"
        let bytes = try JSONSerialization.data(withJSONObject: saved)
        try KeychainTokens().save(String(decoding: bytes, as: UTF8.self), for: key)
        ATAuth.unloadFixture(did: auth.did)
        let restored = try ATAuth.restore(did: auth.did)
        let synced = PersonalSpace(auth: restored)
        async let first = synced.snapshot()
        async let second = synced.snapshot()
        _ = try await (first, second)
        try ATAuth.forget(did: auth.did)
        XCTAssertThrowsError(try ATAuth.restore(did: auth.did))
    }
}
#endif
