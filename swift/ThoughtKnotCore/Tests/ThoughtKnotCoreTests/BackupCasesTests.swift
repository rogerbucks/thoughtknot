// Reads the shared backup cases (packages/research/tests/fixtures/backup-cases.json) directly, as the web page's test does, and runs the Swift core on each.
import Foundation
import ThoughtKnotCore
import XCTest

private struct Step: Decodable, Equatable {
    let collection: String
    let home: String
    let id: String
    let data: Record
    let replaces: Bool
}

private struct HistoryRow: Decodable, Equatable {
    let id: String
    let home: String
    let data: Record
}

private struct HistoryAnswer: Decodable, Equatable {
    struct Row: Decodable, Equatable {
        let set: String
        let home: String
        let id: String
        let data: Record
    }
    let bin: Int
    let versions: Int
    let bad: Int
    let left: [String]
    let rows: [Row]
}

private struct Held: Decodable {
    let set: String
    let home: String
    let id: String
}

private struct Answer: Decodable, Equatable {
    // what a restore adds to the recycle bin and earlier versions
    var history: HistoryAnswer?
    // the recycle bin and earlier versions of a file
    var bin: [HistoryRow]?
    var versions: [HistoryRow]?
    var refused: String?
    // a file that was read
    var createdAt: String?
    var user: String?
    var rows: [String: [String]]?
    // a plan
    var add: Int?
    var change: Int?
    var same: Int?
    var steps: [Step]?
    // both
    var bad: Int?
}

private struct StoredRow: Decodable {
    let collection: String
    let home: String
    let id: String
    let data: Record
}

private struct BackupCase: Decodable {
    let name: String
    let call: String
    let text: Value?
    let file: Value?
    let stored: [StoredRow]?
    // a restore: the time, the copies the store holds, the lists it could not read, and a hidden shared store
    let now: Double?
    let held: [Held]?
    let unread: [String]?
    let sharedHidden: Bool?
    let expected: Answer
}

private struct BackupCaseFile: Decodable {
    let now: Double
    let me: String
    let collections: [String]
    let later: [String]
    let cases: [BackupCase]
}

private func loadBackupCases() throws -> BackupCaseFile {
    let file = repoRoot.appendingPathComponent("packages/research/tests/fixtures/backup-cases.json")
    return try JSONDecoder().decode(BackupCaseFile.self, from: Data(contentsOf: file))
}

/// The text of a case's file: given as text, or written out from the file it describes.
private func text(of c: BackupCase) throws -> String {
    if let t = c.text { return expand(t).string ?? "" }
    return String(decoding: try JSONEncoder().encode(expand(c.file ?? .null)), as: UTF8.self)
}

/// What the Swift core answers for one case, in the words the case file uses.
private func answer(_ c: BackupCase, in file: BackupCaseFile) throws -> Answer {
    do {
        let backup = try readBackup(try text(of: c))
        switch c.call {
        case "read":
            return Answer(
                createdAt: backup.createdAt, user: backup.user,
                rows: backup.collections.mapValues { $0.map { "\($0.home):\($0.id)" } }, bad: backup.bad)
        case "plan":
            let stored = c.stored ?? []
            let plan = try planImport(backup, me: file.me, now: file.now) { collection, home, id in
                stored.first { $0.collection == collection && $0.home == home && $0.id == id }?.data
            }
            return Answer(
                add: plan.add, change: plan.change, same: plan.same,
                steps: plan.steps.map {
                    Step(collection: $0.collection, home: $0.home, id: $0.id, data: $0.data, replaces: $0.replaces)
                }, bad: plan.bad)
        case "restore":
            let now = c.now ?? file.now
            let stored = c.stored ?? []
            let find = { (collection: String, home: String, id: String) -> Record? in
                stored.first { $0.collection == collection && $0.home == home && $0.id == id }?.data
            }
            let plan = try planImport(backup, me: file.me, now: now, stored: find)
            let read = readHistory(backup, now: now)
            var held: [String: Set<String>?] = ["bin": [], "versions": []]
            for h in c.held ?? [] { held[h.set]??.insert("\(h.home):\(h.id)") }
            for set in c.unread ?? [] { held[set] = .some(nil) }
            let more = planHistory(
                read, steps: plan.steps, replaced: find, now: now, seesShared: !(c.sharedHidden ?? false), held: held
            ) { collection, id in stored.contains { $0.collection == collection && $0.id == id } }
            return Answer(
                history: HistoryAnswer(
                    bin: more.bin, versions: more.versions, bad: more.bad, left: more.left,
                    rows: more.rows.map { .init(set: $0.set, home: $0.home, id: $0.id, data: $0.data) }),
                add: plan.add, change: plan.change, same: plan.same,
                steps: plan.steps.map {
                    Step(collection: $0.collection, home: $0.home, id: $0.id, data: $0.data, replaces: $0.replaces)
                }, bad: plan.bad + read.bad + more.bad)
        case "history":
            let history = readHistory(backup, now: file.now)
            let rows = { (list: [BackupRow]) in list.map { HistoryRow(id: $0.id, home: $0.home, data: $0.data) } }
            return Answer(bin: rows(history.bin), versions: rows(history.versions), bad: history.bad)
        default:
            throw Unported(what: "the call \(c.call)")
        }
    } catch let r as Refusal {
        return Answer(refused: r.kind.rawValue)
    }
}

final class BackupCasesTests: XCTestCase {
    private func wrong(_ call: String, atLeast: Int) throws -> [String] {
        let file = try loadBackupCases()
        let cases = file.cases.filter { $0.call == call }
        XCTAssertGreaterThanOrEqual(cases.count, atLeast, "the \(call) cases were not read")
        return try cases.compactMap { c in
            let got = try answer(c, in: file)
            return got == c.expected ? nil : "\(c.name): expected \(c.expected), got \(got)"
        }
    }

    func testEveryBackupFileOfTheCasesIsReadAsTheySay() throws {
        XCTAssertEqual(try wrong("read", atLeast: 20), [])
    }

    func testEveryImportOfTheCasesIsPlannedAsTheySay() throws {
        XCTAssertEqual(try wrong("plan", atLeast: 15), [])
    }

    /// Requirement research_app_backup_history.
    func testTheBinAndTheEarlierVersionsOfEveryCaseAreReadAsTheySay() throws {
        XCTAssertEqual(try wrong("history", atLeast: 15), [])
    }

    /// Requirement research_app_history_plan.
    func testWhatARestoreAddsToTheBinAndTheVersionsIsPlannedAsEveryCaseSays() throws {
        XCTAssertEqual(try wrong("restore", atLeast: 15), [])
    }

    func testTheBackupCasesNameTheCollectionsTheCoreKeeps() throws {
        XCTAssertEqual(try loadBackupCases().collections, workspaceCollections)
        // Requirement research_app_restore_every_kind.
        // the collections later parts of the page add are restored too, with their copies in the bin and versions
        XCTAssertEqual(try loadBackupCases().later, laterCollections)
        XCTAssertEqual(restoredCollections, workspaceCollections + laterCollections)
    }

    /// The recycle bin and earlier versions are not imported yet. The reader says how many rows wait, so a plan
    /// never looks complete when it is not.
    func testRowsOfTheBinAndOfEarlierVersionsAreCountedNotDropped() throws {
        let text = #"{"format":"thoughtknot-backup","version":1,"collections":{},"bin":[{},{}],"versions":[{}]}"#
        let backup = try readBackup(text)
        XCTAssertEqual(backup.binRows, 2)
        XCTAssertEqual(backup.versionRows, 1)
        XCTAssertEqual(try readBackup(#"{"format":"thoughtknot-backup","collections":{}}"#).binRows, 0)
    }

    /// Making a plan asks the store for copies and never writes: the planner is given no way to.
    func testAPlanCountsEveryRowOfTheFileOnce() throws {
        let file = try loadBackupCases()
        for c in file.cases where c.call == "plan" && c.expected.refused == nil {
            let backup = try readBackup(try text(of: c))
            let plan = try planImport(backup, me: file.me, now: file.now) { _, _, _ in nil }
            let rows = backup.collections.values.reduce(0) { $0 + $1.count }
            XCTAssertEqual(plan.add + plan.change + plan.same + plan.bad, rows + backup.bad, c.name)
        }
    }
}

// Writing an import, on made-up data. Spec section 81: test_research_app_import_write proves
// research_app_import_write.

private let me = "n1"
private func place(_ collection: String, _ id: String, who: String = me) -> String {
    "data/users/\(who)/rb/\(collection)/\(id)"
}

/// Everything a store holds for the person, by place.
private func all(_ store: RecordStore, who: String = me) throws -> [String: Record] {
    var out: [String: Record] = [:]
    for c in restoredCollections {
        for (id, r) in try store.records(in: "data/users/\(who)/rb/\(c)") { out[place(c, id, who: who)] = r }
    }
    return out
}

private func plan(
    _ backup: BackupFile, _ store: RecordStore, now: Double = 5000, who: String = me
) throws -> ImportPlan {
    try planImport(backup, me: who, now: now) { collection, home, id in
        home == "p" ? try? store.record(at: place(collection, id, who: who)) : nil
    }
}

private func backup(_ rows: [(String, String, String, Record)]) throws -> BackupFile {
    var collections: [String: [Value]] = [:]
    for (collection, home, id, data) in rows {
        collections[collection, default: []].append(
            .object(["id": .string(id), "home": .string(home), "data": .object(data)]))
    }
    let file: Value = .object([
        "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string(me),
        "collections": .object(collections.mapValues { .array($0) }),
    ])
    return try readBackup(String(decoding: try JSONEncoder().encode(file), as: UTF8.self))
}

private func item(_ name: String, _ more: Record = [:]) -> Record {
    let base: Record = [
        "topic": .string("t1"), "kind": .string("term"), "name": .string(name), "status": .string("not checked"),
        "rev": .number(1),
    ]
    return base.merging(more) { $1 }
}

/// Both stores, so each test holds for the one in memory and the one on the device.
private func bothStores() -> [(String, () throws -> RecordStore)] {
    [("memory", { MemoryStore() }), ("device", { try SQLiteStore(path: ":memory:") })]
}

final class ImportWriteTests: XCTestCase {
    /// Every plan of the shared cases is written: each record of the plan is in the store as the plan has it, and
    /// nothing else changed. A record the file holds twice is kept as its later copy.
    func testEveryPlanOfTheCasesIsWrittenWholeAndNothingElseChanges() throws {
        let file = try loadBackupCases()
        let who = file.me
        var written = 0
        for (kind, make) in bothStores() {
            for c in file.cases where c.call == "plan" && c.expected.refused == nil {
                let store = try make()
                for row in c.stored ?? [] where row.home == "p" {
                    try store.save(row.data, at: place(row.collection, row.id, who: who))
                }
                let before = try all(store, who: who)
                let backup = try readBackup(try text(of: c))
                let first = try plan(backup, store, now: file.now, who: who)
                let result = try writeImport(first, me: who, into: store)
                let own = first.steps.filter { $0.home == "p" }
                var places: [String] = []
                for step in own where !places.contains(place(step.collection, step.id, who: who)) {
                    places.append(place(step.collection, step.id, who: who))
                }
                XCTAssertEqual(result.paths, places, "\(kind): \(c.name)")
                XCTAssertEqual(result.leftShared, first.steps.count - own.count, "\(kind): \(c.name)")
                var expected = before
                for step in own { expected[place(step.collection, step.id, who: who)] = step.data }
                XCTAssertEqual(try all(store, who: who), expected, "\(kind): \(c.name)")
                // written once more from a new plan, the records hold the same content, one rev on
                let second = try plan(backup, store, now: file.now + 1, who: who)
                let rewritten = try writeImport(second, me: who, into: store)
                XCTAssertEqual(Set(rewritten.paths), Set(places), "\(kind): \(c.name)")
                for path in rewritten.paths {
                    let record = expected[path] ?? [:]
                    let again = try store.record(at: path) ?? [:]
                    let moves: Set<String> = ["rev", "updatedAt", "restoredAt"]
                    XCTAssertEqual(
                        again.filter { !moves.contains($0.key) }, record.filter { !moves.contains($0.key) },
                        "\(kind): \(c.name)")
                    guard case .number(let first)? = record["rev"], case .number(let next)? = again["rev"] else {
                        XCTFail("\(kind): \(c.name): a restored record has no rev")
                        continue
                    }
                    XCTAssertGreaterThan(next, first, "\(kind): \(c.name)")
                }
                written += own.count
            }
        }
        XCTAssertGreaterThanOrEqual(written, 10, "the plan cases wrote too little to prove anything")
    }

    func testAPlanMadeBeforeTheStoreChangedIsRefusedAndNothingIsWritten() throws {
        for (kind, make) in bothStores() {
            let store = try make()
            try store.save(item("Stored"), at: place("items", "i1"))
            let file = try backup([("items", "p", "i1", item("From the file")), ("items", "p", "i2", item("New"))])
            let made = try plan(file, store)
            XCTAssertEqual([made.add, made.change], [1, 1])
            // the person edits the record while the plan is on screen
            try store.save(item("Edited since", ["rev": .number(2)]), at: place("items", "i1"))
            let edited = try all(store)
            XCTAssertThrowsError(try writeImport(made, me: me, into: store), kind) {
                XCTAssertEqual(($0 as? Refusal)?.kind, .stale)
            }
            XCTAssertEqual(try all(store), edited, kind)
            // a record the plan would add has appeared since
            let other = try make()
            let adds = try plan(file, other)
            try other.save(item("Made since"), at: place("items", "i2"))
            XCTAssertThrowsError(try writeImport(adds, me: me, into: other), kind) {
                XCTAssertEqual(($0 as? Refusal)?.kind, .stale)
            }
            XCTAssertEqual(try all(other), [place("items", "i2"): item("Made since")], kind)
            // and one it would put back has gone
            let third = try make()
            try third.save(item("Stored"), at: place("items", "i1"))
            let puts = try plan(file, third)
            try third.remove(at: place("items", "i1"))
            XCTAssertThrowsError(try writeImport(puts, me: me, into: third), kind)
            XCTAssertEqual(try all(third), [:], kind)
            // planned again, it is written
            XCTAssertEqual(try writeImport(try plan(file, store), me: me, into: store).paths.count, 2, kind)
        }
    }

    func testAPlanBuiltByHandGainsNothing() throws {
        for (kind, make) in bothStores() {
            let store = try make()
            try store.save(item("Stored"), at: place("items", "i1"))
            let before = try all(store)
            let good = ImportStep(collection: "items", home: "p", id: "i2", data: item("Fine"), replaces: false)
            func refused(_ step: ImportStep, _ why: String) {
                let made = ImportPlan(steps: [good, step], add: 2, change: 0, same: 0, bad: 0)
                XCTAssertThrowsError(try writeImport(made, me: me, into: store), "\(kind): \(why)")
                XCTAssertEqual(try? all(store), before, "\(kind): \(why) wrote something")
            }
            let official = item("Official", ["status": .string("official"), "rev": .number(2)])
            refused(ImportStep(collection: "items", home: "p", id: "i1", data: official, replaces: true), "no stamp")
            let link = item("Link", ["url": .string("javascript:alert(1)")])
            refused(ImportStep(collection: "items", home: "p", id: "i3", data: link, replaces: false), "unsafe link")
            refused(ImportStep(collection: "secrets", home: "p", id: "i3", data: item("x"), replaces: false), "a place")
            refused(ImportStep(collection: "items", home: "p", id: "../x", data: item("x"), replaces: false), "an id")
            XCTAssertThrowsError(
                try writeImport(ImportPlan(steps: [good], add: 1, change: 0, same: 0, bad: 0), me: "a/b", into: store))
        }
    }

    func testASharedRecordIsLeftOutAndNeverFiledAmongThePersonsOwn() throws {
        let store = MemoryStore()
        let file = try backup([("items", "s", "i1", item("Shared")), ("items", "p", "i2", item("Own"))])
        let result = try writeImport(try plan(file, store), me: me, into: store)
        XCTAssertEqual(result.leftShared, 1)
        XCTAssertEqual(try all(store).keys.sorted(), [place("items", "i2")])
    }

    func testTrustIsKeptOnlyWithTheStampOfThePersonsConfirm() throws {
        let store = try SQLiteStore(path: ":memory:")
        let stamped = item("Stamped", ["status": .string("official"), "verifiedAt": .string("2026-12-01")])
        let bare = item("Bare", ["status": .string("official")])
        let file = try backup([("items", "p", "i1", stamped), ("items", "p", "i2", bare)])
        _ = try writeImport(try plan(file, store), me: me, into: store)
        XCTAssertEqual(try store.record(at: place("items", "i1"))?["status"], .string("official"))
        XCTAssertEqual(try store.record(at: place("items", "i2"))?["status"], .string("not checked"))
    }

    func testTheStoreOnTheDeviceKeepsEveryRecordOfASaveOrNone() throws {
        let store = try SQLiteStore(path: ":memory:")
        try store.save(item("Stored"), at: place("items", "i1"))
        // the second record cannot be written as JSON, so the first must not stay
        let batch: [(path: String, record: Record)] = [
            (place("items", "i2"), item("First of two")),
            (place("items", "i3"), item("Not a number", ["n": .number(.nan)])),
        ]
        XCTAssertThrowsError(try store.saveAll(batch))
        XCTAssertEqual(try all(store), [place("items", "i1"): item("Stored")])
        XCTAssertThrowsError(try store.saveAll([(place("items", "i2"), item("x")), ("items", item("y"))]))
        XCTAssertEqual(try all(store).count, 1)
        // the store still works after a save that was undone
        try store.saveAll([(place("items", "i2"), item("Second")), (place("items", "i1"), item("Changed"))])
        XCTAssertEqual(try all(store).count, 2)
        XCTAssertEqual(try store.record(at: place("items", "i1"))?["name"], .string("Changed"))
    }

    func testListenersHearOfAnImportOnceAndNoPageMessageStartsOne() throws {
        let store = MemoryStore()
        let h = BridgeHost(personId: me, personName: "Sample Person", store: store)
        func watch(_ n: Double, _ collection: String) -> Value {
            .object([
                "v": .number(1), "op": .string("watch"), "watch": .number(n), "kind": .string("list"),
                "path": .string("data/users/\(me)/rb/\(collection)"),
            ])
        }
        XCTAssertEqual(h.handle(watch(1, "items")).count, 1)
        XCTAssertEqual(h.handle(watch(2, "relations")).count, 1)
        let file = try backup([("items", "p", "i1", item("One")), ("items", "p", "i2", item("Two"))])
        let done = try h.write(import: try plan(file, store))
        XCTAssertEqual(done.result.paths.count, 2)
        XCTAssertEqual(done.messages.count, 1, "the list of items is told once, and the links are not told")
        XCTAssertEqual(done.messages.first?.object?["watch"], .number(1))
        guard case .array(let docs)? = done.messages.first?.object?["docs"] else { return XCTFail("no list") }
        XCTAssertEqual(docs.count, 2)
        for op in ["import", "restore", "writeImport"] {
            let m: Value = .object([
                "v": .number(1), "id": .number(1), "op": .string(op), "path": .string(place("items", "i9")),
            ])
            XCTAssertEqual(h.handle(m).first?.object?["error"]?.object?["code"], .string("invalid_argument"), op)
        }
    }
}
