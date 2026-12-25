// A backup file written from the store on the device (packages/research/spec/64-native-apps.md, "A backup from the
// app"). Requirement research_app_backup_export. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private let me = "person-7f3a"
private let home = "data/users/person-7f3a/rb/"

/// A store with records of an early kind and a later kind, a deleted record and an earlier version.
private func filled() throws -> MemoryStore {
    let store = MemoryStore()
    let item: Record = [
        "topic": .string("t1"), "name": .string("Alpha"), "status": .string("official"), "verifiedAt": .number(700),
        "verifiedBy": .string(me), "rev": .number(4), "updatedAt": .number(900),
    ]
    try store.save(["name": .string("Sample"), "rev": .number(1)], at: home + "topics/t1")
    try store.save(item, at: home + "items/i1")
    try store.save(["topic": .string("t1"), "name": .string("Beta"), "rev": .number(1)], at: home + "items/i2")
    try store.save(["topic": .string("t1"), "page": .string("pg1"), "rev": .number(2)], at: home + "placements/pl1")
    let gone: Record = ["topic": .string("t1"), "name": .string("Gone"), "rev": .number(2), "updatedAt": .number(500)]
    try store.save(
        [
            "inBin": .bool(true), "batch": .string("b1"), "label": .string("Gone"), "at": .number(900),
            "by": .string(me), "src": .string("you"), "c": .string("items"), "rid": .string("i9"),
            "home": .string("p"), "topic": .string("t1"), "topicName": .string("Sample"), "data": .object(gone),
        ], at: home + "bin/b1.items~i9")
    try store.save(
        [
            "ver": .bool(true), "key": .string("items~i1"), "c": .string("items"), "rid": .string("i1"),
            "topic": .string("t1"), "rev": .number(3), "at": .number(800), "by": .string(me), "src": .string("you"),
            "act": .string("change"), "fields": .array([.string("name")]),
            "data": .object(["topic": .string("t1"), "name": .string("Alfa"), "rev": .number(3)]),
        ], at: home + "versions/items~i1~3")
    // someone else's records in the same store are no part of this person's backup
    try store.save(["topic": .string("t1"), "name": .string("Theirs")], at: "data/users/other/rb/items/x1")
    return store
}

private func everything(_ store: RecordStore, who: String = me) throws -> [String: Record] {
    var out: [String: Record] = [:]
    for list in restoredCollections + ["bin", "versions"] {
        for (id, record) in try store.records(in: "data/users/\(who)/rb/\(list)") { out["\(list)/\(id)"] = record }
    }
    return out
}

private let skip: Set<String> = ["rev", "updatedAt", "restoredAt"]

final class BackupExportTests: XCTestCase {
    // test_research_app_backup_export proves research_app_backup_export.
    func testABackupHoldsEveryRecordOfThePersonWithTheBinAndTheVersions() throws {
        let store = try filled()
        let host = BridgeHost(personId: me, personName: "Sample Person", store: store)
        let before = try everything(store)
        let made = try host.backup(createdAt: "2026-12-25T00:00:00.000Z")
        XCTAssertEqual([made.records, made.binRows, made.versionRows], [4, 1, 1])
        XCTAssertEqual(made.line, "The backup holds 4 records, 1 deleted record and 1 earlier version.")
        // making it changed nothing
        XCTAssertEqual(try everything(store), before)
        // the reader both sides share takes every row, and none is counted as bad
        let read = try readBackup(made.text)
        XCTAssertEqual(read.user, me)
        XCTAssertEqual(read.bad, 0)
        XCTAssertEqual(read.collections["items"]?.map(\.id), ["i1", "i2"])
        XCTAssertEqual(read.collections["placements"]?.map(\.id), ["pl1"])
        XCTAssertNil(read.collections["relations"])
        let history = readHistory(read, now: 1000)
        XCTAssertEqual([history.bin.count, history.versions.count, history.bad], [1, 1, 0])
        XCTAssertFalse(made.text.contains("Theirs"))
    }

    func testTheSameStoreGivesTheSameFile() throws {
        let host = BridgeHost(personId: me, personName: "", store: try filled())
        let one = try host.backup(createdAt: "2026-12-25T00:00:00.000Z")
        XCTAssertEqual(try host.backup(createdAt: "2026-12-25T00:00:00.000Z"), one)
    }

    func testABackupRestoredIntoAnEmptyStoreGivesTheSameRecordsAndKeepsEachConfirm() throws {
        let host = BridgeHost(personId: me, personName: "", store: try filled())
        let made = try host.backup(createdAt: "2026-12-25T00:00:00.000Z")
        let other = MemoryStore()
        let second = BridgeHost(personId: me, personName: "", store: other)
        try second.write(restore: try second.offer(importOf: made.text, now: 1000))
        for collection in restoredCollections {
            let was = try host.store.records(in: home + collection)
            let now = try other.records(in: home + collection)
            XCTAssertEqual(now.keys.sorted(), was.keys.sorted(), collection)
            for (id, record) in was {
                XCTAssertEqual(
                    now[id]?.filter { !skip.contains($0.key) }, record.filter { !skip.contains($0.key) },
                    "\(collection)/\(id)")
            }
        }
        XCTAssertEqual(try other.record(at: home + "items/i1")?["status"], .string("official"))
        XCTAssertEqual(try other.record(at: home + "items/i1")?["verifiedAt"], .number(700))
        XCTAssertNotNil(try other.record(at: home + "bin/b1.items~i9"))
        XCTAssertNotNil(try other.record(at: home + "versions/items~i1~3"))
    }

    func testABackupOfferedToTheStoreItCameFromHasNothingToRestore() throws {
        let host = BridgeHost(personId: me, personName: "", store: try filled())
        let offer = try host.offer(importOf: try host.backup(createdAt: "2026-12-25T00:00:00.000Z").text, now: 1000)
        XCTAssertEqual([offer.add, offer.change, offer.same, offer.bad], [0, 0, 4, 0])
        XCTAssertTrue(offer.nothingToRestore)
    }

    func testAStoreThatCannotBeReadGivesNoBackup() throws {
        final class Broken: RecordStore {
            func record(at path: String) throws -> Record? { nil }
            func records(in collection: String) throws -> [String: Record] {
                if collection.hasSuffix("/recipes") { throw StoreFailure(what: "It could not be read.") }
                return [:]
            }
            func save(_ record: Record, at path: String) throws {}
            func remove(at path: String) throws {}
            func saveAll(_ records: [(path: String, record: Record)]) throws {}
        }
        let host = BridgeHost(personId: me, personName: "", store: Broken())
        XCTAssertThrowsError(try host.backup(createdAt: "2026-12-25T00:00:00.000Z")) {
            XCTAssertNotNil($0 as? StoreFailure)
        }
    }

    func testTheFileIsNamedAsTheWebPageNamesIt() {
        XCTAssertEqual(backupFileName(day: "2026-12-25"), "thoughtknot-backup-2026-12-25.json")
    }
}
