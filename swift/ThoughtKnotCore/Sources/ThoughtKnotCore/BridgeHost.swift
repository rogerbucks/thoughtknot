// The native side of the store bridge: it answers the messages a web view sends through
// packages/research/native/store-bridge.js. The page is not trusted. Every write is checked here before it is kept,
// and a page can write only inside the person's own data.
// This file has no screen code and no web view: it takes a message and returns the messages to send back.
import Foundation

/// Where the records are kept. A path is a collection's path, a slash, and the record's id.
public protocol RecordStore: AnyObject {
    /// The record at a path, or nil when there is none. It throws when the store cannot say.
    func record(at path: String) throws -> Record?
    /// The records of one collection, by id. It throws when the store cannot read them all.
    func records(in collection: String) throws -> [String: Record]
    /// Keeps a record. It throws when the record could not be kept, and then nothing has changed.
    func save(_ record: Record, at path: String) throws
    /// Removes a record. It throws when that could not be done, and then nothing has changed.
    func remove(at path: String) throws
    /// Keeps every one of these records, or none of them. It throws when they could not all be kept.
    func saveAll(_ records: [(path: String, record: Record)]) throws
}

/// A store in memory, for tests and for the first run of the web views. Nothing in it outlives the app.
public final class MemoryStore: RecordStore {
    private var held: [String: [String: Record]] = [:]

    public init() {}

    public func record(at path: String) -> Record? {
        guard let p = splitPath(path) else { return nil }
        return held[p.collection]?[p.id]
    }

    public func records(in collection: String) -> [String: Record] { held[collection] ?? [:] }

    public func save(_ record: Record, at path: String) {
        guard let p = splitPath(path) else { return }
        held[p.collection, default: [:]][p.id] = record
    }

    public func saveAll(_ records: [(path: String, record: Record)]) throws {
        guard records.allSatisfy({ splitPath($0.path) != nil }) else {
            throw StoreFailure(what: "That is not a record's place.")
        }
        for r in records { save(r.record, at: r.path) }
    }

    public func remove(at path: String) {
        guard let p = splitPath(path) else { return }
        held[p.collection]?[p.id] = nil
    }
}

/// A record's path as its collection and its id, or nil when it is not one.
func splitPath(_ path: String) -> (collection: String, id: String)? {
    let parts = path.split(separator: "/", omittingEmptySubsequences: false)
    guard parts.count >= 2, parts.allSatisfy({ !$0.isEmpty }) else { return nil }
    return (parts.dropLast().joined(separator: "/"), String(parts[parts.count - 1]))
}

/// The version of the bridge this library speaks.
public let bridgeVersion = 1.0

/// A save that would make something official, held until the person presses the app's own Confirm button.
public struct ConfirmAsk: Equatable {
    /// The number to press it by.
    public let token: Int
    public let path: String
    /// The record as the save would leave it. The Confirm covers exactly this.
    public let record: Record
    /// The stored copy when the page asked, or nil when there was none.
    public let was: Record?
}

/// The fields that carry a trust label.
private let trustFields = ["status", "fstatus"]

/// Answers a web view's messages for one person's store.
public final class BridgeHost {
    public let personId: String
    public let personName: String
    let store: RecordStore
    /// The workspaces' own keys. Only the app's own controls may use this: no message from a page reaches it.
    public let locks: LockingStore
    private var watches: [Double: (kind: String, path: String)] = [:]
    private var held: [Int: (id: Value?, op: String, data: Value?)] = [:]
    private var nextToken = 1

    /// The saves waiting for the person's Confirm, oldest first.
    public private(set) var asks: [ConfirmAsk] = []
    /// Called when a save waits for the Confirm button. The app shows its own sheet, then calls `press`.
    /// With nobody to ask, such a save is refused: a page alone can never make something official.
    public var onAsk: ((ConfirmAsk) -> Void)?
    /// The page's requests to Claude. The app sets who answers them.
    public let claude = ClaudeDesk()
    /// Files the page hands to the person, and the microphone.
    public let files = FileDesk()
    /// Speech turned into words for the page, where the app can listen.
    public let dictation = DictationDesk()

    public init(personId: String, personName: String, store: RecordStore) {
        self.personId = personId
        self.personName = personName
        // every read and save goes through the workspaces' own keys, so no caller can pass them by
        let locks = (store as? LockingStore) ?? LockingStore(over: store, person: personId)
        self.locks = locks
        self.store = locks
    }

    /// What every listener is told again, in the order of their numbers. The app calls this after a workspace is
    /// locked or unlocked, since what a page may read has changed.
    public func retell() -> [Value] { watches.keys.sorted().compactMap(push) }

    /// The person's own data. A page may write here and nowhere else, apart from its own presence.
    private var home: String { "data/users/\(personId)/" }

    private func mayRead(_ path: String) -> Bool {
        path.hasPrefix(home) || path == "presence" || path.hasPrefix("presence/")
    }

    private func mayWrite(_ path: String) -> Bool { path.hasPrefix(home) || path == "presence/\(personId)" }

    private func doc(_ path: String) throws -> Value {
        guard let p = splitPath(path), let r = try store.record(at: path) else { return .null }
        return .object(["id": .string(p.id), "data": .object(r)])
    }

    private func docs(_ collection: String, where filter: (String, Value)? = nil) throws -> Value {
        let rows = try store.records(in: collection)
            .filter { filter == nil || $0.value[filter!.0] == filter!.1 }
            .sorted { $0.key < $1.key }
        return .array(rows.map { .object(["id": .string($0.key), "data": .object($0.value)]) })
    }

    /// What a listener is told now. When the store cannot be read, the listener is told so and is let go.
    private func push(_ n: Double) -> Value? {
        guard let w = watches[n] else { return nil }
        do {
            return w.kind == "doc"
                ? .object(["watch": .number(n), "doc": try doc(w.path)])
                : .object(["watch": .number(n), "docs": try docs(w.path)])
        } catch {
            watches[n] = nil
            let error: Value = .object(["code": .string("unavailable"), "message": .string(unreadable)])
            return .object(["watch": .number(n), "error": error])
        }
    }

    private let unreadable = "The store on this device could not be read."

    /// What every listener of a collection is told after a change to it, in the order of their numbers.
    private func tell(_ collection: String) -> [Value] {
        watches.keys.sorted().compactMap { n in
            let w = watches[n]!
            let reaches = w.kind == "doc" ? splitPath(w.path)?.collection == collection : w.path == collection
            return reaches ? push(n) : nil
        }
    }

    /// A save must follow the copy the store holds. The web app gives every save of a record a higher `rev` than the
    /// copy it was made from. So a save whose `rev` is not higher was made from an older copy, or in the same moment
    /// as another, and it is refused as stale. The same record sent again is no change and is let through.
    /// The change log is left out: its rows are written whole each time and carry no `rev`.
    private func checkFollows(collection: String, incoming: Record, partial: Bool, stored: Record?) throws {
        guard collection != "provenance", let stored, case .number(let held)? = stored["rev"] else { return }
        if case .number(let next)? = incoming["rev"], next > held { return }
        let after = partial ? stored.merging(incoming, uniquingKeysWith: { _, new in new }) : incoming
        if after == stored { return }
        throw Refusal(.stale, "That record changed since this copy was read. Nothing was saved.")
    }

    /// The checks on a write. They throw a `Refusal` and change nothing.
    /// It returns the record a save would raise to official, with the stored copy, or nil when it raises nothing.
    private func check(_ op: String, _ path: String, _ data: Value?) throws -> (after: Record, was: Record?)? {
        guard let p = splitPath(path) else { throw Refusal(.schema, "That is not a record's place.") }
        guard mayWrite(path) else { throw Refusal(.trust, "A page can save only in the person's own data.") }
        if op == "delete" { return nil }
        guard case .object(let fields)? = data else { throw Refusal(.schema, "A record must be an object.") }
        let name = String(p.collection.dropFirst((home + "rb/").count))
        guard p.collection.hasPrefix(home + "rb/"), workspaceCollections.contains(name) else {
            // not a workspace record: still plain data of a sane size
            try checkRecord(collection: p.collection, record: .object(fields), partial: true)
            return nil
        }
        guard isRecordId(.string(p.id)) else { throw Refusal(.schema, "That id cannot name a record.") }
        let stored = try store.record(at: path)
        try checkFollows(collection: name, incoming: fields, partial: op == "update", stored: stored)
        var whole = fields
        whole["id"] = .string(p.id)
        // A save from the web view is taken as the person's own. The page's gate tells Claude's writes apart.
        try checkRecord(
            collection: name, record: .object(whole), partial: op == "update", source: .you, stored: stored)
        // an update of a record that is not there is answered as such, and asks nobody
        if op == "update" && stored == nil { return nil }
        let after = op == "update" ? stored!.merging(fields) { _, new in new } : fields
        let raises = trustFields.contains { after[$0] == .string("official") && stored?[$0] != .string("official") }
        return raises ? (after, stored) : nil
    }

    private func refusal(_ id: Value?, _ code: String, _ text: String) -> [Value] {
        guard let id else { return [] }
        let error: Value = .object(["code": .string(code), "message": .string(text)])
        return [.object(["id": id, "ok": .bool(false), "error": error])]
    }

    /// Checks one save or removal and makes it. `confirmed` is true only when the Confirm button was pressed.
    private func write(_ id: Value?, _ op: String, _ path: String, _ data: Value?, confirmed: Bool) -> [Value] {
        func no(_ code: String, _ text: String) -> [Value] { refusal(id, code, text) }
        do {
            if let raise = try check(op, path, data), !confirmed {
                guard let onAsk else {
                    return no("permission_denied", "Only the app's own Confirm button can make something official.")
                }
                let ask = ConfirmAsk(token: nextToken, path: path, record: raise.after, was: raise.was)
                nextToken += 1
                held[ask.token] = (id, op, data)
                asks.append(ask)
                onAsk(ask)
                return []
            }
        } catch let r as Refusal {
            let code = r.kind == .trust ? "permission_denied" : r.kind == .stale ? "aborted" : "failed_precondition"
            return no(code, r.message)
        } catch let locked as WorkspaceLocked {
            return no("permission_denied", locked.description)
        } catch {
            // the store could not be read, so the save cannot be checked, and it is not made
            return no("unavailable", unreadable)
        }
        do {
            if op == "delete" {
                try store.remove(at: path)
            } else if op == "set" {
                try store.save(data?.object ?? [:], at: path)
            } else {
                guard let stored = try store.record(at: path) else {
                    return no("not_found", "There is no such record.")
                }
                try store.save(stored.merging(data?.object ?? [:]) { _, new in new }, at: path)
            }
        } catch let locked as WorkspaceLocked {
            return no("permission_denied", locked.description)
        } catch {
            // the store could not keep it: the page is told, and no listener hears of a change that did not happen
            return no("unavailable", "That could not be saved on this device.")
        }
        let done: [Value] = id.map { [.object(["id": $0, "ok": .bool(true)])] } ?? []
        return done + tell(splitPath(path)!.collection)
    }

    /// The person pressed Confirm or Cancel on the app's own sheet. Returns the messages to send to the page.
    /// A Confirm covers only what the sheet showed: when the stored copy changed since, nothing is saved.
    /// Only the app's own button may call this. No message from a page reaches it.
    public func press(_ token: Int, confirm: Bool) -> [Value] {
        guard let i = asks.firstIndex(where: { $0.token == token }), let h = held[token] else { return [] }
        let ask = asks.remove(at: i)
        held[token] = nil
        guard confirm else { return refusal(h.id, "cancelled", "Nothing was confirmed.") }
        let now: Record?
        do {
            now = try store.record(at: ask.path)
        } catch {
            return refusal(h.id, "unavailable", unreadable)
        }
        guard now == ask.was else {
            return refusal(h.id, "aborted", "That record changed since it was shown. Nothing was confirmed.")
        }
        return write(h.id, h.op, ask.path, h.data, confirmed: true)
    }

    /// The same, as JSON text for a web view.
    public func press(json token: Int, confirm: Bool) -> [String] {
        press(token, confirm: confirm).compactMap { answer in
            (try? JSONEncoder().encode(answer)).map { String(decoding: $0, as: UTF8.self) }
        }
    }

    /// Takes one message from the page and returns the messages to send back, in order.
    /// A message that cannot be answered, because it is not one or names no question, returns nothing.
    public func handle(_ message: Value) -> [Value] {
        guard let m = message.object, let op = m["op"]?.string else { return [] }
        let id = m["id"]
        func ok(_ more: [String: Value] = [:]) -> [Value] {
            guard let id else { return [] }
            return [.object(more.merging(["id": id, "ok": .bool(true)]) { _, new in new })]
        }
        func no(_ code: String, _ text: String) -> [Value] {
            guard let id else { return [] }
            let error: Value = .object(["code": .string(code), "message": .string(text)])
            return [.object(["id": id, "ok": .bool(false), "error": error])]
        }
        if m["v"] != .number(bridgeVersion) { return no("invalid_argument", "This app does not know that version.") }
        if op == "whoami" {
            return ok(["person": .object(["id": .string(personId), "name": .string(personName)])])
        }
        if op == "unwatch" {
            if case .number(let n)? = m["watch"] { watches[n] = nil }
            return []
        }
        if let answers = claude.handle(op, id, m) { return answers }
        if let answers = files.handle(op, id, m) { return answers }
        if let answers = dictation.handle(op, id, m) { return answers }
        if op == "upload" { return keep(file: m, id) }
        guard let path = m["path"]?.string, !path.isEmpty else { return no("invalid_argument", "A path is missing.") }
        switch op {
        case "watch":
            guard mayRead(path) else { return no("permission_denied", "That path is not yours to read.") }
            guard case .number(let n)? = m["watch"], let kind = m["kind"]?.string, kind == "doc" || kind == "list"
            else { return [] }
            watches[n] = (kind, path)
            return push(n).map { [$0] } ?? []
        case "get":
            guard mayRead(path) else { return no("permission_denied", "That path is not yours to read.") }
            guard let found = try? doc(path) else { return no("unavailable", unreadable) }
            return ok(["doc": found])
        case "list":
            guard mayRead(path) else { return no("permission_denied", "That path is not yours to read.") }
            if case .array(let w)? = m["where"] {
                guard w.count == 3, let field = w[0].string, w[1] == .string("==") else {
                    return no("invalid_argument", "Only one \"field equals value\" is supported.")
                }
                guard let found = try? docs(path, where: (field, w[2])) else { return no("unavailable", unreadable) }
                return ok(["docs": found])
            }
            guard let found = try? docs(path) else { return no("unavailable", unreadable) }
            return ok(["docs": found])
        case "set", "update", "delete":
            return write(id, op, path, m["data"], confirmed: false)
        default:
            return no("invalid_argument", "This app does not know that call.")
        }
    }

    /// Writes a planned import into this person's store, and returns what the listeners are told.
    /// Only the app's own control may call this, after the person has seen the plan. No message from a page reaches it.
    public func write(
        import plan: ImportPlan, history: HistoryPlan? = nil
    ) throws -> (result: ImportResult, messages: [Value]) {
        let result = try writeImport(plan, history: history, me: personId, into: store)
        var changed = Set(result.paths.compactMap { splitPath($0)?.collection })
        if result.versionsKept + result.historyAdded > 0 {
            changed.formUnion(["bin", "versions"].map { "data/users/\(personId)/rb/\($0)" })
        }
        let messages = watches.keys.sorted().compactMap { n -> Value? in
            let w = watches[n]!
            let collection = w.kind == "doc" ? splitPath(w.path)?.collection : w.path
            return collection.map(changed.contains) == true ? push(n) : nil
        }
        return (result, messages)
    }

    /// The same, for a message that arrives as JSON text, as a web view sends it. Text that is not JSON returns nothing.
    public func handle(json text: String) -> [String] {
        guard let message = try? JSONDecoder().decode(Value.self, from: Data(text.utf8)) else { return [] }
        return handle(message).compactMap { answer in
            (try? JSONEncoder().encode(answer)).map { String(decoding: $0, as: UTF8.self) }
        }
    }
}

/// One made-up workspace and one note, for trying the page before any real data moves.
public func sampleRecords(personId: String) -> [(path: String, record: Record)] {
    let home = "data/users/\(personId)/rb/"
    return [
        (home + "topics/t1", ["name": .string("Sample workspace"), "createdAt": .number(1), "w5": .object([:])]),
        (
            home + "items/i1",
            [
                "topic": .string("t1"), "kind": .string("term"), "ref": .string("T1"), "name": .string("Sample note"),
                "status": .string("not checked"), "rev": .number(1),
            ]
        ),
    ]
}

extension MemoryStore {
    /// A store in memory that holds the sample records.
    public static func sample(personId: String) -> MemoryStore {
        let store = MemoryStore()
        for r in sampleRecords(personId: personId) { store.save(r.record, at: r.path) }
        return store
    }
}

extension SQLiteStore {
    /// The store in the file at `path`, given the sample records when it holds no workspace yet.
    /// A store that already holds one is opened as it is: nothing in it is written over.
    public static func sample(path: String, personId: String) throws -> SQLiteStore {
        let store = try SQLiteStore(path: path)
        if try store.records(in: "data/users/\(personId)/rb/topics").isEmpty {
            for r in sampleRecords(personId: personId) { try store.save(r.record, at: r.path) }
        }
        return store
    }

    /// The same, in a store file of the app's own inside `folder`. The folder is made when it is not there.
    public static func sample(inFolder folder: URL, personId: String) throws -> SQLiteStore {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return try sample(path: folder.appendingPathComponent("sample.sqlite").path, personId: personId)
    }
}
