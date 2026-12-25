// The recycle bin and the earlier versions of a backup file, read as the web page reads them (85c-backup-history.js).
// A file is data. Each row must be a copy the app could have made, at the id it would have. Only the fields such a
// copy has are taken. The shared backup cases hold this reader and the page's together.

/// The recycle bin and earlier versions of a backup file that passed the checks on their shape.
public struct BackupHistory: Equatable, Sendable {
    /// Deleted records, each at the id the bin keeps it under.
    public let bin: [BackupRow]
    /// Earlier versions of records, each at the id the history keeps it under.
    public let versions: [BackupRow]
    /// Rows left out because the app could not have written them.
    public let bad: Int
}

/// How many versions of one record the app keeps. A version's place is its rev counted round this number.
let versionsKept = 50.0

/// The bin keeps no copy of these collections, and the history none of those.
private let notInBin: Set<String> = ["presence", "provenance", "journal"]
private let notInHistory: Set<String> = ["layout", "presence", "provenance", "journal"]

private let binFields = ["inBin", "batch", "label", "at", "by", "src", "c", "rid", "home", "topic", "topicName"]
private let versionFields = ["ver", "key", "c", "rid", "topic", "rev", "at", "by", "src", "act", "fields", "restore"]

/// One row of either list, checked. Nil when the app could not have written it.
private func historyRow(_ row: Value, bin: Bool, now: Double) -> BackupRow? {
    guard let r = row.object, let d = r["data"]?.object, let home = r["home"]?.string, home == "p" || home == "s"
    else { return nil }
    guard let c = d["c"]?.string, workspaceCollections.contains(c), isRecordId(d["rid"]), let rid = d["rid"]?.string,
        let inner = d["data"]?.object
    else { return nil }
    // a day of grace, for a clock that runs ahead
    guard case .number(let at)? = d["at"], at >= 0, at <= now + 86_400_000 else { return nil }
    let key = "\(c)~\(rid)"
    let id = r["id"]?.string
    if bin {
        guard d["inBin"] == .bool(true), !notInBin.contains(c), d["home"] == .string(home), isRecordId(d["batch"]),
            let batch = d["batch"]?.string, id == "\(batch).\(key)"
        else { return nil }
    } else {
        guard d["ver"] == .bool(true), !notInHistory.contains(c), d["key"] == .string(key),
            case .number(let rev)? = d["rev"], rev >= 0, rev.isFinite, rev == rev.rounded(.down),
            id == "\(key)~\(jsNumberText(rev.truncatingRemainder(dividingBy: versionsKept)))"
        else { return nil }
    }
    if let fields = d["fields"] {
        guard case .array = fields else { return nil }
    }
    var data: Record = [:]
    for k in bin ? binFields : versionFields {
        if let v = d[k] { data[k] = v }
    }
    var kept = inner
    kept["_home"] = nil
    kept["id"] = nil
    data["data"] = .object(kept)
    return BackupRow(id: id ?? "", home: home, data: data)
}

/// Reads the recycle bin and the earlier versions of a backup file.
///
/// - Parameters:
///   - backup: the file, as `readBackup` returned it.
///   - now: the time of the import, in milliseconds. A row dated more than a day after it is left out.
public func readHistory(_ backup: BackupFile, now: Double) -> BackupHistory {
    let bin = backup.binList.compactMap { historyRow($0, bin: true, now: now) }
    let versions = backup.versionList.compactMap { historyRow($0, bin: false, now: now) }
    return BackupHistory(
        bin: bin, versions: versions,
        bad: backup.binList.count - bin.count + backup.versionList.count - versions.count)
}

/// One copy a restore would add to the recycle bin or to the earlier versions.
public struct HistoryStep: Equatable, Sendable {
    /// `bin` or `versions`.
    public let set: String
    public let home: String
    public let id: String
    public let data: Record
}

/// What a restore would add to the recycle bin and the earlier versions. It only adds.
public struct HistoryPlan: Equatable, Sendable {
    public let rows: [HistoryStep]
    public let bin: Int
    public let versions: Int
    /// Copies left out because their record fails the checks.
    public let bad: Int
    /// The lists the store could not read. Nothing of such a list is added.
    public let left: [String]
}

/// How long the recycle bin keeps a deleted record, in milliseconds: thirty days.
let binKeeps = 30.0 * 24 * 3600 * 1000

/// A note kept with the items. The bin and the history know it as a note.
func isNoteAmongItems(_ record: Record) -> Bool {
    record["type"] == .string("note") && !(record["kind"]?.counts ?? false)
}

/// Plans what a restore adds to the recycle bin and the earlier versions, as the web page plans it.
///
/// A deleted record comes back to the bin only while it would still be kept, and only when the record itself is not
/// there. A version comes back only for a record that is there, in the bin or restored. Neither takes the place of
/// a copy the store holds, or of a version the restore is about to write.
///
/// - Parameters:
///   - history: the two lists, as `readHistory` returned them.
///   - steps: the records the restore saves.
///   - replaced: the stored copy a step replaces, by collection, home and id.
///   - now: the time of the import, in milliseconds.
///   - seesShared: whether this person may write to the shared store.
///   - held: whether the store holds a copy at that place of a list. Nil for a whole list means it was not read.
///   - live: whether the store holds that record now.
public func planHistory(
    _ history: BackupHistory, steps: [ImportStep], replaced: (String, String, String) -> Record?, now: Double,
    seesShared: Bool, held: [String: Set<String>?], live: (String, String) -> Bool
) -> HistoryPlan {
    var there: Set<String> = []
    var taken: Set<String> = []
    let slot = { (home: String, c: String, id: String, rev: Value?) -> String in
        let n = numberOrZero(rev).truncatingRemainder(dividingBy: versionsKept)
        return "\(home):\(c)~\(id)~\(jsNumberText(n))"
    }
    for step in steps {
        let c = step.collection == "items" && isNoteAmongItems(step.data) ? "boardels" : step.collection
        there.insert("\(c)/\(step.id)")
        // a save keeps the copy before it too, when that is not yet a version
        taken.insert(slot(step.home, c, step.id, step.data["rev"]))
        if step.replaces, let before = replaced(step.collection, step.home, step.id) {
            taken.insert(slot(step.home, c, step.id, before["rev"]))
        }
    }
    var rows: [HistoryStep] = []
    var counts = ["bin": 0, "versions": 0]
    var bad = 0
    var left: [String] = []
    for (set, list) in [("bin", history.bin), ("versions", history.versions)] where !list.isEmpty {
        guard let have = held[set] ?? nil else {
            left.append(set)
            continue
        }
        for row in list {
            let d = row.data
            guard let c = d["c"]?.string, let rid = d["rid"]?.string, let inner = d["data"]?.object else { continue }
            let key = "\(c)/\(rid)"
            let place = "\(row.home):\(row.id)"
            let isLive = there.contains(key) || live(c, rid)
            // a run cut off midway left the deleted record in the bin: its versions still have to follow
            if set == "bin" && (held["bin"] ?? nil)?.contains(place) == true { there.insert("bin:\(key)") }
            if have.contains(place) || (row.home == "s" && !seesShared) { continue }
            if set == "versions" && taken.contains(place) { continue }
            if set == "bin" {
                if isLive || now - numberOrZero(d["at"]) > binKeeps { continue }
            } else if !isLive && !there.contains("bin:\(key)") {
                continue
            }
            var whole = inner
            for field in ["status", "fstatus"] where whole[field] == .string("official") {
                if !(whole["verifiedAt"]?.counts ?? false) { whole[field] = .string("not checked") }
            }
            whole["id"] = .string(rid)
            do {
                try checkRecord(
                    collection: c, record: .object(whole), partial: set == "versions", source: .restore, stored: nil)
                try checkRecord(collection: set, record: .object(d), partial: true, source: .restore, stored: nil)
            } catch {
                bad += 1
                continue
            }
            if set == "bin" { there.insert("bin:\(key)") }
            counts[set, default: 0] += 1
            rows.append(HistoryStep(set: set, home: row.home, id: row.id, data: d))
        }
    }
    return HistoryPlan(rows: rows, bin: counts["bin"] ?? 0, versions: counts["versions"] ?? 0, bad: bad, left: left)
}
