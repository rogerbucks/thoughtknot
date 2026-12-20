# Vocabularies: library, crosswalks and ontology rules

The owner decided on 20 Dec 2026 that workspaces share terms through a library of vocabularies joined by mappings. Businesses and standards use the same words in different ways, so no single glossary can serve them all.

## Built in steps

| Step | What | State |
| --- | --- | --- |
| 1 | Library, concepts, definitions, version policies, sharing label, disambiguation, Claude reads the vocabulary | built |
| 2 | Crosswalks between vocabularies, false-friend warnings, Crosswalk view | built |
| 3 | Ontology rules: verb domain and range, sub-kinds, "is a kind of" versus "is part of"; warn in draft, block Confirm | planned |
| 4 | Tree views from the graph through container pages | planned |
| 5 | SKOS export | planned |

## A vocabulary is a workspace

- A vocabulary is a workspace (`topics` record) with `vocab` set: `{owner, version, source, sourceKind, released}`.
- `sourceKind` is `public` (a published vocabulary, such as a standard's glossary), `own` (written here) or `obsidian` (from the owner's notes).
- Its concepts are its items, of any kind, so Master data, the Data model panel, sharing, provenance and data sources all work on it unchanged.
- So it stays private unless shared, like any workspace.

## Concepts and definitions

- A concept has a preferred name, other names (`aka`) and a definition, as items already have (W3C SKOS prefLabel, altLabel and definition).
- `qual` names the vocabulary's sense, for example "ISO 27035". It shows as "Incident (ISO 27035)" wherever two concepts could be confused.
- The same word with two meanings is two concepts, each with its own qualifier.
- A definition from someone else's source is a short quote of 400 characters at most. It carries its clause (`clause`, such as "3.4"), never the full text.
- Every concept keeps its source link, date and who or what added it (spec/15 where provenance is built; `by`, `ext` and `createdAt` otherwise).

## A workspace's vocabularies

- `topic.vocabs` is `{home, refs:[{id, policy, version, at}]}`. A workspace has one home vocabulary and any number of read-only references.
- When a word is in more than one, the home vocabulary wins.
- Each reference has a version policy:
  - Follow latest: always reads the vocabulary as it is now.
  - Upgrade on review (the default): holds the version it was set to. When the vocabulary's version changes, the reference waits in "Upgrades waiting" with an impact list: the concepts changed since then that this workspace uses. The workspace owner approves the upgrade.
  - Fixed: holds its version until changed by hand.

## Disambiguation

- Looking a word up returns every concept whose name or other name matches, ignoring case.
- They are ordered home vocabulary first, then references in their order.
- When there is more than one, a picker shows each with its qualifier and definition. A pick by Claude is saved as not checked.

## Crosswalks

- A crosswalk is the set of links between the concepts of two vocabularies.
- Each link is a `relations` record kept in the first concept's vocabulary. Its ends sit in different vocabularies.
- "maps to" carries one of the five SKOS strengths.
- "differs from" marks a false friend: the same word with a different meaning. It needs a reason in `why`.
- Two concepts in different vocabularies that share a name or other name are a pair to check. Each pair is mapped, a false friend, or not reviewed.
- One link per pair: a new choice replaces the old link.
- The Crosswalk, opened from the Library, shows the links between two chosen vocabularies. It lists the pairs to check with Same meaning and Different meaning buttons, and has a form to add any link.
- The word picker warns when a word has false friends or unreviewed pairs among the workspace's vocabularies.
- Only someone who may edit the first vocabulary may add or change its links.

## Claude

- `get_vocabulary` returns the workspace's home and reference vocabularies, or the candidates for one word, home first. With a word, each candidate lists its crosswalk links, and the answer carries false-friend warnings.
- `propose_crosswalk` lets Claude propose a link. It is saved as not checked, with `by: claude`.
- The chat prompt tells Claude to read it before research and to use the home vocabulary's terms.

## Sharing label

- Public sources may be shared and exported freely.
- A concept from Obsidian (`ext.feed` of an Obsidian data source), or any concept in an Obsidian vocabulary, is private. It is held back from export and from sharing until the owner releases it (`vocab.released`, or `released` on the concept).
- Export says how many records it held back.
- An item read from an Obsidian vault follows the vault privacy rule instead (spec/19). It is cleared item by item, and Export reports it there.

## Roles

- `vocab.roles` is `{owners, editors, viewers}`, each a list of user ids. Whoever makes a vocabulary is its first owner. With no owners listed, everyone counts as an owner.
- Owners approve: only they change the version, roles, source label or release, and only they Confirm a concept.
- Editors draft: they add and change concepts, which stay not checked.
- Viewers read and comment. A change by a viewer is refused with a message saying who to ask.
- The rules hold in the forms and in the save check (`guardWrite`), so a Claude tool meets them too.
- Recorded intention: named editors from other accounts need sharing with named people, which is not built yet. Until then, roles apply to people who can already open the workspace.

## Where to see it

- Vocabularies, on Master data, opens the Library: every vocabulary with its owner, version, source label, concept count and the workspaces that use it. It also offers New vocabulary, Use as home, Add as reference, a version policy per reference, and Upgrades waiting.

## Standards that apply

- W3C SKOS: a vocabulary is a `skos:ConceptScheme`, a concept a `skos:Concept` `skos:inScheme` it. Exceptions: `qual`, `clause` and version policies are this app's own; SKOS export is step 5.
- ISO 704 and ISO 1087: concept-based terminology, one concept with many designations, each definition credited to its source.
- Copyright: definitions from others' standards are short quotes with a clause reference.
