import XCTest

final class WalkTests: XCTestCase {
    @MainActor
    func testInvitation() throws {
        guard let link = ProcessInfo.processInfo.environment["LM_FIXTURE_LINK"], let url = URL(string: link) else {
            throw XCTSkip("Use the simulator fixture.")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["WALK_TEST"] = UUID().uuidString
        app.launch()
        app.open(url)
        XCTAssertTrue(app.buttons["Connect to Mac"].waitForExistence(timeout: 8))
        app.buttons["Connect to Mac"].tap()
        XCTAssertTrue(app.buttons["Sync now"].waitForExistence(timeout: 8))
        let book = app.switches.containing(NSPredicate(format: "label CONTAINS 'Other'")).firstMatch
        XCTAssertTrue(book.waitForExistence(timeout: 5))
        book.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        XCTAssertEqual(book.value as? String, "1")
        app.buttons["Sync now"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS '1 question offline'")).firstMatch.waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
        let context = app.buttons["Where we left off"]
        XCTAssertTrue(context.waitForExistence(timeout: 5))
        context.tap()
        XCTAssertTrue(app.staticTexts["Should I take notes or start building?"].waitForExistence(timeout: 5))
        app.buttons["Close"].tap()
        XCTAssertTrue(context.waitForExistence(timeout: 5))
    }

    @MainActor
    func testResumeAfterTermination() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["WALK_TEST"] = UUID().uuidString
        app.launch()
        app.buttons["Type answer"].tap()
        let editor = app.descendants(matching: .any)["answer"]
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        editor.typeText("Pin protects an address")
        app.terminate()
        app.launch()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertEqual(editor.value as? String, "Pin protects an address")
        if app.buttons["Done"].firstMatch.exists { app.buttons["Done"].firstMatch.tap() }
        app.buttons["Save answer"].tap()
        XCTAssertTrue(app.buttons["Review walk"].waitForExistence(timeout: 5))
        app.buttons["shelves"].tap()
        XCTAssertTrue(app.buttons["Answer history"].waitForExistence(timeout: 4))
        app.buttons["Answer history"].tap()
        XCTAssertTrue(app.staticTexts["Pin protects an address"].waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
        app.buttons["Skip"].tap()
        app.buttons["Skip"].tap()
        XCTAssertTrue(app.buttons["End walk"].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        app.buttons["End walk"].tap()
        XCTAssertTrue(app.staticTexts["On this iPhone"].waitForExistence(timeout: 5))
        app.buttons["Start another walk"].tap()
        app.buttons["shelves"].tap()
        app.buttons["Sync with Mac"].tap()
        XCTAssertTrue(app.buttons["Connect to Mac"].waitForExistence(timeout: 5))
    }
}
