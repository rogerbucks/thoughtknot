// A save made from an older copy. Another device, another window or Claude saved first, so three copies exist: the
// one this save started from, the stored newer one, and this save. Edits to different fields are both kept. A field
// both sides changed differently is refused, and named. Nothing is dropped in silence.

private let metaFields: Set<String> = ["updatedAt", "rev", "_home", "id"]

private func field(_ r: Record, _ k: String) -> Value { r[k] ?? .null }

/// Marking something official is a person's Confirm of the copy they saw.
private func isConfirm(_ key: String, _ v: Value) -> Bool {
    (key == "status" || key == "fstatus") && v == .string("official")
}

/// The fields in which two copies differ, leaving out the ones the store keeps for itself.
public func fieldsThatDiffer(_ a: Record, _ b: Record) -> [String] {
    Set(a.keys).union(b.keys).filter { !metaFields.contains($0) && field(a, $0) != field(b, $0) }.sorted()
}

/// Merges a save into a stored copy that is newer than the one the save started from.
///
/// - Parameters:
///   - base: the copy the save started from.
///   - stored: the copy now in the store.
///   - mine: the save. For a patch, only the fields it sets.
///   - partial: true for a patch. A patch never takes a field off.
///   - own: true when this same writer made the stored copy a moment ago, so nothing in it is someone else's.
///   - now: the time to stamp the result with when the save carries none, in milliseconds.
/// - Returns: what to write: the whole record, or for a patch only the fields that change, with the next version.
/// - Throws: a `Refusal` of kind `stale`. The stored copy is then the one to show.
public func mergeStale(
    base: Record, stored: Record, mine: Record, partial: Bool = false, own: Bool = false, now: Double
) throws -> Record {
    var keys = Set(mine.keys)
    if !partial { keys.formUnion(base.keys) }
    let changed = keys.filter { k in
        !metaFields.contains(k) && ((own && partial) || field(mine, k) != field(base, k))
    }.sorted()
    let clash = own ? [] : changed.filter { k in
        field(stored, k) != field(base, k) && field(stored, k) != field(mine, k)
    }
    // A Confirm is for the copy the person saw, so it never lands on a newer one with other content.
    if !own && changed.contains(where: { isConfirm($0, field(mine, $0)) }) && !fieldsThatDiffer(base, stored).isEmpty {
        throw Refusal(
            .stale, "It changed since you opened it. You are now seeing the newer copy: check it, then confirm again.")
    }
    if !clash.isEmpty {
        throw Refusal(
            .stale,
            "Someone else changed \(clash.joined(separator: ", ")) at the same time. "
                + "You are now seeing their copy: make your change again.",
            fields: clash)
    }
    var out: Record = [:]
    if partial {
        for k in changed { out[k] = mine[k] }
    } else {
        out = stored
        out["_home"] = nil
        out["id"] = nil
        for k in changed { out[k] = mine[k] }
    }
    let at = mine["updatedAt"] ?? .null
    out["updatedAt"] = at.counts ? at : .number(now)
    var rev = 0.0
    if case .number(let r) = field(stored, "rev") { rev = r }
    out["rev"] = .number(rev + 1)
    return out
}
