// A process run and its log (editor spec §34): run_log_is_truth and machines_inside_states.
// A run's state is its log: Entry things, each saying a state was entered or left, in order. The CURRENT links are
// worked out from the log and made again after each new entry. A state may hold its own machine through CONTAINS links,
// with no depth limit. A loop of CONTAINS links is refused.

public struct Entry: Equatable, Sendable {
    public var seq: Int
    public var did: String
    public var state: String
    public var under: String?
    public var at: String?
}

/// A run's log, in order: each entry's number, what it did, its state, the state it is under and when.
public func runLog(_ graph: Graph, _ run: String) -> [Entry] {
    graph.labelled("Entry").map { graph.p($0) }
        .filter { $0["run"]?.string == run }
        .map { p in
            var seq = 0
            if case .number(let d)? = p["seq"] { seq = Int(d) }
            return Entry(
                seq: seq, did: p["did"]?.string ?? "", state: p["state"]?.string ?? "",
                under: p["under"]?.string, at: p["at"]?.string)
        }
        .sorted { $0.seq < $1.seq }
}

/// The states a run is in now, from its log alone: entered and not left since, outermost first.
public func currentOf(_ graph: Graph, _ run: String) -> [String] {
    var now: [String] = []
    for e in runLog(graph, run) {
        let i = now.firstIndex(of: e.state)
        if e.did == "entered" && i == nil { now.append(e.state) }
        if e.did == "left", let i { now.remove(at: i) }
    }
    return now
}

/// The state that holds a state's machine, or nil.
private func containerOf(_ graph: Graph, _ state: String) -> String? { graph.inc(state, "CONTAINS").first?.from }

private func loop(_ at: String) -> Refusal {
    Refusal.make("GR09", "refused: states contain each other in a loop through \(at) (editor spec §34)")
}

/// The states holding a state, outermost first. A loop of CONTAINS links is refused.
public func holdersOf(_ graph: Graph, _ state: String) throws -> [String] {
    var out: [String] = []
    var seen: Set<String> = [state]
    var at = containerOf(graph, state)
    while let here = at {
        if seen.contains(here) { throw loop(here) }
        seen.insert(here)
        out.insert(here, at: 0)
        at = containerOf(graph, here)
    }
    return out
}

/// The first state of the machine a state holds, or nil.
private func innerStart(_ graph: Graph, _ state: String) -> String? {
    graph.out(state, "CONTAINS").map(\.to).first { graph.p($0)["initial"] == .bool(true) }
}

private func lastSeq(_ graph: Graph, _ run: String) -> Int { runLog(graph, run).map(\.seq).max() ?? 0 }

/// The entries that enter a state, then each inner machine's first state, at any depth.
public func enterState(_ graph: Graph, _ run: String, _ state: String, at: String? = nil) throws -> [Entry] {
    var seq = lastSeq(graph, run)
    var out: [Entry] = []
    var seen: Set<String> = []
    var s: String? = state
    while let here = s {
        if seen.contains(here) { throw loop(here) }
        seen.insert(here)
        _ = try holdersOf(graph, here)
        seq += 1
        out.append(Entry(seq: seq, did: "entered", state: here, under: containerOf(graph, here), at: at))
        s = innerStart(graph, here)
    }
    return out
}

/// The entries that leave a state, every current state inside it first, innermost first.
public func leaveState(_ graph: Graph, _ run: String, _ state: String, at: String? = nil) throws -> [Entry] {
    var seq = lastSeq(graph, run)
    var inside: [String] = []
    for s in currentOf(graph, run) where try s == state || holdersOf(graph, s).contains(state) { inside.append(s) }
    return inside.reversed().map { s in
        seq += 1
        return Entry(seq: seq, did: "left", state: s, under: containerOf(graph, s), at: at)
    }
}

/// The graph with a run's CURRENT links made again from its log, after any others it has.
public func refreshCurrent(_ graph: Graph, _ run: String) -> Graph {
    var edges = graph.edges.filter { !($0.from == run && $0.type == "CURRENT") }
    for s in currentOf(graph, run) { edges.append(Edge(run, "CURRENT", s)) }
    return Graph(order: graph.order, nodes: graph.nodes, edges: edges)
}

/// The graph with new entries added to a run's log, each an Entry thing, and its CURRENT links made again.
public func withEntries(_ graph: Graph, _ run: String, _ entries: [Entry]) -> Graph {
    var order = graph.order
    var nodes = graph.nodes
    for e in entries {
        let id = "\(run):\(e.seq)"
        var props: [String: Value] = [
            "id": .string(id), "run": .string(run), "seq": .number(Double(e.seq)),
            "did": .string(e.did), "state": .string(e.state),
        ]
        if let under = e.under { props["under"] = .string(under) }
        if let at = e.at { props["at"] = .string(at) }
        if nodes[id] == nil { order.append(id) }
        nodes[id] = Node(labels: ["Entry"], props: props)
    }
    return refreshCurrent(Graph(order: order, nodes: nodes, edges: graph.edges), run)
}

/// A run moved from one state to another: the entries that leave the first, then those that enter the second.
public func moveRun(_ graph: Graph, _ run: String, _ from: String, _ to: String, at: String? = nil) throws -> [Entry] {
    let left = try leaveState(graph, run, from, at: at)
    let after = withEntries(graph, run, left)
    return left + (try enterState(after, run, to, at: at))
}
