// Confirm in a native app, on made-up data. Only the app's own button makes something official. The shared bridge
// cases hold the held save and the press (BridgeCasesTests). These tests are the ones a case file cannot write.
// Spec section 81: test_research_app_native_confirm proves research_app_native_confirm.
import Foundation
import ThoughtKnotCore
import XCTest

private let home = "data/users/n1/rb/"
private let note: Record = [
    "topic": .string("t1"), "name": .string("Made up"), "status": .string("not checked"), "rev": .number(1),
]
private let official: Record = ["status": .string("official"), "verifiedAt": .string("2026-12-24"), "rev": .number(2)]

private func message(_ op: String, _ path: String, _ data: Record? = nil, id: Double = 1) -> Value {
    var m: Record = ["v": .number(1), "id": .number(id), "op": .string(op), "path": .string(path)]
    if let data { m["data"] = .object(data) }
    return .object(m)
}

private func code(_ answers: [Value]) -> String? {
    answers.first?.object?["error"]?.object?["code"]?.string
}

private func host() -> (BridgeHost, MemoryStore) {
    let store = MemoryStore()
    store.save(note, at: home + "items/i1")
    return (BridgeHost(personId: "n1", personName: "Sample Person", store: store), store)
}

final class ConfirmTests: XCTestCase {
    func testWithNoButtonToAskAPageCanNeverMakeSomethingOfficial() {
        let (h, store) = host()
        XCTAssertEqual(code(h.handle(message("update", home + "items/i1", official))), "permission_denied")
        let whole = note.merging(official) { $1 }
        XCTAssertEqual(code(h.handle(message("set", home + "items/i1", whole))), "permission_denied")
        XCTAssertEqual(code(h.handle(message("set", home + "items/i2", whole))), "permission_denied")
        let finding: Record = ["topic": .string("t1"), "text": .string("Is it so?"), "fstatus": .string("official")]
        XCTAssertEqual(code(h.handle(message("set", home + "questions/q1", finding))), "permission_denied")
        XCTAssertEqual(store.record(at: home + "items/i1"), note)
        XCTAssertNil(store.record(at: home + "items/i2"))
        XCTAssertNil(store.record(at: home + "questions/q1"))
        XCTAssertEqual(h.asks, [])
    }

    func testTheAskShowsTheRecordAsTheSaveWouldLeaveItAndTheCopyItWas() {
        let (h, _) = host()
        var asked: [ConfirmAsk] = []
        h.onAsk = { asked.append($0) }
        XCTAssertEqual(h.handle(message("update", home + "items/i1", official)), [])
        XCTAssertEqual(asked.count, 1)
        XCTAssertEqual(asked.first?.path, home + "items/i1")
        XCTAssertEqual(asked.first?.record, note.merging(official) { $1 })
        XCTAssertEqual(asked.first?.was, note)
        XCTAssertEqual(h.asks, asked)
    }

    func testNoMessageFromAPagePressesTheButton() {
        let (h, store) = host()
        h.onAsk = { _ in }
        XCTAssertEqual(h.handle(message("update", home + "items/i1", official)), [])
        let token = h.asks[0].token
        for op in ["confirm", "press", "approve"] {
            var m: Record = ["v": .number(1), "id": .number(9), "op": .string(op), "path": .string(home + "items/i1")]
            m["token"] = .number(Double(token))
            m["confirm"] = .bool(true)
            XCTAssertEqual(code(h.handle(.object(m))), "invalid_argument", op)
        }
        XCTAssertEqual(store.record(at: home + "items/i1"), note)
        XCTAssertEqual(h.asks.count, 1)
    }

    func testAPressIsUsedOnceAndAnUnknownOneDoesNothing() {
        let (h, store) = host()
        h.onAsk = { _ in }
        XCTAssertEqual(h.handle(message("update", home + "items/i1", official)), [])
        let token = h.asks[0].token
        XCTAssertEqual(h.press(token + 5, confirm: true), [])
        XCTAssertEqual(store.record(at: home + "items/i1"), note)
        XCTAssertNil(code(h.press(token, confirm: true)))
        XCTAssertEqual(store.record(at: home + "items/i1")?["status"], .string("official"))
        XCTAssertEqual(h.press(token, confirm: true), [])
        XCTAssertEqual(h.asks, [])
    }

    func testARecordDeletedOrPutBackSinceItWasShownIsNotConfirmed() {
        let (h, store) = host()
        h.onAsk = { _ in }
        XCTAssertEqual(h.handle(message("update", home + "items/i1", official)), [])
        XCTAssertNil(code(h.handle(message("delete", home + "items/i1", nil, id: 2))))
        XCTAssertEqual(code(h.press(h.asks[0].token, confirm: true)), "aborted")
        XCTAssertNil(store.record(at: home + "items/i1"))
        // a new record shown as new is not confirmed over one that appeared since
        let born = note.merging(["status": .string("official")]) { $1 }
        XCTAssertEqual(h.handle(message("set", home + "items/i3", born)), [])
        XCTAssertNil(code(h.handle(message("set", home + "items/i3", note, id: 3))))
        XCTAssertEqual(code(h.press(h.asks[0].token, confirm: true)), "aborted")
        XCTAssertEqual(store.record(at: home + "items/i3"), note)
    }

    func testAConfirmedSaveStillPassesEveryOtherCheck() {
        let (h, store) = host()
        h.onAsk = { _ in }
        // a record that fails the checks is refused at once and never reaches the button
        let bad = official.merging(["url": .string("javascript:alert(1)")]) { $1 }
        XCTAssertEqual(code(h.handle(message("update", home + "items/i1", bad))), "failed_precondition")
        XCTAssertEqual(code(h.handle(message("update", "data/users/n2/rb/items/i1", official))), "permission_denied")
        XCTAssertEqual(h.asks, [])
        XCTAssertEqual(store.record(at: home + "items/i1"), note)
    }

    func testAConfirmOnTheStoreOnTheDeviceIsKept() throws {
        let store = try SQLiteStore(path: ":memory:")
        try store.save(note, at: home + "items/i1")
        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        h.onAsk = { _ in }
        let update =
            #"{"v":1,"id":1,"op":"update","path":"data/users/n1/rb/items/i1","data":{"status":"official","rev":2}}"#
        XCTAssertEqual(h.handle(json: update), [])
        // the answer is JSON text, and the order of its keys is not fixed, so it is read back before it is compared
        let answers = h.press(json: h.asks[0].token, confirm: true)
        XCTAssertEqual(answers.count, 1)
        let read = try JSONDecoder().decode(Value.self, from: Data((answers.first ?? "").utf8))
        XCTAssertEqual(read, .object(["id": .number(1), "ok": .bool(true)]))
        XCTAssertEqual(try store.record(at: home + "items/i1")?["status"], .string("official"))
    }
}
