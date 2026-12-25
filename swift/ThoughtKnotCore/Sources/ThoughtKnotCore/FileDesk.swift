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
