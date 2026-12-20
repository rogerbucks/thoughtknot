# Data model

All records carry `topic` (workspace id), `createdAt` and `updatedAt` (epoch ms). Ids are random, short and opaque.

| Collection | Fields |
| --- | --- |
| topics | name, w5 {who, what, when, where, why, how}, asOf, reviewedOn, rules [{pri, text, why}], ruleOrder [rule keys], reviewers, model {kinds [{id, label, prefix, meaning}], verbs [{verb, inverse, meaning, sameKind}]} (this workspace's own kinds and verbs, added to the defaults), audiences [{id, name, detail (brief, standard, full), tone, kinds [kind ids; empty means all], showUnchecked, publishable}] |
| items | kind, ref (D1, F2...), name, code, owner, version, asOf, url, impact (High, Medium, Low), status, key (star), own (own suggestion), note, definition (plain-English meaning), aka [other names and acronyms, at most 12], fromNote, verifiedAt, copyOf (when made by copying) |
| relations | from, to (item ids), label, status, note, strength (for maps to: exact, close, broader, narrower, related), why (the reason for the link), sourceUrl (https source that backs it), by (you or claude) |
| questions | text, why, state (open, answered, dropped), result {finding, owner, version, date, confidence, couldNot, sources, items, newQuestions}, fstatus |
| plans | pri, action, why, where, when, status (Open, Proposed), stage (Backlog, Next, Doing, Blocked, Done), note |
| sources | url, title, owner, how (search, confirmed, manual, linked), kind (Claude artifact, Claude Doc, GitHub, Web page), why |
| reviews | ts, summary, findings [{severity, text, test, where, kind}] |
| boardels | type: note {text, x, y, w, h (optional size), by (you or claude), uid, itemId or itemIds, url, container, copyOf}; link {from, to, label, container}; group {label, members [ids, may include group ids], container, minW, minH (minimum frame size set by hand)} |
| layout | key `<topic>_<item>` or `<topic>_<container>_<item>`; item, container, x, y, w, h (optional size), by (you, auto, claude) |
| pages | name (leading `.` means internal), parent, at (order), containers [ids], views {containerId: view kind} |
| containers | name, kind (board, table, list, kanban, spatial), filter {kind, status}; order [row ids], hidden [row ids], tsize {w, h}; spatial: sp {x, y, flipX, flipY, zoom} (an old `swap: true` is read as the two fields swapped), pins {itemId: {x, y}} |
| comments | target (element id), text, by, uid, mentions [user ids or `claude`], resolved, resolvedBy, resolvedAt |
| outputs | audience (id), name, text, why, builtFrom {items {id: updatedAt}, rels {id: updatedAt}}, audSig (the audience settings it was written for), builtAt, by, publishable |
| captures | text (the words as captured, never changed), via (voice, typed, chat, claude-app), by, uid, state (new, working, done, failed, undone, reviewed), plan (to-do id), lease {uid, tab, t}, title, summary, other (better-fitting workspace), made [{c (collection), id, at (updatedAt when saved)}], skipped [text], err, doneAt, reviewedAt, undoneAt. Records a breakdown makes carry `cap` (capture id) and `by: claude`; its to-dos carry `capture` |
| presence | per user: topic, view, at |

Sharing fields: `sharedBy` (user id) and `sharedAt` on records in the shared store; a topic shared in part has a name-only stub there (`stub: true`). A topic may hold `instance {url, at, sentAt}`, the link to its shared copy for named people. Records in a shared copy carry `syncedAt`.

Split and merge fields: a split-off topic has `splitFrom` (topic id); a topic that absorbed others has `mergedFrom` [topic ids]; an item flagged as a possible duplicate after a merge has `dupOf` (item id).

Where records live (one place at a time; sharing moves, never copies):

| Store | Path | Readable by |
| --- | --- | --- |
| Private | `data/users/<user id>/rb/<collection>` | that person only, the app owner included |
| Shared | `shared_<collection>` | everyone who can open this copy of the app |
| Old (before private storage) | `<collection>` at the top level | everyone; the owner moves it to private with one click |

`presence` stays in the shared top level.

Current build: one document store with live snapshots (`claude.use('db')`), single-file HTML artifact, user identity via `claude.use('user')`.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Items, relationships and vocabulary: W3C SKOS. An item is a `skos:Concept`; contains and is part of map to `skos:narrower` and `skos:broader`; maps to takes its `strength`: exact, close, broader, narrower and related map to `skos:exactMatch`, `skos:closeMatch`, `skos:broadMatch`, `skos:narrowMatch` and `skos:relatedMatch`; with no strength set it reads as `skos:closeMatch`. `definition` is `skos:definition`, `name` is `skos:prefLabel` and each `aka` is a `skos:altLabel`. Exceptions: relationship labels are free text beyond these; trust status and impact are this app's own properties.
- Sources and confirmation: W3C PROV-O. A source is a `prov:Entity`; how it was found (search, manual, linked) is the generating `prov:Activity`; Confirm is a `prov:wasAttributedTo` to the person, with `verifiedAt` as the time. A relationship's `by` is its `prov:wasAttributedTo` (the person or the AI) and its `sourceUrl` is a `prov:wasDerivedFrom`. Exception: AI search activities are not yet recorded as their own records.
- Dates: ISO 8601 (`YYYY-MM-DD`) for asOf and verifiedAt. Timestamps are epoch milliseconds.
