// Files the page hands to the person, and what the page may ask about the microphone. The desk checks each
// message and hands it to the app. Only the app shows a panel, and only the person chooses where a file goes:
// the page names a file and never a folder (packages/research/spec/64-native-apps.md, "Files and the microphone").
import Foundation

/// A file the page wants saved, checked, and the number to answer it by.
public struct FileSave: Equatable, Sendable {
    public let token: Int
    /// The name the page suggests. It holds no folder.
    public let name: String
    public let data: Data
}

/// The most bytes one saved file may hold.
public let fileSaveLimit = 60 * 1024 * 1024

/// Whether `name` is a file's name and nothing more: no folder, no drive, no hidden file.
public func isFileName(_ name: String) -> Bool {
    guard !name.isEmpty, name.utf16.count <= 200, !name.hasPrefix(".") else { return false }
    return !name.unicodeScalars.contains { $0.value < 32 || $0 == "/" || $0 == "\\" || $0 == ":" }
}

public final class FileDesk {
    /// Called with each file to save. The app answers later with `saved`. An app that sets nothing saves no files.
    public var onSave: ((FileSave) -> Void)?
    /// Called when the page asks about the microphone. It answers `granted`, `prompt`, `denied` or `unavailable`.
    public var onMic: (() -> String)?
    private var open: [Int: Value] = [:]
    private var nextToken = 1

    /// The answer to a message about files or the microphone, or nil when the message is about something else.
    func handle(_ op: String, _ id: Value?, _ m: Record) -> [Value]? {
        guard op == "save" || op == "mic" else { return nil }
        guard let id else { return [] }
        func no(_ code: String, _ text: String) -> [Value] {
            let error: Value = .object(["code": .string(code), "message": .string(text)])
            return [.object(["id": id, "ok": .bool(false), "error": error])]
        }
        if op == "mic" {
            let state = onMic?() ?? "unavailable"
            let known = ["granted", "prompt", "denied"].contains(state) ? state : "unavailable"
            return [.object(["id": id, "ok": .bool(true), "state": .string(known)])]
        }
        guard let name = m["name"]?.string, isFileName(name) else {
            return no("invalid_argument", "That is not a file's name.")
        }
        // four letters of the text stand for three bytes, so the size is known before anything is decoded
        guard let text = m["data"]?.string, text.utf8.count <= fileSaveLimit / 3 * 4 + 4,
            let data = Data(base64Encoded: text)
        else { return no("invalid_argument", "That file cannot be saved: it is too big or is not a file.") }
        guard let onSave else { return no("capability_disabled", "This app cannot save files.") }
        // one panel at a time: a page cannot stack them up over the person
        guard open.isEmpty else { return no("rate_limited", "A file is already waiting to be saved.") }
        let save = FileSave(token: nextToken, name: name, data: data)
        nextToken += 1
        open[save.token] = id
        onSave(save)
        return []
    }

    /// The person saved the file, or closed the panel. Returns the messages to send to the page.
    public func saved(_ token: Int, _ done: Bool) -> [Value] {
        guard let id = open.removeValue(forKey: token) else { return [] }
        if done { return [.object(["id": id, "ok": .bool(true), "status": .string("saved")])] }
        let error: Value = .object(["code": .string("declined"), "message": .string("The file was not saved.")])
        return [.object(["id": id, "ok": .bool(false), "error": error])]
    }
}

/// The most bytes one picture or file kept in the store may hold.
public let fileKeepLimit = 25 * 1024 * 1024

/// Whether `id` can name a kept file: 8 to 64 letters, digits, `_` and `-`.
public func isFileId(_ id: String) -> Bool {
    guard (8...64).contains(id.utf8.count) else { return false }
    return id.unicodeScalars.allSatisfy { c in
        c.isASCII && (c == "_" || c == "-" || ("0"..."9").contains(c) || ("a"..."z").contains(c) || ("A"..."Z").contains(c))
    }
}

/// Whether `type` reads as a kind of file, such as `image/png`. An empty one is allowed: the kind is not known.
func isFileType(_ type: String) -> Bool {
    if type.isEmpty { return true }
    let parts = type.split(separator: "/", omittingEmptySubsequences: false)
    guard type.utf8.count <= 100, parts.count == 2 else { return false }
    return parts.allSatisfy { part in
        !part.isEmpty
            && part.unicodeScalars.allSatisfy { c in
                c.isASCII && (c == "." || c == "+" || c == "-" || ("0"..."9").contains(c) || ("a"..."z").contains(c))
            }
    }
}

/// The kinds of file the app hands back to its page under their own name. Any other is handed back as plain
/// bytes, so a kept file is never opened as a page of the app.
public let servedFileTypes: Set<String> = [
    "image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "application/pdf", "audio/webm",
    "audio/mp4", "audio/mpeg", "audio/wav", "video/mp4", "video/webm", "text/plain",
]

/// A picture or file kept in the store, as the app hands it back to its page.
public struct KeptFile: Equatable, Sendable {
    public let type: String
    public let data: Data
}

extension BridgeHost {
    var filesHome: String { "data/users/\(personId)/rb/files" }

    /// Keeps a picture or file the page hands over, under the id the page gives. Returns the answer for the page.
    /// The file is a record of the store, so it is sealed with the rest when the store is.
    func keep(file m: Record, _ id: Value?) -> [Value] {
        guard let id else { return [] }
        func no(_ code: String, _ text: String) -> [Value] {
            let error: Value = .object(["code": .string(code), "message": .string(text)])
            return [.object(["id": id, "ok": .bool(false), "error": error])]
        }
        guard let file = m["file"]?.string, isFileId(file) else {
            return no("invalid_argument", "That file has no id it can be kept under.")
        }
        guard let name = m["name"]?.string, name.utf16.count <= 200, let type = m["type"]?.string, isFileType(type)
        else { return no("invalid_argument", "That file's name or kind cannot be kept.") }
        guard let text = m["data"]?.string, text.utf8.count <= fileKeepLimit / 3 * 4 + 4,
            let data = Data(base64Encoded: text)
        else { return no("invalid_argument", "That file cannot be kept: it is too big or is not a file.") }
        let path = "\(filesHome)/\(file)"
        do {
            // a kept file is never written over: its id is in the notes that show it
            guard try store.record(at: path) == nil else { return no("already_exists", "A file is kept under that id.") }
            let record: Record = [
                "name": .string(name), "type": .string(type), "bytes": .number(Double(data.count)),
                "b64": .string(text),
            ]
            try store.save(record, at: path)
        } catch {
            return no("unavailable", "The store on this device could not keep the file.")
        }
        return [.object(["id": id, "ok": .bool(true), "bytes": .number(Double(data.count))])]
    }

    /// A kept file, for the app to hand back to its own page. Nil when there is none, or it cannot be read.
    public func file(id: String) -> KeptFile? {
        guard isFileId(id), let record = try? store.record(at: "\(filesHome)/\(id)"),
            let text = record["b64"]?.string, let data = Data(base64Encoded: text)
        else { return nil }
        let type = record["type"]?.string ?? ""
        return KeptFile(type: servedFileTypes.contains(type) ? type : "application/octet-stream", data: data)
    }

    /// How many pictures and files the store keeps for this person.
    public func keptFiles() throws -> Int { try store.records(in: filesHome).count }
}

/// The pictures and files of a backup file, checked: those a restore may keep, and how many it may not.
struct KeptFileRows: Equatable, Sendable {
    var rows: [(id: String, record: Record)] = []
    var bad = 0

    static func == (a: KeptFileRows, b: KeptFileRows) -> Bool {
        a.bad == b.bad && a.rows.map(\.id) == b.rows.map(\.id) && a.rows.map(\.record) == b.rows.map(\.record)
    }
}

/// Reads the pictures and files of a backup file. A row is kept only when the app could have written it: an id
/// of a kept file, a name, a kind and bytes within the limit. The count of bytes is taken from the bytes.
func readKeptFiles(_ backup: BackupFile) -> KeptFileRows {
    var out = KeptFileRows()
    var seen = Set<String>()
    for row in backup.fileList {
        guard let o = row.object, let id = o["id"]?.string, isFileId(id), !seen.contains(id),
            let data = o["data"]?.object, let name = data["name"]?.string, name.utf16.count <= 200,
            let type = data["type"]?.string, isFileType(type), let text = data["b64"]?.string,
            text.utf8.count <= fileKeepLimit / 3 * 4 + 4, let bytes = Data(base64Encoded: text)
        else {
            out.bad += 1
            continue
        }
        seen.insert(id)
        let record: Record = [
            "name": .string(name), "type": .string(type), "bytes": .number(Double(bytes.count)), "b64": .string(text),
        ]
        out.rows.append((id, record))
    }
    return out
}

/// The pictures and files a restore would add, and those it leaves.
public struct KeptFilePlan: Equatable, Sendable {
    /// The ids of the files to add. A file the store keeps is never written over.
    public let add: [String]
    /// Files the store already keeps under the same id.
    public let here: Int
    /// Rows the app could not have written.
    public let bad: Int
    let rows: KeptFileRows

    static let none = KeptFilePlan(add: [], here: 0, bad: 0, rows: KeptFileRows())
}

extension BridgeHost {
    /// Plans the pictures and files of a backup file against this person's store. Nothing is written.
    func planKeptFiles(of backup: BackupFile) throws -> KeptFilePlan {
        let read = readKeptFiles(backup)
        if read.rows.isEmpty { return KeptFilePlan(add: [], here: 0, bad: read.bad, rows: read) }
        // the ids alone say what is here: a store that cannot list them stops the plan
        let held = Set(try store.records(in: filesHome).keys)
        let add = read.rows.map(\.id).filter { !held.contains($0) }
        return KeptFilePlan(add: add, here: read.rows.count - add.count, bad: read.bad, rows: read)
    }

    /// Keeps the planned pictures and files. A file kept since the plan was made is left as it is.
    func write(files plan: KeptFilePlan) throws {
        let wanted = Set(plan.add)
        for row in plan.rows.rows where wanted.contains(row.id) {
            let path = "\(filesHome)/\(row.id)"
            if try store.record(at: path) == nil { try store.save(row.record, at: path) }
        }
    }

    /// The kept pictures and files as rows of a backup file, in the order of their ids, with the size of each.
    func keptFileRows() throws -> [(row: Value, size: Int)] {
        try store.records(in: filesHome).sorted { $0.key < $1.key }.map { id, record in
            let size = (record["b64"]?.string?.utf8.count ?? 0) + (record["name"]?.string?.utf8.count ?? 0) * 6 + 200
            return (.object(["id": .string(id), "data": .object(record)]), size)
        }
    }
}
