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
    private var filesHome: String { "data/users/\(personId)/rb/files" }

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
