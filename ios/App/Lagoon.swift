import SwiftUI

extension Color {
    static let ink = Color(.sRGB, red: 0, green: 47/255, blue: 52/255)
    static let paper = Color(.sRGB, red: 219/255, green: 1, blue: 244/255)
    static let mintLeaf = Color(.sRGB, red: 99/255, green: 244/255, blue: 191/255)
    static let mist = paper.opacity(0.72)
    static let peach = Color(red: 1, green: 0.68, blue: 0.49)
    static let lagoonSheet = ink.mix(with: paper, by: 0.06)
    static let dock = ink.mix(with: paper, by: 0.11)
}

extension Font {
    // Outfit is a variable font. Resolve the OpenType 'wght' axis without
    // rounding the chosen 450 to either Regular or Medium.
    static func outfit(_ size: CGFloat, _ weight: CGFloat = 450) -> Font {
        let descriptor = UIFontDescriptor(name: "Outfit-Thin", size: size)
            .addingAttributes([UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [0x77676874: weight]])
        return Font(UIFont(descriptor: descriptor, size: size))
    }
}

struct Prompt: View {
    let text: String
    var compact = false
    @ScaledMetric(relativeTo: .largeTitle) private var large: CGFloat = 40
    @ScaledMetric(relativeTo: .title) private var small: CGFloat = 27

    var body: some View {
        let size = compact ? small : large
        Text(verbatim: text)
            .font(.outfit(size))
            .tracking(-size * 0.032)
            .lineHeight(.exact(points: 1.1 * size))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("prompt")
    }
}

/// Five softly rounded strokes, shared with the launcher icon.
struct VoiceMark: View {
    var body: some View {
        HStack(spacing: 2.5) {
            ForEach(0..<5) { index in
                Capsule().frame(width: 2, height: [CGFloat(5), 14, 19, 12, 6][index])
                    .offset(y: [CGFloat(1), 1, -2, 2, -1][index])
            }
        }
        .frame(width: 24, height: 24)
        .accessibilityHidden(true)
    }
}
