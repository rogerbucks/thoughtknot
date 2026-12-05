// A refusal of the library: a call handed what it cannot work on, with a stable code (API-8).

public struct Refusal: Error, Equatable, Sendable, CustomStringConvertible {
    public let code: String
    public let message: String
    public var description: String { "\(code): \(message)" }

    /// The shared codes this library raises. Each is in packages/graph-spec/src/values/refusal-codes.json.
    public static let shared = ["GR04", "GR05", "GR06", "GR07", "GR08", "GR09"]
    /// Raised only here: the guard expression language is not ported yet, so an expression is never guessed at.
    public static let expressionNotPorted = "GS01"

    static func make(_ code: String, _ message: String) -> Refusal { Refusal(code: code, message: message) }
}
