// Dictation (packages/research/spec/64-native-apps.md, "Dictation"). Requirement research_app_dictation.
// The shared bridge cases hold what an app that cannot listen answers. Made-up words only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private func dictate(_ id: Double, _ what: String) -> Value {
    .object(["v": .number(1), "id": .number(id), "op": .string("dictate"), "do": .string(what)])
}

private func told(_ fields: Record) -> Value { .object(["dictation": .object(fields)]) }
private func ok(_ id: Double, _ more: Record = [:]) -> Value {
    .object(more.merging(["id": .number(id), "ok": .bool(true)]) { $1 })
}
private func code(_ answers: [Value]) -> String? { answers.first?.object?["error"]?.object?["code"]?.string }

final class DictationTests: XCTestCase {
    private func host() -> BridgeHost { BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore()) }

    // test_research_app_dictation proves research_app_dictation.
    func testThePageStartsAndStopsAndHearsOnlyWhileItAsked() {
        let h = host()
        var calls: [String] = []
        h.dictation.onStart = { calls.append("start") }
        h.dictation.onStop = { calls.append("stop") }
        XCTAssertEqual(h.handle(dictate(1, "can")), [ok(1, ["can": .bool(true)])])
        // nothing heard before the page asks reaches it
        XCTAssertEqual(h.dictation.heard(partial: "Made up"), [])
        XCTAssertEqual(h.handle(dictate(2, "start")), [ok(2), told(["state": .string("listening")])])
        XCTAssertEqual(h.dictation.heard(partial: "Made up"), [told(["partial": .string("Made up")])])
        // a second start while the app listens is refused, and the app is not asked twice
        XCTAssertEqual(code(h.handle(dictate(3, "start"))), "rate_limited")
        XCTAssertEqual(h.handle(dictate(4, "stop")), [ok(4), told(["state": .string("finishing")])])
        // what was heard before the stop still arrives, then the end
        XCTAssertEqual(h.dictation.heard(final: "Made up words."), [told(["final": .string("Made up words.")])])
        XCTAssertEqual(
            h.dictation.ended(reason: "stopped"), [told(["state": .string("idle"), "reason": .string("stopped")])])
        XCTAssertEqual(calls, ["start", "stop"])
        // after the end nothing more is told, and a stop is answered and asks the app nothing
        XCTAssertEqual(h.dictation.heard(final: "late"), [])
        XCTAssertEqual(h.dictation.ended(reason: "stopped"), [])
        XCTAssertEqual(h.handle(dictate(5, "stop")), [ok(5)])
        XCTAssertEqual(calls, ["start", "stop"])
    }

    func testAnEndTheAppGivesNoKnownReasonForIsAnError() {
        let h = host()
        h.dictation.onStart = {}
        _ = h.handle(dictate(1, "start"))
        XCTAssertEqual(
            h.dictation.ended(reason: "kAFAssistantErrorDomain 1110"),
            [told(["state": .string("idle"), "reason": .string("error")])])
        _ = h.handle(dictate(2, "start"))
        XCTAssertEqual(
            h.dictation.ended(reason: "not_granted"),
            [told(["state": .string("idle"), "reason": .string("not_granted")])])
    }

    func testHeardWordsAreCutAtTheLimit() {
        let h = host()
        h.dictation.onStart = {}
        _ = h.handle(dictate(1, "start"))
        let long = String(repeating: "a", count: dictationLimit + 50)
        XCTAssertEqual(h.dictation.heard(partial: long).first?.object?["dictation"]?.object?["partial"]?.string?.count, dictationLimit)
    }
}
