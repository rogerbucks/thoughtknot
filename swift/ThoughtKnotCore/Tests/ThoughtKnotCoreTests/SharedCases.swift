// Reads the shared save cases directly, as the web page's test does, and runs the Swift core on each.
import Foundation
import ThoughtKnotCore

struct Expected: Decodable, Equatable {
    var ok: Bool?
    var refused: String?
    var fields: [String]?
    var record: Record?
}

struct SaveCase: Decodable {
    let name: String
    let call: String
    let collection: String
    let partial: Bool
    let expected: Expected
    // a check
    let record: Value?
    let source: String?
    let stored: Value?
    // a merge
    let base: Value?
    let mine: Value?
    let own: Bool?
}

struct CaseFile: Decodable {
    let now: Double
    let collections: [String]
    let cases: [SaveCase]
}

/// A case that asks for something this library does not have. It fails the run; it is never skipped.
struct Unported: Error, CustomStringConvertible {
    let what: String
    var description: String { "the shared cases use \(what), which the Swift core does not know" }
}

/// The repository folder, found from this file: swift/ThoughtKnotCore/Tests/ThoughtKnotCoreTests/ is four folders below it.
let repoRoot: URL = {
    var url = URL(fileURLWithPath: #filePath)
    for _ in 0..<5 { url.deleteLastPathComponent() }
    return url
}()

func loadCases() throws -> CaseFile {
    let file = repoRoot.appendingPathComponent("packages/research/tests/fixtures/save-cases.json")
    return try JSONDecoder().decode(CaseFile.self, from: Data(contentsOf: file))
}

/// A case's value with its stand-ins written out: a long text, a record of many fields, a list of many words.
func expand(_ v: Value) -> Value {
    switch v {
    case .array(let a): return .array(a.map(expand))
    case .object(let o):
        if case .array(let r)? = o["$repeat"], r.count == 2, case .string(let s) = r[0], case .number(let n) = r[1] {
            return .string(String(repeating: s, count: Int(n)))
        }
        if case .number(let n)? = o["$keys"] {
            return .object(Dictionary(uniqueKeysWithValues: (0..<Int(n)).map { ("k\($0)", Value.number(Double($0))) }))
        }
        if case .number(let n)? = o["$list"] { return .array((0..<Int(n)).map { .string("w\($0)") }) }
        return .object(o.mapValues(expand))
    default: return v
    }
}

private func record(_ v: Value?) -> Record { v.map(expand)?.object ?? [:] }

/// What the Swift core answers for one case, in the words the case file uses.
func answer(_ c: SaveCase, now: Double) throws -> Expected {
    do {
        switch c.call {
        case "check":
            guard let source = WriteSource(rawValue: c.source ?? "") else { throw Unported(what: "the source \(c.source ?? "")") }
            let stored = c.stored.flatMap { $0 == .null ? nil : record($0) }
            try checkRecord(
                collection: c.collection, record: expand(c.record ?? .null), partial: c.partial, source: source,
                stored: stored)
            return Expected(ok: true)
        case "merge":
            let out = try mergeStale(
                base: record(c.base), stored: record(c.stored), mine: record(c.mine), partial: c.partial,
                own: c.own ?? false, now: now)
            return Expected(record: out)
        default:
            throw Unported(what: "the call \(c.call)")
        }
    } catch let r as Refusal {
        return Expected(refused: r.kind.rawValue, fields: r.fields.isEmpty ? nil : r.fields)
    }
}
