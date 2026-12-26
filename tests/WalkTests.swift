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
        capture(app, "Topics")
        let prompt = "Why might a database ignore an index you built for this exact query?"
        XCTAssertFalse(app.buttons[prompt].exists)
        topic.tap()
        XCTAssertTrue(app.buttons[prompt].waitForExistence(timeout: 5))
        app.buttons[prompt].tap()
        XCTAssertTrue(app.staticTexts[prompt].waitForExistence(timeout: 5))
        app.buttons["Skip"].tap()
        XCTAssertTrue(app.buttons["Start another walk"].waitForExistence(timeout: 5))
        app.buttons["shelves"].tap()
        app.buttons["AT Protocol · Demo"].tap()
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

extension WalkTests {
    @MainActor
    func testStudyMaterialStaysSeparateFromMyReply() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["WALK_TEST"] = UUID().uuidString
        app.launch()
        app.buttons["shelves"].tap()
        app.buttons["System design · Demo"].tap()
        app.buttons["Two people tap the last seat at once. Who gets it?"].tap()
        XCTAssertFalse(app.buttons["Reference answer"].exists)
        app.buttons["Hint"].tap()
        let diagram = app.webViews.firstMatch.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@", "Buyer A")).firstMatch
        XCTAssertTrue(diagram.waitForExistence(timeout: 7))
        capture(app, "Seat hint")
        app.buttons["Type answer"].tap()
        let editor = app.descendants(matching: .any)["answer"]
        XCTAssertTrue(editor.waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["Reference answer"].exists)
        editor.tap()
        editor.typeText("**My guess** is an atomic write.")
        if app.buttons["Done"].firstMatch.exists { app.buttons["Done"].firstMatch.tap() }
        app.buttons["Reference answer"].tap()
        XCTAssertTrue(diagram.waitForExistence(timeout: 7))
        XCTAssertEqual(editor.value as? String, "**My guess** is an atomic write.")
        capture(app, "Seat reference")
        app.buttons["Save answer"].tap()
        app.buttons["shelves"].tap()
        app.buttons["Answer history"].tap()
        XCTAssertTrue(app.staticTexts["**My guess** is an atomic write."].waitForExistence(timeout: 5))
        app.buttons["Reference answer"].tap()
        XCTAssertTrue(diagram.waitForExistence(timeout: 7))
    }

    @MainActor
    private func capture(_ app: XCUIApplication, _ name: String) {
        let image = XCTAttachment(screenshot: app.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }
}
