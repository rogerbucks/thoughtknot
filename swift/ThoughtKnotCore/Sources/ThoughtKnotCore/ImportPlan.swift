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
}

/// What an import would do. The four counts add up to the records the file holds.
public struct ImportPlan: Equatable, Sendable {
    public let steps: [ImportStep]
    public let add: Int
    public let change: Int
    public let same: Int
    /// Records left out: the file's reader refused them, or they fail the checks before a save.
    public let bad: Int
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
