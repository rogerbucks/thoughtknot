// Reads the shared backup cases (packages/research/tests/fixtures/backup-cases.json) directly, as the web page's test does, and runs the Swift core on each.
import Foundation
import ThoughtKnotCore
import XCTest

private struct Step: Decodable, Equatable {
    let collection: String
    let home: String
    let id: String
    let data: Record
    let replaces: Bool
}

private struct Answer: Decodable, Equatable {
    var refused: String?
    // a file that was read
    var createdAt: String?
    var user: String?
    var rows: [String: [String]]?
    // a plan
    var add: Int?
    var change: Int?
    var same: Int?
    var steps: [Step]?
    // both
    var bad: Int?
}

private struct StoredRow: Decodable {
    let collection: String
    let home: String
    let id: String
    let data: Record
}

private struct BackupCase: Decodable {
    let name: String
    let call: String
    let text: Value?
    let file: Value?
    let stored: [StoredRow]?
    let expected: Answer
}

private struct BackupCaseFile: Decodable {
    let now: Double
    let me: String
    let collections: [String]
    let cases: [BackupCase]
}

private func loadBackupCases() throws -> BackupCaseFile {
    let file = repoRoot.appendingPathComponent("packages/research/tests/fixtures/backup-cases.json")
    return try JSONDecoder().decode(BackupCaseFile.self, from: Data(contentsOf: file))
}

/// The text of a case's file: given as text, or written out from the file it describes.
private func text(of c: BackupCase) throws -> String {
    if let t = c.text { return expand(t).string ?? "" }
    return String(decoding: try JSONEncoder().encode(expand(c.file ?? .null)), as: UTF8.self)
}

/// What the Swift core answers for one case, in the words the case file uses.
private func answer(_ c: BackupCase, in file: BackupCaseFile) throws -> Answer {
    do {
        let backup = try readBackup(try text(of: c))
        switch c.call {
        case "read":
            return Answer(
                createdAt: backup.createdAt, user: backup.user,
                rows: backup.collections.mapValues { $0.map { "\($0.home):\($0.id)" } }, bad: backup.bad)
        case "plan":
            let stored = c.stored ?? []
            let plan = try planImport(backup, me: file.me, now: file.now) { collection, home, id in
                stored.first { $0.collection == collection && $0.home == home && $0.id == id }?.data
            }
            return Answer(
                add: plan.add, change: plan.change, same: plan.same,
                steps: plan.steps.map {
                    Step(collection: $0.collection, home: $0.home, id: $0.id, data: $0.data, replaces: $0.replaces)
                }, bad: plan.bad)
        default:
            throw Unported(what: "the call \(c.call)")
        }
    } catch let r as Refusal {
        return Answer(refused: r.kind.rawValue)
    }
}

final class BackupCasesTests: XCTestCase {
    private func wrong(_ call: String, atLeast: Int) throws -> [String] {
        let file = try loadBackupCases()
        let cases = file.cases.filter { $0.call == call }
        XCTAssertGreaterThanOrEqual(cases.count, atLeast, "the \(call) cases were not read")
        return try cases.compactMap { c in
            let got = try answer(c, in: file)
            return got == c.expected ? nil : "\(c.name): expected \(c.expected), got \(got)"
        }
    }

    func testEveryBackupFileOfTheCasesIsReadAsTheySay() throws {
        XCTAssertEqual(try wrong("read", atLeast: 20), [])
    }

    func testEveryImportOfTheCasesIsPlannedAsTheySay() throws {
        XCTAssertEqual(try wrong("plan", atLeast: 15), [])
    }

    func testTheBackupCasesNameTheCollectionsTheCoreKeeps() throws {
        XCTAssertEqual(try loadBackupCases().collections, workspaceCollections)
    }

    /// The recycle bin and earlier versions are not imported yet. The reader says how many rows wait, so a plan
    /// never looks complete when it is not.
    func testRowsOfTheBinAndOfEarlierVersionsAreCountedNotDropped() throws {
        let text = #"{"format":"thoughtknot-backup","version":1,"collections":{},"bin":[{},{}],"versions":[{}]}"#
        let backup = try readBackup(text)
        XCTAssertEqual(backup.binRows, 2)
        XCTAssertEqual(backup.versionRows, 1)
        XCTAssertEqual(try readBackup(#"{"format":"thoughtknot-backup","collections":{}}"#).binRows, 0)
    }

    /// Making a plan asks the store for copies and never writes: the planner is given no way to.
    func testAPlanCountsEveryRowOfTheFileOnce() throws {
        let file = try loadBackupCases()
        for c in file.cases where c.call == "plan" && c.expected.refused == nil {
            let backup = try readBackup(try text(of: c))
            let plan = try planImport(backup, me: file.me, now: file.now) { _, _, _ in nil }
            let rows = backup.collections.values.reduce(0) { $0 + $1.count }
            XCTAssertEqual(plan.add + plan.change + plan.same + plan.bad, rows + backup.bad, c.name)
        }
    }
}
