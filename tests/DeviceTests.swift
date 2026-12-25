import XCTest
import SwiftUI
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
        XCTAssertEqual(resumed.held.count, 2)
        resumed.finish()
        XCTAssertTrue(resumed.held.isEmpty)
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
        XCTAssertEqual(restored.store.pendingCount, 0)
        let midWalk = try await restored.store.upload()
        XCTAssertEqual(midWalk, 0)
        let submitted = try XCTUnwrap(restored.held.first)
        try restored.store.revise(submitted.id, text: "A temporary revision")
        let review = Walk(store: WalkStore(directory: directory))
        XCTAssertEqual(review.held.first?.transcript, "A temporary revision")
        try review.store.revise(submitted.id, text: answer)
        review.finish()
        XCTAssertEqual(review.store.pendingCount, 1)
        XCTAssertThrowsError(try review.store.revise(submitted.id, text: "Too late"))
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

extension DeviceTests {
    @MainActor
    func testTwoIdenticalPromptsAndAnInterruptedAppend() throws {
        let questions = ["one-123456", "two-123456"].map { thread in
            Card(id: thread, notebook: "Product", prompt: "What now?", createdAt: "", threadId: thread)
        }
        let store = WalkStore(demoCards: questions, directory: directory)
        let walk = Walk(store: store)
        XCTAssertNotEqual(walk.source(Shelf(questions[0])), walk.source(Shelf(questions[1])))
        walk.edit("First response")
        walk.advance(saving: true)
        walk.choose(questions[1])
        let clip = try store.newRecordingURL()
        try Data("original".utf8).write(to: clip)
        let missing = try store.newRecordingURL()
        let draft = Draft(cardId: questions[1].id, sessionId: walk.session, text: "An earlier edit",
                          recordingURL: missing, previousRecordings: [clip], pendingFrom: 1)
        try store.saveDraft(draft)
        let reopened = Walk(store: WalkStore(demoCards: questions, directory: directory))
        XCTAssertEqual(reopened.card, questions[1])
        XCTAssertTrue(reopened.controls.retry)
        reopened.discardLastClip()
        XCTAssertEqual(reopened.draft?.clips, [clip])
        XCTAssertTrue(reopened.controls.save)
        XCTAssertTrue(FileManager.default.fileExists(atPath: clip.path))
        reopened.advance(saving: true)
        XCTAssertEqual(reopened.held.map(\.cardId), questions.map(\.id))
        XCTAssertEqual(reopened.held.map(\.transcript), ["First response", "An earlier edit"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: clip.path))
        XCTAssertTrue(reopened.available.isEmpty)
    }

    @MainActor
    func testRecordingLayoutAndQueuedResolution() async throws {
        let prompt = "What should I do with a “maybe”?"
        let question = Card(id: "first", notebook: "Recorder", prompt: prompt, createdAt: "", threadId: "design")
        var later = Card(id: "other", notebook: "Recorder", prompt: "When?", createdAt: "", threadId: "design")
        let recall = Card(id: "recall", notebook: "Recorder", prompt: prompt, createdAt: "")
        let store = WalkStore(demoCards: [question, later, recall], directory: directory)
        let walk = Walk(store: store)
        XCTAssertNotEqual(walk.source(Shelf(recall)), walk.source(Shelf(question)))
        walk.started = .now
        XCTAssertTrue(walk.controls.stop)
        XCTAssertFalse(walk.controls.skip)
        // ImageRenderer skips UIKit-backed scroll views. Host the real scene
        // so the attachment includes both the question and recording control.
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        let view = ReviewView(walk: walk, store: store).font(.outfit(17, 430))
        let host = UIHostingController(rootView: view)
        window.rootViewController = host
        window.isHidden = false
        defer { window.isHidden = true }
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(200))
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            XCTAssertTrue(window.drawHierarchy(in: window.bounds, afterScreenUpdates: true))
        }
        let attachment = XCTAttachment(image: image)
        attachment.name = "Ripple"
        attachment.lifetime = .keepAlways
        add(attachment)
        walk.started = nil
        walk.edit("Keep it tentative.")
        later.resolved = true
        let updated = WalkStore(demoCards: [question, later, recall], directory: directory)
        let reopened = Walk(store: updated)
        XCTAssertEqual(reopened.draft?.text, "Keep it tentative.")
        reopened.advance(saving: true)
        XCTAssertNil(reopened.card)
    }

    @MainActor
    func testRestoreSkipsClosedQuestionUnlessAnswerStarted() throws {
        var card = Card(id: "a", notebook: "App", prompt: "Keep it?", createdAt: "", threadId: "walk")
        let store = WalkStore(demoCards: [card], directory: directory)
        let walk = Walk(store: store)
        XCTAssertEqual(walk.card, card)
        card.resolved = true
        let after = Walk(store: WalkStore(demoCards: [card], directory: directory))
        XCTAssertNil(after.card)
        walk.edit("I changed my mind.")
        let started = Walk(store: WalkStore(demoCards: [card], directory: directory))
        XCTAssertEqual(started.draft?.text, "I changed my mind.")
    }
}
