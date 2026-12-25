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
    /// Called when the page asks which models run on this Mac. The app answers later with `models`.
    public var onModels: ((Int) -> Void)?
    private var listing: [Int: Value] = [:]
    private var open: [Int: (id: Value, tier: String)] = [:]
    private var nextToken = 1
    /// Functions of the page that are running, by their number.
    private var running: [Int: (token: Int, done: (Result<String, ClaudeRefusal>) -> Void)] = [:]
    private var nextRun = 1

    /// The answer to a message about Claude, or nil when the message is about something else.
    func handle(_ op: String, _ id: Value?, _ m: Record) -> [Value]? {
        guard ["claude", "ask", "tool", "models"].contains(op) else { return nil }
        if op == "tool" {
            ran(m)
            return []
        }
        guard let id else { return [] }
        if op == "claude" {
            // a page asks this once, as it starts. What an earlier page asked has nobody left to answer
            open = [:]
            listing = [:]
            for n in running.keys { finish(n, .failure(pageGone)) }
            return [.object(["id": id, "ok": .bool(true), "limits": onAsk == nil ? .null : ClaudeLimits.told])]
        }
        if op == "models" {
            guard let onModels else { return [.object(["id": id, "ok": .bool(true), "models": .array([])])] }
            let token = nextToken
            nextToken += 1
            listing[token] = id
            onModels(token)
            return []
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

    /// Says which models run on this Mac. Returns the messages to send to the page.
    public func models(_ token: Int, _ names: [String]) -> [Value] {
        guard let id = listing.removeValue(forKey: token) else { return [] }
        return [.object(["id": id, "ok": .bool(true), "models": .array(names.map { .string($0) })])]
    }

    private let pageGone = ClaudeRefusal("cancelled", "The page was closed.")

    /// The answer so far, for a page that shows it as it is written. Returns the messages to send to the page.
    public func hear(_ token: Int, _ text: String) -> [Value] {
        guard let asked = open[token] else { return [] }
        return [.object(["ask": asked.id, "text": .string(text)])]
    }

    /// Asks the page to run one of its functions for a request. `done` is called once, with what it gave.
    public func run(
        _ token: Int, _ name: String, _ input: Value, done: @escaping (Result<String, ClaudeRefusal>) -> Void
    ) -> [Value] {
        guard let asked = open[token] else {
            done(.failure(pageGone))
            return []
        }
        let n = nextRun
        nextRun += 1
        running[n] = (token, done)
        return [.object(["ask": asked.id, "run": .number(Double(n)), "name": .string(name), "input": input])]
    }

    /// The page says what a function gave.
    private func ran(_ m: Record) {
        guard case .number(let d)? = m["run"], let n = Int(exactly: d) else { return }
        if let text = m["result"]?.string { return finish(n, .success(text)) }
        finish(n, .failure(ClaudeRefusal("failed", m["error"]?.string ?? "That did not work.")))
    }

    private func finish(_ n: Int, _ given: Result<String, ClaudeRefusal>) {
        running.removeValue(forKey: n)?.done(given)
    }

    /// Takes the answer to a request, and returns the messages to send to the page. A request is answered once.
    public func answer(_ token: Int, _ answer: Result<ClaudeAnswer, ClaudeRefusal>) -> [Value] {
        guard let asked = open.removeValue(forKey: token) else { return [] }
        for (n, r) in running where r.token == token { finish(n, .failure(pageGone)) }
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

    private func refused(_ id: Value, _ why: ClaudeRefusal?) -> Value {
        let error: Value = .object([
            "code": .string(why?.code ?? "upstream_error"),
            "message": .string(why?.message ?? "Claude could not answer just now."),
        ])
        return .object(["id": id, "ok": .bool(false), "error": error])
    }
}
