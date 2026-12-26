import SwiftUI
import WebKit

/// Study material comes only from the question author. The learner's transcript
/// is edited and displayed by native text controls throughout the app.
struct StudyDisclosure: View {
    enum Kind { case hint, reference }
    let kind: Kind
    let source: String
    var recording = false
    var onOpen: () -> Void = {}
    @State private var expanded = false
    @State private var height: CGFloat = 1
    @State private var failed = false
    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 19

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                if !expanded { onOpen() }
                expanded.toggle()
            } label: {
                HStack(spacing: 7) {
                    Image(systemName: kind == .hint ? "lightbulb" : "book.closed")
                    Text(kind == .hint ? "Hint" : "Reference answer")
                    Image(systemName: expanded ? "chevron.up" : "chevron.down").font(.caption)
                }
                .font(.outfit(17, 510))
                .foregroundStyle(Color.mintLeaf)
                .frame(minWidth: 64, minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? "Expanded" : "Collapsed")
            .opacity(recording ? 0 : 1)
            .accessibilityHidden(recording)
            .disabled(recording)
            if expanded {
                if failed {
                    Text(verbatim: source).textSelection(.enabled)
                } else {
                    StudyMarkdown(source: source, size: size, height: $height, failed: $failed)
                        .frame(maxWidth: .infinity)
                        .frame(height: height)
                        .allowsHitTesting(!recording)
                }
            }
        }
    }
}

struct StudyMarkdown: UIViewRepresentable {
    let source: String
    let size: CGFloat
    @Binding var height: CGFloat
    @Binding var failed: Bool

    static let page = Bundle.main.url(forResource: "Study", withExtension: "html").flatMap {
        try? String(contentsOf: $0, encoding: .utf8)
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(context.coordinator, name: "studyHeight")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        if let page = Self.page, source.utf8.count <= 64 * 1024 {
            web.loadHTMLString(page, baseURL: nil)
        } else {
            DispatchQueue.main.async { failed = true }
        }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        let coordinator = context.coordinator
        let changed = coordinator.view.source != source || coordinator.view.size != size
        coordinator.view = self
        if changed && coordinator.ready { coordinator.render(web) }
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "studyHeight")
        web.navigationDelegate = nil
        web.stopLoading()
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var view: StudyMarkdown
        var ready = false
        init(_ view: StudyMarkdown) { self.view = view }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(!ready && action.request.url?.absoluteString == "about:blank" ? .allow : .cancel)
        }

        func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            render(web)
        }

        func render(_ web: WKWebView) {
            // Pass content as a value. It never becomes part of the HTML or script.
            web.callAsyncJavaScript("return await window.renderStudy(markdown, size)",
                                    arguments: ["markdown": view.source, "size": view.size],
                                    in: nil, in: .page) { [weak self] result in
                guard let self else { return }
                if case .success(let value) = result, let result = value as? NSNumber, result.doubleValue > 0 {
                    resize(result)
                } else { view.failed = true }
            }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.frameInfo.isMainFrame, let number = message.body as? NSNumber { resize(number) }
        }

        private func resize(_ number: NSNumber) {
            let value = ceil(CGFloat(number.doubleValue))
            if value > 100_000 { view.failed = true }
            else if value > 0 && value != view.height { view.height = value }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { view.failed = true }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { view.failed = true }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            view.failed = true
        }
    }
}
