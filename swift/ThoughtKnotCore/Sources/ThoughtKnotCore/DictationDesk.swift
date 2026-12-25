// Speech turned into words for the page (packages/research/spec/64-native-apps.md, "Dictation"). The page asks to
// start and to stop. The app listens with the device's own recogniser and says what it heard. The desk keeps the
// state, so a page cannot start two at once, and words reach the page only while it asked for them.
import Foundation

/// The most letters of heard speech passed to the page in one message.
public let dictationLimit = 20_000

public final class DictationDesk {
    /// Called when the page starts dictation. The app listens, and later calls `heard` and `ended`.
    /// An app that sets nothing cannot listen, and the page is told so before it shows a microphone.
    public var onStart: (() -> Void)?
    /// Called when the page stops dictation. The app finishes what it has and calls `ended`.
    public var onStop: (() -> Void)?
    /// `idle`, `listening`, or `finishing` after the page pressed stop and before the app has ended.
    public private(set) var state = "idle"

    private func told(_ fields: Record) -> Value { .object(["dictation": .object(fields)]) }

    /// The answer to a message about dictation, or nil when the message is about something else.
    func handle(_ op: String, _ id: Value?, _ m: Record) -> [Value]? {
        guard op == "dictate" else { return nil }
        guard let id else { return [] }
        func ok(_ more: Record = [:]) -> Value { .object(more.merging(["id": id, "ok": .bool(true)]) { $1 }) }
        func no(_ code: String, _ text: String) -> [Value] {
            let error: Value = .object(["code": .string(code), "message": .string(text)])
            return [.object(["id": id, "ok": .bool(false), "error": error])]
        }
        switch m["do"]?.string {
        case "can":
            return [ok(["can": .bool(onStart != nil)])]
        case "start":
            guard let onStart else { return no("unavailable", "This app cannot listen.") }
            guard state == "idle" else { return no("rate_limited", "The app is listening already.") }
            state = "listening"
            onStart()
            return [ok(), told(["state": .string("listening")])]
        case "stop":
            guard state == "listening" else { return [ok()] }
            state = "finishing"
            onStop?()
            return [ok(), told(["state": .string("finishing")])]
        default:
            return no("invalid_argument", "This app does not know that call.")
        }
    }

    private func words(_ text: String) -> String { String(text.prefix(dictationLimit)) }

    /// The app heard words that may still change. Nothing is told while the page is not listening.
    public func heard(partial text: String) -> [Value] {
        state == "idle" ? [] : [told(["partial": .string(words(text))])]
    }

    /// The app heard words that will not change again.
    public func heard(final text: String) -> [Value] {
        state == "idle" || text.isEmpty ? [] : [told(["final": .string(words(text))])]
    }

    /// The app listens no more. `reason` is `stopped`, `not_granted`, `unavailable`, `time_limit` or `error`.
    public func ended(reason: String) -> [Value] {
        guard state != "idle" else { return [] }
        state = "idle"
        let known = ["stopped", "not_granted", "unavailable", "time_limit"].contains(reason) ? reason : "error"
        return [told(["state": .string("idle"), "reason": .string(known)])]
    }
}
