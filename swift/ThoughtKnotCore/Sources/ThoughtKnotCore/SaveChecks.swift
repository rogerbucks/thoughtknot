// The checks on a record before it is saved, whoever writes it: a person, Claude, a sync or a restore.
// They are the web page's checks, rule for rule. The shared cases hold the two together.

/// The collections whose records belong to a workspace.
public let workspaceCollections: [String] = [
    "topics", "items", "relations", "questions", "plans", "sources", "reviews", "boardels", "layout", "pages",
    "containers", "comments", "outputs", "decisions", "feedback", "feeds", "provenance",
]

/// The collections later parts of the page add to a workspace, in the order the page adds them.
/// A backup file holds them, with their copies in the recycle bin and the earlier versions, and a restore brings
/// them back. The rule on a record's `rev` is not yet held for them: the page saves them by its own rules.
public let laterCollections: [String] = [
    "placements", "sections", "livelists", "recipes", "layouts", "templates", "captures", "highlights", "copies",
    "missions",
]

/// Every collection of a workspace that a backup file holds and a restore brings back.
public let restoredCollections: [String] = workspaceCollections + laterCollections

/// The trust labels of an item or a link, weakest first.
public let trustLabels = ["not checked", "my link", "official"]

/// A record may be at most this long as JSON text.
public let recordLimit = 900_000

private let longFields: Set<String> = [
    "text", "body", "detail", "note", "definition", "why", "summary", "content", "md", "result",
]
private let entryLimit = 2000

private func isWebAddressField(_ key: String) -> Bool { key == "url" || key.hasSuffix("Url") || key == "href" }

/// An address the app may open: an https page, or a place inside the app.
private func isSafeAddress(_ s: String) -> Bool {
    if s.hasPrefix("https://") { return true }
    guard s.hasPrefix("#") else { return false }
    return s.unicodeScalars.dropFirst().allSatisfy { c in
        c.isASCII && (c == "_" || c == "-" || ("0"..."9").contains(c) || ("a"..."z").contains(c) || ("A"..."Z").contains(c))
    }
}

private func checkValue(_ key: String, _ v: Value, _ path: String) throws {
    switch v {
    case .null, .bool: return
    case .number(let d):
        if !d.isFinite { throw Refusal(.schema, "\(path)\(key) must be a number.") }
    case .string(let s):
        if s.utf16.count > (longFields.contains(key) ? 200_000 : 20_000) {
            throw Refusal(.schema, "\(path)\(key) is too long.")
        }
        if isWebAddressField(key) && !s.isEmpty && !isSafeAddress(s) {
            throw Refusal(.schema, "\(path)\(key) must be an https:// link.")
        }
    case .array(let a):
        if a.count > entryLimit { throw Refusal(.schema, "\(path)\(key) has too many entries.") }
        for (i, x) in a.enumerated() { try checkValue(String(i), x, "\(path)\(key).") }
    case .object(let o):
        if o.count > entryLimit { throw Refusal(.schema, "\(path)\(key) has too many entries.") }
        for (k, x) in o { try checkValue(k, x, "\(path)\(key).") }
    }
}

private func isText(_ v: Value?) -> Bool { v?.string != nil }
private func isSet(_ v: Value?) -> Bool { v != nil && v != .null }

/// Checks a record before it is saved. It throws a `Refusal` and changes nothing.
///
/// - Parameters:
///   - collection: where the record is kept, such as `items`.
///   - record: the record with its id, or for a patch only the fields that change.
///   - partial: true for a patch.
///   - source: who is writing.
///   - stored: the copy now in the store, when there is one. It decides whether an official label is new.
public func checkRecord(
    collection: String, record: Value, partial: Bool = false, source: WriteSource = .you, stored: Record? = nil
) throws {
    guard case .object(let o) = record else {
        throw Refusal(.schema, "A \(collection) record must be an object.")
    }
    if jsonLength(record) > recordLimit {
        throw Refusal(.schema, "That \(collection) record is too big to save.")
    }
    for (k, v) in o { try checkValue(k, v, "") }
    let known = restoredCollections.contains(collection)
    if collection != "topics" && !partial && known && !isText(o["topic"]) {
        throw Refusal(.schema, "A \(collection) record must belong to a workspace.")
    }
    if isSet(o["topic"]) && !isText(o["topic"]) { throw Refusal(.schema, "Workspace id must be text.") }
    let trusted = collection == "items" || collection == "relations"
    if trusted, let status = o["status"], status.counts {
        guard let label = status.string, trustLabels.contains(label) else {
            throw Refusal(.schema, "Unknown trust label: \(status.string ?? "not text")")
        }
    }
    // Only a person's Confirm makes something official. A sync or a restore carries it with the stamp of that Confirm.
    if trusted && o["status"] == .string("official") && source != .you {
        let stamped = (source == .sync || source == .restore) && (o["verifiedAt"]?.counts ?? false)
        if !stamped && stored?["status"] != .string("official") {
            throw Refusal(.trust, "Only a person can mark something official.")
        }
    }
    if isSet(o["name"]) && !isText(o["name"]) { throw Refusal(.schema, "Name must be text.") }
}
