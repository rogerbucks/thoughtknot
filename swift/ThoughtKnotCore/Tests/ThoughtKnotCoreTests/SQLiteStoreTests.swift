// The store on the device (SQLiteStore), on made-up data. The shared bridge cases run on it in BridgeCasesTests.
// These tests are the ones a case file cannot write: the file on disk, a damaged row and a store that fails.
// Spec section 81: test_research_app_device_store proves research_app_device_store.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private let home = "data/users/n1/rb/"
private let note: Record = [
    "topic": .string("t1"), "name": .string("Made up"), "status": .string("not checked"), "rev": .number(1),
]

private func message(_ op: String, _ path: String, _ data: Record? = nil) -> Value {
    var m: Record = ["v": .number(1), "id": .number(1), "op": .string(op), "path": .string(path)]
    if let data { m["data"] = .object(data) }
    return .object(m)
}

private func code(_ answers: [Value]) -> String? {
    answers.first?.object?["error"]?.object?["code"]?.string
}

private func watch(_ n: Double, _ kind: String, _ path: String) -> Value {
    .object([
        "v": .number(1), "op": .string("watch"), "watch": .number(n), "kind": .string(kind), "path": .string(path),
    ])
}

/// A store whose saves and removals fail, as a full disk would make them.
private final class FullDisk: RecordStore {
    let under = MemoryStore()
    func record(at path: String) -> Record? { under.record(at: path) }
    func records(in collection: String) -> [String: Record] { under.records(in: collection) }
    func save(_ record: Record, at path: String) throws { throw StoreFailure(what: "The disk is full.") }
    func remove(at path: String) throws { throw StoreFailure(what: "The disk is full.") }
    func saveAll(_ records: [(path: String, record: Record)]) throws { throw StoreFailure(what: "The disk is full.") }
}

final class SQLiteStoreTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("tk-store-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: folder)
    }

    private var file: String { folder.appendingPathComponent("store.sqlite").path }

    func testWhatWasSavedIsThereWhenTheStoreIsOpenedAgain() throws {
        let odd: Record = [
            "topic": .string("t1"), "name": .string("Caf\u{e9} \u{1F9F6} \"quoted\" \\ and a\nnew line"),
            "rev": .number(3), "n": .number(0.1), "big": .number(9_007_199_254_740_991), "none": .null,
            "list": .array([.bool(true), .object(["deep": .array([])])]),
        ]
        do {
            let store = try SQLiteStore(path: file)
            try store.save(note, at: home + "items/i1")
            try store.save(odd, at: home + "items/i2")
            try store.save(note, at: home + "items/gone")
            try store.remove(at: home + "items/gone")
        }
        let again = try SQLiteStore(path: file)
        XCTAssertEqual(try again.record(at: home + "items/i1"), note)
        XCTAssertEqual(try again.record(at: home + "items/i2"), odd)
        XCTAssertNil(try again.record(at: home + "items/gone"))
        XCTAssertEqual(try again.records(in: home + "items").keys.sorted(), ["i1", "i2"])
        XCTAssertEqual(try again.records(in: home + "relations"), [:])
    }

    func testASaveReplacesTheRowAndNeverAddsASecond() throws {
        let store = try SQLiteStore(path: file)
        try store.save(note, at: home + "items/i1")
        try store.save(note.merging(["name": .string("Later"), "rev": .number(2)]) { $1 }, at: home + "items/i1")
        XCTAssertEqual(try store.records(in: home + "items").count, 1)
        XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Later"))
    }

    func testAnIdOrCollectionIsOnlyEverTextToTheStore() throws {
        let store = try SQLiteStore(path: file)
        try store.save(note, at: home + "items/i1")
        let sly = "x'; DELETE FROM records; --"
        try store.save(note, at: home + "items/" + sly)
        XCTAssertEqual(try store.records(in: home + "items").keys.sorted(), ["i1", sly].sorted())
        XCTAssertEqual(try store.records(in: "% ' OR 1=1 --"), [:])
        try store.remove(at: "' OR 1=1 --/i1")
        XCTAssertEqual(try store.records(in: home + "items").count, 2)
    }

    func testAPlaceThatIsNotARecordsIsRefused() throws {
        let store = try SQLiteStore(path: file)
        XCTAssertThrowsError(try store.save(note, at: "items"))
        XCTAssertThrowsError(try store.remove(at: "items"))
        XCTAssertNil(try store.record(at: "items"))
    }

    func testAFileThatIsNotAStoreIsNotOpenedAndNotChanged() throws {
        let text = Data("this is not a store, and it must stay as it is".utf8)
        try text.write(to: URL(fileURLWithPath: file))
        XCTAssertThrowsError(try SQLiteStore(path: file))
        XCTAssertEqual(try Data(contentsOf: URL(fileURLWithPath: file)), text)
        XCTAssertThrowsError(try SQLiteStore(path: folder.appendingPathComponent("no/such/folder/s.sqlite").path))
    }

    func testADamagedRowIsAFailureAndNeverReadsAsNoRecord() throws {
        let store = try SQLiteStore(path: file)
        try store.save(note, at: home + "items/i1")
        try store.save(note, at: home + "items/i2")
        try store.run("UPDATE records SET json = '{\"name\":' WHERE id = 'i1'")
        XCTAssertThrowsError(try store.record(at: home + "items/i1"))
        XCTAssertThrowsError(try store.records(in: home + "items"))
        XCTAssertEqual(try store.record(at: home + "items/i2"), note)

        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        XCTAssertEqual(code(h.handle(message("get", home + "items/i1"))), "unavailable")
        XCTAssertEqual(code(h.handle(message("list", home + "items"))), "unavailable")
        // a save over the damaged row cannot be checked against it, so it is not made
        let over = note.merging(["rev": .number(9)]) { $1 }
        XCTAssertEqual(code(h.handle(message("set", home + "items/i1", over))), "unavailable")
        XCTAssertEqual(code(h.handle(message("update", home + "items/i1", ["rev": .number(9)]))), "unavailable")
        XCTAssertThrowsError(try store.record(at: home + "items/i1"), "the damaged row is still as it was")
        // a listener is told the store failed, once, and is then let go
        let told = h.handle(watch(5, "list", home + "items"))
        XCTAssertEqual(told.count, 1)
        XCTAssertEqual(told.first?.object?["watch"], .number(5))
        XCTAssertEqual(told.first?.object?["error"]?.object?["code"], .string("unavailable"))
        XCTAssertNil(told.first?.object?["docs"])
        let next = note.merging(["rev": .number(2)]) { $1 }
        XCTAssertEqual(h.handle(message("set", home + "items/i2", next)).count, 1, "the listener was let go")
    }

    func testASaveTheStoreCannotKeepIsAnErrorAndNoListenerHearsOfIt() throws {
        let disk = FullDisk()
        disk.under.save(note, at: home + "items/i1")
        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: disk)
        XCTAssertEqual(h.handle(watch(1, "list", home + "items")).count, 1)
        let next = note.merging(["name": .string("Lost"), "rev": .number(2)]) { $1 }
        for answers in [
            h.handle(message("set", home + "items/i1", next)),
            h.handle(message("update", home + "items/i1", ["name": .string("Lost"), "rev": .number(2)])),
            h.handle(message("delete", home + "items/i1")),
            h.handle(message("set", home + "items/i7", note)),
        ] {
            XCTAssertEqual(code(answers), "unavailable")
            XCTAssertEqual(answers.count, 1, "no listener hears of a change that did not happen")
        }
        XCTAssertEqual(disk.under.record(at: home + "items/i1"), note)
    }

    func testTheSampleIsPutInAnEmptyStoreOnceAndNeverOverWhatIsThere() throws {
        do {
            let store = try SQLiteStore.sample(path: file, personId: "n1")
            XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Sample note"))
            let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
            let renamed: Record = ["name": .string("Renamed by the person"), "rev": .number(2)]
            XCTAssertNil(code(h.handle(message("update", home + "items/i1", renamed))))
        }
        let again = try SQLiteStore.sample(path: file, personId: "n1")
        XCTAssertEqual(try again.record(at: home + "items/i1")?["name"], .string("Renamed by the person"))
        XCTAssertEqual(try again.records(in: home + "topics").count, 1)
    }

    // test_research_app_ios_app proves research_app_ios_app: the apps keep their store in a folder of their own.
    func testAnAppsOwnStoreFolderIsMadeWhenItIsNotThereAndKeepsWhatWasSaved() throws {
        let own = folder.appendingPathComponent("Application Support/ThoughtKnot Research (sample data)")
        do {
            let store = try SQLiteStore.sample(inFolder: own, personId: "n1")
            let renamed = note.merging(["name": .string("Kept"), "rev": .number(2)]) { $1 }
            try store.save(renamed, at: home + "items/i1")
        }
        XCTAssertTrue(FileManager.default.fileExists(atPath: own.appendingPathComponent("sample.sqlite").path))
        let again = try SQLiteStore.sample(inFolder: own, personId: "n1")
        XCTAssertEqual(try again.record(at: home + "items/i1")?["name"], .string("Kept"))
        // a folder that cannot be made is an error, never a store somewhere else
        let blocked = folder.appendingPathComponent("a-file")
        try Data("x".utf8).write(to: blocked)
        XCTAssertThrowsError(try SQLiteStore.sample(inFolder: blocked.appendingPathComponent("in"), personId: "n1"))
    }

    func testAStaleSaveIsRefusedOnTheStoreOnTheDeviceAfterItIsOpenedAgain() throws {
        do {
            let store = try SQLiteStore(path: file)
            let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
            XCTAssertNil(code(h.handle(message("set", home + "items/i1", note))))
            let second = note.merging(["name": .string("Second"), "rev": .number(2)]) { $1 }
            XCTAssertNil(code(h.handle(message("set", home + "items/i1", second))))
        }
        let store = try SQLiteStore(path: file)
        let h = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        let old = note.merging(["name": .string("From the first copy"), "rev": .number(2)]) { $1 }
        XCTAssertEqual(code(h.handle(message("set", home + "items/i1", old))), "aborted")
        XCTAssertEqual(code(h.handle(message("update", home + "items/i1", ["name": .string("Old")]))), "aborted")
        XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Second"))
        let third = note.merging(["name": .string("Third"), "rev": .number(3)]) { $1 }
        XCTAssertNil(code(h.handle(message("set", home + "items/i1", third))))
        XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Third"))
    }
}
