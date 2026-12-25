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

    private func upload(_ id: Double, _ file: String, _ type: String, _ data: String) -> Value {
        .object([
            "v": .number(1), "id": .number(id), "op": .string("upload"), "file": .string(file),
            "name": .string("made up"), "type": .string(type), "data": .string(data),
        ])
    }

    // test_research_app_kept_files proves research_app_kept_files. The shared bridge cases hold the rest.
    func testAKeptFileComesBackAsItsBytesUnderAKindTheAppMayShow() {
        let h = host()
        XCTAssertNil(code(h.handle(upload(1, "fpicture0001", "image/png", "iVBORw0KGgo="))))
        XCTAssertEqual(h.file(id: "fpicture0001"), KeptFile(type: "image/png", data: Data(base64Encoded: "iVBORw0KGgo=")!))
        // a page of the web, or a kind the app does not know, comes back as plain bytes and is never shown as a page
        XCTAssertNil(code(h.handle(upload(2, "fwebpage0001", "text/html", "PGgxPng8L2gxPg=="))))
        XCTAssertEqual(h.file(id: "fwebpage0001")?.type, "application/octet-stream")
        XCTAssertNil(code(h.handle(upload(3, "funknown0001", "", "YQ=="))))
        XCTAssertEqual(h.file(id: "funknown0001")?.type, "application/octet-stream")
        // an id that names another place gives nothing
        for id in ["nothere00001", "../items/i1", "", "fpicture0001/x"] { XCTAssertNil(h.file(id: id), id) }
        XCTAssertEqual(try h.keptFiles(), 3)
    }

    func testAKeptFileIsSealedWithTheStoreAndOpensAgain() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("tk-files-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let path = folder.appendingPathComponent("s.sqlite").path
        do {
            let store = try SQLiteStore(path: path, cipher: TestCipher(word: 7))
            let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
            XCTAssertNil(code(h.handle(upload(1, "fsealed00001", "text/plain", "UXVpbGxmZWF0aGVy"))))
            try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        }
        let bytes = try Data(contentsOf: URL(fileURLWithPath: path))
        XCTAssertNil(bytes.range(of: Data("UXVpbGxmZWF0aGVy".utf8)))
        let again = BridgeHost(
            personId: "n1", personName: "Sample Person", store: try SQLiteStore(path: path, cipher: TestCipher(word: 7)))
        XCTAssertEqual(again.file(id: "fsealed00001")?.data, Data("Quillfeather".utf8))
    }

    func testAFileOverTheKeepLimitIsRefusedAndABackupSaysHowManyFilesItLeavesOut() throws {
        let h = host()
        let big = String(repeating: "A", count: fileKeepLimit / 3 * 4 + 8)
        XCTAssertEqual(code(h.handle(upload(1, "ftoobig00001", "text/plain", big))), "invalid_argument")
        XCTAssertEqual(try h.keptFiles(), 0)
        XCTAssertFalse(try h.backup(createdAt: "2026-12-25T00:00:00.000Z").line.contains("not in this file"))
        XCTAssertNil(code(h.handle(upload(2, "fpicture0001", "image/png", "iVBORw0KGgo="))))
        let made = try h.backup(createdAt: "2026-12-25T00:00:00.000Z")
        XCTAssertEqual(made.filesLeftOut, 1)
        XCTAssertTrue(made.line.contains("1 picture or file is kept on this device only, and not in this file."))
        XCTAssertFalse(made.text.contains("iVBORw0KGgo="))
    }
}
