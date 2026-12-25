// Dictation: the device's own recogniser turns speech into words, and the page gets the words. The sound is
// recognised on the device and nowhere else: an app whose device cannot do that does not listen at all.
// The core keeps the state (ThoughtKnotCore, DictationDesk.swift). This file listens and says what it heard.
#if canImport(WebKit) && canImport(SwiftUI) && canImport(Speech)
import AVFoundation
import Foundation
import Speech
import ThoughtKnotCore

/// What the recogniser said, as plain values that may cross from its thread to the app's.
private struct Heard: Sendable {
    let text: String
    let isFinal: Bool
    let failed: Bool
}

/// A request that the thread of the sound may add to. The recogniser's request takes sound from any thread.
private struct Feed: @unchecked Sendable {
    let request: SFSpeechAudioBufferRecognitionRequest
}

// The three functions below are outside the main actor on purpose. The system calls their closures on threads of
// its own, and a closure made on the main actor must not be called anywhere else.

/// Asks the person whether this app may recognise speech. False when they say no, or said no before.
private func speechAllowed() async -> Bool {
    await withCheckedContinuation { answer in
        SFSpeechRecognizer.requestAuthorization { status in answer.resume(returning: status == .authorized) }
    }
}

/// Sends the microphone's sound to a request.
private func feed(_ node: AVAudioInputNode, to request: SFSpeechAudioBufferRecognitionRequest) {
    let feed = Feed(request: request)
    node.installTap(onBus: 0, bufferSize: 1024, format: node.outputFormat(forBus: 0)) { buffer, _ in
        feed.request.append(buffer)
    }
}

/// Starts recognising a request, and tells `told` what is heard.
private func recognise(
    _ request: SFSpeechAudioBufferRecognitionRequest, with recogniser: SFSpeechRecognizer,
    told: @escaping @Sendable (Heard) -> Void
) -> SFSpeechRecognitionTask {
    recogniser.recognitionTask(with: request) { result, error in
        if let result {
            told(Heard(text: result.bestTranscription.formattedString, isFinal: result.isFinal, failed: false))
        } else if error != nil {
            told(Heard(text: "", isFinal: true, failed: true))
        }
    }
}

/// Listens for one bridge. Everything here runs on the main actor.
@MainActor
final class Listener {
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// The words heard so far that the page has not been given as final.
    private var last = ""
    private var tapped = false
    private weak var bridge: StoreBridge?

    init(bridge: StoreBridge) { self.bridge = bridge }

    /// Whether this app on this device can turn speech into words without sending the sound anywhere. The app must
    /// also say why it listens: without those words the system would stop it.
    static var can: Bool {
        let says = { (key: String) in Bundle.main.object(forInfoDictionaryKey: key) != nil }
        guard says("NSSpeechRecognitionUsageDescription"), says("NSMicrophoneUsageDescription") else { return false }
        return SFSpeechRecognizer()?.supportsOnDeviceRecognition == true
    }

    private var asked: Bool { bridge?.host.dictation.state == "listening" }

    func start() async {
        guard await speechAllowed(), await AVCaptureDevice.requestAccess(for: .audio) else { return end("not_granted") }
        guard let recogniser = SFSpeechRecognizer(), recogniser.isAvailable, recogniser.supportsOnDeviceRecognition
        else { return end("unavailable") }
        // the page may have pressed stop while the person was asked
        guard asked else { return end("stopped") }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        // the sound is recognised on this device. With this set, a request never falls back to a server
        request.requiresOnDeviceRecognition = true
        self.request = request
        last = ""
        do {
            #if os(iOS)
            try AVAudioSession.sharedInstance().setCategory(.record, mode: .measurement, options: .duckOthers)
            try AVAudioSession.sharedInstance().setActive(true, options: .notifyOthersOnDeactivation)
            #endif
            feed(engine.inputNode, to: request)
            tapped = true
            engine.prepare()
            try engine.start()
        } catch {
            return end("unavailable")
        }
        task = recognise(request, with: recogniser) { [weak self] heard in
            Task { @MainActor in self?.heard(heard) }
        }
    }

    /// The page pressed stop: no more sound is taken, and the recogniser finishes what it has.
    func stop() {
        guard request != nil else { return }
        quiet()
        request?.endAudio()
        // a recogniser that heard nothing may never answer, so the end does not wait on it
        if last.isEmpty { end("stopped") }
    }

    private func heard(_ heard: Heard) {
        guard request != nil else { return }
        if heard.failed {
            // what was heard before the failure is kept: the page's words are never lost to it
            if !last.isEmpty { tell(bridge?.host.dictation.heard(final: last)) }
            return end(asked ? "error" : "stopped")
        }
        if heard.isFinal {
            tell(bridge?.host.dictation.heard(final: heard.text))
            return end("stopped")
        }
        last = heard.text
        tell(bridge?.host.dictation.heard(partial: heard.text))
    }

    private func tell(_ messages: [Value]?) {
        if let messages { bridge?.send(messages) }
    }

    /// Stops taking sound from the microphone.
    private func quiet() {
        if engine.isRunning { engine.stop() }
        if tapped {
            engine.inputNode.removeTap(onBus: 0)
            tapped = false
        }
    }

    private func end(_ reason: String) {
        quiet()
        task?.cancel()
        task = nil
        request = nil
        last = ""
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
        tell(bridge?.host.dictation.ended(reason: reason))
    }
}

extension StoreBridge {
    /// Starts answering the page's dictation, where this device can listen. The bridge calls this as it is made.
    func takeDictation() {
        guard Listener.can else { return }
        let listener = Listener(bridge: self)
        self.listener = listener
        host.dictation.onStart = { Task { @MainActor in await listener.start() } }
        host.dictation.onStop = { Task { @MainActor in listener.stop() } }
    }
}
#else
#if canImport(WebKit) && canImport(SwiftUI)
extension StoreBridge {
    /// This device has no recogniser, so the page is told the app cannot listen.
    func takeDictation() {}
}
#endif
#endif
