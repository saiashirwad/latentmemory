import AppKit
import CoreImage

// Receive the invitation on stdin, never in process arguments or on disk.
let data = FileHandle.standardInput.readDataToEndOfFile()
let qr = CIFilter(name: "CIQRCodeGenerator", parameters: ["inputMessage": data, "inputCorrectionLevel": "M"])!
let code = qr.outputImage!.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
let canvas = CIImage(color: .white).cropped(to: code.extent.insetBy(dx: -50, dy: -50))
let picture = CIContext().createCGImage(code.composited(over: canvas), from: canvas.extent)!
let image = NSImage(cgImage: picture, size: NSSize(width: 320, height: 320))
if CommandLine.arguments.contains("--check") {
    let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil)!
    let result = detector.features(in: CIImage(cgImage: picture)).first as? CIQRCodeFeature
    exit(result?.messageString == String(data: data, encoding: .utf8) ? 0 : 1)
}
if CommandLine.arguments.contains("--terminal") {
    // Two modules per character cell keep the QR square on a normal terminal.
    let width = Int(code.extent.width / 10) + 8
    let context = CGContext(data: nil, width: width, height: width, bitsPerComponent: 8,
                            bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(),
                            bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    context.setFillColor(gray: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: width))
    context.interpolationQuality = .none
    let modules = CIContext().createCGImage(code, from: code.extent)!
    context.draw(modules, in: CGRect(x: 4, y: 4, width: width - 8, height: width - 8))
    let pixels = context.data!.assumingMemoryBound(to: UInt8.self)
    func dark(_ x: Int, _ y: Int) -> Bool { y < width && pixels[y * width + x] < 128 }
    for y in stride(from: 0, to: width, by: 2) {
        var line = "\u{1b}[30;107m"
        for x in 0..<width {
            line += dark(x, y) ? (dark(x, y + 1) ? "█" : "▀") : (dark(x, y + 1) ? "▄" : " ")
        }
        print(line + "\u{1b}[0m")
    }
    exit(0)
}
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let alert = NSAlert()
alert.messageText = "Pair Latent Memory"
alert.informativeText = "Connect both devices to Tailscale. Scan with the iPhone Camera, open Latent Memory and confirm the Mac. This invitation works once, for five minutes."
alert.accessoryView = NSImageView(image: image)
alert.addButton(withTitle: "Done")
alert.addButton(withTitle: "Copy link")
app.activate(ignoringOtherApps: true)
let timer = Timer(timeInterval: 295, repeats: false) { _ in NSApp.abortModal() }
RunLoop.main.add(timer, forMode: .modalPanel)
if alert.runModal() == .alertSecondButtonReturn {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(String(decoding: data, as: UTF8.self), forType: .string)
}
