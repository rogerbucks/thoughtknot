// The store on the device: one SQLite file. Each record is one row, kept as JSON text under its collection and id.
// A save or a removal is one statement, so it happens whole or not at all, and SQLite's journal keeps the file whole
// when the app stops midway. A failure is thrown, never swallowed: the caller must not believe a record was kept.
// Given a cipher, the store is sealed: each record's JSON is encrypted before it is written. A record's collection
// and id, and how long it is, stay readable in the file. What the record says does not.
import Foundation

#if canImport(SQLite3)
import SQLite3
#else
import CSQLite
#endif

/// Why the store on the device could not do what was asked.
public struct StoreFailure: Error, Equatable, CustomStringConvertible {
    public let what: String
    public init(what: String) { self.what = what }
    public var description: String { what }
}

/// A store in one SQLite file. Use one store from one thread at a time.
public final class SQLiteStore: RecordStore {
    private var db: OpaquePointer?
    // sqlite3 keeps the bound text only while the call runs unless told to copy it
    private let copied = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    /// The key the store is sealed with, or nil for a store that is not sealed.
    private let cipher: RecordCipher?
    /// What a sealed record's text starts with. A record's own JSON starts with a brace, so the two are never taken
    /// for each other.
    static let sealedMark = "tk1:"
    private static let checkPlace = "meta/check"
    private static let checkWord = "thoughtknot"

    /// Opens the store at `path`, making the file when it is not there. `":memory:"` keeps nothing on disk.
    ///
    /// - Parameter cipher: the key of a sealed store. A store that is not sealed yet is sealed with it, whole or
    ///   not at all. A sealed store opens only with the key that sealed it.
    /// - Throws: `StoreLocked` when the store is sealed and no key, or another key, is given.
    public init(path: String, cipher: RecordCipher? = nil) throws {
        self.cipher = cipher
        guard sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK
        else {
            let why = db.map { String(cString: sqlite3_errmsg($0)) } ?? "no memory"
            sqlite3_close(db)
            db = nil
            throw StoreFailure(what: "The store could not be opened: \(why)")
        }
        // a write waits for the journal to reach the disk, and a reader never sees half a write
        try run("PRAGMA journal_mode = WAL")
        try run("PRAGMA synchronous = FULL")
        try run(
            """
            CREATE TABLE IF NOT EXISTS records (
                collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL,
                PRIMARY KEY (collection, id)
            ) WITHOUT ROWID
            """)
        try run("CREATE TABLE IF NOT EXISTS meta (key TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID")
        // what is removed or replaced is wiped in the file, not only unlisted
        try run("PRAGMA secure_delete = ON")
        let sealedBy = try meta("sealed")
        if let sealedBy {
            guard let cipher else { throw StoreLocked(.noKey) }
            guard sealedBy == cipher.keyId, let check = try meta("check"),
                let bytes = Data(base64Encoded: check),
                (try? cipher.open(bytes, for: Self.checkPlace)) == Data(Self.checkWord.utf8)
            else { throw StoreLocked(.otherKey) }
        } else if let cipher {
            try sealAll(with: cipher)
        }
    }

    /// The name of the key a store file is sealed with, or nil when it is not sealed or is not there.
    /// It opens nothing: an app asks this to learn whether it needs a key before it has one.
    public static func sealedBy(path: String) throws -> String? {
        guard FileManager.default.fileExists(atPath: path) else { return nil }
        var found: OpaquePointer?
        defer { sqlite3_close(found) }
        guard sqlite3_open_v2(path, &found, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else {
            throw StoreFailure(what: "The store could not be opened.")
        }
        var s: OpaquePointer?
        // a store made before sealing has no such table, and so is not sealed
        guard sqlite3_prepare_v2(found, "SELECT value FROM meta WHERE key = 'sealed'", -1, &s, nil) == SQLITE_OK, let s
        else { return nil }
        defer { sqlite3_finalize(s) }
        guard sqlite3_step(s) == SQLITE_ROW, let text = sqlite3_column_text(s, 0) else { return nil }
        return String(cString: text)
    }

    private func meta(_ key: String) throws -> String? {
        var rows: [String] = []
        try statement("SELECT value FROM meta WHERE key = ?", [key]) { s in rows.append(self.text(s, 0)) }
        return rows.first
    }

    /// Seals every record of a store that is not sealed: all of them, or the store is left exactly as it was.
    /// Each sealed record is opened again and compared with what it was before it takes the plain one's place.
    private func sealAll(with cipher: RecordCipher) throws {
        try run("BEGIN IMMEDIATE")
        do {
            var rows: [(String, String, String)] = []
            try statement("SELECT collection, id, json FROM records", []) { s in
                rows.append((self.text(s, 0), self.text(s, 1), self.text(s, 2)))
            }
            for (collection, id, json) in rows {
                let place = "\(collection)/\(id)"
                guard !json.hasPrefix(Self.sealedMark) else {
                    throw StoreFailure(what: "The record at \(place) is sealed in a store that is not.")
                }
                let sealed = try Self.sealed(json, for: place, with: cipher)
                guard try Self.opened(sealed, for: place, with: cipher) == json else {
                    throw StoreFailure(what: "The record at \(place) did not come back from its seal as it went in.")
                }
                try statement("UPDATE records SET json = ? WHERE collection = ? AND id = ?", [sealed, collection, id])
            }
            var left = 0
            try statement("SELECT count(*) FROM records WHERE substr(json, 1, 4) <> ?", [Self.sealedMark]) { s in
                left = Int(sqlite3_column_int64(s, 0))
            }
            guard left == 0 else { throw StoreFailure(what: "\(left) records were left unsealed.") }
            let check = try cipher.seal(Data(Self.checkWord.utf8), for: Self.checkPlace).base64EncodedString()
            try statement("INSERT OR REPLACE INTO meta (key, value) VALUES ('sealed', ?)", [cipher.keyId])
            try statement("INSERT OR REPLACE INTO meta (key, value) VALUES ('check', ?)", [check])
            try run("COMMIT")
        } catch {
            try? run("ROLLBACK")
            throw error
        }
        // the plain text the file held is in pages no row uses now: they are written over and given back
        try? run("PRAGMA wal_checkpoint(TRUNCATE)")
        try? run("VACUUM")
        try? run("PRAGMA wal_checkpoint(TRUNCATE)")
    }

    private static func sealed(_ json: String, for place: String, with cipher: RecordCipher) throws -> String {
        sealedMark + (try cipher.seal(Data(json.utf8), for: place)).base64EncodedString()
    }

    private static func opened(_ text: String, for place: String, with cipher: RecordCipher) throws -> String {
        guard text.hasPrefix(sealedMark), let bytes = Data(base64Encoded: String(text.dropFirst(sealedMark.count))),
            let plain = try? cipher.open(bytes, for: place)
        else { throw StoreFailure(what: "The record at \(place) cannot be opened.") }
        return String(decoding: plain, as: UTF8.self)
    }

    deinit {
        sqlite3_close(db)
    }

    private func failure(_ doing: String) -> StoreFailure {
        StoreFailure(what: "\(doing): \(db.map { String(cString: sqlite3_errmsg($0)) } ?? "the store is closed")")
    }

    /// Runs SQL that takes no values. Not public: the tests use it to damage a row.
    func run(_ sql: String) throws {
        guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw failure("The store refused a command") }
    }

    /// Runs one statement with text bound to its question marks, handing each row to `row`.
    private func statement(_ sql: String, _ texts: [String], row: (OpaquePointer) -> Void = { _ in }) throws {
        var s: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &s, nil) == SQLITE_OK, let s else { throw failure("The store refused a command") }
        defer { sqlite3_finalize(s) }
        for (i, text) in texts.enumerated() {
            guard sqlite3_bind_text(s, Int32(i + 1), text, -1, copied) == SQLITE_OK else {
                throw failure("The store refused a value")
            }
        }
        while true {
            let step = sqlite3_step(s)
            if step == SQLITE_ROW {
                row(s)
            } else if step == SQLITE_DONE {
                return
            } else {
                throw failure("The store could not finish")
            }
        }
    }

    private func text(_ s: OpaquePointer, _ column: Int32) -> String {
        sqlite3_column_text(s, column).map { String(cString: $0) } ?? ""
    }

    /// A row's JSON as a record. A row that is not a record is a failure: it is never guessed at, and never read as
    /// "not there", which would let a save go over it unchecked.
    private func decoded(_ stored: String, _ place: String) throws -> Record {
        // in a sealed store a row that is not sealed is a failure too: plain text put there is never believed
        let json = try cipher.map { try Self.opened(stored, for: place, with: $0) } ?? stored
        guard let r = (try? JSONDecoder().decode(Value.self, from: Data(json.utf8)))?.object else {
            throw StoreFailure(what: "The record at \(place) cannot be read.")
        }
        return r
    }

    public func record(at path: String) throws -> Record? {
        guard let p = splitPath(path) else { return nil }
        var rows: [String] = []
        try statement("SELECT json FROM records WHERE collection = ? AND id = ?", [p.collection, p.id]) { s in
            rows.append(self.text(s, 0))
        }
        return try rows.first.map { try decoded($0, path) }
    }

    public func records(in collection: String) throws -> [String: Record] {
        var rows: [(String, String)] = []
        try statement("SELECT id, json FROM records WHERE collection = ?", [collection]) { s in
            rows.append((self.text(s, 0), self.text(s, 1)))
        }
        var found: [String: Record] = [:]
        for (id, json) in rows { found[id] = try decoded(json, "\(collection)/\(id)") }
        return found
    }

    public func save(_ record: Record, at path: String) throws {
        guard let p = splitPath(path) else { throw StoreFailure(what: "That is not a record's place.") }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(Value.object(record)) else {
            throw StoreFailure(what: "That record cannot be written as JSON.")
        }
        let json = String(decoding: data, as: UTF8.self)
        let kept = try cipher.map { try Self.sealed(json, for: "\(p.collection)/\(p.id)", with: $0) } ?? json
        try statement(
            "INSERT INTO records (collection, id, json) VALUES (?, ?, ?) "
                + "ON CONFLICT (collection, id) DO UPDATE SET json = excluded.json",
            [p.collection, p.id, kept])
    }

    /// One transaction: every record is kept, or the store is left exactly as it was.
    public func saveAll(_ records: [(path: String, record: Record)]) throws {
        guard records.allSatisfy({ splitPath($0.path) != nil }) else {
            throw StoreFailure(what: "That is not a record's place.")
        }
        try run("BEGIN IMMEDIATE")
        do {
            for r in records { try save(r.record, at: r.path) }
            try run("COMMIT")
        } catch {
            try? run("ROLLBACK")
            throw error
        }
    }

    public func remove(at path: String) throws {
        guard let p = splitPath(path) else { throw StoreFailure(what: "That is not a record's place.") }
        try statement("DELETE FROM records WHERE collection = ? AND id = ?", [p.collection, p.id])
    }
}
