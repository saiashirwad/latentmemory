import WebKit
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
    func testDemoWalksAreSeparateAndStayLocal() throws {
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let walk = Walk(store: store)
        let counts = ["Rust": 3, "System design": 3, "Thinking aloud": 3, "AT Protocol": 5,
                      "Databases": 5, "Networking": 5, "Agent design": 5, "Product sense": 5, "Everyday puzzles": 5]
        XCTAssertEqual(Dictionary(grouping: Card.samples, by: \.notebook).mapValues(\.count), counts)
        XCTAssertEqual(Set(Card.samples.map(\.id)).count, Card.samples.count)
        XCTAssertEqual(Set(Card.samples.map(\.prompt)).count, Card.samples.count)
        for (name, count) in counts {
            let first = try XCTUnwrap(walk.available.first { $0.notebook == name })
            walk.begin(Shelf(first))
            XCTAssertEqual(walk.shelf.label, name + " · Demo")
            XCTAssertEqual(walk.queue.count, count)
            XCTAssertTrue(walk.queue.allSatisfy { $0.sample && $0.notebook == name })
            XCTAssertTrue(walk.queue.allSatisfy { $0.hint?.isEmpty == false })
            for card in walk.queue {
                walk.edit("Thinking through " + card.id)
                walk.advance(saving: true)
            }
            walk.finish()
            XCTAssertEqual(walk.answers.count, count)
            XCTAssertTrue(walk.held.isEmpty)
        }
        let reopened = WalkStore(demoCards: Card.samples, directory: directory)
        XCTAssertEqual(Set(reopened.attempts.map(\.cardId)), Set(Card.samples.map(\.id)))
        XCTAssertEqual(reopened.pendingCount, 0)
    }

    @MainActor
    func testRecordedFileThroughHex() async throws {
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        #if targetEnvironment(simulator)
        let env = ProcessInfo.processInfo.environment
        guard let address = env["LM_FIXTURE_URL"], let token = env["LM_FIXTURE_TOKEN"] else {
            throw XCTSkip("Run node tests/simulator.mjs for the local speech host.")
        }
        try store.configureSpeech(server: address, token: token)
        #endif
        let source = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "answer", withExtension: "caf"))
        let file = try store.newRecordingURL()
        try FileManager.default.copyItem(at: source, to: file)
        try store.saveDraft(Draft(cardId: Card.samples[0].id, sessionId: "speech", recordingURL: file))
        let walk = Walk(store: store)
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

    #if DEBUG && targetEnvironment(simulator)
    private struct TestUser: Decodable {
        let service, identifier, password, did: String
    }

    @MainActor
    func testPersonalSpaceRoundTrip() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let fixture = env["LM_AT_FIXTURE_JSON"] else {
            throw XCTSkip("Run node tests/simulator.mjs for the reference PDS.")
        }
        let user = try JSONDecoder().decode(TestUser.self, from: Data(fixture.utf8))
        var auth = try await ATAuth.fixture(service: user.service, identifier: user.identifier, password: user.password)
        defer { try? ATAuth.forget(did: auth.did) }
        XCTAssertEqual(auth.did, user.did)
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let demo = Walk(store: store)
        demo.edit("This stays on the phone.")
        demo.advance(saving: true)
        demo.finish()
        try await store.connect(auth)
        let answer = try XCTUnwrap(env["LM_FIXTURE_ANSWER"])
        let walk = Walk(store: store)
        let recall = try XCTUnwrap(store.cards.first { $0.notebook == "Selected" })
        XCTAssertEqual(recall.prompt, try XCTUnwrap(env["LM_FIXTURE_PROMPT"]))
        XCTAssertEqual(recall.hint, "Read **both** requests.")
        XCTAssertEqual(recall.answer, "Serialize.\n\n```mermaid\nflowchart LR\n A --> B\n```")
        XCTAssertNil(walk.card?.answer)
        XCTAssertEqual(walk.card?.reason, "Should I take notes or start building?")
        walk.edit("Use the phone on a walk.")
        walk.advance(saving: true)
        walk.choose(recall)
        walk.edit(answer)
        let resumed = Walk(store: WalkStore(demoCards: Card.samples, directory: directory))
        XCTAssertEqual(resumed.draft?.text, answer)
        resumed.advance(saving: true)
        XCTAssertEqual(resumed.held.count, 2)
        try await resumed.store.sync()
        var space = PersonalSpace(auth: auth)
        let missing = Card(id: "removed", notebook: "A", prompt: "Old prompt", createdAt: "")
        let orphan = Attempt(id: "test", sessionId: UUID().uuidString, cardId: missing.id,
                             transcript: "Don't upload this", createdAt: "")
        do {
            try await space.sendWalk([orphan], matching: [missing])
            XCTFail("A question deleted while offline must never create an orphaned walk.")
        } catch let error as WalkError { XCTAssertTrue(error.message.contains("disappeared")) }
        let before = try await space.snapshot()
        XCTAssertTrue(before.attempts.isEmpty)
        let first = try XCTUnwrap(resumed.held.first)
        try resumed.store.revise(first.id, text: "Take notes. Wait before building.")
        let review = Walk(store: WalkStore(demoCards: Card.samples, directory: directory))
        XCTAssertEqual(review.held.first?.transcript, "Take notes. Wait before building.")
        review.finish()
        XCTAssertEqual(review.store.pendingCount, 2)
        XCTAssertThrowsError(try review.store.signOut())
        try review.store.signOut(keepPending: true)
        XCTAssertEqual(review.store.pendingCount, 0)
        XCTAssertEqual(review.store.attempts.map(\.transcript), ["This stays on the phone."])
        auth = try await ATAuth.fixture(service: user.service, identifier: user.identifier, password: user.password)
        space = PersonalSpace(auth: auth)
        try await review.store.connect(auth)
        XCTAssertEqual(review.store.pendingCount, 2)
        XCTAssertThrowsError(try review.store.revise(first.id, text: "Too late"))
        let reopened = WalkStore(demoCards: Card.samples, directory: directory)
        let batch = reopened.attempts.filter { reopened.isPending($0) }
        // Simulate a connection dropping between the server commit and ACK.
        try await space.sendWalk(batch, matching: reopened.cards)
        try await reopened.sync()
        XCTAssertEqual(reopened.pendingCount, 0)
        XCTAssertEqual(reopened.attempts.count, 3)
        let collision = Attempt(id: first.id, sessionId: first.sessionId, cardId: first.cardId,
                                transcript: "Do not replace.", createdAt: first.createdAt)
        do {
            try await space.sendWalk([collision], matching: reopened.cards)
            XCTFail("A different walk at the same key must not be accepted.")
        } catch let error as WalkError { XCTAssertTrue(error.message.contains("different walk")) }
        let fresh = WalkStore(directory: directory.appending(path: "fresh"))
        try await fresh.connect(auth)
        XCTAssertEqual(fresh.attempts, batch)
        XCTAssertEqual(fresh.cards.first(where: { $0.id == first.cardId })?.resolved, true)
        XCTAssertEqual(fresh.attempts.last?.transcript, answer)
        // A reused prompt ID must not prevent an unrelated question from
        // syncing or lock the user out of the account on the next sign-in.
        let ledger = try Ledger(directory: directory.appending(path: "fresh"))
        let stale = Card(id: recall.id, notebook: recall.notebook, prompt: "An earlier question", createdAt: "")
        try ledger.run("UPDATE cards SET json=? WHERE id=?", String(decoding: JSONEncoder().encode(stale), as: UTF8.self), stale.id)
        try await fresh.sync()
        XCTAssertTrue(fresh.cacheConflict)
        XCTAssertEqual(fresh.cards.first(where: { $0.id == recall.id })?.resolved, true)
        XCTAssertEqual(fresh.cards.first(where: { $0.id == first.cardId })?.prompt, "What should I do with a “maybe”?")
        try fresh.signOut()
        XCTAssertTrue(fresh.attempts.isEmpty)
        XCTAssertThrowsError(try ATAuth.restore(did: user.did))
    }
    #endif

    func testSpaceProjectionAndVisibility() throws {
        let id = UUID().uuidString
        let answer = Attempt(id: "a", sessionId: id, cardId: "q", transcript: "A tentative yes.", createdAt: "2026-12-01T00:00:00Z")
        let sample = Attempt(id: "demo", sessionId: id, cardId: "demo-pin", transcript: "Never.", createdAt: "")
        XCTAssertThrowsError(try PersonalSpace.Batch([sample]))
        var large = Draft(cardId: "q", sessionId: id)
        large.text = String(repeating: "x", count: 1_000_000)
        XCTAssertThrowsError(try PersonalSpace.Batch([Attempt(id: "b", sessionId: id, cardId: "q", transcript: large.text, createdAt: "")]))
        func record(_ kind: String, _ id: String, _ fields: [String: Any]) throws -> SpaceRecord {
            var value = fields
            value["$type"] = PersonalSpace.collection
            value["kind"] = kind
            value["id"] = id
            let data = try JSONSerialization.data(withJSONObject: [
                "collection": PersonalSpace.collection, "rkey": kind + "-" + id, "value": value
            ])
            return try JSONDecoder().decode(SpaceRecord.self, from: data)
        }
        let question = ["threadId": "d", "prompt": "Now?", "createdAt": "", "notebook": "Build"]
        let source = try record("questions", "q", question)
        let other = try record("questions", "q2", question)
        let answers = try JSONSerialization.jsonObject(with: JSONEncoder().encode([answer]))
        let walk = try record("walks", id, ["attempts": answers])
        let receipt = try record("receipts", "a", ["createdAt": "today"])
        let close = try record("resolutions", "q2", ["attemptId": "a"])
        let result = try SpaceSnapshot([receipt, close, other, walk, source])
        XCTAssertTrue(result.cards.allSatisfy { $0.resolved == true })
        XCTAssertEqual(result.cards.first { $0.id == "q" }?.readAt, "today")
        XCTAssertThrowsError(try SpaceSnapshot([walk]))
        XCTAssertThrowsError(try SpaceSnapshot([walk, source, source]))
        XCTAssertThrowsError(try SpaceSnapshot([source, walk, close]))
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

extension DeviceTests {
    @MainActor
    func testOfflineStudyRenderer() async throws {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 345, height: 720), configuration: config)
        web.loadHTMLString(try XCTUnwrap(StudyMarkdown.page), baseURL: nil)
        for _ in 0..<150 where web.isLoading { try await Task.sleep(for: .milliseconds(50)) }
        let seat = try XCTUnwrap(Card.samples.first { $0.id == "demo-seat" })
        let drop = try XCTUnwrap(Card.samples.first { $0.id == "demo-drop" })
        let source = try XCTUnwrap(seat.hint) + "\n\n" + XCTUnwrap(seat.answer) + "\n\n" + XCTUnwrap(drop.answer) + """

        ![alt](https://example.invalid/leak)
        [link](javascript:bad())
        <img src=x onerror="window.pwned=1">
        <script>window.pwned=1</script>

        ```mermaid
        invalid diagram
        ```
        """
        let result = try await web.callAsyncJavaScript("""
            const height = await window.renderStudy(source, 19)
            const page = document.querySelector('main')
            return [height > 300, page.querySelectorAll('svg').length === 3,
                    page.querySelector('strong')?.innerText === 'Free',
                    page.querySelector('pre code.language-mermaid')?.innerText.includes('invalid diagram'),
                    !window.pwned && !page.querySelector('script,iframe,img,a,foreignObject,[href],[onload]'),
                    page.scrollWidth <= 346, performance.getEntriesByType('resource').every(e => e.name.startsWith('data:'))]
            """, arguments: ["source": source], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 7))
    }
}

extension DeviceTests {
    @MainActor
    func testShufflePreservesWalkAndDraft() throws {
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let walk = Walk(store: store)
        let first = try XCTUnwrap(walk.card)
        let ids = Set(walk.queue.map(\.id))
        walk.shuffle()
        XCTAssertNotEqual(first, walk.card)
        XCTAssertEqual(ids, Set(walk.queue.map(\.id)))
        let reopened = Walk(store: WalkStore(demoCards: Card.samples, directory: directory))
        XCTAssertEqual(reopened.queue, walk.queue)
        walk.edit("Don't lose this.")
        XCTAssertFalse(walk.canShuffle)
        walk.shuffle()
        XCTAssertEqual(walk.draft?.text, "Don't lose this.")
        XCTAssertEqual(reopened.queue, walk.queue)
        walk.advance(saving: true)
        XCTAssertFalse(walk.canShuffle)
    }
}
