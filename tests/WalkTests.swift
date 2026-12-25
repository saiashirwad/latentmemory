import XCTest

final class WalkTests: XCTestCase {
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
