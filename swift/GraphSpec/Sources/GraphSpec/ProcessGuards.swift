// Guards and running rules of the process core (editor spec §34): guards_are_data and running_rule_override.
// A guard is a Guard thing holding an expression, or naming a function and its version, both shown. The expression
// language is not ported yet, so an expression is refused with its own code and never guessed at.

public struct Guard: Equatable, Sendable {
    public var id: String
    public var expression: String?
    public var function: String?
    public var version: String?
    public var shown: String
    public var flag: String?
}

/// The guard on a transition: its expression, or its function's name and version, and how it is shown.
public func guardOf(_ graph: Graph, _ transition: String) -> Guard? {
    guard let id = graph.out(transition, "GUARDED_BY").first?.to else { return nil }
    let p = graph.p(id)
    if let expression = p["expression"]?.string {
        return Guard(id: id, expression: expression, shown: expression)
    }
    if let function = p["function"]?.string, let version = p["version"] {
        return Guard(id: id, function: function, version: version.text, shown: "\(function) v\(version.text)")
    }
    return Guard(id: id, shown: "", flag: "guard-holds-nothing")
}

/// The functions a guard may name, by name and then version.
public typealias GuardFunctions = [String: [String: @Sendable ([String: Value]) -> Bool]]

/// Whether a guard holds in a context. A named function runs the version the guard names, from `functions`.
/// A version not given is refused, never guessed. An expression is refused until its language is ported.
public func guardAllows(_ held: Guard, _ ctx: [String: Value], _ functions: GuardFunctions = [:]) throws -> Bool {
    if let expression = held.expression {
        throw Refusal.make(
            Refusal.expressionNotPorted,
            "refused: the guard expression \(expression) cannot be read, as the Swift library has no expression language yet")
    }
    guard let name = held.function, let version = held.version, let run = functions[name]?[version] else {
        throw Refusal.make(
            "GR06",
            "refused: no function \(held.function ?? "(none)") at version \(held.version ?? "(none)") is given (editor spec §34)")
    }
    return run(ctx)
}

public struct RunningRule: Equatable, Sendable {
    public var rule: Value
    public var from: String
    public var processDefault: String?
}

/// The running rule a run follows: its own override, or its process's one default (running_rule_override).
public func runningRuleOf(_ graph: Graph, _ run: String) -> RunningRule {
    let r = graph.p(run)
    let process = graph.p(r["process"]?.string ?? "")
    let fallback = process["running_rule"]?.string.flatMap { runningRules.contains($0) ? $0 : nil }
    if let own = r["running_rule"] { return RunningRule(rule: own, from: "run", processDefault: fallback) }
    return RunningRule(
        rule: fallback.map { .string($0) } ?? .null, from: fallback == nil ? "none" : "process", processDefault: fallback)
}

/// The graph with a run's running rule overridden on the run alone; the process is left as it is.
public func overrideRunningRule(_ graph: Graph, _ run: String, _ rule: String) throws -> Graph {
    guard runningRules.contains(rule) else {
        throw Refusal.make("GR07", "refused: a running rule is one of \(runningRules.joined(separator: ", "))")
    }
    guard graph.has(run, "Run") else {
        throw Refusal.make("GR08", "refused: \(run) is not a run (editor spec §34)")
    }
    var nodes = graph.nodes
    nodes[run]!.props["running_rule"] = .string(rule)
    return Graph(order: graph.order, nodes: nodes, edges: graph.edges)
}
