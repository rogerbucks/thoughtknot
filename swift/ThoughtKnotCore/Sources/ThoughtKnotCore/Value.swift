// A value in a record: the same six kinds JSON has. A record is an object of them.
import Foundation

public enum Value: Equatable, Sendable, Codable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([Value])
    case object([String: Value])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let v = try? c.decode(Bool.self) {
            self = .bool(v)
        } else if let v = try? c.decode(Double.self) {
            self = .number(v)
        } else if let v = try? c.decode(String.self) {
            self = .string(v)
        } else if let v = try? c.decode([Value].self) {
            self = .array(v)
        } else {
            self = .object(try c.decode([String: Value].self))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }

    /// The text when the value is a string, else nil.
    public var string: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    /// The fields when the value is an object, else nil.
    public var object: [String: Value]? {
        if case .object(let o) = self { return o }
        return nil
    }

    /// Whether the web page would take the value as a yes: not nothing, not false, not zero, not empty text.
    public var counts: Bool {
        switch self {
        case .null: return false
        case .bool(let b): return b
        case .number(let d): return d != 0 && !d.isNaN
        case .string(let s): return !s.isEmpty
        case .array, .object: return true
        }
    }
}

/// A record as it is stored: its fields by name.
public typealias Record = [String: Value]
