// The plan of an import: what a backup file would add or put back, worked out before anything is written.
// It is the web page's restore plan, rule for rule. The shared backup cases hold the two together.
// Making a plan reads the store and writes nothing.

/// One record the import would save.
public struct ImportStep: Equatable, Sendable {
    public let collection: String
    public let home: String
    public let id: String
    /// The record to save, with its next `rev` and the time of the import.
    public let data: Record
    /// True when the store holds a different copy that this one replaces.
    public let replaces: Bool

    public init(collection: String, home: String, id: String, data: Record, replaces: Bool) {
        self.collection = collection
        self.home = home
        self.id = id
        self.data = data
        self.replaces = replaces
    }
}

/// What an import would do. The four counts add up to the records the file holds.
public struct ImportPlan: Equatable, Sendable {
    public let steps: [ImportStep]
    public let add: Int
    public let change: Int
    public let same: Int
    /// Records left out: the file's reader refused them, or they fail the checks before a save.
    public let bad: Int

    public init(steps: [ImportStep], add: Int, change: Int, same: Int, bad: Int) {
        self.steps = steps
        self.add = add
        self.change = change
        self.same = same
        self.bad = bad
    }
}

private let notCompared: Set<String> = ["rev", "updatedAt", "_home", "id"]

private func sameRecord(_ a: Record, _ b: Record) -> Bool {
    a.filter { !notCompared.contains($0.key) } == b.filter { !notCompared.contains($0.key) }
}

/// Trust is never restored: a record stays official only with the stamp of the person's Confirm.
private func withoutUnstampedTrust(_ data: Record) -> Record {
    var d = data
    let stamped = d["verifiedAt"]?.counts ?? false
    for key in ["status", "fstatus"] where d[key] == .string("official") && !stamped {
        d[key] = .string("not checked")
    }
    return d
}

/// Plans the import of a backup file.
///
/// - Parameters:
///   - backup: the file, as `readBackup` returned it.
///   - me: the id of the person the store belongs to. A backup of someone else is refused.
///   - now: the time of the import, in milliseconds.
///   - stored: the copy the store holds now of one record, by collection, home and id.
public func planImport(
    _ backup: BackupFile, me: String, now: Double, stored: (String, String, String) -> Record?
) throws -> ImportPlan {
    if !backup.user.isEmpty && !me.isEmpty && backup.user != me {
        throw Refusal(.schema, "That backup belongs to someone else, so it cannot be restored here.")
    }
    var steps: [ImportStep] = []
    var add = 0
    var change = 0
    var same = 0
    var bad = backup.bad
    for collection in workspaceCollections {
        for row in backup.collections[collection] ?? [] {
            let current = stored(collection, row.home, row.id)
            if let current, sameRecord(current, row.data) {
                same += 1
                continue
            }
            var data = withoutUnstampedTrust(row.data)
            var whole = data
            whole["id"] = .string(row.id)
            do {
                try checkRecord(
                    collection: collection, record: .object(whole), partial: collection == "provenance",
                    source: .restore, stored: current)
            } catch is Refusal {
                bad += 1
                continue
            }
            // the next rev, so a copy saved from an older screen cannot overwrite the imported one
            data["rev"] = .number(max(numberOrZero(current?["rev"]), numberOrZero(row.data["rev"])) + 1)
            data["updatedAt"] = .number(now)
            data["restoredAt"] = .number(now)
            steps.append(
                ImportStep(collection: collection, home: row.home, id: row.id, data: data, replaces: current != nil))
            if current == nil { add += 1 } else { change += 1 }
        }
    }
    return ImportPlan(steps: steps, add: add, change: change, same: same, bad: bad)
}

/// What writing an import did.
public struct ImportResult: Equatable, Sendable {
    /// The places of the records that were saved.
    public let paths: [String]
    /// Records of the shared store that were left out. A native app has no shared store, and never files a shared
    /// record among the person's own.
    public let leftShared: Int
    /// Earlier versions the restore kept of its own accord: the copy each record had before, and the restored one.
    public let versionsKept: Int
    /// Copies of the file's recycle bin and earlier versions that were added.
    public let historyAdded: Int
}

/// Fields whose change alone is not worth a line in a version's list of changes.
private let quietFields: Set<String> = [
    "x", "y", "w", "h", "z", "updatedAt", "rev", "_home", "id", "restoredAt",
]

/// A value the page counts as nothing: no value, empty text, false, an empty list or an empty object.
private func isEmptyValue(_ v: Value?) -> Bool {
    switch v {
    case nil, .null?, .bool(false)?: return true
    case .string(let s)?: return s.isEmpty
    case .array(let a)?: return a.isEmpty
    case .object(let o)?: return o.isEmpty
    default: return false
    }
}

/// The fields that differ between two copies of a record, in order of name.
func changedFields(_ before: Record?, _ after: Record) -> [String] {
    Set((before ?? [:]).keys).union(after.keys).filter { key in
        if quietFields.contains(key) { return false }
        let a = before?[key]
        let b = after[key]
        return isEmptyValue(a) ? !isEmptyValue(b) : a != b
    }.sorted()
}

/// The versions a restore keeps of one record: the copy it replaces, unless that is already kept, and the restored
/// copy. The page keeps the same two through its history of versions when it restores.
private func ownVersions(
    of step: ImportStep, before: Record?, me: String, store: RecordStore
) throws -> [(path: String, record: Record)] {
    let c = step.collection == "items" && isNoteAmongItems(step.data) ? "boardels" : step.collection
    guard !notInHistory.contains(c) else { return [] }
    let key = "\(c)~\(step.id)"
    var topic = step.data["topic"]?.string ?? ""
    if topic.isEmpty && c == "topics" { topic = step.id }
    let base: Record = [
        "ver": .bool(true), "key": .string(key), "c": .string(c), "rid": .string(step.id), "topic": .string(topic),
    ]
    let place = { (rev: Double) -> String? in
        let slot = jsNumberText(rev.truncatingRemainder(dividingBy: versionsKept))
        let id = "\(key)~\(slot)"
        return isRecordId(.string(id)) ? "data/users/\(me)/rb/versions/\(id)" : nil
    }
    let clean = { (r: Record) -> Value in .object(r.filter { $0.key != "_home" && $0.key != "id" }) }
    var out: [(path: String, record: Record)] = []
    if let before {
        let rev = numberOrZero(before["rev"])
        if let path = place(rev), try store.record(at: path)?["rev"] != .number(rev) {
            var row = base
            row["rev"] = .number(rev)
            row["at"] = before["updatedAt"].flatMap { $0.counts ? $0 : nil } ?? step.data["updatedAt"] ?? .number(0)
            row["by"] = .string("")
            row["src"] = .string("")
            row["act"] = .string("Earlier version")
            row["fields"] = .array([])
            row["data"] = clean(before)
            out.append((path, row))
        }
    }
    let rev = numberOrZero(step.data["rev"])
    if let path = place(rev) {
        var row = base
        row["rev"] = .number(rev)
        row["at"] = step.data["updatedAt"] ?? .number(0)
        row["by"] = .string(me)
        row["src"] = .string("restore")
        row["act"] = .string("restore from a backup file")
        row["fields"] = .array(changedFields(before, step.data).map { .string($0) })
        row["data"] = clean(step.data)
        out.append((path, row))
    }
    return out
}

/// Writes a planned import into a store: every record of the plan, or none.
///
/// Each step is checked again against the store as it is now. A plan is made before the person reads it, so the
/// store may have changed since. Then the plan is refused as stale, nothing is written, and a new plan must be made.
/// A second import of the same file puts each record back again, as it does in the web app: the time of the
/// restore is part of a record, so a restored record is not "the same" as the file's.
/// Each record passes the checks before a save again, as a restore, so a plan built by hand gains nothing.
///
/// - Parameters:
///   - plan: the plan, as `planImport` made it.
///   - me: the id of the person the store belongs to.
///   - store: the store to write into.
///   - history: the copies of the file's recycle bin and earlier versions to add, as `planHistory` chose them.
public func writeImport(
    _ plan: ImportPlan, history: HistoryPlan? = nil, me: String, into store: RecordStore
) throws -> ImportResult {
    guard isRecordId(.string(me)) else { throw Refusal(.schema, "That id cannot name a person.") }
    var records: [(path: String, record: Record)] = []
    var leftShared = 0
    var at: [String: Int] = [:]
    var kept: [String: [(path: String, record: Record)]] = [:]
    for step in plan.steps {
        guard step.home == "p" else {
            leftShared += 1
            continue
        }
        guard workspaceCollections.contains(step.collection), isRecordId(.string(step.id)) else {
            throw Refusal(.schema, "The plan names a place that is not a record's.")
        }
        let path = "data/users/\(me)/rb/\(step.collection)/\(step.id)"
        let current = try store.record(at: path)
        let follows = numberOrZero(step.data["rev"]) > numberOrZero(current?["rev"])
        guard step.replaces == (current != nil), follows else {
            throw Refusal(.stale, "The store changed since this plan was made. Nothing was restored. Plan again.")
        }
        var whole = step.data
        whole["id"] = .string(step.id)
        try checkRecord(
            collection: step.collection, record: .object(whole), partial: step.collection == "provenance",
            source: .restore, stored: current)
        kept[path] = try ownVersions(of: step, before: current, me: me, store: store)
        // a file may hold one record twice: the later copy is the one kept, as the web app keeps it
        if let earlier = at[path] {
            records[earlier] = (path, step.data)
        } else {
            at[path] = records.count
            records.append((path, step.data))
        }
    }
    let restored = records.count
    var filled = Set(records.map(\.path))
    var versionsKept = 0
    for path in records.map(\.path) {
        for version in kept[path] ?? [] where filled.insert(version.path).inserted {
            records.append(version)
            versionsKept += 1
        }
    }
    // The file's own copies are only ever added. A place that was filled since the plan was made is left as it is.
    var historyAdded = 0
    for row in history?.rows ?? [] {
        guard row.home == "p" else {
            leftShared += 1
            continue
        }
        guard row.set == "bin" || row.set == "versions", isRecordId(.string(row.id)) else { continue }
        let path = "data/users/\(me)/rb/\(row.set)/\(row.id)"
        guard try store.record(at: path) == nil, filled.insert(path).inserted else { continue }
        records.append((path, row.data))
        historyAdded += 1
    }
    try store.saveAll(records)
    return ImportResult(
        paths: records.prefix(restored).map(\.path), leftShared: leftShared, versionsKept: versionsKept,
        historyAdded: historyAdded)
}
