// A backup file written from the store on the device, in the form the web page writes and both sides read.
// It holds every record of the person's workspace, the recycle bin and the earlier versions.
import Foundation

/// A backup file made from a store: its text, and what it holds in counts.
public struct BackupExport: Equatable, Sendable {
    /// The file's text: JSON, with its keys in order, so the same store gives the same text.
    public let text: String
    /// How many records it holds, the recycle bin and the earlier versions not counted.
    public let records: Int
    public let binRows: Int
    public let versionRows: Int

    /// What was saved, in words for the person.
    public var line: String {
        let r = records == 1 ? "1 record" : "\(records) records"
        let b = binRows == 1 ? "1 deleted record" : "\(binRows) deleted records"
        let v = versionRows == 1 ? "1 earlier version" : "\(versionRows) earlier versions"
        return "The backup holds \(r), \(b) and \(v)."
    }
}

/// The name a backup file is saved under, as the web page names it.
public func backupFileName(day: String) -> String { "thoughtknot-backup-\(day).json" }

extension BridgeHost {
    /// Writes a backup of everything the person keeps in this store. Nothing in the store changes.
    ///
    /// A list the store cannot read stops the backup: a file that left records out would look whole.
    ///
    /// - Parameter createdAt: when the file is made, as text the web page would write.
    public func backup(createdAt: String) throws -> BackupExport {
        let home = "data/users/\(personId)/rb/"
        func rows(_ list: String) throws -> [Value] {
            try store.records(in: home + list).sorted { $0.key < $1.key }.map { id, record in
                .object(["id": .string(id), "home": .string("p"), "data": .object(record)])
            }
        }
        var collections: Record = [:]
        var count = 0
        for collection in restoredCollections {
            let list = try rows(collection)
            if list.isEmpty { continue }
            collections[collection] = .array(list)
            count += list.count
        }
        let bin = try rows("bin")
        let versions = try rows("versions")
        let file: Record = [
            "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string(personId),
            "createdAt": .string(createdAt), "count": .number(Double(count)), "collections": .object(collections),
            "bin": .array(bin), "versions": .array(versions),
        ]
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let text = String(decoding: try encoder.encode(Value.object(file)), as: UTF8.self)
        if text.utf16.count > backupLimit {
            throw Refusal(.schema, "This workspace is too big for one backup file.")
        }
        return BackupExport(text: text, records: count, binRows: bin.count, versionRows: versions.count)
    }
}
