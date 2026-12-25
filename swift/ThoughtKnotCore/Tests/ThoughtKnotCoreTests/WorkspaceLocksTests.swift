// A key for one workspace (packages/research/spec/64-native-apps.md, "A key for one workspace").
// Requirement research_app_workspace_key. The cipher is the tests' own stand-in. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private let home = "data/users/n1/rb/"

private func message(_ op: String, _ path: String, _ data: Record? = nil) -> Value {
    var m: Record = ["v": .number(1), "id": .number(1), "op": .string(op), "path": .string(path)]
    if let data { m["data"] = .object(data) }
    return .object(m)
}

private func code(_ answers: [Value]) -> String? { answers.first?.object?["error"]?.object?["code"]?.string }

private func item(_ topic: String, _ name: String, rev: Double = 1) -> Record {
    ["topic": .string(topic), "kind": .string("term"), "ref": .string("T1"), "name": .string(name), "rev": .number(rev)]
}

final class WorkspaceLocksTests: XCTestCase {
    private let key = TestCipher(word: 9)

    /// Two workspaces: `t1` gets a key in most tests, `t2` never does.
    private func filled() throws -> (host: BridgeHost, inner: MemoryStore) {
        let inner = MemoryStore()
        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: inner)
        try h.store.save(["name": .string("Marblewick"), "rev": .number(1)], at: home + "topics/t1")
        try h.store.save(["name": .string("Open one"), "rev": .number(1)], at: home + "topics/t2")
        try h.store.save(item("t1", "Quillfeather"), at: home + "items/i1")
        try h.store.save(item("t2", "Plainweave"), at: home + "items/i2")
        try h.store.save(["topic": .string("t1"), "name": .string("Quillfeather plan")], at: home + "plans/p1")
        try h.store.save(
            ["inBin": .bool(true), "topic": .string("t1"), "c": .string("items"), "rid": .string("i0"),
             "data": .object(["name": .string("Quillfeather old")])], at: home + "bin/b1")
        try h.store.save(
            ["ver": .bool(true), "topic": .string("t1"), "c": .string("items"), "rid": .string("i1"),
             "data": .object(["name": .string("Quillfeather before")])], at: home + "versions/v1")
        return (h, inner)
    }

    /// Whether anything the inner store keeps says a word.
    private func keeps(_ inner: MemoryStore, _ word: String) throws -> Bool {
        for kind in restoredCollections + ["bin", "versions"] {
            for record in inner.records(in: home + kind).values {
                let text = String(decoding: try JSONEncoder().encode(Value.object(record)), as: UTF8.self)
                if text.contains(word) { return true }
            }
        }
        return false
    }

    // test_research_app_workspace_key proves research_app_workspace_key.
    func testAKeySealsEveryRecordOfItsWorkspaceAndNoOther() throws {
        let (h, inner) = try filled()
        XCTAssertEqual(try h.locks.state(of: "t1"), .noKey)
        XCTAssertEqual(try h.locks.add(key: key, to: "t1"), 4)
        XCTAssertEqual(try h.locks.state(of: "t1"), .open)
        XCTAssertEqual(try h.locks.state(of: "t2"), .noKey)
        XCTAssertFalse(try keeps(inner, "Quillfeather"), "a record of the keyed workspace is kept unsealed")
        XCTAssertTrue(try keeps(inner, "Plainweave"))
        // the workspace's own record is not sealed: a locked workspace shows its name
        XCTAssertEqual(inner.record(at: home + "topics/t1")?["name"], .string("Marblewick"))
        // while it is open everything reads as before, and a new save is sealed
        XCTAssertEqual(try h.store.record(at: home + "items/i1"), item("t1", "Quillfeather"))
        XCTAssertNil(code(h.handle(message("set", home + "items/i3", item("t1", "Quillfeather two")))))
        XCTAssertFalse(try keeps(inner, "Quillfeather"))
        XCTAssertEqual(try h.store.records(in: home + "items").count, 3)
        XCTAssertThrowsError(try h.locks.add(key: key, to: "t1"))
        XCTAssertThrowsError(try h.locks.add(key: key, to: "nosuch"))
    }

    func testALockedWorkspaceShowsItsNameAndNothingElse() throws {
        let (h, inner) = try filled()
        try h.locks.add(key: key, to: "t1")
        h.locks.lock("t1")
        XCTAssertEqual(try h.locks.state(of: "t1"), .locked)
        XCTAssertEqual(try h.store.records(in: home + "items").keys.sorted(), ["i2"])
        XCTAssertEqual(try h.store.records(in: home + "bin").count, 0)
        XCTAssertEqual(try h.store.records(in: home + "versions").count, 0)
        XCTAssertThrowsError(try h.store.record(at: home + "items/i1")) { XCTAssertTrue($0 is WorkspaceLocked) }
        XCTAssertEqual(code(h.handle(message("get", home + "items/i1"))), "unavailable")
        let topic = try XCTUnwrap(try h.store.record(at: home + "topics/t1"))
        XCTAssertEqual(topic["name"], .string("Marblewick"))
        XCTAssertEqual(topic["locked"], .bool(true))
        XCTAssertNil(try h.store.record(at: home + "topics/t2")?["locked"])
        // nothing of it can be changed, added or removed, and the store is as it was
        let before = inner.records(in: home + "items")
        XCTAssertEqual(code(h.handle(message("set", home + "items/i1", item("t1", "Other", rev: 2)))), "permission_denied")
        XCTAssertEqual(code(h.handle(message("set", home + "items/i1", item("t2", "Other", rev: 2)))), "permission_denied")
        XCTAssertEqual(code(h.handle(message("set", home + "items/i9", item("t1", "New")))), "permission_denied")
        XCTAssertNotNil(code(h.handle(message("delete", home + "items/i1"))))
        XCTAssertNotNil(code(h.handle(message("delete", home + "topics/t1"))))
        XCTAssertEqual(inner.records(in: home + "items"), before)
        XCTAssertNotNil(inner.record(at: home + "topics/t1"))
        // the word that it is locked is never kept with the workspace
        XCTAssertNil(code(h.handle(message("set", home + "topics/t1", topic.merging(["rev": .number(2)]) { $1 }))))
        XCTAssertNil(inner.record(at: home + "topics/t1")?["locked"])
    }

    func testOnlyItsOwnKeyUnlocksAWorkspaceAndListenersAreToldAgain() throws {
        let (h, _) = try filled()
        try h.locks.add(key: key, to: "t1")
        h.locks.lock("t1")
        let watch: Value = .object([
            "v": .number(1), "op": .string("watch"), "watch": .number(1), "kind": .string("list"),
            "path": .string(home + "items"),
        ])
        func ids(_ told: [Value]) -> [String] {
            guard case .array(let docs)? = told.first?.object?["docs"] else { return [] }
            return docs.compactMap { $0.object?["id"]?.string }
        }
        XCTAssertEqual(ids(h.handle(watch)), ["i2"])
        XCTAssertThrowsError(try h.locks.unlock("t1", with: TestCipher(word: 3))) {
            XCTAssertEqual($0 as? StoreLocked, StoreLocked(.otherKey))
        }
        XCTAssertEqual(try h.locks.state(of: "t1"), .locked)
        try h.locks.unlock("t1", with: key)
        XCTAssertEqual(ids(h.retell()), ["i1", "i2"])
        h.locks.lockAll()
        XCTAssertEqual(ids(h.retell()), ["i2"])
    }

    func testAPageCanNeitherWriteTheListOfKeysNorKeepARecordShapedLikeASealedOne() throws {
        let (h, inner) = try filled()
        try h.locks.add(key: key, to: "t1")
        XCTAssertNotNil(code(h.handle(message("set", "locks/n1/t2", ["key": .string("x"), "check": .string("eA==")]))))
        XCTAssertNotNil(code(h.handle(message("delete", "locks/n1/t1"))))
        XCTAssertEqual(try h.locks.keyed(), ["t1"])
        let forged = try XCTUnwrap(inner.record(at: home + "items/i1"))
        XCTAssertNotNil(code(h.handle(message("set", home + "items/i7", forged))))
        XCTAssertNil(inner.record(at: home + "items/i7"))
    }

    func testTakingTheKeyAwayKeepsEveryRecordAndNeedsTheWorkspaceOpen() throws {
        let (h, inner) = try filled()
        try h.locks.add(key: key, to: "t1")
        h.locks.lock("t1")
        XCTAssertThrowsError(try h.locks.removeKey(of: "t1"))
        try h.locks.unlock("t1", with: key)
        try h.locks.removeKey(of: "t1")
        XCTAssertEqual(try h.locks.state(of: "t1"), .noKey)
        XCTAssertEqual(inner.record(at: home + "items/i1"), item("t1", "Quillfeather"))
        XCTAssertEqual(inner.records(in: home + "bin").count, 1)
        XCTAssertTrue(try keeps(inner, "Quillfeather before"))
    }

    func testABackupHoldsALockedWorkspaceStillSealedAndARestoreKeepsItLocked() throws {
        let (h, _) = try filled()
        try h.locks.add(key: key, to: "t1")
        h.locks.lock("t1")
        let made = try h.backup(createdAt: "2026-12-25T00:00:00.000Z")
        XCTAssertEqual(made.sealedRows, 4)
        XCTAssertEqual(made.records, 3, "the two workspaces and the open one's record")
        XCTAssertFalse(made.text.contains("Quillfeather"))
        XCTAssertTrue(made.text.contains("Marblewick"))
        XCTAssertTrue(made.line.contains("It holds 4 records of workspaces with their own key, still locked."))
        // an open workspace's records are in the file the same way: never under another key
        try h.locks.unlock("t1", with: key)
        XCTAssertEqual(try h.backup(createdAt: "2026-12-25T00:00:00.000Z").text, made.text)

        let otherInner = MemoryStore()
        let other = BridgeHost(personId: "n1", personName: "Sample Person", store: otherInner)
        let offer = try other.offer(importOf: made.text, now: 1000)
        XCTAssertEqual(offer.sealed.add, 4)
        XCTAssertTrue(offer.lines.contains("4 records of workspaces with their own key will be added, still locked."))
        _ = try other.write(restore: offer)
        XCTAssertEqual(try other.locks.state(of: "t1"), .locked)
        XCTAssertFalse(try keeps(otherInner, "Quillfeather"))
        XCTAssertEqual(try other.store.records(in: home + "items").keys.sorted(), ["i2"])
        try other.locks.unlock("t1", with: key)
        XCTAssertEqual(try other.store.record(at: home + "items/i1"), item("t1", "Quillfeather"))
        XCTAssertEqual(try other.store.record(at: home + "versions/v1")?["rid"], .string("i1"))
        // offered again, nothing sealed is added
        let again = try other.offer(importOf: made.text, now: 2000)
        XCTAssertEqual([again.sealed.add, again.sealed.here], [0, 4])
    }

    func testARestoreNeverWritesOverASealedRecordAndLeavesOutAnotherKeysRecords() throws {
        let (h, _) = try filled()
        try h.locks.add(key: key, to: "t1")
        let made = try h.backup(createdAt: "2026-12-25T00:00:00.000Z")
        // the record changes here after the backup: the copy here is kept
        XCTAssertNil(code(h.handle(message("set", home + "items/i1", item("t1", "Quillfeather newer", rev: 2)))))
        h.locks.lock("t1")
        let offer = try h.offer(importOf: made.text, now: 1000)
        XCTAssertEqual([offer.sealed.add, offer.sealed.here, offer.sealed.kept], [0, 3, 1])
        _ = try h.write(restore: offer)
        try h.locks.unlock("t1", with: key)
        XCTAssertEqual(try h.store.record(at: home + "items/i1")?["name"], .string("Quillfeather newer"))

        // the same workspace with another key on another device: none of the file's sealed records goes in
        let (far, farInner) = try filled()
        try far.locks.add(key: TestCipher(word: 4), to: "t1")
        let before = farInner.records(in: home + "items")
        let farOffer = try far.offer(importOf: made.text, now: 1000)
        XCTAssertEqual([farOffer.sealed.add, farOffer.sealed.otherKey], [0, 4])
        _ = try far.write(restore: farOffer)
        XCTAssertEqual(farInner.records(in: home + "items"), before)
    }

    func testASealedRowTheAppCouldNotHaveWrittenIsLeftOut() throws {
        let (h, inner) = try filled()
        try h.locks.add(key: key, to: "t1")
        let sealed = try XCTUnwrap(inner.record(at: home + "items/i1"))
        let lock = try XCTUnwrap(inner.record(at: "locks/n1/t1"))
        func row(_ c: String, _ id: String, _ data: Record) -> Value {
            .object(["c": .string(c), "id": .string(id), "data": .object(data)])
        }
        let rows: [Value] = [
            row("items", "i1", sealed), row("items", "i1", sealed), row("topics", "t9", sealed),
            row("items", "../x", sealed), row("items", "i5", item("t1", "plain")),
            row("items", "i6", sealed.merging(["key": .string("another")]) { $1 }),
            row("items", "i7", sealed.merging(["sealedFor": .string("t7")]) { $1 }),
        ]
        let file: Record = [
            "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string("n1"),
            "collections": .object([:]), "sealed": .array(rows),
            "locks": .array([.object(["id": .string("t1"), "data": .object(lock)])]),
        ]
        let text = String(decoding: try JSONEncoder().encode(Value.object(file)), as: UTF8.self)
        let other = BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore())
        let offer = try other.offer(importOf: text, now: 1000)
        XCTAssertEqual([offer.sealed.add, offer.sealed.bad], [1, 6])
    }

    func testAKeyOverAStoreFileLeavesNoWordOfTheWorkspaceInTheFile() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("tk-locks-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let store = try SQLiteStore(path: folder.appendingPathComponent("s.sqlite").path)
        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        try h.store.save(["name": .string("Marblewick"), "rev": .number(1)], at: home + "topics/t1")
        try h.store.save(item("t1", "Quillfeather"), at: home + "items/i1")
        try h.locks.add(key: key, to: "t1")
        try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        for name in try FileManager.default.contentsOfDirectory(atPath: folder.path) {
            let bytes = try Data(contentsOf: folder.appendingPathComponent(name))
            XCTAssertNil(bytes.range(of: Data("Quillfeather".utf8)), "\(name) still holds the plain record")
        }
        // opened again, the workspace is locked until its key is given
        let again = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        XCTAssertEqual(try again.locks.state(of: "t1"), .locked)
        try again.locks.unlock("t1", with: key)
        XCTAssertEqual(try again.store.record(at: home + "items/i1"), item("t1", "Quillfeather"))
    }
}
