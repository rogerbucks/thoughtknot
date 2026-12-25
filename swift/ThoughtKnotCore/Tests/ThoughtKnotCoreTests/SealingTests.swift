// A sealed store, a sealed backup and the recovery key (packages/research/spec/64-native-apps.md, "Encryption").
// Requirement research_app_sealed_store. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

#if canImport(SQLite3)
import SQLite3
#else
import CSQLite
#endif

/// A stand-in for the cipher, for a machine without CryptoKit. It is NOT a cipher: it hides bytes just enough for
/// these tests to see what is and is not written. It refuses another key and another place, as the real one does.
struct TestCipher: RecordCipher {
    let word: UInt8
    var keyId: String { "test-\(word)" }
    private func mark(_ place: String) -> [UInt8] { Array("\(word)|\(place)|".utf8) }
    func seal(_ plain: Data, for place: String) throws -> Data {
        Data(mark(place) + plain.map { $0 ^ word ^ 0x5A })
    }
    func open(_ sealed: Data, for place: String) throws -> Data {
        let m = mark(place)
        guard sealed.count >= m.count, Array(sealed.prefix(m.count)) == m else {
            throw StoreFailure(what: "The seal does not open.")
        }
        return Data(sealed.dropFirst(m.count).map { $0 ^ word ^ 0x5A })
    }
}

private let home = "data/users/person-7f3a/rb/"

final class SealingTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("tk-seal-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: folder) }

    private var path: String { folder.appendingPathComponent("s.sqlite").path }

    /// Every record text in the file, as it is stored.
    private func stored() throws -> [String] {
        var found: OpaquePointer?
        defer { sqlite3_close(found) }
        XCTAssertEqual(sqlite3_open_v2(path, &found, SQLITE_OPEN_READONLY, nil), SQLITE_OK)
        var s: OpaquePointer?
        defer { sqlite3_finalize(s) }
        XCTAssertEqual(sqlite3_prepare_v2(found, "SELECT json FROM records ORDER BY collection, id", -1, &s, nil), SQLITE_OK)
        var rows: [String] = []
        while sqlite3_step(s) == SQLITE_ROW { rows.append(String(cString: sqlite3_column_text(s, 0))) }
        return rows
    }

    /// Whether the bytes of the store's files hold a word anywhere.
    private func filesHold(_ word: String) throws -> Bool {
        for name in try FileManager.default.contentsOfDirectory(atPath: folder.path) {
            let bytes = try Data(contentsOf: folder.appendingPathComponent(name))
            if bytes.range(of: Data(word.utf8)) != nil { return true }
        }
        return false
    }

    private func fill(_ store: SQLiteStore) throws {
        let item: Record = [
            "topic": .string("t1"), "name": .string("Quillfeather"), "status": .string("official"),
            "verifiedBy": .string("person-7f3a"), "rev": .number(4),
        ]
        try store.save(["name": .string("Marblewick"), "rev": .number(1)], at: home + "topics/t1")
        try store.save(item, at: home + "items/i1")
        try store.save(["topic": .string("t1"), "name": .string("Tanglewood"), "rev": .number(2)], at: home + "items/i2")
    }

    func testASealedStoreKeepsNoRecordTextAndReadsEachRecordBack() throws {
        let store = try SQLiteStore(path: path, cipher: TestCipher(word: 7))
        try fill(store)
        XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Quillfeather"))
        XCTAssertEqual(try store.records(in: home + "items").count, 2)
        for row in try stored() { XCTAssertTrue(row.hasPrefix("tk1:"), "a record is kept unsealed") }
        try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        XCTAssertFalse(try filesHold("Quillfeather"))
        XCTAssertFalse(try filesHold("official"))
    }

    func testAPlainStoreIsSealedWholeAndNothingInItChanges() throws {
        var before: [String: Record] = [:]
        do {
            let plain = try SQLiteStore(path: path)
            try fill(plain)
            before = try plain.records(in: home + "items")
            try plain.run("PRAGMA wal_checkpoint(TRUNCATE)")
        }
        XCTAssertTrue(try filesHold("Quillfeather"))
        XCTAssertNil(try SQLiteStore.sealedBy(path: path))
        do {
            let sealed = try SQLiteStore(path: path, cipher: TestCipher(word: 7))
            XCTAssertEqual(try sealed.records(in: home + "items"), before)
            XCTAssertEqual(try sealed.record(at: home + "topics/t1")?["name"], .string("Marblewick"))
        }
        XCTAssertEqual(try SQLiteStore.sealedBy(path: path), "test-7")
        for row in try stored() { XCTAssertTrue(row.hasPrefix("tk1:")) }
        // the plain words the file held are gone from its pages too, not only from its rows
        XCTAssertFalse(try filesHold("Quillfeather"))
        XCTAssertFalse(try filesHold("Tanglewood"))
        // and it opens again with the same key, as it was
        XCTAssertEqual(try SQLiteStore(path: path, cipher: TestCipher(word: 7)).records(in: home + "items"), before)
    }

    func testASealedStoreDoesNotOpenWithoutItsKeyOrWithAnother() throws {
        try fill(try SQLiteStore(path: path, cipher: TestCipher(word: 7)))
        XCTAssertThrowsError(try SQLiteStore(path: path)) { XCTAssertEqual($0 as? StoreLocked, StoreLocked(.noKey)) }
        XCTAssertThrowsError(try SQLiteStore(path: path, cipher: TestCipher(word: 9))) {
            XCTAssertEqual($0 as? StoreLocked, StoreLocked(.otherKey))
        }
        // neither try changed anything: the right key still opens every record
        XCTAssertEqual(try SQLiteStore(path: path, cipher: TestCipher(word: 7)).records(in: home + "items").count, 2)
    }

    func testASealThatFailsPartWayLeavesThePlainStoreAsItWas() throws {
        /// Seals the first record and fails at the second.
        final class Failing: RecordCipher, @unchecked Sendable {
            var count = 0
            let inner = TestCipher(word: 7)
            var keyId: String { inner.keyId }
            func seal(_ plain: Data, for place: String) throws -> Data {
                count += 1
                if count == 2 { throw StoreFailure(what: "made to fail") }
                return try inner.seal(plain, for: place)
            }
            func open(_ sealed: Data, for place: String) throws -> Data { try inner.open(sealed, for: place) }
        }
        try fill(try SQLiteStore(path: path))
        XCTAssertThrowsError(try SQLiteStore(path: path, cipher: Failing()))
        XCTAssertNil(try SQLiteStore.sealedBy(path: path))
        let plain = try SQLiteStore(path: path)
        XCTAssertEqual(try plain.records(in: home + "items").count, 2)
        XCTAssertEqual(try plain.record(at: home + "items/i1")?["status"], .string("official"))
    }

    func testARecordMovedToAnotherPlaceOrPutInPlainIsNotBelieved() throws {
        let store = try SQLiteStore(path: path, cipher: TestCipher(word: 7))
        try fill(store)
        // the sealed text of one record, put under another's id
        try store.run(
            "UPDATE records SET json = (SELECT json FROM records WHERE id = 'i1') WHERE id = 'i2'")
        XCTAssertThrowsError(try store.record(at: home + "items/i2"))
        // plain text written into the file from outside
        try store.run("UPDATE records SET json = '{\"name\":\"Forged\",\"status\":\"official\"}' WHERE id = 't1'")
        XCTAssertThrowsError(try store.record(at: home + "topics/t1"))
        XCTAssertEqual(try store.record(at: home + "items/i1")?["name"], .string("Quillfeather"))
    }

    func testARestoreIntoASealedStoreIsWrittenSealedAndWhole() throws {
        let store = try SQLiteStore(path: path, cipher: TestCipher(word: 7))
        let host = BridgeHost(personId: "person-7f3a", personName: "Sample Person", store: store)
        let file = """
            {"format":"thoughtknot-backup","version":1,"user":"person-7f3a","count":2,"collections":{
            "topics":[{"id":"t1","home":"p","data":{"name":"Marblewick","rev":1}}],
            "items":[{"id":"i1","home":"p","data":{"topic":"t1","name":"Quillfeather","status":"official","verifiedAt":700,"verifiedBy":"person-7f3a","rev":4}}]}}
            """
        let done = try host.write(restore: try host.offer(importOf: file, now: 1000))
        XCTAssertEqual(done.result.paths.count, 2)
        XCTAssertEqual(try store.record(at: home + "items/i1")?["status"], .string("official"))
        for row in try stored() { XCTAssertTrue(row.hasPrefix("tk1:")) }
    }

    private let backupFile = """
        {"format":"thoughtknot-backup","version":1,"user":"person-7f3a","count":2,"collections":{
        "topics":[{"id":"t1","home":"p","data":{"name":"Marblewick","rev":1}}],
        "items":[{"id":"i1","home":"p","data":{"topic":"t1","name":"Quillfeather","status":"official",\
        "verifiedAt":700,"verifiedBy":"person-7f3a","rev":4}}]}}
        """

    private func copies(_ own: URL) throws -> [String] {
        let at = own.appendingPathComponent("copies")
        guard FileManager.default.fileExists(atPath: at.path) else { return [] }
        return try FileManager.default.contentsOfDirectory(atPath: at.path).sorted()
    }

    func testAWorkspaceKeptInPlainIsSealedWhenTheDeviceHoldsAKeyAndStaysWhole() throws {
        let own = folder.appendingPathComponent("ThoughtKnot")
        try Workspace.start(from: backupFile, name: "Sample Person", inFolder: own, now: 1000)
        let plain = try XCTUnwrap(try Workspace.open(inFolder: own, build: "100"))
        let before = try plain.store.records(in: home + "items")
        XCTAssertEqual(before["i1"]?["status"], .string("official"))
        XCTAssertEqual(try copies(own), ["100"])

        let sealed = try XCTUnwrap(try Workspace.open(inFolder: own, cipher: TestCipher(word: 7), build: "101"))
        XCTAssertEqual(try sealed.store.records(in: home + "items"), before)
        XCTAssertEqual(sealed.person.id, "person-7f3a")
        // the copies made while it was plain are gone, and the one that is kept is sealed
        XCTAssertEqual(try copies(own), ["101"])
        let copy = own.appendingPathComponent("copies/101/workspace.sqlite").path
        XCTAssertEqual(try SQLiteStore.sealedBy(path: copy), "test-7")
        let bytes = try Data(contentsOf: URL(fileURLWithPath: copy))
        XCTAssertNil(bytes.range(of: Data("Quillfeather".utf8)))

        // without the key the workspace does not open, and the sample is not what the caller is given
        XCTAssertThrowsError(try Workspace.open(inFolder: own)) { XCTAssertEqual($0 as? StoreLocked, StoreLocked(.noKey)) }
    }

    func testEachBuildCopiesTheStoreOnceBeforeItOpensItAndOnlyTheNewestCopiesStay() throws {
        let own = folder.appendingPathComponent("ThoughtKnot")
        try Workspace.start(from: backupFile, name: "Sample Person", inFolder: own, now: 1000)
        _ = try Workspace.open(inFolder: own, build: "100")
        // the copy is of the store as it stood: a change made by this build is not in it
        do {
            let open = try XCTUnwrap(try Workspace.open(inFolder: own, build: "100"))
            try open.store.save(["topic": .string("t1"), "name": .string("Later"), "rev": .number(1)], at: home + "items/i2")
            try open.store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        }
        XCTAssertEqual(try copies(own), ["100"])
        let copy = try SQLiteStore(path: own.appendingPathComponent("copies/100/workspace.sqlite").path)
        XCTAssertEqual(try copy.records(in: home + "items").count, 1)
        for build in ["101", "102", "103"] { _ = try Workspace.open(inFolder: own, build: build) }
        XCTAssertEqual(try copies(own).count, 3)
        XCTAssertTrue(try copies(own).contains("103"))
        XCTAssertThrowsError(try Workspace.open(inFolder: own, build: "../x"))
    }

    func testAWorkspaceStartedOnADeviceWithAKeyIsSealedFromItsFirstRecord() throws {
        let own = folder.appendingPathComponent("ThoughtKnot")
        try Workspace.start(from: backupFile, name: "Sample Person", inFolder: own, now: 1000, cipher: TestCipher(word: 7))
        XCTAssertEqual(try SQLiteStore.sealedBy(path: own.appendingPathComponent("workspace.sqlite").path), "test-7")
        let bytes = try Data(contentsOf: own.appendingPathComponent("workspace.sqlite"))
        XCTAssertNil(bytes.range(of: Data("Quillfeather".utf8)))
        let open = try XCTUnwrap(try Workspace.open(inFolder: own, cipher: TestCipher(word: 7)))
        XCTAssertEqual(try open.store.record(at: home + "items/i1")?["status"], .string("official"))
    }

    func testARecoveryKeyReadsBackAndAMistypedOneDoesNot() throws {
        let key = Data((0..<32).map { UInt8(($0 * 37 + 11) & 0xFF) })
        let text = RecoveryKey.text(for: key)
        XCTAssertTrue(text.hasPrefix("TK1-"))
        XCTAssertEqual(RecoveryKey.key(from: text), key)
        // typed in small letters, with spaces, and with the letters people take for digits
        let loose = text.lowercased().replacingOccurrences(of: "-", with: " ").replacingOccurrences(of: "0", with: "o")
        XCTAssertEqual(RecoveryKey.key(from: loose), key)
        // one character changed
        var chars = Array(text)
        chars[10] = chars[10] == "A" ? "B" : "A"
        XCTAssertNil(RecoveryKey.key(from: String(chars)))
        XCTAssertNil(RecoveryKey.key(from: String(text.dropLast(2))))
        XCTAssertNil(RecoveryKey.key(from: "not a key"))
        for c in text { XCTAssertFalse("ILOU".contains(c), "a letter that is easy to misread") }
    }

    func testASealedBackupHoldsNoRecordTextAndOpensOnlyWithItsKey() throws {
        let plain = #"{"format":"thoughtknot-backup","version":1,"user":"person-7f3a","count":1,"collections":{"items":[{"id":"i1","home":"p","data":{"name":"Quillfeather"}}]}}"#
        let sealed = try sealBackup(plain, user: "person-7f3a", cipher: TestCipher(word: 7))
        XCTAssertFalse(sealed.contains("Quillfeather"))
        XCTAssertTrue(sealed.contains("thoughtknot-backup-sealed"))
        XCTAssertEqual(try openBackup(sealed, cipher: TestCipher(word: 7)), plain)
        XCTAssertThrowsError(try openBackup(sealed, cipher: nil)) { XCTAssertEqual($0 as? StoreLocked, StoreLocked(.noKey)) }
        XCTAssertThrowsError(try openBackup(sealed, cipher: TestCipher(word: 9))) {
            XCTAssertEqual($0 as? StoreLocked, StoreLocked(.otherKey))
        }
        // a file that is not sealed is answered as it is, with or without a key
        XCTAssertEqual(try openBackup(plain, cipher: nil), plain)
        XCTAssertEqual(try openBackup(plain, cipher: TestCipher(word: 7)), plain)
        // a sealed file whose seal was cut does not open, and says so
        let cut = sealed.replacingOccurrences(of: "\"sealed\":\"", with: "\"sealed\":\"AAAA")
        XCTAssertThrowsError(try openBackup(cut, cipher: TestCipher(word: 7))) { XCTAssertTrue($0 is Refusal) }
    }

    #if canImport(CryptoKit)
    func testTheRealCipherSealsOpensAndRefusesAnotherKeyAndPlace() throws {
        let key = AESCipher.newKey()
        let cipher = try AESCipher(key: key)
        let sealed = try cipher.seal(Data("Quillfeather".utf8), for: "items/i1")
        XCTAssertNil(sealed.range(of: Data("Quillfeather".utf8)))
        XCTAssertEqual(try cipher.open(sealed, for: "items/i1"), Data("Quillfeather".utf8))
        XCTAssertNotEqual(try cipher.seal(Data("Quillfeather".utf8), for: "items/i1"), sealed)
        XCTAssertThrowsError(try cipher.open(sealed, for: "items/i2"))
        XCTAssertThrowsError(try AESCipher(key: AESCipher.newKey()).open(sealed, for: "items/i1"))
        XCTAssertEqual(try AESCipher(key: RecoveryKey.key(from: RecoveryKey.text(for: key))!).keyId, cipher.keyId)
        XCTAssertThrowsError(try AESCipher(key: Data(count: 16)))
    }
    #endif
}
