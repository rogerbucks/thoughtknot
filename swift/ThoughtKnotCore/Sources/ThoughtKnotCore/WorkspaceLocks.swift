// A workspace may have a key of its own (packages/research/spec/64-native-apps.md, "A key for one workspace").
// Its records are then sealed with that key before they reach the store, on top of whatever seals the whole store.
// While the workspace is locked the key is not in memory: its records cannot be read, changed or removed, by a
// page or by the app. The workspace's own record is not sealed this way, so a locked workspace still shows its name.
import Foundation

/// Why a record could not be read or written: its workspace is locked.
public struct WorkspaceLocked: Error, Equatable, CustomStringConvertible {
    public let workspace: String
    public init(workspace: String) { self.workspace = workspace }
    public var description: String { "That workspace is locked. Unlock it first." }
}

/// A record of a workspace with its own key, as the store keeps it: the workspace, the name of its key, and the
/// sealed record. Nothing else is in it.
struct SealedRecord: Equatable {
    let workspace: String
    let key: String
    let box: Data

    init(workspace: String, key: String, box: Data) {
        self.workspace = workspace
        self.key = key
        self.box = box
    }

    /// Reads a stored record as a sealed one. A record of any other shape is not one.
    init?(_ record: Record) {
        guard record.count == 3, let workspace = record["sealedFor"]?.string, !workspace.isEmpty,
            let key = record["key"]?.string, !key.isEmpty, let text = record["box"]?.string,
            let box = Data(base64Encoded: text)
        else { return nil }
        self.init(workspace: workspace, key: key, box: box)
    }

    var record: Record {
        ["sealedFor": .string(workspace), "key": .string(key), "box": .string(box.base64EncodedString())]
    }
}

/// Whether a workspace has a key of its own, and whether that key is in memory now.
public enum LockState: Equatable, Sendable {
    case noKey
    case open
    case locked
}

/// The kinds of record a workspace's key seals: every kind a backup holds but the workspace's own record, and the
/// recycle bin and the earlier versions.
let lockedCollections = restoredCollections.filter { $0 != "topics" } + ["bin", "versions"]

/// A store that seals the records of each workspace that has its own key. It keeps them in another store.
///
/// Use one of these from one thread at a time, as the store under it.
public final class LockingStore: RecordStore {
    private let inner: RecordStore
    private let person: String
    /// The keys in memory, by workspace. A workspace with a key that is not here is locked.
    private var keys: [String: RecordCipher] = [:]
    /// The workspaces that have a key, with the name of each key. Read from the store when first asked.
    private var known: [String: Record]?

    private static let checkWord = "thoughtknot workspace"

    /// - Parameters:
    ///   - inner: the store that keeps the records.
    ///   - person: the id of the person whose workspaces these are.
    public init(over inner: RecordStore, person: String) {
        self.inner = inner
        self.person = person
    }

    var home: String { "data/users/\(person)/rb/" }
    /// Where the list of keyed workspaces is kept. A page may write only the person's own data, and this is not in it.
    var locksHome: String { "locks/\(person)" }

    private func locks() throws -> [String: Record] {
        if let known { return known }
        let read = try inner.records(in: locksHome)
        known = read
        return read
    }

    /// Whether a workspace has its own key, and whether it is open.
    public func state(of workspace: String) throws -> LockState {
        guard try locks()[workspace] != nil else { return .noKey }
        return keys[workspace] == nil ? .locked : .open
    }

    /// The workspaces that have their own key, in the order of their ids.
    public func keyed() throws -> [String] { try locks().keys.sorted() }

    private static func text(_ record: Record) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(Value.object(record))
    }

    private func seal(_ record: Record, at path: String, for workspace: String, with key: RecordCipher) throws -> Record {
        let sealed = SealedRecord(
            workspace: workspace, key: key.keyId, box: try key.seal(try Self.text(record), for: path))
        // what was sealed is opened again and compared before it takes the record's place
        guard try open(sealed, at: path, with: key) == record else {
            throw StoreFailure(what: "The record at \(path) did not come back from its seal as it went in.")
        }
        return sealed.record
    }

    private func open(_ sealed: SealedRecord, at path: String, with key: RecordCipher) throws -> Record {
        guard key.keyId == sealed.key,
            case .object(let record)? = try? JSONDecoder().decode(Value.self, from: try key.open(sealed.box, for: path))
        else { throw StoreFailure(what: "The record at \(path) could not be opened with its workspace's key.") }
        return record
    }

    /// The workspace whose key seals a record, when it has one. The workspace's own record is never sealed this
    /// way, and neither is a deleted or earlier copy of it: they say only what the workspace's record says.
    static func workspace(of record: Record, kind: String) -> String? {
        guard lockedCollections.contains(kind) else { return nil }
        if (kind == "bin" || kind == "versions") && record["c"]?.string == "topics" { return nil }
        return record["topic"]?.string.flatMap { $0.isEmpty ? nil : $0 }
    }

    /// The path's collection inside the person's own data, or nil for a path that is somewhere else.
    private func kind(of path: String) -> String? {
        guard path.hasPrefix(home), let p = splitPath(path) else { return nil }
        return String(p.collection.dropFirst(home.count))
    }

    /// A stored record as a reader gets it. It throws for a record of a locked workspace.
    private func shown(_ stored: Record, at path: String) throws -> Record {
        if let sealed = SealedRecord(stored) {
            guard let key = keys[sealed.workspace] else { throw WorkspaceLocked(workspace: sealed.workspace) }
            return try open(sealed, at: path, with: key)
        }
        guard kind(of: path) == "topics", let id = splitPath(path)?.id, try state(of: id) == .locked else { return stored }
        // a locked workspace shows its name, and says that it is locked
        return stored.merging(["locked": .bool(true)]) { $1 }
    }

    public func record(at path: String) throws -> Record? {
        guard let stored = try inner.record(at: path) else { return nil }
        return kind(of: path) == nil ? stored : try shown(stored, at: path)
    }

    /// The records of a collection that can be read now. Those of a locked workspace are left out.
    public func records(in collection: String) throws -> [String: Record] {
        let stored = try inner.records(in: collection)
        guard collection.hasPrefix(home) else { return stored }
        var out: [String: Record] = [:]
        for (id, record) in stored {
            do { out[id] = try shown(record, at: "\(collection)/\(id)") } catch is WorkspaceLocked { continue }
        }
        return out
    }

    /// What the store is to keep for a record. It throws, and nothing is kept, when the record's workspace or the
    /// workspace of the copy it would replace is locked.
    private func kept(_ record: Record, at path: String) throws -> Record {
        guard let kind = kind(of: path) else { return record }
        guard SealedRecord(record) == nil else { throw StoreFailure(what: "That record cannot be kept.") }
        if let stored = try inner.record(at: path), let sealed = SealedRecord(stored), keys[sealed.workspace] == nil {
            throw WorkspaceLocked(workspace: sealed.workspace)
        }
        if kind == "topics" {
            var plain = record
            plain["locked"] = nil
            return plain
        }
        guard let workspace = Self.workspace(of: record, kind: kind), try locks()[workspace] != nil else { return record }
        guard let key = keys[workspace] else { throw WorkspaceLocked(workspace: workspace) }
        return try seal(record, at: path, for: workspace, with: key)
    }

    public func save(_ record: Record, at path: String) throws {
        try inner.save(try kept(record, at: path), at: path)
    }

    public func saveAll(_ records: [(path: String, record: Record)]) throws {
        try inner.saveAll(try records.map { ($0.path, try kept($0.record, at: $0.path)) })
    }

    public func remove(at path: String) throws {
        if let kind = kind(of: path) {
            if let stored = try inner.record(at: path), let sealed = SealedRecord(stored), keys[sealed.workspace] == nil {
                throw WorkspaceLocked(workspace: sealed.workspace)
            }
            // a locked workspace is not removed: its records would stay behind, sealed and without a name
            if kind == "topics", let id = splitPath(path)?.id, try state(of: id) == .locked {
                throw WorkspaceLocked(workspace: id)
            }
        }
        try inner.remove(at: path)
    }

    // MARK: the app's own controls. No message from a page reaches these.

    /// Every stored record of one workspace among the kinds its key seals, as the store keeps it.
    private func rows(of workspace: String) throws -> [(path: String, record: Record)] {
        var out: [(String, Record)] = []
        for kind in lockedCollections {
            for (id, record) in try inner.records(in: home + kind).sorted(by: { $0.key < $1.key }) {
                let sealed = SealedRecord(record)
                if sealed?.workspace == workspace || (sealed == nil && Self.workspace(of: record, kind: kind) == workspace) {
                    out.append(("\(home)\(kind)/\(id)", record))
                }
            }
        }
        return out
    }

    /// Gives a workspace a key of its own and seals its records with it: all of them, or nothing changes.
    /// The workspace is open afterwards.
    ///
    /// - Returns: how many records were sealed.
    @discardableResult
    public func add(key: RecordCipher, to workspace: String) throws -> Int {
        guard try inner.record(at: "\(home)topics/\(workspace)") != nil else {
            throw StoreFailure(what: "There is no such workspace.")
        }
        guard try locks()[workspace] == nil else { throw StoreFailure(what: "That workspace already has a key.") }
        var writes: [(path: String, record: Record)] = []
        for row in try rows(of: workspace) {
            guard SealedRecord(row.record) == nil else {
                throw StoreFailure(what: "The record at \(row.path) is sealed in a workspace that has no key.")
            }
            writes.append((row.path, try seal(row.record, at: row.path, for: workspace, with: key)))
        }
        let place = "\(locksHome)/\(workspace)"
        let check = try key.seal(Data(Self.checkWord.utf8), for: place).base64EncodedString()
        let lock: Record = ["key": .string(key.keyId), "check": .string(check)]
        try inner.saveAll(writes + [(place, lock)])
        known?[workspace] = lock
        keys[workspace] = key
        return writes.count
    }

    /// Opens a locked workspace with its key.
    ///
    /// - Throws: `StoreLocked(.otherKey)` when the key is not the workspace's own.
    public func unlock(_ workspace: String, with key: RecordCipher) throws {
        guard let lock = try locks()[workspace] else { throw StoreFailure(what: "That workspace has no key.") }
        guard lock["key"]?.string == key.keyId, let text = lock["check"]?.string, let check = Data(base64Encoded: text),
            (try? key.open(check, for: "\(locksHome)/\(workspace)")) == Data(Self.checkWord.utf8)
        else { throw StoreLocked(.otherKey) }
        // a record of the workspace that is not sealed, as a restore of an older file can leave one, is sealed now
        var writes: [(path: String, record: Record)] = []
        for row in try rows(of: workspace) where SealedRecord(row.record) == nil {
            writes.append((row.path, try seal(row.record, at: row.path, for: workspace, with: key)))
        }
        if !writes.isEmpty { try inner.saveAll(writes) }
        keys[workspace] = key
    }

    /// Locks a workspace: its key leaves memory.
    public func lock(_ workspace: String) { keys[workspace] = nil }

    /// Locks every workspace that has a key.
    public func lockAll() { keys = [:] }

    /// Takes a workspace's own key away, and keeps its records as the rest of the store is kept. It must be open.
    public func removeKey(of workspace: String) throws {
        guard let key = keys[workspace], try locks()[workspace] != nil else {
            throw WorkspaceLocked(workspace: workspace)
        }
        var writes: [(path: String, record: Record)] = []
        for row in try rows(of: workspace) {
            guard let sealed = SealedRecord(row.record) else { continue }
            writes.append((row.path, try open(sealed, at: row.path, with: key)))
        }
        // the records first: were the app to stop here, they are open and the workspace still has its key
        try inner.saveAll(writes)
        try inner.remove(at: "\(locksHome)/\(workspace)")
        known?[workspace] = nil
        keys[workspace] = nil
    }

    // MARK: what a backup needs

    /// The records of a collection that no workspace's key seals, as the store keeps them.
    func plain(in collection: String) throws -> [String: Record] {
        try inner.records(in: collection).filter { SealedRecord($0.value) == nil }
    }

    /// Every record a workspace's key seals, still sealed, with the list of keyed workspaces.
    func sealedRows() throws -> (rows: [(kind: String, id: String, record: Record)], locks: [String: Record]) {
        var out: [(String, String, Record)] = []
        for kind in lockedCollections {
            for (id, record) in try inner.records(in: home + kind).sorted(by: { $0.key < $1.key })
            where SealedRecord(record) != nil {
                out.append((kind, id, record))
            }
        }
        return (out, try locks())
    }

    /// A stored record as the store keeps it, sealed or not.
    func raw(at path: String) throws -> Record? { try inner.record(at: path) }

    /// Keeps records that are already sealed, and the keyed workspaces they name: all of them or none.
    func keepSealed(_ rows: [(path: String, record: Record)], locks added: [String: Record]) throws {
        try inner.saveAll(rows + added.sorted { $0.key < $1.key }.map { ("\(locksHome)/\($0.key)", $0.value) })
        if !added.isEmpty { known = nil }
    }
}

/// The sealed records of a backup file, checked: those a restore may keep, and how many it may not.
struct SealedRows {
    var rows: [(path: String, workspace: String, record: Record)] = []
    var locks: [String: Record] = [:]
    var bad = 0
}

/// Reads the records of keyed workspaces from a backup file. They stay sealed: nothing here opens one.
///
/// A row is kept only when the app could have written it: a kind a workspace's key seals, an id of a record, a
/// sealed record and nothing more, and a workspace the file itself lists with the same key.
func readSealed(_ backup: BackupFile, me: String) -> SealedRows {
    var out = SealedRows()
    for row in backup.lockList {
        guard let o = row.object, isRecordId(o["id"]), let id = o["id"]?.string, let data = o["data"]?.object,
            data.count == 2, let key = data["key"]?.string, !key.isEmpty, key.utf16.count <= 80,
            let check = data["check"]?.string, check.utf16.count <= 400, Data(base64Encoded: check) != nil,
            out.locks[id] == nil
        else {
            out.bad += 1
            continue
        }
        out.locks[id] = data
    }
    var seen = Set<String>()
    for row in backup.sealedList {
        guard let o = row.object, let kind = o["c"]?.string, lockedCollections.contains(kind), isRecordId(o["id"]),
            let id = o["id"]?.string, let data = o["data"]?.object, let sealed = SealedRecord(data),
            data["box"]?.string.map({ $0.utf8.count <= recordLimit * 2 }) == true,
            out.locks[sealed.workspace]?["key"]?.string == sealed.key, seen.insert("\(kind)/\(id)").inserted
        else {
            out.bad += 1
            continue
        }
        out.rows.append(("data/users/\(me)/rb/\(kind)/\(id)", sealed.workspace, data))
    }
    return out
}

/// The sealed records a restore would add, and those it leaves.
public struct SealedPlan: Equatable, Sendable {
    /// How many sealed records are added. They stay sealed, and no stored record is written over.
    public let add: Int
    /// Sealed records the store already keeps as the file has them.
    public let here: Int
    /// Records the store keeps another copy of. The copy here is kept.
    public let kept: Int
    /// Records of a workspace that has another key here than in the file.
    public let otherKey: Int
    /// Rows the app could not have written.
    public let bad: Int
    let rows: [SealedRow]
    let locks: [String: Record]

    struct SealedRow: Equatable, Sendable {
        let path: String
        let record: Record
    }

    static let none = SealedPlan(add: 0, here: 0, kept: 0, otherKey: 0, bad: 0, rows: [], locks: [:])
}

/// One workspace as the app's own list of keys shows it.
public struct WorkspaceKeyRow: Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let state: LockState
}

extension BridgeHost {
    /// The person's workspaces, in the order of their names, each with whether it has a key and is open.
    public func workspaceKeys() throws -> [WorkspaceKeyRow] {
        try store.records(in: "data/users/\(personId)/rb/topics").map { id, record in
            WorkspaceKeyRow(id: id, name: record["name"]?.string ?? "", state: try locks.state(of: id))
        }.sorted { ($0.name.lowercased(), $0.id) < ($1.name.lowercased(), $1.id) }
    }

    /// Plans the sealed records of a backup file against this person's store. Nothing is written or opened.
    func planSealed(of backup: BackupFile) throws -> SealedPlan {
        let read = readSealed(backup, me: personId)
        if read.rows.isEmpty { return SealedPlan(add: 0, here: 0, kept: 0, otherKey: 0, bad: read.bad, rows: [], locks: [:]) }
        var rows: [SealedPlan.SealedRow] = []
        var wanted: [String: Record] = [:]
        var here = 0, kept = 0, otherKey = 0
        for row in read.rows {
            let lock = read.locks[row.workspace]!
            if let held = try lockHeld(of: row.workspace) {
                guard held["key"] == lock["key"] else {
                    otherKey += 1
                    continue
                }
            } else {
                wanted[row.workspace] = lock
            }
            if let stored = try self.locks.raw(at: row.path) {
                if stored == row.record { here += 1 } else { kept += 1 }
            } else {
                rows.append(.init(path: row.path, record: row.record))
            }
        }
        // a workspace none of whose records is added gets no key from the file
        let used = Set(rows.compactMap { SealedRecord($0.record)?.workspace })
        return SealedPlan(
            add: rows.count, here: here, kept: kept, otherKey: otherKey, bad: read.bad, rows: rows,
            locks: wanted.filter { used.contains($0.key) })
    }

    private func lockHeld(of workspace: String) throws -> Record? {
        try locks.raw(at: "\(locks.locksHome)/\(workspace)")
    }

    /// Keeps the planned sealed records. A record kept since the plan was made is left as it is.
    func write(sealed plan: SealedPlan) throws {
        if plan.rows.isEmpty { return }
        var rows: [(path: String, record: Record)] = []
        for row in plan.rows where try locks.raw(at: row.path) == nil { rows.append((row.path, row.record)) }
        var added: [String: Record] = [:]
        for (workspace, lock) in plan.locks {
            if let held = try lockHeld(of: workspace) {
                guard held["key"] == lock["key"] else {
                    throw Refusal(.stale, "A workspace was given another key since the plan was shown. Open the file again.")
                }
            } else {
                added[workspace] = lock
            }
        }
        try locks.keepSealed(rows, locks: added)
    }
}
