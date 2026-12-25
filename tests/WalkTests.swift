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
        XCTAssertTrue(app.switches.containing(NSPredicate(format: "label CONTAINS 'Selected'")).firstMatch.exists)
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
        app.buttons["Save answer"].tap()
        app.buttons["Answer history"].tap()
        XCTAssertTrue(app.staticTexts["Pin protects an address"].waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
        app.buttons["Skip"].tap()
        app.buttons["Skip"].tap()
        XCTAssertTrue(app.staticTexts["Walk complete"].waitForExistence(timeout: 5))
        app.buttons["Start another walk"].tap()
        app.buttons["Sync with Mac"].tap()
        XCTAssertTrue(app.buttons["Connect to Mac"].waitForExistence(timeout: 5))
    }
}
