// Requirements: swift_library_exists (section 79, docs/design/libraries.md).
// What the shared cases rest on, as the Python tests check it: guards, refusals and the log as the truth.
import Foundation
import XCTest
@testable import GraphSpec

final class ProcessCoreTests: XCTestCase {
    private func named(_ name: String) throws -> Graph {
        graphOf(try XCTUnwrap(try loadCases().first { $0.name == name }).graph)
    }

    private func code(_ body: () throws -> Any) -> String? {
        do { _ = try body() } catch let r as Refusal { return r.code } catch { return "other: \(error)" }
        return nil
    }

    func testAGuardRunsTheVersionItNames() throws {
        let guardOnT3 = try XCTUnwrap(guardOf(try named("a guard naming a function shows its name and version"), "t3"))
        let functions: GuardFunctions = [
            "credit_check": [
                "1": { _ in false },
                "2": { ctx in if case .number(let n)? = ctx["score"] { return n > 600 } else { return false } },
            ]
        ]
        XCTAssertTrue(try guardAllows(guardOnT3, ["score": .number(700)], functions))
        XCTAssertEqual(guardOnT3.shown, "credit_check v2")
        XCTAssertEqual(code { try guardAllows(guardOnT3, [:], ["credit_check": ["1": { _ in true }]]) }, "GR06")
        XCTAssertEqual(code { try guardAllows(guardOnT3, [:]) }, "GR06")
    }

    func testAnExpressionIsRefusedNotGuessed() throws {
        let g = try named("a guard holding an expression shows it")
        let expression = try XCTUnwrap(guardOf(g, "t2"))
        XCTAssertEqual(expression.shown, "amount > 10")
        XCTAssertEqual(code { try guardAllows(expression, ["amount": .number(12)]) }, "GS01")
    }

    func testALostCurrentLinkComesBackTheSame() throws {
        let whole = try named("the current states come from the log")
        let lost = try named("a lost current link is made again from the log")
        let again = refreshCurrent(lost, "r")
        XCTAssertEqual(again.out("r", "CURRENT").map(\.to), whole.out("r", "CURRENT").map(\.to))
    }

    func testALoopOfStatesIsRefused() {
        let props: [String: Value] = ["initial": .bool(true)]
        let g = Graph(
            order: ["a", "b"],
            nodes: ["a": Node(labels: ["State"], props: props), "b": Node(labels: ["State"], props: props)],
            edges: [Edge("a", "CONTAINS", "b"), Edge("b", "CONTAINS", "a")])
        XCTAssertEqual(code { try enterState(g, "r", "a") }, "GR09")
        XCTAssertEqual(code { try holdersOf(g, "a") }, "GR09")
    }

    func testAnOverrideLeavesTheProcessDefault() throws {
        let g = try named("a run with no override follows its process default")
        let after = try overrideRunningRule(g, "r", "all-enabled")
        XCTAssertEqual(runningRuleOf(after, "r").from, "run")
        XCTAssertEqual(after.p("p")["running_rule"], .string("first-match"))
        XCTAssertEqual(code { try overrideRunningRule(g, "r", "random") }, "GR07")
        XCTAssertEqual(code { try overrideRunningRule(g, "p", "by-priority") }, "GR08")
    }

    func testPromotingRefusesAMissingLinkAndATakenId() throws {
        let g = try named("a promoted transition is graph text with from and to links")
        XCTAssertEqual(code { try promoteTransition(g, "closed", "open", "t9") }, "GR04")
        XCTAssertEqual(code { try promoteTransition(g, "open", "closed", "open") }, "GR05")
    }

    func testEntriesAddedToTheLogAreReadBack() throws {
        let g = try named("entering a state enters each inner machine, logged under its parent")
        let entries = try enterState(g, "r", "order", at: "2026-10-23")
        let after = withEntries(g, "r", entries)
        XCTAssertEqual(runLog(after, "r").map(\.state), entries.map(\.state))
        XCTAssertEqual(try holdersOf(g, "card"), ["order", "payment"])
    }

    func testEverySharedCodeIsInTheJavaScriptTable() throws {
        let file = repoRoot.appendingPathComponent("packages/graph-spec/src/values/refusal-codes.json")
        let table = try JSONDecoder().decode([String: Value].self, from: Data(contentsOf: file))
        guard case .object(let codes)? = table["codes"] else { return XCTFail("the table holds no codes") }
        for c in Refusal.shared { XCTAssertNotNil(codes[c], "\(c) is not in refusal-codes.json") }
        XCTAssertNil(codes[Refusal.expressionNotPorted], "GS01 is the Swift library's own, so keep it out of the table")
    }
}
