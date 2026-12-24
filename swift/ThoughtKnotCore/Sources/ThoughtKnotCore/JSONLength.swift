// The length of a value written as JSON, counted as the web page counts it: in UTF-16 units of the text
// `JSON.stringify` gives. The limit on a record's size is set in that measure, so every copy of the app must use it.

/// A number as JavaScript writes it. Whole numbers and everyday fractions match exactly. A number written with an
/// exponent may differ by a character or two, which is far inside the slack of a 900,000 character limit.
func jsNumberText(_ d: Double) -> String {
    if !d.isFinite { return "null" }
    if d == d.rounded() && abs(d) < 1e15 { return String(Int64(d)) }
    var text = "\(d)"
    if let e = text.range(of: "e-0") { text.replaceSubrange(e, with: "e-") }
    return text
}

private func jsonLength(ofText s: String) -> Int {
    var n = 2
    for unit in s.utf16 {
        switch unit {
        case 0x22, 0x5C, 0x08, 0x09, 0x0A, 0x0C, 0x0D: n += 2
        case 0..<0x20: n += 6
        default: n += 1
        }
    }
    return n
}

/// The length of the value as JSON text.
func jsonLength(_ v: Value) -> Int {
    switch v {
    case .null: return 4
    case .bool(let b): return b ? 4 : 5
    case .number(let d): return jsNumberText(d).utf16.count
    case .string(let s): return jsonLength(ofText: s)
    case .array(let a): return 2 + a.reduce(0) { $0 + jsonLength($1) } + max(a.count - 1, 0)
    case .object(let o):
        return 2 + o.reduce(0) { $0 + jsonLength(ofText: $1.key) + 1 + jsonLength($1.value) } + max(o.count - 1, 0)
    }
}

/// The measure, for the package's own tests.
public func jsonLengthForTests(_ v: Value) -> Int { jsonLength(v) }
