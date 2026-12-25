// What the app's own restore screen shows and does (packages/research/spec/64-native-apps.md, "The restore screen").
// Requirement research_app_import_screen. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private let me = "n1"

private func place(_ collection: String, _ id: String) -> String { "data/users/\(me)/rb/\(collection)/\(id)" }

private func item(_ name: String, _ more: Record = [:]) -> Record {
    let base: Record = [
        "topic": .string("t1"), "kind": .string("term"), "name": .string(name), "status": .string("not checked"),
        "rev": .number(1),
    ]
    return base.merging(more) { $1 }
}

private func fileText(
    _ rows: [(String, String, String, Record)], user: String = me, more: Record = [:]
) throws -> String {
    var collections: [String: [Value]] = [:]
    for (collection, home, id, data) in rows {
        collections[collection, default: []].append(
            .object(["id": .string(id), "home": .string(home), "data": .object(data)]))
    }
    let file: Record = [
        "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string(user),
        "createdAt": .string("2026-12-25T00:00:00.000Z"),
        "collections": .object(collections.mapValues { .array($0) }),
    ]
    return String(decoding: try JSONEncoder().encode(Value.object(file.merging(more) { $1 })), as: UTF8.self)
}

private func all(_ store: RecordStore) throws -> [String: Record] {
    var out: [String: Record] = [:]
    for collection in workspaceCollections {
        for (id, record) in try store.records(in: "data/users/\(me)/rb/\(collection)") {
            out[place(collection, id)] = record
        }
    }
    return out
}

/// A store whose reads fail, as a damaged file's do.
private final class Unreadable: RecordStore {
    func record(at path: String) throws -> Record? { throw StoreFailure(what: "The store file is damaged.") }
    func records(in collection: String) throws -> [String: Record] { [:] }
    func save(_ record: Record, at path: String) throws {}
    func remove(at path: String) throws {}
    func saveAll(_ records: [(path: String, record: Record)]) throws {}
}

final class ImportOfferTests: XCTestCase {
    private func host(_ store: RecordStore) -> BridgeHost {
        BridgeHost(personId: me, personName: "Sample Person", store: store)
    }

    func testAnOfferSaysEveryCountAndWritesNothing() throws {
        for make in [{ MemoryStore() as RecordStore }, { try SQLiteStore(path: ":memory:") as RecordStore }] {
            let store = try make()
            try store.save(item("Stored"), at: place("items", "i1"))
            try store.save(item("Same"), at: place("items", "i3"))
            let before = try all(store)
            let text = try fileText(
                [
                    ("items", "p", "i1", item("From the file")), ("items", "p", "i2", item("New")),
                    ("items", "p", "i3", item("Same")), ("items", "s", "i4", item("Shared")),
                    ("items", "p", "i5", ["name": .number(7)]),
                ], more: ["bin": .array([.object([:])]), "versions": .array([.object([:]), .object([:])])])
            let offer = try host(store).offer(importOf: text, now: 5000)
            XCTAssertEqual(
                [offer.add, offer.change, offer.same, offer.bad, offer.leftShared, offer.binRows, offer.versionRows],
                [1, 1, 1, 1, 1, 1, 2])
            XCTAssertEqual(offer.createdAt, "2026-12-25T00:00:00.000Z")
            XCTAssertFalse(offer.nothingToRestore)
            XCTAssertEqual(
                offer.lines,
                [
                    "1 record will be added.", "1 record will replace the copy stored here.",
                    "1 record is already here, unchanged.", "1 record failed the checks and will be left out.",
                    "1 record from the shared store will be left out.",
                    "The recycle bin and earlier versions in this file are not restored yet.",
                ])
            // the plan holds the person's own records only, and making it wrote nothing
            XCTAssertEqual(offer.plan.steps.map(\.id), ["i1", "i2"])
            XCTAssertEqual(try all(store), before)
        }
    }

    func testPressingRestoreWritesExactlyWhatTheOfferSaid() throws {
        let store = try SQLiteStore(path: ":memory:")
        try store.save(item("Stored"), at: place("items", "i1"))
        let h = host(store)
        let text = try fileText([
            ("items", "p", "i1", item("From the file")), ("items", "p", "i2", item("New")),
            ("items", "s", "i4", item("Shared")),
        ])
        let offer = try h.offer(importOf: text, now: 5000)
        let done = try h.write(import: offer.plan)
        XCTAssertEqual(done.result.paths.count, offer.add + offer.change)
        XCTAssertEqual(done.result.leftShared, 0, "the offer already left the shared record out and said so")
        let now = try all(store)
        XCTAssertEqual(Set(now.keys), [place("items", "i1"), place("items", "i2")])
        XCTAssertEqual(now[place("items", "i1")]?["name"], .string("From the file"))
        XCTAssertEqual(now[place("items", "i1")]?["rev"], .number(2))
    }

    func testAnOfferMadeBeforeAnEditIsRefusedOnRestoreAndANewOfferWorks() throws {
        let store = MemoryStore()
        try store.save(item("Stored"), at: place("items", "i1"))
        let h = host(store)
        let text = try fileText([("items", "p", "i1", item("From the file"))])
        let old = try h.offer(importOf: text, now: 5000)
        try store.save(item("Edited since", ["rev": .number(4)]), at: place("items", "i1"))
        XCTAssertThrowsError(try h.write(import: old.plan)) { XCTAssertEqual(($0 as? Refusal)?.kind, .stale) }
        XCTAssertEqual(try store.record(at: place("items", "i1"))?["name"], .string("Edited since"))
        let fresh = try h.offer(importOf: text, now: 6000)
        XCTAssertEqual([fresh.add, fresh.change], [0, 1])
        XCTAssertEqual(try h.write(import: fresh.plan).result.paths, [place("items", "i1")])
        XCTAssertEqual(try store.record(at: place("items", "i1"))?["rev"], .number(5))
    }

    func testAFileThatIsNotThisPersonsBackupIsRefusedWithWordsToShow() throws {
        let h = host(MemoryStore())
        for (text, part) in [
            ("not json", "not JSON"), ("{\"format\":\"other\"}", "not a ThoughtKnot backup"),
            (try fileText([("items", "p", "i1", item("One"))], user: "someone-else"), "belongs to someone else"),
        ] {
            XCTAssertThrowsError(try h.offer(importOf: text, now: 1), part) {
                XCTAssertTrue(($0 as? Refusal)?.message.contains(part) ?? false, "\($0)")
            }
        }
    }

    func testAStoreThatCannotBeReadStopsTheOffer() throws {
        // a record that could not be read is never taken as absent, which would plan it as new
        let text = try fileText([("items", "p", "i1", item("One"))])
        XCTAssertThrowsError(try host(Unreadable()).offer(importOf: text, now: 1)) {
            XCTAssertTrue($0 is StoreFailure, "\($0)")
        }
    }

    func testAFileWithNothingNewSaysSoAndRestoresNothing() throws {
        let store = MemoryStore()
        try store.save(item("Same"), at: place("items", "i1"))
        let h = host(store)
        let offer = try h.offer(importOf: try fileText([("items", "p", "i1", item("Same"))]), now: 1)
        XCTAssertTrue(offer.nothingToRestore)
        XCTAssertEqual(offer.lines, ["1 record is already here, unchanged.", "There is nothing to restore."])
        XCTAssertEqual(try h.write(import: offer.plan).result.paths, [])
    }
}
