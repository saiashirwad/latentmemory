import AVFoundation
import PhotosUI
import SwiftUI
import CoreImage
import VisionKit

extension MacInvitation {
    static func readQR(_ data: Data) throws -> String {
        guard let image = CIImage(data: data, options: [.applyOrientationProperty: true]),
              let reader = CIDetector(ofType: CIDetectorTypeQRCode, context: nil) else {
            throw WalkError("Couldn’t read this QR image.")
        }
        let links = reader.features(in: image).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
            .filter { (try? MacInvitation($0)) != nil }
        guard links.count == 1 else { throw WalkError("Choose an image with one Latent Memory QR code.") }
        return links[0]
    }
}

struct InvitationPicker: View {
    @Binding var invitation: String
    @Binding var problem: String?
    @State private var picture: PhotosPickerItem?
    @State private var scanning = false

    var body: some View {
        if DataScannerViewController.isSupported {
            Button("Scan Mac QR code", systemImage: "qrcode.viewfinder") {
                Task {
                    if await AVCaptureDevice.requestAccess(for: .video), DataScannerViewController.isAvailable {
                        scanning = true
                    } else {
                        problem = "Allow camera access in Settings, choose a photo or paste a link."
                    }
                }
            }
            .sheet(isPresented: $scanning) {
                NavigationStack {
                    Scanner { result in
                        scanning = false
                        switch result {
                        case .success(let link): invitation = link; problem = nil
                        case .failure: problem = "Couldn’t start the camera. Try a photo or link."
                        }
                    }
                    .navigationTitle("Scan your Mac’s code")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("Cancel") { scanning = false } }
                }
            }
        }
        PhotosPicker(selection: $picture, matching: .images) {
            Label("Choose QR from Photos", systemImage: "photo")
        }
        .task(id: picture) {
            guard let picture else { return }
            defer { self.picture = nil }
            do {
                guard let data = try await picture.loadTransferable(type: Data.self) else {
                    throw WalkError("Couldn’t open this image.")
                }
                let link = try await Task.detached { try MacInvitation.readQR(data) }.value
                try Task.checkCancellation()
                invitation = link
                problem = nil
            } catch { problem = error.localizedDescription }
        }
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let complete: (Result<String, Error>) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(complete) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let camera = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                               isHighlightingEnabled: true)
        camera.delegate = context.coordinator
        return camera
    }
    func updateUIViewController(_ camera: DataScannerViewController, context: Context) {
        if !camera.isScanning {
            do { try camera.startScanning() } catch { Task { complete(.failure(error)) } }
        }
    }
    static func dismantleUIViewController(_ camera: DataScannerViewController, coordinator: Coordinator) {
        camera.stopScanning()
    }

    final class Coordinator: DataScannerViewControllerDelegate {
        let complete: (Result<String, Error>) -> Void
        init(_ complete: @escaping (Result<String, Error>) -> Void) { self.complete = complete }

        func dataScanner(_ scanner: DataScannerViewController, didAdd added: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let item) in added {
                guard let link = item.payloadStringValue, (try? MacInvitation(link)) != nil else { continue }
                scanner.stopScanning()
                complete(.success(link))
                return
            }
        }
    }
}
