// A save the core refuses, with the reason in plain words. The kinds are the web page's own.

public struct Refusal: Error, Equatable, Sendable, CustomStringConvertible {
    public enum Kind: String, Sendable {
        /// The record does not fit its shape.
        case schema
        /// Only a person's Confirm makes something official.
        case trust
        /// The stored copy is newer, and the two changes cannot both be kept.
        case stale
    }

    public let kind: Kind
    public let message: String
    /// The fields both sides changed, in order of name. Empty when the refusal names none.
    public let fields: [String]

    public init(_ kind: Kind, _ message: String, fields: [String] = []) {
        self.kind = kind
        self.message = message
        self.fields = fields
    }

    public var description: String { message }
}

/// Who or what is making a write. Only `you` is a person's own press.
public enum WriteSource: String, Sendable {
    case you
    case ai
    case sync
    case restore
}
