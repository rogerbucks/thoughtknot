// Reads the shared bridge cases (packages/research/tests/fixtures/bridge-cases.json) directly, and runs the Swift core
// on each. The web page's test holds the browser stand-in to the same file.
import Foundation
import ThoughtKnotCore
import XCTest

private struct Step: Decodable {
    /// A message from the page, or nil when the step is a press of the app's own button.
    let send: Value?
    /// Confirm (true) or Cancel on the oldest waiting save.
    let press: Bool?
    /// Claude's answer to the oldest request that waits, or why there is none.
    let answer: Value?
    /// The oldest request's answer so far.
    let hear: String?
    /// A function of the page that Claude wants run for the oldest request.
    let run: Value?
    /// The person saved the file that waits (true), or closed the panel.
    let saved: Bool?
    let expect: [Value]
}

private struct BridgeCase: Decodable {
    let name: String
    let steps: [Step]
}

private struct Seed: Decodable {
    let path: String
    let data: Record
}

private struct Person: Decodable {
    let id: String
    let name: String
}

private struct BridgeCaseFile: Decodable {
    let person: Person
    let seed: [Seed]
    let cases: [BridgeCase]
}

private func loadBridgeCases() throws -> BridgeCaseFile {
    let file = repoRoot.appendingPathComponent("packages/research/tests/fixtures/bridge-cases.json")
    return try JSONDecoder().decode(BridgeCaseFile.self, from: Data(contentsOf: file))
}

/// What the app would bring back from Claude, as a case writes it.
private func claudeAnswer(_ v: Value) throws -> Result<ClaudeAnswer, ClaudeRefusal> {
    let o = v.object ?? [:]
    if let e = o["error"]?.object {
        return .failure(ClaudeRefusal(e["code"]?.string ?? "", e["message"]?.string ?? ""))
    }
    var sources: [ClaudeAnswer.Source] = []
    if case .array(let rows)? = o["sources"] {
        sources = rows.map { .init(url: $0.object?["url"]?.string ?? "", title: $0.object?["title"]?.string ?? "") }
    }
    let text = try XCTUnwrap(o["text"]?.string)
    return .success(ClaudeAnswer(text: text, truncated: o["truncated"] == .bool(true), sources: sources))
}

/// An answer with its error kept by code alone: each side words its own sentence.
private func byCode(_ v: Value) -> Value {
    guard var o = v.object, let e = o["error"]?.object else { return v }
    o["error"] = .object(["code": e["code"] ?? .null])
    return .object(o)
}

private let home = "data/users/n1/rb/"

private func host(_ seed: [Seed] = []) -> (BridgeHost, MemoryStore) {
    let store = MemoryStore()
    for s in seed { store.save(s.data, at: s.path) }
    return (BridgeHost(personId: "n1", personName: "Sample Person", store: store), store)
}

private func ask(_ op: String, _ path: String, _ data: Record? = nil) -> Value {
    var m: Record = ["v": .number(1), "id": .number(1), "op": .string(op), "path": .string(path)]
    if let data { m["data"] = .object(data) }
    return .object(m)
}

private func code(_ answers: [Value]) -> String? {
    answers.first?.object?["error"]?.object?["code"]?.string
}

private let note: Record = ["topic": .string("t1"), "name": .string("Made up"), "status": .string("not checked")]

final class BridgeCasesTests: XCTestCase {
    func testTheCoreGivesTheAnswersOfEveryBridgeCase() throws {
        let file = try loadBridgeCases()
        XCTAssertGreaterThanOrEqual(file.cases.count, 20, "the bridge cases were not read")
        XCTAssertEqual(file.person.id, "n1")
        XCTAssertTrue(file.cases.contains { $0.name.contains("stale") }, "the stale saves were not read")
        XCTAssertTrue(file.cases.contains { $0.steps.contains { $0.press != nil } }, "the Confirm cases were not read")
        // the store in memory and the store on the device must both give every answer
        let stores: [(String, () throws -> RecordStore)] = [
            ("memory", { MemoryStore() }), ("device", { try SQLiteStore(path: ":memory:") }),
        ]
        for (kind, make) in stores {
            for c in file.cases {
                let store = try make()
                for s in file.seed { try store.save(s.data, at: s.path) }
                let h = BridgeHost(personId: file.person.id, personName: file.person.name, store: store)
                h.onAsk = { _ in }
                var calls: [ClaudeCall] = []
                h.claude.onAsk = { calls.append($0) }
                var saves: [FileSave] = []
                h.files.onSave = { saves.append($0) }
                for (i, s) in c.steps.enumerated() {
                    let got: [Value]
                    if let send = s.send {
                        got = h.handle(send)
                    } else if let text = s.hear {
                        got = h.claude.hear(calls.first?.token ?? 1, text)
                    } else if let run = s.run?.object {
                        let name = try XCTUnwrap(run["name"]?.string)
                        got = h.claude.run(calls.first?.token ?? 1, name, run["input"] ?? .null) { _ in }
                    } else if let done = s.saved {
                        got = saves.isEmpty ? [] : h.files.saved(saves.removeFirst().token, done)
                    } else if let answer = s.answer {
                        // with no request waiting, a number nobody has asked under
                        let token = calls.isEmpty ? 1 : calls.removeFirst().token
                        got = h.claude.answer(token, try claudeAnswer(answer))
                    } else {
                        got = h.asks.first.map { h.press($0.token, confirm: s.press ?? false) } ?? []
                    }
                    XCTAssertEqual(got.map(byCode), s.expect, "\(kind): \(c.name), step \(i)")
                }
            }
        }
    }

    func testAPageCanSaveOnlyInThePersonsOwnData() {
        let (h, store) = host()
        for path in ["data/users/n2/rb/items/i1", "shared_items/i1", "items/i1", "presence/n2", "app/settings"] {
            XCTAssertEqual(code(h.handle(ask("set", path, note))), "permission_denied", path)
            XCTAssertEqual(code(h.handle(ask("delete", path))), "permission_denied", path)
            XCTAssertNil(store.record(at: path), path)
        }
        XCTAssertNil(code(h.handle(ask("set", "presence/n1", ["view": .string("overview")]))))
        XCTAssertNil(code(h.handle(ask("set", "data/users/n1/settings", ["zoom": .number(1)]))))
    }

    func testARecordThatFailsTheChecksIsRefusedAndNotKept() {
        let (h, store) = host()
        let bad: [(String, Record)] = [
            ("no workspace", ["name": .string("Loose")]),
            ("an unsafe link", note.merging(["url": .string("javascript:alert(1)")]) { $1 }),
            ("an unknown trust label", note.merging(["status": .string("certain")]) { $1 }),
            ("a name that is not text", note.merging(["name": .number(5)]) { $1 }),
        ]
        for (what, record) in bad {
            XCTAssertEqual(code(h.handle(ask("set", home + "items/i9", record))), "failed_precondition", what)
            XCTAssertNil(store.record(at: home + "items/i9"), what)
        }
        XCTAssertEqual(code(h.handle(ask("set", home + "items/bad id", note))), "failed_precondition")
        XCTAssertEqual(code(h.handle(ask("set", home + "items/i9"))), "failed_precondition", "no data")
        XCTAssertNil(code(h.handle(ask("set", home + "items/i9", note))))
        XCTAssertEqual(store.record(at: home + "items/i9"), note)
    }

    func testAnUpdateIsCheckedTooAndARefusedOneChangesNothing() {
        let (h, store) = host([Seed(path: home + "items/i1", data: note)])
        let answers = h.handle(ask("update", home + "items/i1", ["url": .string("http://plain.example")]))
        XCTAssertEqual(code(answers), "failed_precondition")
        XCTAssertEqual(answers.count, 1, "no listener is told of a refused save")
        XCTAssertEqual(store.record(at: home + "items/i1"), note)
    }

    func testARefusedSaveTellsNoListener() {
        let (h, _) = host()
        let watch: Value = .object([
            "v": .number(1), "op": .string("watch"), "watch": .number(1), "kind": .string("list"),
            "path": .string(home + "items"),
        ])
        XCTAssertEqual(h.handle(watch).count, 1)
        XCTAssertEqual(h.handle(ask("set", home + "items/i9", ["name": .string("Loose")])).count, 1)
        XCTAssertEqual(h.handle(ask("set", home + "items/i9", note)).count, 2)
    }

    func testWhatIsNotAMessageIsDropped() {
        let (h, _) = host()
        XCTAssertEqual(h.handle(.null), [])
        XCTAssertEqual(h.handle(.string("get")), [])
        XCTAssertEqual(h.handle(.object(["v": .number(1), "id": .number(1)])), [])
        XCTAssertEqual(h.handle(.object(["v": .number(1), "op": .string("get"), "path": .string("a/b")])), [])
        XCTAssertEqual(h.handle(.object(["v": .number(1), "op": .string("watch"), "path": .string("a")])), [])
    }

    func testAMessageAsJSONTextIsAnsweredAsJSONText() throws {
        let (h, _) = host([Seed(path: home + "items/i1", data: note)])
        let answers = h.handle(json: #"{"v":1,"id":4,"op":"get","path":"data/users/n1/rb/items/i1"}"#)
        XCTAssertEqual(answers.count, 1)
        let back = try JSONDecoder().decode(Value.self, from: Data(answers[0].utf8))
        XCTAssertEqual(back.object?["id"], .number(4))
        XCTAssertEqual(back.object?["doc"]?.object?["data"], .object(note))
        XCTAssertEqual(h.handle(json: "not a message"), [])
        XCTAssertEqual(h.handle(json: ""), [])
    }

    /// The Mac shell starts from the sample store. It is the store the bridge cases start from, so what the page
    /// meets in the shell is what the browser scenario met.
    func testTheSampleStoreIsTheOneTheBridgeCasesStartFrom() throws {
        let file = try loadBridgeCases()
        let sample = MemoryStore.sample(personId: file.person.id)
        XCTAssertFalse(file.seed.isEmpty)
        for s in file.seed { XCTAssertEqual(sample.record(at: s.path), s.data, s.path) }
        let collections = Set(file.seed.compactMap { $0.path.split(separator: "/").dropLast().joined(separator: "/") })
        XCTAssertEqual(collections.reduce(0) { $0 + sample.records(in: $1).count }, file.seed.count)
    }

    func testReadsOutsideOwnHomeAreRefused() {
        let (h, _) = host([
            Seed(path: "locks/n1", data: ["workspaces": .object([:])]),
            Seed(path: "data/users/other/rb/items/i1", data: note),
        ])
        XCTAssertEqual(code(h.handle(ask("get", "locks/n1"))), "permission_denied")
        XCTAssertEqual(code(h.handle(ask("get", "data/users/other/rb/items/i1"))), "permission_denied")
        XCTAssertEqual(code(h.handle(ask("list", "data/users/other/rb/items"))), "permission_denied")
        let watchOther: Value = .object([
            "v": .number(1), "id": .number(2), "op": .string("watch"), "watch": .number(9),
            "kind": .string("doc"), "path": .string("locks/n1"),
        ])
        XCTAssertEqual(code(h.handle(watchOther)), "permission_denied")
    }
}
