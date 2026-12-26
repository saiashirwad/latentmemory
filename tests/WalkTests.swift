import XCTest

final class WalkTests: XCTestCase {
    @MainActor
    func testBrowseDemoTopics() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["WALK_TEST"] = UUID().uuidString
        app.launch()
        app.buttons["shelves"].tap()
        let topic = app.buttons["Databases · Demo"]
        XCTAssertTrue(topic.waitForExistence(timeout: 5))
        let prompt = "Why might a database ignore an index you built for this exact query?"
        XCTAssertFalse(app.buttons[prompt].exists)
        topic.tap()
        XCTAssertTrue(app.buttons[prompt].waitForExistence(timeout: 5))
        app.buttons[prompt].tap()
        XCTAssertTrue(app.staticTexts[prompt].waitForExistence(timeout: 5))
        app.buttons["Skip"].tap()
        XCTAssertTrue(app.buttons["Start another walk"].waitForExistence(timeout: 5))
        app.buttons["shelves"].tap()
        app.buttons["Start AT Protocol · Demo walk"].tap()
        XCTAssertTrue(app.staticTexts["I changed my Bluesky handle. How does my phone know those old answers are still mine?"].waitForExistence(timeout: 5))
        app.buttons["Skip"].tap()
        XCTAssertTrue(app.staticTexts["If I move to a new PDS, how does an app find me again?"].waitForExistence(timeout: 5))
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
        app.buttons["Personal Space"].tap()
        XCTAssertTrue(app.buttons["Sign in"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Sign in"].isEnabled)
        let signIn = XCTAttachment(screenshot: app.screenshot())
        signIn.name = "Personal Space"
        signIn.lifetime = .keepAlways
        add(signIn)
        app.textFields["Account handle"].tap()
        app.textFields["Account handle"].typeText("walker.test")
        XCTAssertTrue(app.buttons["Sign in"].isEnabled)
    }
}
