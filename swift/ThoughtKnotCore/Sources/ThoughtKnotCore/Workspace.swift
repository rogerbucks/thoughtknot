// The person's own workspace on a device: one folder with who it belongs to and the store file.
// It is apart from the sample, which every app can open before any real data is on the device.
// A workspace is started once, from the person's own backup file, and belongs to the person that file names.
import Foundation

/// The person a workspace belongs to.
public struct Person: Codable, Equatable, Sendable {
    /// The person's id, the same as in the web app. Their records and their Confirm stamps carry it.
    public let id: String
    public let name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}

/// A workspace that is open: its person and its store.
public struct OpenWorkspace {
    public let person: Person
    public let store: SQLiteStore
}

public enum Workspace {
    /// The folder's name, under the app's own Application Support folder.
    public static let folderName = "ThoughtKnot"
    static let personFile = "person.json"
    static let storeFile = "workspace.sqlite"

    /// Who the workspace in `folder` belongs to, or nil when no workspace was started there.
    /// A file that is there and cannot be read is an error. The app then says so, and opens nothing in its place.
    public static func person(inFolder folder: URL) throws -> Person? {
        let file = folder.appendingPathComponent(personFile)
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        guard let data = try? Data(contentsOf: file), let person = try? JSONDecoder().decode(Person.self, from: data),
            isRecordId(.string(person.id))
        else {
            throw StoreFailure(what: "The workspace on this device does not say who it belongs to.")
        }
        return person
    }

    static let copiesFolder = "copies"
    /// How many copies of the store are kept, the newest ones.
    static let copiesKept = 3

    /// Opens the workspace in `folder`, or answers nil when none was started there.
    ///
    /// - Parameters:
    ///   - cipher: the key of this device, when it holds one. A store that is not sealed yet is then sealed.
    ///   - build: the number of the app's build. The first time a build opens the workspace, the store is copied
    ///     as it stands, before that build touches it.
    /// - Throws: `StoreLocked` when the store is sealed and the key is missing or another.
    public static func open(
        inFolder folder: URL, cipher: RecordCipher? = nil, build: String? = nil
    ) throws -> OpenWorkspace? {
        guard let person = try person(inFolder: folder) else { return nil }
        let file = folder.appendingPathComponent(storeFile)
        // the store file is made only when a workspace starts. One that has gone is an error, never a new empty one
        guard FileManager.default.fileExists(atPath: file.path) else {
            throw StoreFailure(what: "The workspace's store file is not where it was kept.")
        }
        let sealedBy = try SQLiteStore.sealedBy(path: file.path)
        let plainBefore = cipher != nil && sealedBy == nil
        if let build { try keepCopy(of: file, inFolder: folder, build: build) }
        let store = try SQLiteStore(path: file.path, cipher: cipher)
        if plainBefore {
            // the store was sealed just now, whole. A copy from before holds the same records in plain, so each
            // is removed, and one of the sealed store takes their place
            let copies = folder.appendingPathComponent(copiesFolder)
            if FileManager.default.fileExists(atPath: copies.path) { try FileManager.default.removeItem(at: copies) }
            if let build {
                try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
                try keepCopy(of: file, inFolder: folder, build: build)
            }
        }
        return OpenWorkspace(person: person, store: store)
    }

    /// Removes every copy kept before a new version, and keeps one of the store as it is now.
    ///
    /// The app calls this after a workspace is given a key of its own. An older copy holds that workspace's
    /// records without that key.
    public static func renewCopies(of store: SQLiteStore, inFolder folder: URL, build: String?) throws {
        let copies = folder.appendingPathComponent(copiesFolder)
        if FileManager.default.fileExists(atPath: copies.path) { try FileManager.default.removeItem(at: copies) }
        try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        if let build { try keepCopy(of: folder.appendingPathComponent(storeFile), inFolder: folder, build: build) }
    }

    /// Copies the store file as it stands into `copies/<build>`, unless that build already has its copy.
    /// A copy that cannot be made is an error: the new build then opens nothing, and the store is as it was.
    static func keepCopy(of file: URL, inFolder folder: URL, build: String) throws {
        let files = FileManager.default
        guard !build.isEmpty, build.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "." || $0 == "-" }) else {
            throw StoreFailure(what: "The build has no number a copy can be kept under.")
        }
        let copies = folder.appendingPathComponent(copiesFolder, isDirectory: true)
        let mine = copies.appendingPathComponent(build, isDirectory: true)
        if files.fileExists(atPath: mine.path) { return }
        let making = copies.appendingPathComponent(build + ".making", isDirectory: true)
        try? files.removeItem(at: making)
        do {
            try files.createDirectory(at: making, withIntermediateDirectories: true)
            // the file and the changes not yet moved into it are the whole store, while no app has it open
            for end in ["", "-wal"] {
                let from = URL(fileURLWithPath: file.path + end)
                if files.fileExists(atPath: from.path) {
                    try files.copyItem(at: from, to: making.appendingPathComponent(from.lastPathComponent))
                }
            }
            try files.moveItem(at: making, to: mine)
        } catch {
            try? files.removeItem(at: making)
            throw StoreFailure(what: "The store could not be copied before this version opened it.")
        }
        // the oldest copies go once there are more than are kept
        let made = try files.contentsOfDirectory(
            at: copies, includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles])
        let dated = made.map { url in
            (url, (try? url.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast)
        }
        for (old, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(copiesKept) where old != mine {
            try? files.removeItem(at: old)
        }
    }

    /// What starting a workspace from a backup file would restore. Nothing is written and no folder is made.
    ///
    /// - Returns: the id of the person the file belongs to, and the plan against an empty store.
    public static func firstOffer(of text: String, now: Double) throws -> (personId: String, offer: ImportOffer) {
        let id = try owner(of: text)
        let host = BridgeHost(personId: id, personName: "", store: MemoryStore())
        return (id, try host.offer(importOf: text, now: now))
    }

    /// What starting a workspace in `folder` from a backup file would restore, while the device has none there.
    ///
    /// Once a workspace is there the answer is a refusal that says so. The app that started it still shows the
    /// sample until it is opened again, and a second file must never be measured against the sample's person.
    public static func offer(
        of text: String, inFolder folder: URL, now: Double
    ) throws -> (personId: String, offer: ImportOffer) {
        if FileManager.default.fileExists(atPath: folder.path) {
            throw Refusal(
                .stale,
                "Your own workspace is already on this device. Quit the app and open it again, then restore there.")
        }
        return try firstOffer(of: text, now: now)
    }

    /// Starts the workspace in `folder` from a backup file: the whole file is restored and kept, or nothing is made.
    ///
    /// The workspace is built in a folder beside `folder` and moved into place only after the restore was written.
    /// A workspace that is already there is never replaced.
    ///
    /// - Parameters:
    ///   - text: the text of the backup file.
    ///   - name: the person's name, as the app shows it.
    ///   - folder: where the workspace will be kept. It must not hold a workspace yet.
    ///   - now: the time, in milliseconds.
    @discardableResult
    public static func start(
        from text: String, name: String, inFolder folder: URL, now: Double, cipher: RecordCipher? = nil
    ) throws -> ImportResult {
        let files = FileManager.default
        if files.fileExists(atPath: folder.path) {
            throw Refusal(.stale, "This device already has a workspace. Restore the backup into it instead.")
        }
        let person = Person(id: try owner(of: text), name: name)
        let building = folder.deletingLastPathComponent().appendingPathComponent(folder.lastPathComponent + ".starting")
        // a folder left by a start that was cut short holds nothing that was ever shown as kept
        try? files.removeItem(at: building)
        do {
            try files.createDirectory(at: building, withIntermediateDirectories: true)
            try JSONEncoder().encode(person).write(to: building.appendingPathComponent(personFile), options: .atomic)
            let file = building.appendingPathComponent(storeFile).path
            let result = try writeFirst(text, person: person, at: file, now: now, cipher: cipher)
            try files.moveItem(at: building, to: folder)
            return result
        } catch {
            try? files.removeItem(at: building)
            if error is Refusal || error is StoreFailure { throw error }
            throw StoreFailure(what: "The workspace could not be made: \(error.localizedDescription)")
        }
    }

    /// Writes the restore into a new store file, and closes the file before it answers.
    private static func writeFirst(
        _ text: String, person: Person, at path: String, now: Double, cipher: RecordCipher?
    ) throws -> ImportResult {
        let store = try SQLiteStore(path: path, cipher: cipher)
        let host = BridgeHost(personId: person.id, personName: person.name, store: store)
        let done = try host.write(restore: try host.offer(importOf: text, now: now))
        // everything is moved into the one file, so the folder can be moved whole
        try store.run("PRAGMA wal_checkpoint(TRUNCATE)")
        return done.result
    }

    /// The id of the person a backup file belongs to. A file that names nobody cannot start a workspace.
    static func owner(of text: String) throws -> String {
        let id = try readBackup(text).user
        guard isRecordId(.string(id)) else {
            throw Refusal(.schema, "That backup does not say who it belongs to, so it cannot start a workspace.")
        }
        return id
    }
}
