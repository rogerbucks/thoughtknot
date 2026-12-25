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
public func writeImport(_ plan: ImportPlan, me: String, into store: RecordStore) throws -> ImportResult {
    guard isRecordId(.string(me)) else { throw Refusal(.schema, "That id cannot name a person.") }
    var records: [(path: String, record: Record)] = []
    var leftShared = 0
    var at: [String: Int] = [:]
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
        // a file may hold one record twice: the later copy is the one kept, as the web app keeps it
        if let earlier = at[path] {
            records[earlier] = (path, step.data)
        } else {
            at[path] = records.count
            records.append((path, step.data))
        }
    }
    try store.saveAll(records)
    return ImportResult(paths: records.map(\.path), leftShared: leftShared)
}
