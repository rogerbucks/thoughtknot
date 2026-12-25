// A model on this Mac: which ones count, what it is given, and that a request meant for it never goes elsewhere.
// Spec section 81: test_research_app_local_ai proves research_app_local_ai.
import Foundation
import XCTest

@testable import ThoughtKnotCore

final class LocalModelTests: XCTestCase {
    private func request(_ more: Record = [:], words: String = "Hi") throws -> ClaudeAsk {
        let turn: Value = .object(["role": .string("user"), "content": .string(words)])
        return try ClaudeAsk(message: ["turns": .array([turn]), "model": .string("small:1b")].merging(more) { $1 })
    }

    private let list = """
        {"models": [
          {"name": "small:1b", "size": 1300000000, "details": {"family": "llama"}},
          {"name": "far:120b", "size": 1300000000, "remote_host": "https://example.org"},
          {"name": "far:7b", "size": 1300000000, "remote_model": "far"},
          {"name": "big:480b-cloud", "size": 1300000000},
          {"name": "thin:1t", "size": 384},
          {"name": "no-size:7b"},
          {"name": "nomic-embed-text:latest", "size": 270000000, "details": {"family": "nomic-bert"}}
        ]}
        """

    func testOnlyAModelThatRunsHereCounts() {
        XCTAssertEqual(LocalModel.names(Data(list.utf8)), ["small:1b"])
        XCTAssertEqual(LocalModel.names(Data("no list".utf8)), [])
        XCTAssertEqual(LocalModel.address.host, "127.0.0.1")
    }

    func testTheRoomAskedForHoldsTheWholeRequest() throws {
        func body(_ ask: ClaudeAsk) throws -> Record {
            try XCTUnwrap(JSONDecoder().decode(Value.self, from: LocalModel.body(ask, model: "small:1b")).object)
        }
        let short = try body(request(["json": .bool(true)]))
        XCTAssertEqual(short["options"], .object(["num_ctx": .number(8192)]))
        XCTAssertEqual(short["format"], .string("json"))
        XCTAssertNil(try body(request())["format"])
        let long = try body(request(words: String(repeating: "a", count: LocalModel.promptBytes)))
        XCTAssertEqual(long["options"], .object(["num_ctx": .number(32_768)]))
        XCTAssertThrowsError(try request(words: String(repeating: "a", count: LocalModel.promptBytes + 1))) {
            XCTAssertEqual(($0 as? ClaudeRefusal)?.code, "prompt_too_large")
        }
    }

    func testAnAnswerIsReadAndAFailureHasWords() throws {
        func read(_ status: Int, _ json: String) -> Result<ClaudeAnswer, ClaudeRefusal> {
            LocalModel.answer(status, Data(json.utf8))
        }
        let whole = #"{"message": {"content": "Made up"}, "done": true, "done_reason": "length"}"#
        XCTAssertEqual(try read(200, whole).get(), ClaudeAnswer(text: "Made up", truncated: true))
        for (status, json) in [
            (404, whole), (200, #"{"error": "no"}"#), (200, #"{"message": {"content": " "}, "done": true}"#), (200, ""),
        ] {
            guard case .failure(let why) = read(status, json) else { return XCTFail(json) }
            XCTAssertTrue(why.message.contains("this Mac"))
        }
    }
}

#if os(macOS) || os(Linux)
    #if canImport(FoundationNetworking)
        import FoundationNetworking
    #endif
    import ThoughtKnotClaude

    final class LocalModelsTests: XCTestCase {
        /// What was asked for, from any thread.
        private final class Log: @unchecked Sendable {
            private let lock = NSLock()
            private var kept: [String] = []
            func add(_ line: String) { lock.withLock { kept.append(line) } }
            var all: [String] { lock.withLock { kept } }
        }

        private func answer(_ list: String, _ log: Log) throws -> Result<ClaudeAnswer, ClaudeRefusal>? {
            let turn: Value = .object(["role": .string("user"), "content": .string("Hi")])
            let ask = try ClaudeAsk(message: ["turns": .array([turn]), "model": .string("small:1b")])
            let models = LocalModels { request, done in
                log.add(request.url?.absoluteString ?? "")
                let chat = #"{"message": {"content": "Made up"}, "done": true, "done_reason": "stop"}"#
                done((200, Data((request.httpMethod == "POST" ? chat : list).utf8)))
            }
            let over = expectation(description: "an answer")
            nonisolated(unsafe) var got: Result<ClaudeAnswer, ClaudeRefusal>?
            models.ask(ask) {
                got = $0
                over.fulfill()
            }
            wait(for: [over], timeout: 60)
            return got
        }

        func testARequestGoesOnlyToThisMacAndOnlyToAModelThatIsHere() throws {
            let here = Log()
            let list = #"{"models": [{"name": "small:1b", "size": 1300000000}]}"#
            XCTAssertEqual(try answer(list, here)?.get().text, "Made up")
            XCTAssertEqual(here.all, ["http://127.0.0.1:11434/api/tags", "http://127.0.0.1:11434/api/chat"])
            // the same name now stands for a model at a company, so nothing of the request is sent
            let away = Log()
            let moved = #"{"models": [{"name": "small:1b", "size": 1300000000, "remote_host": "https://example.org"}]}"#
            guard case .failure(let why)? = try answer(moved, away) else { return XCTFail("it was sent") }
            XCTAssertTrue(why.message.contains("small:1b does not answer on this Mac"))
            XCTAssertEqual(away.all, ["http://127.0.0.1:11434/api/tags"])
        }
    }
#endif
