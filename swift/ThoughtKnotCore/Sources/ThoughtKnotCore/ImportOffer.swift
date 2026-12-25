// What the app shows a person before a backup file is restored: the plan, in counts and plain words.
// The app's own screen reads the file, shows this, and writes only when the person presses its Restore button.
// Nothing here is reached by a message from a page.
import Foundation

/// A backup file read and planned against one person's store, ready to show. Nothing is written yet.
public struct ImportOffer: Equatable, Sendable {
    /// The plan to hand to `BridgeHost.write(import:)` when the person presses Restore.
    public let plan: ImportPlan
    /// When the file says it was made. Empty when it does not say.
    public let createdAt: String
    /// Records of the person's own that would be added, and that would replace a different stored copy.
    public let add: Int
    public let change: Int
    /// Records the store already holds as the file has them.
    public let same: Int
    /// Records left out because they fail the checks.
    public let bad: Int
    /// Records of the shared store, which a native app leaves out.
    public let leftShared: Int
    /// Rows of the recycle bin and of earlier versions that the file holds.
    public let binRows: Int
    public let versionRows: Int
    /// The copies of those two lists that a restore would add. It only adds: no copy the store holds is replaced.
    public let history: HistoryPlan
    /// The pictures and files a restore would add. It only adds: no kept file is written over.
    public var files = KeptFilePlan.none
    /// The records of workspaces with their own key that a restore would add. They stay sealed.
    public var sealed = SealedPlan.none

    /// True when pressing Restore would write nothing.
    public var nothingToRestore: Bool { add + change + history.rows.count + files.add.count + sealed.add == 0 }

    /// The plan in plain words, one line for each count that is not zero. Counts that mean something is left
    /// out are always said, so the plan never looks complete when it is not.
    public var lines: [String] {
        func records(_ n: Int) -> String { n == 1 ? "1 record" : "\(n) records" }
        var out: [String] = []
        if add > 0 { out.append("\(records(add)) will be added.") }
        if change > 0 { out.append("\(records(change)) will replace the copy stored here.") }
        if same > 0 { out.append("\(records(same)) \(same == 1 ? "is" : "are") already here, unchanged.") }
        func kept(_ n: Int) -> String { n == 1 ? "1 picture or file" : "\(n) pictures and files" }
        if !files.add.isEmpty { out.append("\(kept(files.add.count)) will be added.") }
        if files.here > 0 { out.append("\(kept(files.here)) \(files.here == 1 ? "is" : "are") already here.") }
        if files.bad > 0 { out.append("\(kept(files.bad)) failed the checks and will be left out.") }
        func locked(_ n: Int) -> String {
            n == 1 ? "1 record of a workspace with its own key" : "\(n) records of workspaces with their own key"
        }
        if sealed.add > 0 { out.append("\(locked(sealed.add)) will be added, still locked.") }
        if sealed.here > 0 { out.append("\(locked(sealed.here)) \(sealed.here == 1 ? "is" : "are") already here.") }
        if sealed.kept > 0 {
            out.append("\(locked(sealed.kept)) \(sealed.kept == 1 ? "differs" : "differ") from the copy here. The copy here is kept.")
        }
        if sealed.otherKey > 0 {
            out.append("\(locked(sealed.otherKey)) will be left out: the workspace has another key here.")
        }
        if sealed.bad > 0 { out.append("\(locked(sealed.bad)) failed the checks and will be left out.") }
        if nothingToRestore { out.append("There is nothing to restore.") }
        if bad > 0 { out.append("\(records(bad)) failed the checks and will be left out.") }
        if leftShared > 0 { out.append("\(records(leftShared)) from the shared store will be left out.") }
        func copies(_ n: Int) -> String { n == 1 ? "1 deleted record" : "\(n) deleted records" }
        if history.bin > 0 { out.append("\(copies(history.bin)) will go back to the recycle bin.") }
        if history.versions > 0 {
            out.append(
                history.versions == 1
                    ? "1 earlier version will be added." : "\(history.versions) earlier versions will be added.")
        }
        // a list of the store that could not be read is named, and nothing of the file's same list is added
        if history.left.contains("bin") {
            out.append("The recycle bin here could not be read, so none of the file's deleted records is added.")
        }
        if history.left.contains("versions") {
            out.append("The earlier versions here could not be read, so none of the file's earlier versions is added.")
        }
        // what the file holds of a list that was read and the restore does not add is said too
        let read = (history.left.contains("bin") ? 0 : binRows) + (history.left.contains("versions") ? 0 : versionRows)
        let leftOut = read - history.rows.count
        if leftOut > 0 {
            out.append(
                "\(leftOut) of the file's deleted records and earlier versions \(leftOut == 1 ? "is" : "are") not "
                    + "added: already here, too old, without a record, shared, or refused by the checks.")
        }
        return out
    }
}

extension BridgeHost {
    /// Reads a backup file and plans its import into this person's store. Nothing is written.
    ///
    /// A store that cannot be read stops the plan: a record that could not be read is never taken as absent.
    ///
    /// - Parameters:
    ///   - text: the text of the backup file.
    ///   - now: the time of the import, in milliseconds.
    public func offer(importOf text: String, now: Double) throws -> ImportOffer {
        let backup = try readBackup(text)
        var failure: Error?
        let whole = try planImport(backup, me: personId, now: now) { collection, home, id in
            guard home == "p", failure == nil else { return nil }
            do {
                return try self.store.record(at: "data/users/\(self.personId)/rb/\(collection)/\(id)")
            } catch {
                failure = error
                return nil
            }
        }
        if let failure { throw failure }
        let own = whole.steps.filter { $0.home == "p" }
        let history = try planHistory(of: backup, steps: own, now: now)
        let add = own.filter { !$0.replaces }.count
        let change = own.count - add
        var offer = ImportOffer(
            plan: ImportPlan(steps: own, add: add, change: change, same: whole.same, bad: whole.bad),
            createdAt: backup.createdAt, add: add, change: change, same: whole.same, bad: whole.bad,
            leftShared: whole.steps.count - own.count,
            binRows: backup.binRows, versionRows: backup.versionRows, history: history)
        offer.files = try planKeptFiles(of: backup)
        offer.sealed = try planSealed(of: backup)
        return offer
    }

    /// Plans the copies of the file's recycle bin and earlier versions against this person's store.
    private func planHistory(of backup: BackupFile, steps: [ImportStep], now: Double) throws -> HistoryPlan {
        let read = readHistory(backup, now: now)
        if read.bin.isEmpty && read.versions.isEmpty {
            return HistoryPlan(rows: [], bin: 0, versions: 0, bad: 0, left: [])
        }
        let home = "data/users/\(personId)/rb/"
        // a list that cannot be read is left whole: nothing of it is added
        var held: [String: Set<String>?] = [:]
        for set in ["bin", "versions"] {
            held[set] = (try? store.records(in: home + set)).map { Set($0.keys.map { "p:\($0)" }) }
        }
        var failure: Error?
        let record = { (collection: String, id: String) -> Record? in
            guard failure == nil else { return nil }
            do { return try self.store.record(at: "\(home)\(collection)/\(id)") } catch {
                failure = error
                return nil
            }
        }
        let plan = ThoughtKnotCore.planHistory(
            read, steps: steps, replaced: { collection, _, id in record(collection, id) }, now: now,
            seesShared: false, held: held
        ) { collection, id in
            // a note kept with the items is known to the bin and the history as a note
            let among = record("items", id)
            switch collection {
            case "boardels": return record("boardels", id) != nil || among.map(isNoteAmongItems) == true
            case "items": return among.map { !isNoteAmongItems($0) } == true
            default: return record(collection, id) != nil
            }
        }
        if let failure { throw failure }
        return plan
    }

    /// Writes what an offer said, when the person presses Restore: the records, and the copies of the file's
    /// recycle bin and earlier versions. Only the app's own control may call this.
    public func write(restore offer: ImportOffer) throws -> (result: ImportResult, messages: [Value]) {
        // the files first: they are only added, so a restore of the records that then fails has lost nothing
        try write(files: offer.files)
        try write(sealed: offer.sealed)
        return try write(import: offer.plan, history: offer.history)
    }
}
