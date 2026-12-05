// The process core (editor spec §34): one kind of data under every process view.
// Its twins are packages/graph-spec/src/process/core.js and the Python engine's core.py. The shared cases in
// packages/graph-spec/test/process-core-cases.json hold all three to the same answers. It reads the plain graph and
// writes nothing: a change it suggests comes back as graph text to join like any other.

import Foundation

/// The eight kinds of the core, in the order the spec names them.
public let kinds = ["Step", "Dependency", "Condition", "Decision", "Event", "Actor", "Artefact", "Resource"]
/// The labels that hold a process together rather than being one of its kinds.
let frame = ["Process", "State", "Transition", "Guard", "Run", "Entry", "Person"]
/// The properties that belong to a view, never to the core.
let viewProps = ["x", "y", "width", "height", "layout", "lane", "colour", "color", "collapsed"]
/// What a transition carries that makes it worth promoting to a thing of its own.
let promoteFor = ["decision", "review", "comment", "do"]
/// The ways a process can choose among the transitions that may fire.
public let runningRules = ["first-match", "all-enabled", "by-priority"]

func linkId(_ a: String, _ b: String) -> String { "transition:\(a)->\(b)" }

/// A string as JSON writes it, so rows sort as the JavaScript library sorts them.
func quoted(_ s: String) -> String {
    var out = "\""
    for u in s.unicodeScalars {
        switch u {
        case "\"": out += "\\\""
        case "\\": out += "\\\\"
        case "\n": out += "\\n"
        case "\r": out += "\\r"
        case "\t": out += "\\t"
        case "\u{08}": out += "\\b"
        case "\u{0C}": out += "\\f"
        default:
            if u.value < 0x20 { out += "\\u" + String(format: "%04x", u.value) } else { out.unicodeScalars.append(u) }
        }
    }
    return out + "\""
}

public struct CoreOfEight: Equatable, Sendable {
    public var kinds: [String]
    public var kind: [String: String]
    public var flags: [[String]]
    public var view: [String: [String: Value]]
    public var core: [String: [String: Value]]
}

/// Each thing's kind, what is flagged, the view settings kept apart and the core left without them (core_of_eight).
public func coreOfEight(_ graph: Graph) -> CoreOfEight {
    var kind: [String: String] = [:]
    var flags: [[String]] = []
    var view: [String: [String: Value]] = [:]
    var core: [String: [String: Value]] = [:]
    for id in graph.order {
        guard let node = graph.nodes[id] else { continue }
        let labels = node.labels
        if let k = kinds.first(where: { labels.contains($0) }) {
            kind[id] = k
        } else if !labels.contains(where: { frame.contains($0) }) {
            flags.append(["ninth-kind", id, labels.sorted(by: textBefore).joined(separator: ":")])
        }
        if labels.contains("Actor") && labels.contains("Person") { flags.append(["person-as-role", id, ""]) }
        if let owner = node.props["owner"] { flags.append(["owner-as-property", id, owner.text]) }
        let shown = node.props.filter { viewProps.contains($0.key) }
        if !shown.isEmpty { view[id] = shown }
        core[id] = node.props.filter { !viewProps.contains($0.key) }
    }
    let rows = flags.sorted { textBefore(rowText($0), rowText($1)) }
    return CoreOfEight(kinds: kinds, kind: kind, flags: rows, view: view, core: core)
}

private func rowText(_ row: [String]) -> String { "[" + row.map(quoted).joined(separator: ",") + "]" }

public struct Transition: Equatable, Sendable {
    public var id: String
    public var from: String?
    public var to: String?
    public var promoted: Bool
    public var event: Value
    public var carries: [String]
}

/// Every transition: each TRANSITION link and each promoted Transition thing, with what it carries.
public func transitionsOf(_ graph: Graph) -> [Transition] {
    var out: [Transition] = []
    for e in graph.edges where e.type == "TRANSITION" {
        out.append(Transition(
            id: linkId(e.from, e.to), from: e.from, to: e.to, promoted: false,
            event: e.props["event"] ?? .null, carries: promoteFor.filter { e.props[$0] != nil }))
    }
    for id in graph.labelled("Transition") {
        let from = graph.out(id, "FROM").map(\.to)
        let to = graph.out(id, "TO").map(\.to)
        let props = graph.p(id)
        out.append(Transition(
            id: id, from: from.count == 1 ? from[0] : nil, to: to.count == 1 ? to[0] : nil, promoted: true,
            event: props["event"] ?? .null, carries: promoteFor.filter { props[$0] != nil }))
    }
    return out.sorted { textBefore($0.id, $1.id) }
}

/// A value written as graph text.
func literal(_ v: Value) -> String {
    switch v {
    case .string(let s): return "'" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'") + "'"
    case .null: return "null"
    case .array(let items): return "[" + items.map(literal).joined(separator: ", ") + "]"
    default: return v.text
    }
}

public struct Promotion: Equatable, Sendable {
    public var remove: [String]
    public var lines: [String]
}

/// A TRANSITION link from `a` to `b` promoted to a Transition thing named `id`: the link to remove, the lines to add.
public func promoteTransition(_ graph: Graph, _ a: String, _ b: String, _ id: String) throws -> Promotion {
    guard let link = graph.edges.first(where: { $0.from == a && $0.type == "TRANSITION" && $0.to == b }) else {
        throw Refusal.make("GR04", "refused: there is no transition from \(a) to \(b) to promote (editor spec §34)")
    }
    if graph.nodes[id] != nil {
        throw Refusal.make("GR05", "refused: \(id) is already a thing in the graph (editor spec §34)")
    }
    let props = link.props.keys.sorted(by: textBefore).map { ", \($0): \(literal(link.props[$0]!))" }.joined()
    return Promotion(
        remove: [a, "TRANSITION", b],
        lines: ["(\(id):Transition {id: \(literal(.string(id)))\(props)})", "(\(id))-[:FROM]->(\(a))", "(\(id))-[:TO]->(\(b))"])
}

/// The shortest path between two things, walking every link either way and each transition as a thing of its own.
/// Nil when nothing joins them (transitions_walkable).
public func processPath(_ graph: Graph, _ from: String, _ to: String) -> [String]? {
    var next: [String: [String]] = [:]
    func join(_ x: String, _ y: String) {
        next[x, default: []].append(y)
        next[y, default: []].append(x)
    }
    for e in graph.edges {
        if e.type == "TRANSITION" {
            join(e.from, linkId(e.from, e.to))
            join(linkId(e.from, e.to), e.to)
        } else {
            join(e.from, e.to)
        }
    }
    for k in next.keys { next[k]!.sort(by: textBefore) }
    var before: [String: String] = [:]
    var seen: Set<String> = [from]
    var queue = [from]
    var head = 0
    while head < queue.count {
        let at = queue[head]
        head += 1
        if at == to { break }
        for n in next[at] ?? [] where !seen.contains(n) {
            seen.insert(n)
            before[n] = at
            queue.append(n)
        }
    }
    guard seen.contains(to) else { return nil }
    var path: [String] = []
    var at: String? = to
    while let here = at {
        path.insert(here, at: 0)
        at = before[here]
    }
    return path
}
