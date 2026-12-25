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

private func versions(_ store: RecordStore) throws -> [String: Record] {
    try store.records(in: "data/users/\(me)/rb/versions")
}

/// A deleted record as the bin keeps it, and an earlier version as the history keeps it.
private func gone(_ id: String, _ name: String, c: String = "items", at: Double = 4000) -> Value {
    .object([
        "id": .string("b1.\(c)~\(id)"), "home": .string("p"),
        "data": .object([
            "inBin": .bool(true), "batch": .string("b1"), "label": .string(name), "at": .number(at),
            "c": .string(c), "rid": .string(id), "home": .string("p"), "topic": .string("t1"),
            "data": .object(item(name)),
        ]),
    ])
}

private func earlier(_ id: String, _ name: String, rev: Double, c: String = "items") -> Value {
    .object([
        "id": .string("\(c)~\(id)~\(Int(rev) % 50)"), "home": .string("p"),
        "data": .object([
            "ver": .bool(true), "key": .string("\(c)~\(id)"), "c": .string(c), "rid": .string(id),
            "topic": .string("t1"), "rev": .number(rev), "at": .number(3000), "act": .string("change"),
            "fields": .array([.string("name")]), "data": .object(item(name, ["rev": .number(rev)])),
        ]),
    ])
}

/// A store whose list of earlier versions cannot be read.
private final class NoVersionList: RecordStore {
    let under = MemoryStore()
    func record(at path: String) throws -> Record? { under.record(at: path) }
    func records(in collection: String) throws -> [String: Record] {
        if collection.hasSuffix("/versions") { throw StoreFailure(what: "The list could not be read.") }
        return under.records(in: collection)
    }
    func save(_ record: Record, at path: String) throws { under.save(record, at: path) }
    func remove(at path: String) throws { under.remove(at: path) }
    func saveAll(_ records: [(path: String, record: Record)]) throws { try under.saveAll(records) }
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
                    "3 of the file's deleted records and earlier versions are not added: already here, too old, "
                        + "without a record, shared, or refused by the checks.",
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

    // Requirement research_app_history_write, from here on.
    func testARestoreKeepsTheCopyItReplacesAndTheCopyItRestoresAsVersions() throws {
        for make in [{ MemoryStore() as RecordStore }, { try SQLiteStore(path: ":memory:") as RecordStore }] {
            let store = try make()
            let before = item("Stored", ["rev": .number(3), "updatedAt": .number(700), "note": .string("Mine")])
            try store.save(before, at: place("items", "i1"))
            let h = host(store)
            let text = try fileText([
                ("items", "p", "i1", item("From the file")), ("items", "p", "i2", item("New")),
                ("layout", "p", "t1_i2", ["topic": .string("t1"), "item": .string("i2"), "x": .number(1)]),
            ])
            let done = try h.write(restore: try h.offer(importOf: text, now: 5000))
            XCTAssertEqual(done.result.versionsKept, 3)
            let kept = try versions(store)
            XCTAssertEqual(Set(kept.keys), ["items~i1~3", "items~i1~4", "items~i2~2"], "the layout has no history")
            let old = kept["items~i1~3"] ?? [:]
            XCTAssertEqual(old["act"], .string("Earlier version"))
            XCTAssertEqual(old["data"], .object(before))
            XCTAssertEqual([old["rev"], old["at"]], [.number(3), .number(700)])
            let new = kept["items~i1~4"] ?? [:]
            XCTAssertEqual([new["src"], new["by"], new["rev"], new["at"]], [
                .string("restore"), .string(me), .number(4), .number(5000),
            ])
            XCTAssertEqual(new["fields"], .array([.string("name"), .string("note")]))
            XCTAssertEqual(new["data"], .object(try store.record(at: place("items", "i1")) ?? [:]))
            XCTAssertEqual(new["key"], .string("items~i1"))
        }
    }

    func testAnEarlierCopyAlreadyKeptIsNotWrittenOver() throws {
        let store = MemoryStore()
        try store.save(item("Stored", ["rev": .number(3)]), at: place("items", "i1"))
        let held: Record = ["ver": .bool(true), "rev": .number(3), "act": .string("edit"), "data": .object([:])]
        try store.save(held, at: "data/users/\(me)/rb/versions/items~i1~3")
        let h = host(store)
        let offer = try h.offer(importOf: try fileText([("items", "p", "i1", item("From the file"))]), now: 5000)
        XCTAssertEqual(try h.write(restore: offer).result.versionsKept, 1)
        XCTAssertEqual(try versions(store)["items~i1~3"], held)
    }

    func testTheBinAndTheVersionsOfAFileAreAddedOnceAndNeverReplaceACopy() throws {
        for make in [{ MemoryStore() as RecordStore }, { try SQLiteStore(path: ":memory:") as RecordStore }] {
            let store = try make()
            let mine: Record = ["ver": .bool(true), "rev": .number(57), "act": .string("mine")]
            try store.save(mine, at: "data/users/\(me)/rb/versions/items~i1~7")
            let h = host(store)
            let text = try fileText(
                [("items", "p", "i1", item("Alpha", ["rev": .number(9)]))],
                more: [
                    "bin": .array([gone("i5", "Deleted"), gone("i1", "Back already")]),
                    "versions": .array([
                        earlier("i1", "Older", rev: 4), earlier("i1", "Held here", rev: 7),
                        earlier("i5", "Of the deleted one", rev: 2), earlier("i8", "Of nothing", rev: 2),
                    ]),
                ])
            let offer = try h.offer(importOf: text, now: 5000)
            XCTAssertEqual([offer.history.bin, offer.history.versions], [1, 2])
            XCTAssertEqual(
                offer.lines,
                [
                    "1 record will be added.", "1 deleted record will go back to the recycle bin.",
                    "2 earlier versions will be added.",
                    "3 of the file's deleted records and earlier versions are not added: already here, too old, "
                        + "without a record, shared, or refused by the checks.",
                ])
            let done = try h.write(restore: offer)
            XCTAssertEqual([done.result.historyAdded, done.result.versionsKept], [3, 1])
            let kept = try versions(store)
            XCTAssertEqual(Set(kept.keys), ["items~i1~7", "items~i1~4", "items~i5~2", "items~i1~10"])
            XCTAssertEqual(kept["items~i1~7"], mine, "a copy the store holds is never replaced")
            XCTAssertEqual(try store.records(in: "data/users/\(me)/rb/bin").keys.sorted(), ["b1.items~i5"])
            XCTAssertNil(try store.record(at: place("items", "i5")), "a deleted record stays deleted")
            // the same file again adds nothing more to the bin or the history of the file
            let again = try h.offer(importOf: text, now: 6000)
            XCTAssertEqual([again.history.bin, again.history.versions], [0, 0])
        }
    }

    func testAPlaceFilledSinceTheOfferIsLeftAsItIs() throws {
        let store = MemoryStore()
        let h = host(store)
        let text = try fileText([], more: ["bin": .array([gone("i5", "Deleted")])])
        let offer = try h.offer(importOf: text, now: 5000)
        XCTAssertFalse(offer.nothingToRestore)
        let since: Record = ["inBin": .bool(true), "label": .string("Deleted here meanwhile")]
        try store.save(since, at: "data/users/\(me)/rb/bin/b1.items~i5")
        XCTAssertEqual(try h.write(restore: offer).result.historyAdded, 0)
        XCTAssertEqual(try store.record(at: "data/users/\(me)/rb/bin/b1.items~i5"), since)
    }

    func testANoteKeptWithTheItemsCountsAsANoteForTheBinAndTheHistory() throws {
        let store = MemoryStore()
        let note: Record = ["topic": .string("t1"), "type": .string("note"), "text": .string("A note")]
        try store.save(note, at: place("items", "n1"))
        let h = host(store)
        let text = try fileText(
            [],
            more: [
                "bin": .array([gone("n1", "The note", c: "boardels"), gone("n1", "As an item", c: "items")]),
                "versions": .array([earlier("n1", "Note before", rev: 2, c: "boardels")]),
            ])
        let offer = try h.offer(importOf: text, now: 5000)
        // the note is here, so it does not go to the bin as a note; no item of that id is here, so that copy does
        XCTAssertEqual(offer.history.rows.map(\.id), ["b1.items~n1", "boardels~n1~2"])
    }

    func testAListThatCannotBeReadIsLeftWholeAndTheOfferSaysSo() throws {
        let store = NoVersionList()
        try store.save(item("Alpha"), at: place("items", "i1"))
        let h = host(store)
        let text = try fileText(
            [], more: ["bin": .array([gone("i5", "Deleted")]), "versions": .array([earlier("i1", "Older", rev: 4)])])
        let offer = try h.offer(importOf: text, now: 5000)
        XCTAssertEqual(offer.history.left, ["versions"])
        XCTAssertEqual(offer.history.rows.map(\.id), ["b1.items~i5"])
        // the list that failed is named, and the line never speaks for the list that was read
        XCTAssertEqual(
            offer.lines,
            [
                "1 deleted record will go back to the recycle bin.",
                "The earlier versions here could not be read, so none of the file's earlier versions is added.",
            ])
        // a row of the list that was read and is left out is still counted
        let now = 40 * 86_400_000.0
        let old = gone("i6", "Too old", at: now - 31 * 86_400_000.0)
        let more = try fileText(
            [],
            more: [
                "bin": .array([gone("i5", "Deleted", at: now - 1000), old]),
                "versions": .array([earlier("i1", "Older", rev: 4)]),
            ])
        XCTAssertEqual(
            try h.offer(importOf: more, now: now).lines.last,
            "1 of the file's deleted records and earlier versions is not added: already here, too old, without a "
                + "record, shared, or refused by the checks.")
    }

    func testListenersOfTheBinAndTheHistoryHearOfARestore() throws {
        let h = host(MemoryStore())
        let watch: Value = .object([
            "v": .number(1), "op": .string("watch"), "watch": .number(3), "kind": .string("list"),
            "path": .string("data/users/\(me)/rb/versions"),
        ])
        XCTAssertEqual(h.handle(watch).count, 1)
        let offer = try h.offer(importOf: try fileText([("items", "p", "i1", item("One"))]), now: 5000)
        XCTAssertEqual(try h.write(restore: offer).messages.count, 1)
    }
}
