// The store on the device: one SQLite file. Each record is one row, kept as JSON text under its collection and id.
// A save or a removal is one statement, so it happens whole or not at all, and SQLite's journal keeps the file whole
// when the app stops midway. A failure is thrown, never swallowed: the caller must not believe a record was kept.
import Foundation

#if canImport(SQLite3)
import SQLite3
#else
import CSQLite
#endif

/// Why the store on the device could not do what was asked.
public struct StoreFailure: Error, Equatable, CustomStringConvertible {
    public let what: String
    public var description: String { what }
}

/// A store in one SQLite file. Use one store from one thread at a time.
public final class SQLiteStore: RecordStore {
    private var db: OpaquePointer?
    // sqlite3 keeps the bound text only while the call runs unless told to copy it
    private let copied = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    /// Opens the store at `path`, making the file when it is not there. `":memory:"` keeps nothing on disk.
    public init(path: String) throws {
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
    private func decoded(_ json: String, _ place: String) throws -> Record {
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
        try statement(
            "INSERT INTO records (collection, id, json) VALUES (?, ?, ?) "
                + "ON CONFLICT (collection, id) DO UPDATE SET json = excluded.json",
            [p.collection, p.id, String(decoding: data, as: UTF8.self)])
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
