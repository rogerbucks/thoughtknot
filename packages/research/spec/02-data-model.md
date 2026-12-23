---
covers: "Every collection and field. Build storage from this."
---

# Data model

All records carry `topic` (workspace id), `createdAt` and `updatedAt` (epoch ms). Ids are random, short and opaque.

| Collection | Fields |
| --- | --- |
| topics | tests (test questions, spec/63), name, w5 {who, what, when, where, why, how}, asOf, reviewedOn, rules [{pri, text, why}], ruleOrder [rule keys], reviewers, model {kinds [{id, label, prefix, meaning}], verbs [{verb, inverse, meaning, sameKind}]} (this workspace's own kinds and verbs, added to the defaults), audiences [{id, name, detail (brief, standard, full), tone, kinds [kind ids; empty means all], showUnchecked, publishable}], methods [{id, item (the method's item id), role (follow, check, lens), page (the page it applies to, with its sub-pages; empty means the whole workspace), by, addedAt, steps [{id, text, part (item id when the step is one of the method's parts), state (open, done, na), evidence, refs [what was picked as evidence], by, checked, checkedBy, checkedAt}]}] (methods the research itself uses, [24](24-methods.md)) |
| items | kind, ref (D1, F2...), name, code, owner, version, asOf, url, impact (High, Medium, Low), status, key (star), own (own suggestion), note, definition (plain-English meaning), aka [other names and acronyms, at most 12], fromNote, verifiedAt, copyOf (when made by copying), start, due (dates, spec/38), validFrom, validTo (when the fact itself is true, spec/03), fromImage (the picture it was read from, spec/22) |
| relations | from, to (item ids), label, status, note, strength (for maps to: exact, close, broader, narrower, related), why (the reason for the link), sourceUrl (https source that backs it), validFrom, validTo (when the link holds, spec/03), by (you or claude) |
| questions | text, why, state (open, answered, dropped), result {finding, owner, version, date, confidence, couldNot, sources, items, newQuestions}, fstatus |
| plans | pri, action, why, where (free-text note), owner (a person's name, free text), when, start, due (dates, spec/38), after (what it depends on), status (Open, Proposed), stage (Backlog, Next, Doing, Blocked, Done), note, at (the place it is attached to, optional): `{k:'ws'}` workspace; `{k:'page', id, sub}` a page or subpage, `sub: true` covers its subpages too; `{k:'el', id}` an item, note, group or container; `{k:'row', c, id}` a row (item or note id) in table or list container `c`; `{k:'range', from, to}` pages between two pages in page-tree order, both ends included; `{k:'filter', q, name}` a saved page filter, covering every page the Navigator filter `q` matches now or later. Rows without `at` are unattached; the old `where` text stays as a note. An action is open until its stage is Done. |
| sources | url, title, owner, how (search, confirmed, manual, linked), kind (Claude artifact, Claude Doc, GitHub, Web page), why. Research tools (spec/26) add: by (`claude` when Claude found it), status (`not checked`), query, stype, date, doi, authors, published, publisher, ctype, retracted, retraction, oaUrl, citeNote, citeAt, snapUrl, snapDate, quote, clause, seenAt. Items gain grade {level (strong, moderate, weak, unknown), why, by (rules, claude, you), at}, by and fromSource (when extracted from a source), notDup (ids of elements marked as not the same) and std {title, code, status, edition, published, committee, url, supersededBy, note, by, at, used}. Sources from a reference manager add zkey; zSent records a send |
| reviews | ts, summary, findings [{severity, text, test, where, kind}] |
| boardels | type: note {text, start, due (dates, spec/38), x, y, w, h (optional size), by (you or claude), uid, itemId or itemIds, url, container, copyOf, lang (BCP 47 code it is written in), tr {code: {text, state (auto, edited or verified), by, uid, src (fingerprint of the note text it was made from), at, vBy, vAt}} (spec/21)}; link {from, to, label, container}; group {label, members [ids, may include group ids], container, minW, minH (minimum frame size set by hand)}; image {name, alt, x, y, w, h, nw, nh (the picture's own size), crop {x, y, w, h as fractions, or none}, exactly one of svg (text, up to 100 KB), asset + src (asset store id and its address) or url (https link), container, by, uid, copyOf, props and propInfo (findings about the picture, spec/22), layoutBoxes}; ink {pts [x0, y0, x1, y1, ...], col (ink, blue, red or green), w, container, by, uid}. Notes and links made from a drawing carry `fromInk` [stroke ids] |
| layout | key `<topic>_<item>` or `<topic>_<container>_<item>`; item, container, x, y, w, h (optional size), by (you, auto, claude) |
| pages | name (leading `.` means internal), parent, at (order), containers [ids], views {containerId: view kind} |
| containers | name, kind (board, table, list, kanban, spatial), filter {kind, status}; order [row ids], hidden [row ids], tsize {w, h}; spatial: sp {x, y, flipX, flipY, zoom} (an old `swap: true` is read as the two fields swapped), pins {itemId: {x, y}} |
| comments | target (element, container, page id, or `main` for the Board tab), text, title?, display? (`icon`, `link`, `card`), pin? (true for a pinned comment), x?, y? (board pins), parent? (root id of a pinned thread), by, uid, mentions [user ids or `claude`], resolved, resolvedBy, resolvedAt. See 13. |
| outputs | audience (id), name, text, why, builtFrom {items {id: updatedAt}, rels {id: updatedAt}}, audSig (the audience settings it was written for), builtAt, by, publishable |
| decisions | topic, question, options [{text, pros, cons}], status (open, decided, superseded), choice, why, decidedBy, decidedAt, by (you or claude), supersededBy |
| feedback | topic, target {type (item, rel or output), id}, targetVer (the target's updatedAt when given), reviewer (panel id), kind (agree, disagree, unclear, missing, wrong), text, at |
| feeds | topic, name, type (obsidian, web, connector), kind (default kind for what it brings in), filters {folders, exclude, tags, words}, config {urls, ask, server, tool, args, seen (fingerprint of the connector's last answer)}, got (the addresses it has brought in, so a deleted one stays away), refresh (manual, daily, weekly), lastRun, lastResult |
| captures | text (the words as captured, never changed), via (voice, typed, chat, claude-app), by, uid, state (new, working, done, failed, undone, reviewed), plan (to-do id), lease {uid, tab, t}, title, summary, other (better-fitting workspace), made [{c (collection), id, at (updatedAt when saved)}], skipped [text], err, doneAt, reviewedAt, undoneAt. Records a breakdown makes carry `cap` (capture id) and `by: claude`; its to-dos carry `capture`, `at` (the capture) and, for Review, `also` [page anchors] |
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

Typed fields: a topic's model may hold `fields` {kind: [{id, label, type (text, number, date, percent, select, item, url, bool), values, role}]}, added one by one or from a set (plan, timeline, place, column). An item keeps their values in `f` {field id: value}. A view names the roles it needs (a plan needs start and end) and says why when the items lack them.

Properties: any item may carry `props` {key: value}, free metadata written in its details as a YAML subset (YAML 1.2 block mappings of scalars, flow lists `[a, b]` and block lists `- a`; no nesting, anchors or multi-line strings). Values keep their type: number, true or false, text, or a list. A key that names one of the kind's typed fields (by id or label, ignoring case) is stored in `f` and checked against the field's type instead, so fields and properties read as one list. Keys that have their own box (name, code, owner, version, asOf, url, note, definition, aka) are refused. Make a field turns a property in use into a typed field, guessing number, true or false, date, link or text from the values, and moves the values. Obsidian frontmatter keys that the import does not map to a box become properties.

Multi-record changes: a data-source run (its items, sources, links and the source's last result) and Make a field (the model and every item's values) are each one change through runOps: every write carries its undo, records get `updatedAt` and the next `rev`, a run that fails part way is rolled back, and a finished one offers Undo.

Vault sync: an item written to an Obsidian vault has `vault` {path, hash, base (the synced fields), at, readAt, clash {field: the vault's value}}. An item with content from Obsidian has `obsidian` {at, fields, shareOk {by, at} once the owner clears it for sharing} (see 19).

Imported records: an item or source brought in by a data source has `fromFeed` (feed id) and `ext` {feed, ref (its address in the source app, such as an obsidian:// link), hash, at, rev (the record's `rev` when it came in)}. Running a source again updates a record only when its hash changed and never changes trust status: everything arrives as not checked.

The user setting `feedAuto` {feed id: minutes} says which sources refresh by themselves for that person.

Topic additions: `panel` [{id, name, audience}] is the reviewer panel. Per person, user settings may hold `sendTargets` [{id, name, server, tool, args}], the apps that Export can send to.

### Theses and assumptions

See [27](27-theses-and-blind-spots.md).

- An item of kind `thesis` or `assumption` has `conf` and `verdict`.
- `conf` is {level, why, by, at}. The level is certain, high, medium, low or guess.
- `verdict` is {state, why, evidence, by, at, checkedBy, checkedAt, proposal}.
- `proposal` is Claude's suggested {state, why, evidence, at}.
- A topic may hold `probes`, at most 60 proposals from the blind-spot lenses.
- Each probe is {id, lens, type, quad, text, why, touches, key, state, by, at, made}.
- type is question, thesis, assumption, area or bridge. quad is uk, uu or fk.
- state is new, accepted or dismissed. `made` {c, id} names the record an Accept made.

### Vocabulary fields

See spec/17.

- A topic with `vocab` is a vocabulary, and its items are its concepts.
- `vocab` is {owner, version, source, sourceKind, released, roles}. `sourceKind` is public, own or obsidian.
- `roles` is {owners, editors, viewers}, each a list of user ids.
- A concept may carry `qual`, the sense, such as "ISO 27035".
- It may also carry `clause`, where its definition comes from.
- `released` marks an Obsidian concept the owner allowed to share.
- A workspace may hold `vocabs` {home, refs [{id, policy, version, at}]}. The policy is follow, review or fixed.
- An item may carry `term`, the id of the concept it means.
- A link may carry `ontoWhy`, a person's reason for an exception to a link rule.
- A model kind may carry `parent`, the kind it is a sub-kind of.
- A concept in the Research kinds vocabulary carries `kindId`, the kind it describes.
- A crosswalk link is a `relations` record with label `maps to` or `differs from`, joining concepts in two vocabularies.

### Which way a link points

- A `relations` record and a canvas link may hold `arrow`: `none` (no direction), `to` (one way) or `both`. No `arrow`
  means nobody has said. A link without it is drawn as before, with an arrow head at its end.
- To point a link the other way, `from` and `to` swap. So the label always reads from the first to the second.
- Only a person sets `arrow`. A write by the AI that changes it is refused. A direction change on an official link
  makes it the person's own link again.
- Either may also hold `flow`: true shows dots moving along the line. It is only a look, so an official link stays
  official. Only a person sets it.
- Existing records are not changed.

Current build: one document store with live snapshots (`claude.use('db')`), single-file HTML artifact, user identity via `claude.use('user')`.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Items, relationships and vocabulary: W3C SKOS. An item is a `skos:Concept`; contains and is part of map to `skos:narrower` and `skos:broader`; maps to takes its `strength`: exact, close, broader, narrower and related map to `skos:exactMatch`, `skos:closeMatch`, `skos:broadMatch`, `skos:narrowMatch` and `skos:relatedMatch`; with no strength set it reads as `skos:closeMatch`. `definition` is `skos:definition`, `name` is `skos:prefLabel` and each `aka` is a `skos:altLabel`. Exceptions: relationship labels are free text beyond these; trust status and impact are this app's own properties.
- Sources and confirmation: W3C PROV-O. A source is a `prov:Entity`; how it was found (search, manual, linked) is the generating `prov:Activity`; Confirm is a `prov:wasAttributedTo` to the person, with `verifiedAt` as the time. A relationship's `by` is its `prov:wasAttributedTo` (the person or the AI) and its `sourceUrl` is a `prov:wasDerivedFrom`. Exception: AI search activities are not yet recorded as their own records.
- Dates: ISO 8601 (`YYYY-MM-DD`) for asOf and verifiedAt. Timestamps are epoch milliseconds.

## Integrity fields and the change journal

- Every record carries `rev` (a whole number, 1 on first save, raised by one on each save) and `updatedAt`. See [12](12-integrity-and-security.md).
- `data/users/<id>/rb/journal/<job>`: `{label, parts, state: 'running', at}` while a multi-record change runs, with its steps in `<job>_<n>` documents (`{job, n, ops}`; each op is `set`, `upd` or `del` with its `undo`). Removed when the change finishes or is rolled back.
