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
