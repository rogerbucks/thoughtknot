// Reads the shared process-core cases directly, as the JavaScript and Python tests do, and calls the Swift functions.
import Foundation
import GraphSpec

/// A case that names a function this library does not have yet. It fails the run; it is never skipped.
struct Unported: Error, CustomStringConvertible {
    let name: String
    var description: String { "the shared cases call \(name), which is not ported to Swift yet" }
}

struct CaseGraph: Decodable {
    let nodes: [[Value]]
    let edges: [[Value]]
}

struct SharedCase: Decodable {
    let name: String
    let graph: CaseGraph
    let call: String
    let args: [Value]
    let expected: Value
}

private struct CaseFile: Decodable { let cases: [SharedCase] }

/// The repository folder, found from this file: swift/GraphSpec/Tests/GraphSpecTests/ is four folders below it.
let repoRoot: URL = {
    var url = URL(fileURLWithPath: #filePath)
    for _ in 0..<5 { url.deleteLastPathComponent() }
    return url
}()

func loadCases() throws -> [SharedCase] {
    let file = repoRoot.appendingPathComponent("packages/graph-spec/test/process-core-cases.json")
    return try JSONDecoder().decode(CaseFile.self, from: Data(contentsOf: file)).cases
}

/// The plain graph of a shared case: each thing gets its own id as a property, as the other libraries' tests do.
func graphOf(_ g: CaseGraph) -> Graph {
    var order: [String] = []
    var nodes: [String: Node] = [:]
    for n in g.nodes {
        guard case .string(let id) = n[0], case .array(let ls) = n[1], case .object(var props) = n[2] else { continue }
        props["id"] = .string(id)
        order.append(id)
        nodes[id] = Node(labels: Set(ls.compactMap(\.string)), props: props)
    }
    let edges = g.edges.map { e -> Edge in
        var props: [String: Value] = [:]
        if e.count > 3, case .object(let p) = e[3] { props = p }
        return Edge(e[0].string!, e[1].string!, e[2].string!, props)
    }
    return Graph(order: order, nodes: nodes, edges: edges)
}

// MARK: answers as the cases write them

private func strings(_ a: [String]) -> Value { .array(a.map { .string($0) }) }
private func maybe(_ s: String?) -> Value { s.map { .string($0) } ?? .null }

func plain(_ g: Graph) -> Value {
    let nodes = g.order.map { id -> Value in
        .array([.string(id), strings(g.nodes[id]!.labels.sorted()), .object(g.nodes[id]!.props)])
    }
    let edges = g.edges.map { e -> Value in
        .array([.string(e.from), .string(e.type), .string(e.to), .object(e.props)])
    }
    return .object(["nodes": .array(nodes), "edges": .array(edges)])
}

func plain(_ e: Entry) -> Value {
    .object([
        "seq": .number(Double(e.seq)), "did": .string(e.did), "state": .string(e.state),
        "under": maybe(e.under), "at": maybe(e.at),
    ])
}

func plain(_ g: Guard) -> Value {
    var out: [String: Value] = ["id": .string(g.id), "shown": .string(g.shown)]
    if let x = g.expression { out["expression"] = .string(x) }
    if let f = g.function { out["function"] = .string(f) }
    if let v = g.version { out["version"] = .string(v) }
    if let f = g.flag { out["flag"] = .string(f) }
    return .object(out)
}

/// The answer of the function a case names, written as the cases write it.
func answer(of c: SharedCase) throws -> Value {
    let g = graphOf(c.graph)
    let a = c.args.map { $0.string }
    switch c.call {
    case "coreOfEight":
        let r = coreOfEight(g)
        return .object([
            "kinds": strings(r.kinds), "kind": .object(r.kind.mapValues { .string($0) }),
            "flags": .array(r.flags.map(strings)), "view": .object(r.view.mapValues { .object($0) }),
            "core": .object(r.core.mapValues { .object($0) }),
        ])
    case "transitionsOf":
        return .array(transitionsOf(g).map { t in
            .object([
                "id": .string(t.id), "from": maybe(t.from), "to": maybe(t.to), "promoted": .bool(t.promoted),
                "event": t.event, "carries": strings(t.carries),
            ])
        })
    case "promoteTransition":
        let r = try promoteTransition(g, a[0]!, a[1]!, a[2]!)
        return .object(["remove": strings(r.remove), "lines": strings(r.lines)])
    case "processPath": return processPath(g, a[0]!, a[1]!).map(strings) ?? .null
    case "guardOf": return guardOf(g, a[0]!).map(plain) ?? .null
    case "runningRuleOf":
        let r = runningRuleOf(g, a[0]!)
        return .object(["rule": r.rule, "from": .string(r.from), "process_default": maybe(r.processDefault)])
    case "overrideRunningRule": return plain(try overrideRunningRule(g, a[0]!, a[1]!))
    case "currentOf": return strings(currentOf(g, a[0]!))
    case "refreshCurrent": return plain(refreshCurrent(g, a[0]!))
    case "enterState": return .array(try enterState(g, a[0]!, a[1]!, at: a[2]).map(plain))
    case "leaveState": return .array(try leaveState(g, a[0]!, a[1]!, at: a[2]).map(plain))
    case "moveRun": return .array(try moveRun(g, a[0]!, a[1]!, a[2]!, at: a[3]).map(plain))
    default: throw Unported(name: c.call)
    }
}
