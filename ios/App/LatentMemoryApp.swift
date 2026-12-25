import SwiftUI

@main
struct LatentMemoryApp: App {
    @State private var walk: Walk

    init() {
        var directory = URL.applicationSupportDirectory.appending(path: "Walks")
        #if DEBUG && targetEnvironment(simulator)
        if let test = ProcessInfo.processInfo.environment["WALK_TEST"], let id = UUID(uuidString: test) {
            directory = URL.cachesDirectory.appending(path: id.uuidString)
        }
        #endif
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let model = Walk(store: store)
        #if DEBUG && targetEnvironment(simulator)
        // The local launch script delivers a one-use file in this app’s
        // sandbox, keeping the bearer token out of command arguments and logs.
        if CommandLine.arguments.contains("--pair-local") {
            let file = FileManager.default.temporaryDirectory.appending(path: "local-pair")
            defer { try? FileManager.default.removeItem(at: file) }
            let loopback = "http://127.0.0.1:8787"
            if store.server.isEmpty || store.server == loopback {
                do {
                    let key = try String(contentsOf: file, encoding: .utf8)
                    try store.configure(server: loopback, token: key)
                    model.restore()
                } catch { model.warning = error.localizedDescription }
            }
        }
        #endif
        _walk = State(initialValue: model)
    }

    var body: some Scene {
        WindowGroup {
            ReviewView(walk: walk, store: walk.store)
                .preferredColorScheme(.dark)
                .tint(.mintLeaf)
        }
    }
}

extension Color {
    static let ink = Color(red: 0.045, green: 0.088, blue: 0.096)
    static let paper = Color(red: 0.965, green: 0.957, blue: 0.89)
    static let mintLeaf = Color(red: 0.72, green: 0.94, blue: 0.76)
    static let mist = Color(red: 0.65, green: 0.75, blue: 0.73)
    static let peach = Color(red: 1, green: 0.68, blue: 0.49)
}

struct ActionStyle: ButtonStyle {
    var fill: Color = .mintLeaf
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(Color.ink)
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(fill, in: Capsule())
            .opacity(!enabled ? 0.55 : configuration.isPressed ? 0.75 : 1)
    }
}

/// The same hills and rising disc are used for the app icon. The landscape
/// holds the empty space before an answer, then gives way to the transcript.
struct NightWalk: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width, h = size.height
            let r = min(w * 0.095, h * 0.23)
            let moon = CGRect(x: w * 0.68 - r, y: h * 0.42 - r, width: r * 2, height: r * 2)
            context.fill(Path(ellipseIn: moon), with: .linearGradient(
                Gradient(colors: [.paper, .peach]), startPoint: CGPoint(x: 0, y: moon.minY),
                endPoint: CGPoint(x: 0, y: moon.maxY)))
            for (x, y) in [(0.09,0.28), (0.17,0.03), (0.36,0.33), (0.49,0.19),
                           (0.59,0.02), (0.8,0.22), (0.86,0.08), (0.94,0.36)] {
                context.fill(Path(ellipseIn: CGRect(x: w*x, y: h*y, width: 2, height: 2)), with: .color(.paper.opacity(0.68)))
            }
            // Contours follow two overlapping ridges.
            for layer in 0...1 {
                for line in 0...17 {
                    var ridge = Path()
                    let offset = Double(line) * 0.035
                    ridge.move(to: CGPoint(x: 0, y: h * ((layer == 0 ? 0.75 : 0.48) + offset)))
                    if layer == 0 {
                        ridge.addCurve(to: CGPoint(x: w, y: h*(0.38+offset)),
                            control1: CGPoint(x: w*0.56, y: h*(0.78+offset)),
                            control2: CGPoint(x: w*0.54, y: h*(0.30+offset)))
                    } else {
                        ridge.addCurve(to: CGPoint(x: w, y: h*(0.67+offset)),
                            control1: CGPoint(x: w*0.34, y: h*(0.30+offset)),
                            control2: CGPoint(x: w*0.48, y: h*(1.05+offset)))
                    }
                    if line == 0 {
                        var ground = ridge
                        ground.addLine(to: CGPoint(x: w, y: h))
                        ground.addLine(to: CGPoint(x: 0, y: h))
                        ground.closeSubpath()
                        context.fill(ground, with: .color(.ink))
                    }
                    let opacity = (layer == 0 ? 0.45 : 0.8) * (1 - Double(line) / 18)
                    context.stroke(ridge, with: .color(.mintLeaf.opacity(opacity)), lineWidth: 0.9)
                }
            }
        }
        .mask(LinearGradient(stops: [.init(color: .white, location: 0.7), .init(color: .clear, location: 1)],
                             startPoint: .top, endPoint: .bottom))
        .accessibilityHidden(true)
    }
}
