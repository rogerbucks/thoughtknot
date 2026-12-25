// One request to Claude Code while it runs. It prints a JSON object on each line. Most lines are kept for the answer.
// Some give the answer as it is written. Some ask this app to run a function of the page, and wait for the result.
// This file starts nothing: it takes a line and says what to do.
import Foundation

/// Claude's wish to run a function of the page.
public struct ClaudeToolCall: Equatable, Sendable {
    public let name: String
    public let input: Value
    /// The two numbers that the result goes back under.
    let request: Value
    let id: Value
}

public final class ClaudeTalk {
    public enum Step: Equatable {
        /// Write these bytes to the program.
        case write(Data)
        /// The whole answer so far.
        case text(String)
        /// Run this function in the page, then write what `claudeToolResult` makes of what it gave.
        case call(ClaudeToolCall)
        /// The program needs nothing more.
        case ended
    }

    private let ask: ClaudeAsk
    private var kept = Data()
    /// The text of each round. Claude may write some, use a tool, and write more.
    private var rounds: [String] = []

    public init(_ ask: ClaudeAsk) { self.ask = ask }

    private var text: String {
        rounds.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.joined(separator: "\n\n")
    }

    public func read(_ line: Data) -> [Step] {
        guard let row = (try? JSONDecoder().decode(Value.self, from: line))?.object else { return [] }
        switch row["type"]?.string {
        case "stream_event":
            return hear(row["event"]?.object ?? [:])
        case "control_request":
            return serve(row)
        default:
            kept += line + Data("\n".utf8)
            if row["type"]?.string == "assistant", !ask.live { hold(row) }
            return row["type"]?.string == "result" ? [.ended] : []
        }
    }

    /// The answer, once the program has ended.
    public var answer: Result<ClaudeAnswer, ClaudeRefusal> {
        readClaudeOutput(kept).map { a in
            // with tools the answer is what was written in every round, as the page has seen it
            guard !ask.tools.isEmpty, !text.isEmpty else { return a }
            return ClaudeAnswer(
                text: text, truncated: a.truncated, sources: a.sources, pastPlanUntil: a.pastPlanUntil)
        }
    }

    private func hear(_ event: Record) -> [Step] {
        if event["type"]?.string == "message_start" { rounds.append("") }
        guard let more = event["delta"]?.object, more["type"]?.string == "text_delta", let words = more["text"]?.string
        else { return [] }
        if rounds.isEmpty { rounds.append("") }
        rounds[rounds.count - 1] += words
        return text.isEmpty ? [] : [.text(text)]
    }

    private func hold(_ row: Record) {
        guard row["error"] == nil, case .array(let parts)? = row["message"]?.object?["content"] else { return }
        rounds.append(parts.compactMap { $0.object?["text"]?.string }.joined())
    }

    /// Answers for the page's tools, in the words of the Model Context Protocol. Anything else is refused.
    private func serve(_ row: Record) -> [Step] {
        guard let request = row["request_id"], let asked = row["request"]?.object else { return [] }
        guard asked["subtype"]?.string == "mcp_message", let m = asked["message"]?.object, !ask.tools.isEmpty else {
            let no: Value = .object([
                "subtype": .string("error"), "request_id": request, "error": .string("This app does not answer that."),
            ])
            return [.write(line(["type": .string("control_response"), "response": no]))]
        }
        let id = m["id"] ?? .number(0)
        let given = m["params"]?.object ?? [:]
        switch m["method"]?.string {
        case "initialize":
            let result: Value = .object([
                "protocolVersion": given["protocolVersion"] ?? .string("2025-06-18"),
                "capabilities": .object(["tools": .object([:])]),
                "serverInfo": .object(["name": .string("page"), "version": .string("1")]),
            ])
            return [.write(reply(request, id, result))]
        case "tools/list":
            let list: [Value] = ask.tools.map {
                .object(["name": .string($0.name), "description": .string($0.about), "inputSchema": $0.schema])
            }
            return [.write(reply(request, id, .object(["tools": .array(list)])))]
        case "tools/call":
            let input = given["arguments"] ?? .object([:])
            let call = ClaudeToolCall(name: given["name"]?.string ?? "", input: input, request: request, id: id)
            guard ask.tools.contains(where: { $0.name == call.name }) else {
                return [.write(claudeToolResult(call, .failure(ClaudeRefusal("not_found", "There is no such tool."))))]
            }
            return [.call(call)]
        default:
            return [.write(reply(request, id, .object([:])))]
        }
    }
}

/// What a function of the page gave, as the line the program reads. A failure is told to Claude, which goes on without it.
public func claudeToolResult(_ call: ClaudeToolCall, _ given: Result<String, ClaudeRefusal>) -> Data {
    var words: String
    var failed = false
    switch given {
    case .success(let text): words = text
    case .failure(let why): (words, failed) = ("Error: " + why.message, true)
    }
    if words.utf8.count > ClaudeLimits.toolBytes {
        (words, failed) = ("Error: that is too much text for one answer. Ask for less.", true)
    }
    let part: Value = .object(["type": .string("text"), "text": .string(words)])
    return reply(call.request, call.id, .object(["content": .array([part]), "isError": .bool(failed)]))
}

private func reply(_ request: Value, _ id: Value, _ result: Value) -> Data {
    let message: Value = .object(["jsonrpc": .string("2.0"), "id": id, "result": result])
    let response: Value = .object([
        "subtype": .string("success"), "request_id": request, "response": .object(["mcp_response": message]),
    ])
    return line(["type": .string("control_response"), "response": response])
}

private func line(_ o: Record) -> Data { ((try? JSONEncoder().encode(Value.object(o))) ?? Data()) + Data("\n".utf8) }
