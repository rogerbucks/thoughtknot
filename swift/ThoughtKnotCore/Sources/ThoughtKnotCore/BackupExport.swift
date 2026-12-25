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
    /// True when the text is sealed with the device's key, and so opens only where that key is.
    public private(set) var isSealed = false
    /// How many pictures and files the store keeps that are not in this file.
    public fileprivate(set) var filesLeftOut = 0
    /// How many pictures and files are in this file.
    public fileprivate(set) var files = 0
    /// How many records of workspaces with their own key are in this file, still sealed with that key.
    public fileprivate(set) var sealedRows = 0

    /// What was saved, in words for the person.
    public var line: String {
        let r = records == 1 ? "1 record" : "\(records) records"
        let b = binRows == 1 ? "1 deleted record" : "\(binRows) deleted records"
        let v = versionRows == 1 ? "1 earlier version" : "\(versionRows) earlier versions"
        var whole = "The backup holds \(r), \(b) and \(v)."
        if sealedRows > 0 {
            whole += sealedRows == 1
                ? " It holds 1 record of a workspace with its own key, still locked."
                : " It holds \(sealedRows) records of workspaces with their own key, still locked."
        }
        if files > 0 { whole += files == 1 ? " It holds 1 picture or file." : " It holds \(files) pictures and files." }
        if filesLeftOut > 0 {
            let f = filesLeftOut == 1 ? "1 picture or file is" : "\(filesLeftOut) pictures and files are"
            whole += " \(f) too big to fit, kept on this device only, and not in this file."
        }
        return isSealed ? whole + " It is encrypted, and opens only with your key or your recovery key." : whole
    }

    /// The same backup with its text sealed for the person it belongs to.
    public func sealed(for user: String, with cipher: RecordCipher) throws -> BackupExport {
        var out = BackupExport(
            text: try sealBackup(text, user: user, cipher: cipher), records: records, binRows: binRows,
            versionRows: versionRows)
        out.isSealed = true
        out.filesLeftOut = filesLeftOut
        out.files = files
        out.sealedRows = sealedRows
        return out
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
            // a record a workspace's key seals is not here: it goes in below, still sealed
            try locks.plain(in: home + list).sorted { $0.key < $1.key }.map { id, record in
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
        var file: Record = [
            "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string(personId),
            "createdAt": .string(createdAt), "count": .number(Double(count)), "collections": .object(collections),
            "bin": .array(bin), "versions": .array(versions),
        ]
        // the records of a workspace with its own key go in as the store keeps them, sealed, locked or not.
        // So the file never holds them under another key, and a locked workspace is never left out
        let sealed = try locks.sealedRows()
        if !sealed.rows.isEmpty {
            file["sealed"] = .array(
                sealed.rows.map { .object(["c": .string($0.kind), "id": .string($0.id), "data": .object($0.record)]) })
            file["locks"] = .array(
                sealed.locks.sorted { $0.key < $1.key }.map { .object(["id": .string($0.key), "data": .object($0.value)]) })
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let records = String(decoding: try encoder.encode(Value.object(file)), as: UTF8.self)
        if records.utf16.count > backupLimit {
            throw Refusal(.schema, "This workspace is too big for one backup file.")
        }
        // the pictures and files go in, in the order of their ids, for as long as the file stays within its limit.
        // The records always go in whole: a file that does not fit is counted and said, never a record
        var room = backupLimit - records.utf16.count
        var held: [Value] = []
        let kept = try keptFileRows()
        for file in kept where file.size <= room {
            held.append(file.row)
            room -= file.size
        }
        var text = records
        if !held.isEmpty {
            file["files"] = .array(held)
            text = String(decoding: try encoder.encode(Value.object(file)), as: UTF8.self)
            if text.utf16.count > backupLimit {
                text = records
                held = []
            }
        }
        var made = BackupExport(text: text, records: count, binRows: bin.count, versionRows: versions.count)
        // a picture or file is not in the file yet, and the person is told how many are not
        made.filesLeftOut = kept.count - held.count
        made.files = held.count
        made.sealedRows = sealed.rows.count
        return made
    }
}
