import Foundation
import ShazamKit
import AVFoundation

@MainActor
final class ShazamRecognizer: NSObject, ObservableObject {
    struct Match: Identifiable {
        let id = UUID()
        let title: String
        let artist: String
        let album: String?
        let artworkURL: URL?
    }

    @Published private(set) var isListening = false
    @Published private(set) var match: Match?
    @Published private(set) var errorMessage: String?

    private let audioEngine = AVAudioEngine()
    private let session = SHSession()
    private var isConfigured = false

    override init() {
        super.init()
        session.delegate = self
    }

    func identify() async {
        guard !isListening else { return }
        match = nil
        errorMessage = nil

        do {
            let granted = await requestMicrophonePermission()
            guard granted else {
                errorMessage = "マイクの使用が許可されていません。設定から許可してください。"
                return
            }
            try configureAndStart()
        } catch {
            stop()
            errorMessage = error.localizedDescription
        }
    }

    func stop() {
        if audioEngine.isRunning {
            audioEngine.inputNode.removeTap(onBus: 0)
            audioEngine.stop()
        }
        isListening = false
    }

    private func requestMicrophonePermission() async -> Bool {
        await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { granted in
                continuation.resume(returning: granted)
            }
        }
    }

    private func configureAndStart() throws {
        let input = audioEngine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "VINYLDIG.Shazam", code: 1,
                          userInfo: [NSLocalizedDescriptionKey: "マイク入力を利用できません。"])
        }

        input.installTap(onBus: 0, bufferSize: 2048, format: format) {
            [weak self] buffer, _ in
            self?.session.matchStreamingBuffer(buffer, at: nil)
        }

        audioEngine.prepare()
        try audioEngine.start()
        isConfigured = true
        isListening = true
    }
}

extension ShazamRecognizer: SHSessionDelegate {
    func session(_ session: SHSession, didFind match: SHMatch) {
        guard let item = match.mediaItems.first else { return }
        let artworkURL = item.artworkURL
        matchResult(item: item, artworkURL: artworkURL)
    }

    private func matchResult(item: SHMatchedMediaItem, artworkURL: URL?) {
        match = Match(
            title: item.title ?? "Unknown title",
            artist: item.artist ?? "Unknown artist",
            album: item.albumTitle,
            artworkURL: artworkURL
        )
        stop()
    }

    func session(_ session: SHSession, didNotFindMatchFor signature: SHSignature, error: Error?) {
        if let error {
            errorMessage = error.localizedDescription
        }
    }
}
