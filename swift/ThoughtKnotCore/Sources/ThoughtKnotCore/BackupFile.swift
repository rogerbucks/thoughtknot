// Reads a backup file the web app wrote. A file from outside is data: its shape is checked before anything else
// reads it. This is the web page's reader, rule for rule. The shared backup cases hold the two together.
import Foundation

/// A backup file may be at most this long, counted as the web page counts text.
public let backupLimit = 60 * 1024 * 1024

/// The newest backup format this library reads.
public let backupVersion = 1.0

/// One record of a backup: where it was kept, and its fields without the id.
public struct BackupRow: Equatable, Sendable {
    public let id: String
    /// `p` for the person's own store, `s` for the shared one.
    public let home: String
    public let data: Record
}

/// A backup file that passed the checks on its shape. Its records are not yet checked: `planImport` does that.
public struct BackupFile: Equatable, Sendable {
    public let createdAt: String
    public let user: String
    public let collections: [String: [BackupRow]]
    /// Rows and collections left out because the app could not have written them.
    public let bad: Int
    /// Rows of the recycle bin and of earlier versions that the file holds. This library does not read them yet.
    public let binRows: Int
    public let versionRows: Int
    /// The two lists as the file has them, unchecked. `readHistory` checks them.
    let binList: [Value]
    let versionList: [Value]
    /// The pictures and files the file holds, unchecked. `readKeptFiles` checks them.
    var fileList: [Value] = []
    /// The records of keyed workspaces, still sealed, and the list of those workspaces. `readSealed` checks them.
    var sealedList: [Value] = []
    var lockList: [Value] = []
}

/// Whether a text can be a record's id: letters, digits and `_ ~ . -`, at most 160 of them.
func isRecordId(_ v: Value?) -> Bool {
    guard let s = v?.string, (1...160).contains(s.utf16.count) else { return false }
    return s.unicodeScalars.allSatisfy { c in
        c.isASCII
            && (c == "_" || c == "~" || c == "." || c == "-" || ("0"..."9").contains(c) || ("a"..."z").contains(c)
                || ("A"..."Z").contains(c))
    }
}

/// A value as the number the web page would read it as, or zero when it is none.
func numberOrZero(_ v: Value?) -> Double {
    switch v {
    case .number(let d)?: return d.isNaN ? 0 : d
    case .string(let s)?: return Double(s.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
    case .bool(let b)?: return b ? 1 : 0
    default: return 0
    }
}

/// A header field as text. A field that is not text can never match a person's id.
private func headerText(_ v: Value?) -> String {
    guard let v, v.counts else { return "" }
    switch v {
    case .string(let s): return s
    case .number(let d): return jsNumberText(d)
    default: return "[not text]"
    }
}

/// Reads the text of a backup file. It throws a `Refusal` when the text is not a backup this library can read.
public func readBackup(_ text: String) throws -> BackupFile {
    if text.utf16.count > backupLimit { throw Refusal(.schema, "That file is too big to be a backup.") }
    guard let whole = try? JSONDecoder().decode(Value.self, from: Data(text.utf8)) else {
        throw Refusal(.schema, "That file is not a ThoughtKnot backup (it is not JSON).")
    }
    guard let b = whole.object, b["format"] == .string("thoughtknot-backup"), let held = b["collections"] else {
        throw Refusal(.schema, "That file is not a ThoughtKnot backup.")
    }
    if numberOrZero(b["version"]) > backupVersion {
        throw Refusal(.schema, "That backup is from a newer version of the app. Update the app first.")
    }
    var bad = 0
    var collections: [String: [BackupRow]] = [:]
    let count = { (v: Value) -> Int in if case .array(let a) = v { return a.count } else { return 1 } }
    switch held {
    case .object(let o):
        for (name, rows) in o {
            guard restoredCollections.contains(name), case .array(let list) = rows else {
                bad += count(rows)
                continue
            }
            var kept: [BackupRow] = []
            for r in list {
                if let row = r.object, isRecordId(row["id"]), let id = row["id"]?.string, let home = row["home"]?.string,
                    home == "p" || home == "s", let data = row["data"]?.object
                {
                    kept.append(BackupRow(id: id, home: home, data: data))
                } else {
                    bad += 1
                }
            }
            collections[name] = kept
        }
    case .array(let a):
        // a list has no collection names, so nothing in it can be placed
        for rows in a { bad += count(rows) }
    default:
        throw Refusal(.schema, "That file is not a ThoughtKnot backup.")
    }
    let rows = { (key: String) -> [Value] in if case .array(let a)? = b[key] { return a } else { return [] } }
    return BackupFile(
        createdAt: headerText(b["createdAt"]), user: headerText(b["user"]), collections: collections, bad: bad,
        binRows: rows("bin").count, versionRows: rows("versions").count, binList: rows("bin"),
        versionList: rows("versions"), fileList: rows("files"), sealedList: rows("sealed"),
        lockList: rows("locks"))
}
