// The plain graph the rules run on: things by id with labels and properties, and links between them.

public struct Node: Equatable, Sendable {
    public var labels: Set<String>
    public var props: [String: Value]
    public init(labels: Set<String>, props: [String: Value] = [:]) {
        self.labels = labels
        self.props = props
    }
}

public struct Edge: Equatable, Sendable {
    public var from: String
    public var type: String
    public var to: String
    public var props: [String: Value]
    public init(_ from: String, _ type: String, _ to: String, _ props: [String: Value] = [:]) {
        self.from = from
        self.type = type
        self.to = to
        self.props = props
    }
}

public struct Graph: Sendable {
    /// The ids in the order the graph was made with.
    public let order: [String]
    public let nodes: [String: Node]
    public let edges: [Edge]
    private let outgoing: [String: [Edge]]
    private let incoming: [String: [Edge]]

    public init(order: [String], nodes: [String: Node], edges: [Edge]) {
        self.order = order
        self.nodes = nodes
        self.edges = edges
        var out: [String: [Edge]] = [:]
        var inc: [String: [Edge]] = [:]
        for e in edges {
            out[e.from, default: []].append(e)
            inc[e.to, default: []].append(e)
        }
        outgoing = out
        incoming = inc
    }

    /// The ids of the things carrying this label, in the graph's order.
    public func labelled(_ label: String) -> [String] {
        order.filter { nodes[$0]?.labels.contains(label) == true }
    }

    /// A thing's properties, or none for an id the graph does not hold.
    public func p(_ id: String) -> [String: Value] { nodes[id]?.props ?? [:] }

    public func has(_ id: String, _ label: String) -> Bool { nodes[id]?.labels.contains(label) == true }

    public func out(_ id: String, _ type: String? = nil) -> [Edge] {
        (outgoing[id] ?? []).filter { type == nil || $0.type == type }
    }

    public func inc(_ id: String, _ type: String? = nil) -> [Edge] {
        (incoming[id] ?? []).filter { type == nil || $0.type == type }
    }
}
