// The Swift core is held to the same save cases as the web page (packages/research/test/save-cases.test.js).
import XCTest
import ThoughtKnotCore

final class SaveCasesTests: XCTestCase {
    func testEverySharedCaseGivesTheAnswerTheWebPageGives() throws {
        let file = try loadCases()
        XCTAssertGreaterThan(file.cases.count, 60, "the shared cases were not read")
        for c in file.cases {
            XCTAssertEqual(try answer(c, now: file.now), c.expected, "\(c.call): \(c.name)")
        }
    }

    func testTheCoreKnowsTheCollectionsTheCasesName() throws {
        XCTAssertEqual(try loadCases().collections, workspaceCollections)
    }

    func testARecordIsMeasuredAsTheWebPageMeasuresIt() throws {
        // JSON.stringify({a:"x\n\"",b:[1,true,null],c:1.5}).length is 39, and the smiling face counts as two.
        let v = Value.object(["a": .string("x\n\""), "b": .array([.number(1), .bool(true), .null]), "c": .number(1.5)])
        XCTAssertEqual(jsonLengthForTests(v), 39)
        XCTAssertEqual(jsonLengthForTests(.string("\u{1F600}")), 4)
    }

    func testARefusalSaysWhyInPlainWords() {
        XCTAssertThrowsError(try checkRecord(collection: "items", record: .object(["topic": .string("t"), "url": .string("http://a")]))) { e in
            XCTAssertEqual((e as? Refusal)?.message, "url must be an https:// link.")
        }
    }
}
