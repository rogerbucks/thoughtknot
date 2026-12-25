// The page's requests to Claude, from the message to the answer. The desk checks each one and hands it to the app.
// The app decides whether to ask Claude, and brings the answer back here. An app with nobody to ask sets nothing,
// and the page then shows what it shows where Claude is not available.
import Foundation

/// A checked request, and the number to answer it by.
public struct ClaudeCall: Equatable, Sendable {
    public let token: Int
    public let ask: ClaudeAsk
}

public final class ClaudeDesk {
    /// Called with each request. The app answers later with `answer`.
    public var onAsk: ((ClaudeCall) -> Void)?
    private var open: [Int: (id: Value, tier: String)] = [:]
    private var nextToken = 1

    /// The answer to a message about Claude, or nil when the message is about something else.
    func handle(_ op: String, _ id: Value?, _ m: Record) -> [Value]? {
        guard op == "claude" || op == "ask" else { return nil }
        guard let id else { return [] }
        if op == "claude" {
            return [.object(["id": id, "ok": .bool(true), "limits": onAsk == nil ? .null : ClaudeLimits.told])]
        }
        do {
            guard let onAsk else { throw ClaudeRefusal("capability_disabled", "This app cannot ask Claude.") }
            let ask = try ClaudeAsk(message: m)
            guard open.count < ClaudeLimits.open else {
                throw ClaudeRefusal("rate_limited", "Claude is still busy with earlier requests.")
            }
            let call = ClaudeCall(token: nextToken, ask: ask)
            nextToken += 1
            open[call.token] = (id, ask.tier)
            onAsk(call)
            return []
        } catch {
            return [refused(id, error as? ClaudeRefusal)]
        }
    }

    /// Takes the answer to a request, and returns the messages to send to the page. A request is answered once.
    public func answer(_ token: Int, _ answer: Result<ClaudeAnswer, ClaudeRefusal>) -> [Value] {
        guard let asked = open.removeValue(forKey: token) else { return [] }
        switch answer {
        case .failure(let why):
            return [refused(asked.id, why)]
        case .success(let a):
            let sources: [Value] = a.sources.map { .object(["url": .string($0.url), "title": .string($0.title)]) }
            return [
                .object([
                    "id": asked.id, "ok": .bool(true), "text": .string(a.text), "truncated": .bool(a.truncated),
                    "tier": .string(asked.tier), "sources": .array(sources),
                ])
            ]
        }
    }

    /// The same, as JSON text for a web view.
    public func answer(json token: Int, _ answer: Result<ClaudeAnswer, ClaudeRefusal>) -> [String] {
        self.answer(token, answer).compactMap { message in
            (try? JSONEncoder().encode(message)).map { String(decoding: $0, as: UTF8.self) }
        }
    }

    private func refused(_ id: Value, _ why: ClaudeRefusal?) -> Value {
        let error: Value = .object([
            "code": .string(why?.code ?? "upstream_error"),
            "message": .string(why?.message ?? "Claude could not answer just now."),
        ])
        return .object(["id": id, "ok": .bool(false), "error": error])
    }
}
