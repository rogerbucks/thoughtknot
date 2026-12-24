// The native side of the store bridge: it answers the messages a web view sends through
// packages/research/native/store-bridge.js. The page is not trusted. Every write is checked here before it is kept,
// and a page can write only inside the person's own data.
// This file has no screen code and no web view: it takes a message and returns the messages to send back.
import Foundation

/// Where the records are kept. A path is a collection's path, a slash, and the record's id.
public protocol RecordStore: AnyObject {
    func record(at path: String) -> Record?
    /// The records of one collection, by id.
    func records(in collection: String) -> [String: Record]
    func save(_ record: Record, at path: String)
    func remove(at path: String)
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

/// Answers a web view's messages for one person's store.
public final class BridgeHost {
    public let personId: String
    public let personName: String
    private let store: RecordStore
    private var watches: [Double: (kind: String, path: String)] = [:]

    public init(personId: String, personName: String, store: RecordStore) {
        self.personId = personId
        self.personName = personName
        self.store = store
    }

    /// The person's own data. A page may write here and nowhere else, apart from its own presence.
    private var home: String { "data/users/\(personId)/" }

    private func mayWrite(_ path: String) -> Bool { path.hasPrefix(home) || path == "presence/\(personId)" }

    private func doc(_ path: String) -> Value {
        guard let p = splitPath(path), let r = store.record(at: path) else { return .null }
        return .object(["id": .string(p.id), "data": .object(r)])
    }

    private func docs(_ collection: String, where filter: (String, Value)? = nil) -> Value {
        let rows = store.records(in: collection)
            .filter { filter == nil || $0.value[filter!.0] == filter!.1 }
            .sorted { $0.key < $1.key }
        return .array(rows.map { .object(["id": .string($0.key), "data": .object($0.value)]) })
    }

    private func push(_ n: Double) -> Value? {
        guard let w = watches[n] else { return nil }
        return w.kind == "doc"
            ? .object(["watch": .number(n), "doc": doc(w.path)])
            : .object(["watch": .number(n), "docs": docs(w.path)])
    }

    /// What every listener of a collection is told after a change to it, in the order of their numbers.
    private func tell(_ collection: String) -> [Value] {
        watches.keys.sorted().compactMap { n in
            let w = watches[n]!
            let reaches = w.kind == "doc" ? splitPath(w.path)?.collection == collection : w.path == collection
            return reaches ? push(n) : nil
        }
    }

    /// The checks on a write. They throw a `Refusal` and change nothing.
    private func check(_ op: String, _ path: String, _ data: Value?) throws {
        guard let p = splitPath(path) else { throw Refusal(.schema, "That is not a record's place.") }
        guard mayWrite(path) else { throw Refusal(.trust, "A page can save only in the person's own data.") }
        if op == "delete" { return }
        guard case .object(let fields)? = data else { throw Refusal(.schema, "A record must be an object.") }
        let name = String(p.collection.dropFirst((home + "rb/").count))
        guard p.collection.hasPrefix(home + "rb/"), workspaceCollections.contains(name) else {
            // not a workspace record: still plain data of a sane size
            try checkRecord(collection: p.collection, record: .object(fields), partial: true)
            return
        }
        guard isRecordId(.string(p.id)) else { throw Refusal(.schema, "That id cannot name a record.") }
        var whole = fields
        whole["id"] = .string(p.id)
        // A save from the web view is taken as the person's own. The page's gate tells Claude's writes apart.
        try checkRecord(
            collection: name, record: .object(whole), partial: op == "update", source: .you,
            stored: store.record(at: path))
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
        guard let path = m["path"]?.string, !path.isEmpty else { return no("invalid_argument", "A path is missing.") }
        switch op {
        case "watch":
            guard case .number(let n)? = m["watch"], let kind = m["kind"]?.string, kind == "doc" || kind == "list"
            else { return [] }
            watches[n] = (kind, path)
            return [push(n)!]
        case "get":
            return ok(["doc": doc(path)])
        case "list":
            if case .array(let w)? = m["where"] {
                guard w.count == 3, let field = w[0].string, w[1] == .string("==") else {
                    return no("invalid_argument", "Only one \"field equals value\" is supported.")
                }
                return ok(["docs": docs(path, where: (field, w[2]))])
            }
            return ok(["docs": docs(path)])
        case "set", "update", "delete":
            do {
                try check(op, path, m["data"])
            } catch let r as Refusal {
                return no(r.kind == .trust ? "permission_denied" : "failed_precondition", r.message)
            } catch {
                return no("unknown", "That could not be saved.")
            }
            if op == "delete" {
                store.remove(at: path)
            } else if op == "set" {
                store.save(m["data"]?.object ?? [:], at: path)
            } else {
                guard let stored = store.record(at: path) else { return no("not_found", "There is no such record.") }
                store.save(stored.merging(m["data"]?.object ?? [:]) { _, new in new }, at: path)
            }
            return ok() + tell(splitPath(path)!.collection)
        default:
            return no("invalid_argument", "This app does not know that call.")
        }
    }

    /// The same, for a message that arrives as JSON text, as a web view sends it. Text that is not JSON returns nothing.
    public func handle(json text: String) -> [String] {
        guard let message = try? JSONDecoder().decode(Value.self, from: Data(text.utf8)) else { return [] }
        return handle(message).compactMap { answer in
            (try? JSONEncoder().encode(answer)).map { String(decoding: $0, as: UTF8.self) }
        }
    }
}

extension MemoryStore {
    /// A store with one made-up workspace and one note, for trying the page before any real data moves.
    public static func sample(personId: String) -> MemoryStore {
        let store = MemoryStore()
        let home = "data/users/\(personId)/rb/"
        store.save(["name": .string("Sample workspace"), "createdAt": .number(1), "w5": .object([:])], at: home + "topics/t1")
        store.save(
            [
                "topic": .string("t1"), "kind": .string("term"), "ref": .string("T1"), "name": .string("Sample note"),
                "status": .string("not checked"), "rev": .number(1),
            ], at: home + "items/i1")
        return store
    }
}
