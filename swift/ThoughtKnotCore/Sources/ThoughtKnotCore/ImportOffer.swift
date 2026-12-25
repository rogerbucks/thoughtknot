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
    /// Rows of the recycle bin and of earlier versions, which are not restored yet.
    public let binRows: Int
    public let versionRows: Int

    /// True when pressing Restore would write nothing.
    public var nothingToRestore: Bool { add + change == 0 }

    /// The plan in plain words, one line for each count that is not zero. Counts that mean something is left
    /// out are always said, so the plan never looks complete when it is not.
    public var lines: [String] {
        func records(_ n: Int) -> String { n == 1 ? "1 record" : "\(n) records" }
        var out: [String] = []
        if add > 0 { out.append("\(records(add)) will be added.") }
        if change > 0 { out.append("\(records(change)) will replace the copy stored here.") }
        if same > 0 { out.append("\(records(same)) \(same == 1 ? "is" : "are") already here, unchanged.") }
        if nothingToRestore { out.append("There is nothing to restore.") }
        if bad > 0 { out.append("\(records(bad)) failed the checks and will be left out.") }
        if leftShared > 0 { out.append("\(records(leftShared)) from the shared store will be left out.") }
        if binRows + versionRows > 0 {
            out.append("The recycle bin and earlier versions in this file are not restored yet.")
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
        let add = own.filter { !$0.replaces }.count
        let change = own.count - add
        return ImportOffer(
            plan: ImportPlan(steps: own, add: add, change: change, same: whole.same, bad: whole.bad),
            createdAt: backup.createdAt, add: add, change: change, same: whole.same, bad: whole.bad,
            leftShared: whole.steps.count - own.count,
            binRows: backup.binRows, versionRows: backup.versionRows)
    }
}
