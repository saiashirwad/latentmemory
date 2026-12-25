// Reconstruct the QR pixels strictly from the characters a terminal displayed.
// The test iPhone decodes this image using the same path as Photos.
import AppKit

let raw = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
let lines = raw.components(separatedBy: "\n").filter { $0.hasPrefix("\u{1b}[30;107m") }
    .map { Array($0.dropFirst(9).dropLast(4)) }
let width = lines[0].count
precondition(width > 20 && lines.allSatisfy { $0.count == width })
let size = 10
let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width * size, pixelsHigh: lines.count * 2 * size,
                             bitsPerSample: 8, samplesPerPixel: 1, hasAlpha: false, isPlanar: false,
                             colorSpaceName: .deviceWhite, bytesPerRow: 0, bitsPerPixel: 8)!
for (i, line) in lines.enumerated() {
    for (j, glyph) in line.enumerated() {
        for y in 0..<(2 * size) {
            let black = glyph == "█" || (y < size ? glyph == "▀" : glyph == "▄")
            let row = image.bitmapData! + (i * 2 * size + y) * image.bytesPerRow
            memset(row + j * size, black ? 0 : 255, size)
        }
    }
}
FileHandle.standardOutput.write(image.representation(using: .png, properties: [:])!)
