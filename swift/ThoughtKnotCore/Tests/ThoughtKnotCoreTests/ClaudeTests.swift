// Claude's help in the Mac app: what is put to Claude Code, how its answer is read, and that it is asked only on a
// Claude plan. A small script stands in for the program. No test here reaches Claude.
// Spec section 81: test_research_app_mac_claude proves research_app_mac_claude.
// test_research_app_mac_claude_plan proves research_app_mac_claude_plan.
// test_research_app_mac_claude_tools proves research_app_mac_claude_tools.
import Foundation
import ThoughtKnotClaude
import ThoughtKnotCore
import XCTest

private func request(_ text: String, _ more: Record = [:]) throws -> ClaudeAsk {
    let turn: Value = .object(["role": .string("user"), "content": .string(text)])
    return try ClaudeAsk(message: more.merging(["turns": .array([turn])]) { $1 })
}

private func lines(_ rows: String...) -> Data { Data(rows.joined(separator: "\n").utf8) }

private func code(_ r: Result<ClaudeAnswer, ClaudeRefusal>) -> String? {
    if case .failure(let why) = r { return why.code }
    return nil
}

final class ClaudeTests: XCTestCase {
    func testARequestIsNeverAmongTheWordsOfTheCommandAndGivesClaudeNoTools() throws {
        let ask = try request("A private note", ["tier": .string("complex")])
        XCTAssertFalse(ask.arguments.contains { $0.contains("private note") })
        XCTAssertTrue(String(decoding: try ask.input(), as: UTF8.self).contains("A private note"))
        let at = try XCTUnwrap(ask.arguments.firstIndex(of: "--tools"))
        XCTAssertEqual(ask.arguments[at + 1], "")
        XCTAssertFalse(ask.arguments.contains("--allowedTools"))
        for word in ["--safe-mode", "--restricted", "--strict-mcp-config", "--no-session-persistence"] {
            XCTAssertTrue(ask.arguments.contains(word), word)
        }
        XCTAssertEqual(ask.arguments.last, "opus")
        let web = try request("Look it up", ["web": .bool(true)]).arguments
        XCTAssertEqual(web[try XCTUnwrap(web.firstIndex(of: "--tools")) + 1], "WebSearch")
    }

    func testTheRequestIsOneLineWithItsPicturesFirst() throws {
        let picture: Value = .object(["type": .string("image/png"), "data": .string("AAAA")])
        let data = try request("Two\nlines", ["images": .array([picture])]).input()
        XCTAssertEqual(data.filter { $0 == UInt8(ascii: "\n") }.count, 1)
        let row = try JSONDecoder().decode(Value.self, from: data).object
        guard case .array(let parts)? = row?["message"]?.object?["content"] else { return XCTFail("no content") }
        XCTAssertEqual(parts.map { $0.object?["type"]?.string }, ["image", "text"])
        XCTAssertEqual(parts[1].object?["text"], .string("Two\nlines"))
    }

    func testAConversationIsWrittenOutWithItsSpeakers() throws {
        func turn(_ role: String, _ text: String) -> Value {
            .object(["role": .string(role), "content": .string(text)])
        }
        let ask = try ClaudeAsk(message: [
            "turns": .array([
                turn("user", "Rules"), turn("user", "One"), turn("assistant", "Two"), turn("user", "Three"),
            ])
        ])
        XCTAssertTrue(ask.prompt.hasSuffix("[Person]\nRules\n\nOne\n\n[Claude]\nTwo\n\n[Person]\nThree"))
    }

    func testTooMuchTextIsRefused() {
        XCTAssertThrowsError(try request(String(repeating: "é", count: 131_073))) {
            XCTAssertEqual(($0 as? ClaudeRefusal)?.code, "prompt_too_large")
        }
        XCTAssertNoThrow(try request(String(repeating: "é", count: 131_072)))
    }

    func testTheAnswerIsReadFromTheLastLineWithItsSources() throws {
        let found =
            #"Links: [{\"title\":\"A page\",\"url\":\"https://example.org/a\"},{\"title\":\"\",\"url\":\"http://no.example\"}]"#
        let out = lines(
            #"{"type":"system","subtype":"init"}"#, "not JSON",
            #"{"type":"user","message":{"content":[{"type":"tool_result","content":"Results\n\n"# + found + #"\n"}]}}"#,
            #"{"type":"assistant","message":{"content":[{"type":"text","text":"Part"}]}}"#,
            #"{"type":"result","subtype":"success","is_error":false,"result":"The answer","stop_reason":"end_turn"}"#)
        let answer = try readClaudeOutput(out).get()
        XCTAssertEqual(
            answer, ClaudeAnswer(text: "The answer", sources: [.init(url: "https://example.org/a", title: "A page")]))
        let cut = lines(
            #"{"type":"result","subtype":"success","is_error":false,"result":"Cut","stop_reason":"max_tokens"}"#)
        XCTAssertTrue(try readClaudeOutput(cut).get().truncated)
    }

    func testAFailureIsNeverReadAsAnAnswer() {
        func failed(_ error: String) -> Data {
            lines(
                #"{"type":"assistant","error":"\#(error)","message":{"content":[]}}"#,
                #"{"type":"result","subtype":"success","is_error":true,"result":"Not logged in"}"#)
        }
        XCTAssertEqual(code(readClaudeOutput(failed("authentication_failed"))), "session_expired")
        XCTAssertEqual(code(readClaudeOutput(failed("rate_limit"))), "usage_limit")
        XCTAssertEqual(code(readClaudeOutput(failed("server_error"))), "upstream_error")
        XCTAssertEqual(code(readClaudeOutput(failed("something new"))), "upstream_error")
        XCTAssertEqual(code(readClaudeOutput(Data())), "upstream_error")
        XCTAssertEqual(
            code(readClaudeOutput(lines(#"{"type":"result","subtype":"error_max_turns"}"#))), "upstream_error")
        let empty = #"{"type":"result","subtype":"success","is_error":false,"result":" "}"#
        XCTAssertEqual(code(readClaudeOutput(lines(empty))), "empty_completion")
        let no = #"{"type":"result","subtype":"success","is_error":false,"result":"","stop_reason":"refusal"}"#
        XCTAssertEqual(code(readClaudeOutput(lines(no))), "refused")
    }

    /// What Claude Code prints when it is asked how much of the plan is used.
    private func used(credits: Bool, _ limits: String) -> Data {
        lines(
            #"{"type":"system","subtype":"init"}"#,
            #"{"type":"control_response","response":{"subtype":"success","request_id":"usage","response":{"rate_limits":"#
                + #"{"limits":[\#(limits)],"extra_usage":{"is_enabled":\#(credits)}}}}}"#)
    }

    func testARequestThatCreditsWouldPayForIsStopped() {
        let full = #"{"kind":"session","percent":100,"scope":null}"#
        let half = #"{"kind":"weekly_all","percent":50}"#
        let opus = #"{"kind":"weekly_scoped","percent":100,"scope":{"model":{"display_name":"Opus"}}}"#
        XCTAssertEqual(checkClaudeUsage(used(credits: true, half + "," + full), tier: "default")?.code, "usage_limit")
        XCTAssertNil(checkClaudeUsage(used(credits: true, half), tier: "default"))
        // with credits off Claude itself stops at the limit, and nothing is charged
        XCTAssertNil(checkClaudeUsage(used(credits: false, full), tier: "default"))
        // a limit on one model holds back that model alone
        XCTAssertEqual(checkClaudeUsage(used(credits: true, opus), tier: "complex")?.code, "usage_limit")
        XCTAssertNil(checkClaudeUsage(used(credits: true, opus), tier: "default"))
        // it could not say
        let silent = #"{"type":"control_response","response":{"response":{"rate_limits":null}}}"#
        XCTAssertNil(checkClaudeUsage(lines(silent), tier: "default"))
        XCTAssertNil(checkClaudeUsage(Data(), tier: "default"))
    }

    func testAnAnswerSaysWhenCreditsPaidForIt() throws {
        func answer(_ info: String) throws -> ClaudeAnswer {
            try readClaudeOutput(
                lines(
                    #"{"type":"rate_limit_event","rate_limit_info":{\#(info)}}"#,
                    #"{"type":"result","subtype":"success","is_error":false,"result":"Hi"}"#)
            ).get()
        }
        let paid = try answer(#""status":"allowed","resetsAt":1798243200,"overageInUse":true"#)
        XCTAssertEqual(paid.pastPlanUntil, Date(timeIntervalSince1970: 1_798_243_200))
        XCTAssertNotNil(try answer(#""isUsingOverage":true"#).pastPlanUntil)
        XCTAssertNil(
            try answer(#""status":"allowed_warning","overageEnabled":true,"overageInUse":false"#).pastPlanUntil)
    }

    private func tool(_ name: String) -> Value {
        .object(["name": .string(name), "description": .string("Made up")])
    }

    func testClaudeIsOfferedTheFunctionsOfThePageAndNoOthers() throws {
        let ask = try request("Look", ["tools": .array([tool("get_board")])])
        XCTAssertEqual(ask.arguments[try XCTUnwrap(ask.arguments.firstIndex(of: "--tools")) + 1], "")
        XCTAssertEqual(ask.arguments[try XCTUnwrap(ask.arguments.firstIndex(of: "--allowedTools")) + 1], "mcp__page__*")
        XCTAssertFalse(try request("Look").arguments.contains("--mcp-config"))
        let talk = ClaudeTalk(ask)
        func says(_ method: String, _ params: String = "{}") -> [ClaudeTalk.Step] {
            let m = #"{"jsonrpc":"2.0","id":2,"method":"\#(method)","params":\#(params)}"#
            let row =
                #"{"type":"control_request","request_id":"r","request":{"subtype":"mcp_message","message":\#(m)}}"#
            return talk.read(Data(row.utf8))
        }
        guard case .write(let list)? = says("tools/list").first else { return XCTFail("no list") }
        XCTAssertTrue(String(decoding: list, as: UTF8.self).contains("get_board"))
        guard case .call(let call)? = says("tools/call", #"{"name":"get_board","arguments":{"a":1}}"#).first
        else { return XCTFail("no call") }
        XCTAssertEqual(call.input, .object(["a": .number(1)]))
        // a function that was not offered is never run
        guard case .write? = says("tools/call", #"{"name":"Bash","arguments":{}}"#).first else { return XCTFail("ran") }
        // nor is anything else the program may ask of the app that started it
        let other = #"{"type":"control_request","request_id":"p","request":{"subtype":"can_use_tool"}}"#
        guard case .write(let no)? = talk.read(Data(other.utf8)).first else { return XCTFail("no answer") }
        XCTAssertTrue(String(decoding: no, as: UTF8.self).contains(#""error""#))
        let much = claudeToolResult(call, .success(String(repeating: "a", count: ClaudeLimits.toolBytes + 1)))
        XCTAssertLessThan(much.count, 1000)
        XCTAssertTrue(String(decoding: much, as: UTF8.self).contains(#""isError":true"#))
    }

    func testAnAnswerIsHeardAsItIsWrittenAcrossRounds() throws {
        let talk = ClaudeTalk(try request("Look", ["tools": .array([tool("t")]), "live": .bool(true)]))
        func hear(_ event: String) -> [ClaudeTalk.Step] {
            talk.read(Data(#"{"type":"stream_event","event":\#(event)}"#.utf8))
        }
        func words(_ text: String) -> String {
            #"{"type":"content_block_delta","delta":{"type":"text_delta","text":"\#(text)"}}"#
        }
        XCTAssertEqual(hear(#"{"type":"message_start"}"#), [])
        XCTAssertEqual(hear(words("Let me")), [.text("Let me")])
        XCTAssertEqual(hear(words(" look.")), [.text("Let me look.")])
        XCTAssertEqual(hear(#"{"type":"message_start"}"#), [])
        XCTAssertEqual(hear(words("Done.")), [.text("Let me look.\n\nDone.")])
        let end = #"{"type":"result","subtype":"success","is_error":false,"result":"Done."}"#
        XCTAssertEqual(talk.read(Data(end.utf8)), [.ended])
        XCTAssertEqual(try talk.answer.get().text, "Let me look.\n\nDone.")
    }

    func testAPageThatIsGoneEndsTheFunctionsItWasRunning() throws {
        let host = BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore())
        var token = 0
        host.claude.onAsk = { token = $0.token }
        let turn: Value = .object(["role": .string("user"), "content": .string("Hi")])
        func send(_ m: Record) { _ = host.handle(.object(m.merging(["v": .number(1)]) { $1 })) }
        let ask: Record = ["id": .number(1), "op": .string("ask"), "turns": .array([turn])]
        var got: [Result<String, ClaudeRefusal>] = []
        send(ask)
        XCTAssertEqual(host.claude.run(token, "t", .null) { got.append($0) }.count, 1)
        send(["op": .string("tool"), "run": .number(1), "result": .string("One")])
        send(["op": .string("tool"), "run": .number(1), "result": .string("Twice")])
        XCTAssertEqual(got.map { try? $0.get() }, ["One"])
        _ = host.claude.run(token, "t", .null) { got.append($0) }
        send(["id": .number(2), "op": .string("claude")])
        XCTAssertEqual(host.claude.run(token, "t", .null) { got.append($0) }, [])
        XCTAssertEqual(
            got.dropFirst().map { r in if case .failure(let e) = r { e.code } else { "" } }, ["cancelled", "cancelled"])
    }

    func testAnAppWithNobodyToAskSaysSoAndARequestIsAnsweredOnce() throws {
        let host = BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore())
        func message(_ op: String) -> Value {
            let turn: Value = .object(["role": .string("user"), "content": .string("Hi")])
            return .object(["v": .number(1), "id": .number(1), "op": .string(op), "turns": .array([turn])])
        }
        XCTAssertEqual(host.handle(message("claude")).first?.object?["limits"], .null)
        let refused = host.handle(message("ask")).first?.object?["error"]?.object
        XCTAssertEqual(refused?["code"], .string("capability_disabled"))
        var calls: [ClaudeCall] = []
        host.claude.onAsk = { calls.append($0) }
        XCTAssertEqual(host.handle(message("ask")), [])
        let token = try XCTUnwrap(calls.first).token
        XCTAssertEqual(host.claude.answer(token, .success(ClaudeAnswer(text: "Yes"))).count, 1)
        XCTAssertEqual(host.claude.answer(token, .success(ClaudeAnswer(text: "Again"))), [])
    }
}

#if os(macOS) || os(Linux)
    /// The program that asks Claude, with a script in its place.
    final class ClaudeCodeTests: XCTestCase {
        private var home = URL(fileURLWithPath: "/")

        override func setUpWithError() throws {
            home = FileManager.default.temporaryDirectory.appendingPathComponent("claude-test-\(UUID().uuidString)")
            try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        }

        override func tearDownWithError() throws { try FileManager.default.removeItem(at: home) }

        /// A stand-in: `status` is what it prints for `auth status`, and `body` is what it does with a request.
        /// `usage` is what it prints when asked how much of the plan is used, a call that gives Claude no frame.
        private func standIn(status: String, usage: String = "", _ body: String) throws -> String {
            let file = home.appendingPathComponent("claude")
            let script =
                "#!/bin/sh\nif [ \"$1\" = auth ]; then echo '\(status)'; exit 0; fi\n"
                + "case \"$*\" in *--system-prompt*) ;; *) echo '\(usage)'; exit 0;; esac\n\(body)\n"
            try script.write(to: file, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: file.path)
            return file.path
        }

        private func ask(_ places: [String], _ text: String = "Hello", limit: TimeInterval = 60) throws
            -> Result<ClaudeAnswer, ClaudeRefusal>
        {
            try ask(ClaudeCode(home: home.path, places: places, limit: limit), text)
        }

        private func ask(_ claude: ClaudeCode, _ text: String) throws -> Result<ClaudeAnswer, ClaudeRefusal> {
            final class Box: @unchecked Sendable { var got: Result<ClaudeAnswer, ClaudeRefusal>? }
            let box = Box()
            let done = expectation(description: "an answer")
            claude.ask(try request(text)) {
                box.got = $0
                done.fulfill()
            }
            wait(for: [done], timeout: 90)
            return try XCTUnwrap(box.got)
        }

        private let plan = #"{"loggedIn":true,"authMethod":"claude.ai"}"#
        private let answered = #"{"type":"result","subtype":"success","is_error":false,"result":"Made up"}"#

        func testARequestGoesInByTheInputAndTheAnswerComesBack() throws {
            // it answers only when the whole request arrived, in a folder with nothing in it, and with no key to pay by
            setenv("ANTHROPIC_API_KEY", "made-up", 1)
            defer { unsetenv("ANTHROPIC_API_KEY") }
            let program = try standIn(
                status: plan,
                """
                [ -z "$ANTHROPIC_API_KEY" ] || exit 1
                [ -z "$(ls -A)" ] || exit 1
                [ "$(wc -c)" -gt 200000 ] && echo '\(answered)'
                """)
            XCTAssertEqual(
                try ask([home.path + "/none", program], String(repeating: "a", count: 200_000)).get().text, "Made up")
        }

        func testNothingIsSentWithoutAClaudePlan() throws {
            let sent = home.appendingPathComponent("sent").path
            for (status, expected) in [
                (#"{"loggedIn":false,"authMethod":"none"}"#, "session_expired"),
                (#"{"loggedIn":true,"authMethod":"api_key"}"#, "sampling_disabled"),
                (#"{"loggedIn":true,"authMethod":"third_party"}"#, "sampling_disabled"),
                ("what is this", "session_expired"),
            ] {
                let program = try standIn(status: status, "touch '\(sent)'; echo '\(answered)'")
                XCTAssertEqual(code(try ask([program])), expected, status)
                XCTAssertFalse(FileManager.default.fileExists(atPath: sent), status)
            }
        }

        func testNothingIsSentOnceCreditsWouldPay() throws {
            let sent = home.appendingPathComponent("sent").path
            let usage =
                #"{"type":"control_response","response":{"response":{"rate_limits":{"limits":[{"percent":100}],"#
                + #""extra_usage":{"is_enabled":true}}}}}"#
            let full = try standIn(status: plan, usage: usage, "touch '\(sent)'; echo '\(answered)'")
            XCTAssertEqual(code(try ask([full])), "usage_limit")
            XCTAssertFalse(FileManager.default.fileExists(atPath: sent))
        }

        func testAfterAnAnswerThatCreditsPaidForNothingMoreIsSent() throws {
            let sent = home.appendingPathComponent("sent").path
            let later = Int(Date().timeIntervalSince1970) + 3600
            let event = #"{"type":"rate_limit_event","rate_limit_info":{"overageInUse":true,"resetsAt":\#(later)}}"#
            let program = try standIn(status: plan, "echo x >> '\(sent)'; echo '\(event)'; echo '\(answered)'")
            let claude = ClaudeCode(home: home.path, places: [program])
            XCTAssertNotNil(try ask(claude, "One").get().pastPlanUntil)
            XCTAssertEqual(code(try ask(claude, "Two")), "usage_limit")
            XCTAssertEqual(try String(contentsOfFile: sent, encoding: .utf8), "x\n")
        }

        func testAFunctionOfThePageRunsWhileTheProgramWaits() throws {
            let call =
                #"{"type":"control_request","request_id":"r","request":{"subtype":"mcp_message","message":"#
                + #"{"id":2,"method":"tools/call","params":{"name":"t","arguments":{}}}}}"#
            let program = try standIn(
                status: plan,
                """
                read request
                echo '\(call)'
                read result
                case "$result" in *"One note"*) echo '\(answered)';; esac
                cat > /dev/null
                """)
            let turn: Value = .object(["role": .string("user"), "content": .string("Hi")])
            let tool: Value = .object(["name": .string("t"), "description": .string("Made up")])
            let ask = try ClaudeAsk(message: ["turns": .array([turn]), "tools": .array([tool])])
            let done = expectation(description: "an answer")
            ClaudeCode(home: home.path, places: [program], limit: 60).ask(ask) { news in
                if case .run(let call, let give) = news, call.name == "t" { give(.success("One note")) }
            } done: { answer in
                XCTAssertEqual(try? answer.get().text, "Made up")
                done.fulfill()
            }
            wait(for: [done], timeout: 90)
        }

        func testAMissingProgramAnEarlyEndAndALongWaitAreErrors() throws {
            XCTAssertEqual(code(try ask([home.path + "/none"])), "sampling_disabled")
            // it ends without reading a request too long to fit in the pipe
            let early = try standIn(status: plan, "exit 1")
            XCTAssertEqual(code(try ask([early], String(repeating: "a", count: 200_000))), "upstream_error")
            // it would never answer, so only the limit ends it
            let never = try standIn(status: plan, "exec tail -f /dev/null")
            XCTAssertEqual(code(try ask([never], limit: 1)), "upstream_error")
        }
    }
#endif
