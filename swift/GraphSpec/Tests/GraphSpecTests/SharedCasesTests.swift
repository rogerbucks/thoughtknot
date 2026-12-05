// Requirements: swift_shared_cases and swift_unported_fails (section 79, docs/design/libraries.md).
// The Swift library gives the shared answers of the process core and its runs (editor spec §34), as JavaScript and
// Python do. Every case runs; a case naming a function not ported yet fails the run.
import XCTest
@testable import GraphSpec

final class SharedCasesTests: XCTestCase {
    func testEveryCaseGivesItsRecordedAnswer() throws {
        let cases = try loadCases()
        XCTAssertGreaterThan(cases.count, 0, "the shared cases file holds no cases")
        for c in cases {
            do {
                let got = try answer(of: c)
                XCTAssertEqual(got, c.expected, "case: \(c.name)")
            } catch {
                XCTFail("case \(c.name): \(error)")
            }
        }
    }

    func testACaseNamingAFunctionNotPortedFailsLoudly() throws {
        let base = try XCTUnwrap(try loadCases().first)
        let unknown = SharedCase(
            name: "x", graph: base.graph, call: "reachableFrom", args: [], expected: .null)
        XCTAssertThrowsError(try answer(of: unknown)) { error in
            XCTAssertEqual(
                "\(error)", "the shared cases call reachableFrom, which is not ported to Swift yet")
        }
    }

    func testEveryFunctionTheCasesCallIsPorted() throws {
        for c in try loadCases() {
            do { _ = try answer(of: c) } catch is Unported { XCTFail("not ported: \(c.call)") } catch {}
        }
    }
}
