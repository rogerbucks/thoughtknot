// The person's own workspace on a device (packages/research/spec/64-native-apps.md, "The person's own workspace").
// Requirement research_app_own_workspace. Made-up data only.
import Foundation
import XCTest

@testable import ThoughtKnotCore

private let me = "person-7f3a"

private func backup(user: String = me, names: [String] = ["One", "Two"]) throws -> String {
    var items: [Value] = []
    for (n, name) in names.enumerated() {
        let data: Record = [
            "topic": .string("t1"), "kind": .string("term"), "name": .string(name), "status": .string("not checked"),
            "rev": .number(1),
        ]
        items.append(.object(["id": .string("i\(n + 1)"), "home": .string("p"), "data": .object(data)]))
    }
    let file: Record = [
        "format": .string("thoughtknot-backup"), "version": .number(1), "user": .string(user),
        "createdAt": .string("2026-12-25T00:00:00.000Z"), "collections": .object(["items": .array(items)]),
    ]
    return String(decoding: try JSONEncoder().encode(Value.object(file)), as: UTF8.self)
}

final class WorkspaceTests: XCTestCase {
    private var root: URL!
    private var folder: URL { root.appendingPathComponent(Workspace.folderName) }

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("tk-workspace-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func names(in root: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: root.path).sorted()
    }

    // test_research_app_own_workspace proves research_app_own_workspace.
    func testADeviceWithNoWorkspaceSaysSoAndMakesNothing() throws {
        XCTAssertNil(try Workspace.open(inFolder: folder))
        XCTAssertNil(try Workspace.person(inFolder: folder))
        XCTAssertEqual(try names(in: root), [])
    }

    func testAnOfferToStartSaysWhoTheFileBelongsToAndWritesNothing() throws {
        let first = try Workspace.firstOffer(of: try backup(), now: 5000)
        XCTAssertEqual(first.personId, me)
        XCTAssertEqual(first.offer.add, 2)
        XCTAssertEqual(try names(in: root), [])
    }

    /// The app that started a workspace shows the sample until it is opened again. A second file picked in that
    /// time was measured against the sample's person and refused as someone else's. It is the person's own.
    func testASecondFileAfterTheStartIsToldTheWorkspaceIsThereAndNotThatItIsSomeoneElses() throws {
        XCTAssertEqual(try Workspace.offer(of: try backup(), inFolder: folder, now: 5000).offer.add, 2)
        try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        XCTAssertThrowsError(try Workspace.offer(of: try backup(), inFolder: folder, now: 6000)) { error in
            let refusal = error as? Refusal
            XCTAssertEqual(refusal?.kind, .stale)
            XCTAssertEqual(
                refusal?.message,
                "Your own workspace is already on this device. Quit the app and open it again, then restore there.")
        }
        // the workspace that started is as it was
        XCTAssertEqual(try Workspace.open(inFolder: folder)?.person.id, me)
    }

    func testAWorkspaceStartsFromTheBackupAndBelongsToThePersonTheFileNames() throws {
        let result = try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        XCTAssertEqual(result.paths.count, 2)
        // only the finished workspace is left, with nothing half made beside it
        XCTAssertEqual(try names(in: root), [Workspace.folderName])
        let open = try XCTUnwrap(try Workspace.open(inFolder: folder))
        XCTAssertEqual(open.person, Person(id: me, name: "Sample Person"))
        let kept = try open.store.records(in: "data/users/\(me)/rb/items")
        XCTAssertEqual(kept.keys.sorted(), ["i1", "i2"])
        XCTAssertEqual(kept["i2"]?["name"], .string("Two"))
        XCTAssertEqual(kept["i1"]?["restoredAt"], .number(5000))
    }

    func testAWorkspaceThatIsThereIsNeverReplacedByAnotherStart() throws {
        try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        let other = try backup(user: "someone-else", names: ["Theirs"])
        XCTAssertThrowsError(try Workspace.start(from: other, name: "Other", inFolder: folder, now: 6000)) {
            XCTAssertEqual(($0 as? Refusal)?.kind, .stale)
        }
        let same = try backup()
        XCTAssertThrowsError(try Workspace.start(from: same, name: "Sample Person", inFolder: folder, now: 6000))
        let open = try XCTUnwrap(try Workspace.open(inFolder: folder))
        XCTAssertEqual(open.person.id, me)
        XCTAssertEqual(try open.store.records(in: "data/users/\(me)/rb/items").count, 2)
        XCTAssertEqual(try open.store.records(in: "data/users/someone-else/rb/items").count, 0)
    }

    func testAFileThatNamesNobodyOrIsNoBackupStartsNothing() throws {
        let nobody = [try backup(user: ""), try backup(user: "../escape"), try backup(user: "a/b")]
        for text in nobody + ["not a backup", "{}"] {
            XCTAssertThrowsError(try Workspace.start(from: text, name: "Sample Person", inFolder: folder, now: 5000)) {
                XCTAssertEqual(($0 as? Refusal)?.kind, .schema)
            }
            XCTAssertThrowsError(try Workspace.firstOffer(of: text, now: 5000))
        }
        XCTAssertEqual(try names(in: root), [])
        XCTAssertNil(try Workspace.open(inFolder: folder))
    }

    func testAStartThatFailsLeavesNoWorkspaceBehind() throws {
        // the place beside the folder cannot be made, since a file stands where the folder's parent should be
        let blocked = root.appendingPathComponent("a-file")
        try Data("x".utf8).write(to: blocked)
        let inside = blocked.appendingPathComponent(Workspace.folderName)
        let text = try backup()
        XCTAssertThrowsError(try Workspace.start(from: text, name: "Sample Person", inFolder: inside, now: 5000)) {
            XCTAssertNotNil($0 as? StoreFailure)
        }
        XCTAssertEqual(try names(in: root), ["a-file"])
    }

    func testAFolderLeftByAStartThatWasCutShortIsNotTakenForAWorkspace() throws {
        let half = root.appendingPathComponent(Workspace.folderName + ".starting")
        try FileManager.default.createDirectory(at: half, withIntermediateDirectories: true)
        try Data("{}".utf8).write(to: half.appendingPathComponent("person.json"))
        XCTAssertNil(try Workspace.open(inFolder: folder))
        try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        XCTAssertEqual(try names(in: root), [Workspace.folderName])
    }

    func testAWorkspaceThatCannotSayWhoseItIsOrLostItsStoreIsAnErrorNotAnEmptyOne() throws {
        try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        let person = folder.appendingPathComponent("person.json")
        let whole = try Data(contentsOf: person)
        for damaged in ["", "{", "{\"id\":\"../x\",\"name\":\"n\"}", "{\"name\":\"n\"}"] {
            try Data(damaged.utf8).write(to: person)
            XCTAssertThrowsError(try Workspace.open(inFolder: folder)) { XCTAssertNotNil($0 as? StoreFailure) }
        }
        try whole.write(to: person)
        XCTAssertNotNil(try Workspace.open(inFolder: folder))
        try FileManager.default.removeItem(at: folder.appendingPathComponent("workspace.sqlite"))
        XCTAssertThrowsError(try Workspace.open(inFolder: folder)) { XCTAssertNotNil($0 as? StoreFailure) }
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("workspace.sqlite").path))
    }

    func testARestoreIntoTheWorkspaceLaterIsHeldToItsPerson() throws {
        try Workspace.start(from: try backup(), name: "Sample Person", inFolder: folder, now: 5000)
        let open = try XCTUnwrap(try Workspace.open(inFolder: folder))
        let host = BridgeHost(personId: open.person.id, personName: open.person.name, store: open.store)
        XCTAssertThrowsError(try host.offer(importOf: try backup(user: "someone-else"), now: 6000))
        let more = try host.offer(importOf: try backup(names: ["One", "Two", "Three"]), now: 6000)
        XCTAssertEqual(more.add, 1)
    }
}
