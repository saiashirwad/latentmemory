import XCTest
@testable import LatentMemory

final class DeviceTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: directory)
    }

    @MainActor
    func testWalkRecoveryAndHistory() throws {
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let walk = Walk(store: store)
        XCTAssertEqual(walk.queue.count, 3)
        let initial = try XCTUnwrap(walk.card)
        walk.edit("First draft")
        walk.advance(saving: false)
        XCTAssertEqual(walk.card, initial)
        walk.advance(saving: true)
        let next = try XCTUnwrap(walk.card)
        XCTAssertNotEqual(initial, next)
        walk.edit("Still working on this")
        let resumed = Walk(store: WalkStore(demoCards: Card.samples, directory: directory))
        XCTAssertEqual(resumed.card, next)
        XCTAssertEqual(resumed.session, walk.session)
        XCTAssertEqual(resumed.saved, 1)
        XCTAssertEqual(resumed.draft?.text, "Still working on this")
        resumed.advance(saving: true)
        resumed.advance(saving: false)
        XCTAssertNil(resumed.card)
        XCTAssertEqual(resumed.store.attempts.map(\.transcript), ["First draft", "Still working on this"])
        XCTAssertEqual(resumed.store.pendingCount, 0)
        resumed.begin(resumed.shelf)
        XCTAssertEqual(resumed.card?.id, "demo-borrow")
    }

    @MainActor
    func testRecordedFileThroughHex() async throws {
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        #if targetEnvironment(simulator)
        let env = ProcessInfo.processInfo.environment
        guard let address = env["LM_FIXTURE_URL"], let token = env["LM_FIXTURE_TOKEN"] else {
            throw XCTSkip("Run node tests/simulator.mjs for the local speech host.")
        }
        try store.configure(server: address, token: token)
        #endif
        let source = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "answer", withExtension: "caf"))
        let file = try store.newRecordingURL()
        try FileManager.default.copyItem(at: source, to: file)
        try store.saveDraft(Draft(cardId: Card.samples[0].id, sessionId: "speech", recordingURL: file))
        let walk = Walk(store: WalkStore(demoCards: Card.samples, directory: directory))
        XCTAssertTrue(walk.controls.retry)
        await walk.transcribe()
        if walk.controls.retry {
            XCTAssertEqual(try Data(contentsOf: file), try Data(contentsOf: source))
            XCTAssertEqual(walk.store.draft?.recordingURL?.lastPathComponent, file.lastPathComponent)
            XCTAssertFalse(walk.controls.save)
            let reason = try XCTUnwrap(walk.warning)
            XCTFail(reason)
            return
        }
        let result = try XCTUnwrap(walk.draft?.text)
        print("Speech result from synthetic fixture", result)
        XCTAssertTrue(result.localizedCaseInsensitiveContains("fox"))
        XCTAssertTrue(result.localizedCaseInsensitiveContains("remember"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))
        walk.advance(saving: true)
        XCTAssertEqual(walk.store.attempts.first?.transcript, result)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    @MainActor
    func testKeychainToMac() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let image = env["LM_FIXTURE_QR"], let data = Data(base64Encoded: image) else {
            throw XCTSkip("Run node tests/simulator.mjs for the Mac loopback fixture.")
        }
        let store = WalkStore(directory: directory)
        let link = try MacInvitation.readQR(data)
        let invitation = try MacInvitation(link)
        let books = try await store.pair(invitation)
        XCTAssertEqual(books.count, 2)
        do {
            _ = try await store.pair(invitation)
            XCTFail("The same code must never pair twice")
        } catch { XCTAssertTrue(error.localizedDescription.contains("expired")) }
        _ = try await store.sync(["Selected"])
        XCTAssertEqual(store.cards.count, 1)
        let answer = try XCTUnwrap(env["LM_FIXTURE_ANSWER"])
        let walk = Walk(store: store)
        XCTAssertEqual(walk.card?.prompt, try XCTUnwrap(env["LM_FIXTURE_PROMPT"]))
        walk.edit(answer)
        let restored = Walk(store: WalkStore(directory: directory))
        XCTAssertEqual(restored.draft?.text, answer)
        restored.advance(saving: true)
        XCTAssertEqual(restored.store.pendingCount, 1)
        let reopened = WalkStore(directory: directory)
        XCTAssertEqual(reopened.attempts.first?.transcript, answer)
        XCTAssertEqual(reopened.subscriptions, ["Selected"])
        XCTAssertNotNil(reopened.lastSync)
        let sent = try await reopened.sync(reopened.subscriptions)
        XCTAssertEqual(sent, 1)
        let repeated = try await reopened.upload()
        XCTAssertEqual(repeated, 0)
        XCTAssertEqual(reopened.pendingCount, 0)
        XCTAssertEqual(reopened.attempts.count, 1)
    }
}
