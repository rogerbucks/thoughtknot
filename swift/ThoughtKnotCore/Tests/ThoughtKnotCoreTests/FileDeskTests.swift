// Files the page hands to the person, and the microphone (packages/research/spec/64-native-apps.md, "Files and the
// microphone"). Requirement research_app_native_files. The shared bridge cases hold the rest. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private func save(_ id: Double, _ name: String, _ data: String) -> Value {
    .object(["v": .number(1), "id": .number(id), "op": .string("save"), "name": .string(name), "data": .string(data)])
}

private func code(_ answers: [Value]) -> String? { answers.first?.object?["error"]?.object?["code"]?.string }

final class FileDeskTests: XCTestCase {
    private func host() -> BridgeHost { BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore()) }

    func testAnAppThatShowsNoPanelSavesNoFile() {
        XCTAssertEqual(code(host().handle(save(1, "a.txt", "YQ=="))), "capability_disabled")
    }

    func testTheAppIsHandedTheNameAndTheBytesAndThePageIsToldOnce() {
        let h = host()
        var got: [FileSave] = []
        h.files.onSave = { got.append($0) }
        XCTAssertEqual(h.handle(save(7, "Notes export.md", "SMOpbGxv")), [])
        XCTAssertEqual(got.map(\.name), ["Notes export.md"])
        XCTAssertEqual(got.first?.data, Data("H\u{e9}llo".utf8))
        let told = h.files.saved(got[0].token, true)
        XCTAssertEqual(told, [.object(["id": .number(7), "ok": .bool(true), "status": .string("saved")])])
        // a second answer for the same file tells the page nothing
        XCTAssertEqual(h.files.saved(got[0].token, false), [])
        XCTAssertEqual(h.files.saved(99, true), [])
    }

    func testAFileOverTheLimitIsRefusedBeforeItIsDecoded() {
        let h = host()
        var got = 0
        h.files.onSave = { _ in got += 1 }
        let big = String(repeating: "A", count: fileSaveLimit / 3 * 4 + 8)
        XCTAssertEqual(code(h.handle(save(1, "big.bin", big))), "invalid_argument")
        XCTAssertEqual(got, 0)
    }

    func testAFileNameIsANameAndNothingMore() {
        for name in ["Notes.md", "a b (2).zip", "r\u{e9}sum\u{e9}.pdf", "no-extension"] { XCTAssertTrue(isFileName(name), name) }
        let bad = ["", ".env", "../x", "a/b", "a\\b", "C:x", "tab\there", String(repeating: "n", count: 201)]
        for name in bad { XCTAssertFalse(isFileName(name), name) }
    }

    func testTheMicrophoneIsWhatTheAppSaysAndNothingItDoesNotKnow() {
        let h = host()
        let ask: Value = .object(["v": .number(1), "id": .number(1), "op": .string("mic")])
        func state() -> Value? { h.handle(ask).first?.object?["state"] }
        XCTAssertEqual(state(), .string("unavailable"))
        for (said, told) in [("granted", "granted"), ("prompt", "prompt"), ("denied", "denied"), ("always", "unavailable")] {
            h.files.onMic = { said }
            XCTAssertEqual(state(), .string(told))
        }
    }
}
