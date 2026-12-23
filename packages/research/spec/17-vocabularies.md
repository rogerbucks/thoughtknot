---
covers: "A library of vocabularies on Global, client and local shelves, walled between clients: concepts, quoted definitions, version policies, disambiguation, crosswalks. Cites W3C SKOS, ISO 704 and ISO 1087."
---

# Vocabularies: library, crosswalks and ontology rules

The owner decided on 20 Dec 2026 that workspaces share terms through a library of vocabularies joined by mappings. Businesses and standards use the same words in different ways, so no single glossary can serve them all.

## Built in steps

| Step | What | State |
| --- | --- | --- |
| 1 | Library, concepts, definitions, version policies, sharing label, disambiguation, Claude reads the vocabulary | built |
| 2 | Crosswalks between vocabularies, false-friend warnings, Crosswalk view | built |
| 3 | Ontology rules: verb domain and range, sub-kinds, "is a kind of" versus "is part of"; warn in draft, block Confirm | built |
| 4 | Tree views from the graph through container pages | built |
| 5 | SKOS export | built |
| 6 | Health check: gaps, a score per vocabulary, proposed fixes (spec/25) | built |
| 7 | Shelves: Global, one shelf per client, local terms; walls between clients; nearest shelf wins | built |

## A vocabulary is a workspace

- A vocabulary is a workspace (`topics` record) with `vocab` set: `{owner, version, source, sourceKind, released}`.
- `sourceKind` is `public` (a published vocabulary, such as a standard's glossary), `own` (written here) or `obsidian` (from the owner's notes).
- Its concepts are its items, of any kind, so Master data, the Data model panel, sharing, provenance and data sources all work on it unchanged.
- So it stays private unless shared, like any workspace.
- Vocabularies live in the Library, not in the workspace lists. Open, in the Library, still opens one to edit its concepts.

## Shelves

The owner decided on 21 Dec 2026 that one library must serve several clients. Two clients can use the same word for different things, and neither may see the other's terms.

- Every vocabulary sits on one shelf, kept in `vocab.scope`:
  - `global`: public standards and anything meant for every workspace. A vocabulary with no scope is on this shelf, so older data needs no change.
  - `client`, with `vocab.client`: private terms of one client.
  - `local`, with `vocab.ws`: terms of one workspace only.
- A workspace names its client in `topic.client`. Client names (`{id, name}`) live in the person's own settings, so shared data carries only the id.
- A workspace reads Global, its own client's shelf and its own local terms. It cannot read another client's shelf or another workspace's local terms.
- The same label on two shelves is two concepts, each with its own definition. A crosswalk records how they relate, such as "Asset (Acme)" being narrower than "Asset (ISO)".
- A new vocabulary made in a client's workspace starts on that client's shelf, so client terms never land on Global by accident.

### Walls

The write gateway refuses each of these, for single saves and many-record changes alike. So forms, Claude tools, sync and imports all meet them:

- a workspace reading a vocabulary from a shelf it may not read
- moving a workspace to another client while it still reads the old client's vocabularies
- moving a vocabulary to another shelf while a workspace that may not read the new shelf uses it
- a link between concepts on two different client shelves (map each one to Global instead)
- a workspace item using a term from a shelf the workspace may not read

Only a person may move a vocabulary or a workspace between shelves, because a move can widen who sees the terms. Claude and sync writes are refused with a message.

## Concepts and definitions

- A concept has a preferred name, other names (`aka`) and a definition, as items already have (W3C SKOS prefLabel, altLabel and definition).
- `qual` names the vocabulary's sense, for example "ISO 27035". It shows as "Incident (ISO 27035)" wherever two concepts could be confused.
- The same word with two meanings is two concepts, each with its own qualifier.
- A definition from someone else's source is a short quote of 400 characters at most. It carries its clause (`clause`, such as "3.4"), never the full text.
- Every concept keeps its source link, date and who or what added it (spec/15 where provenance is built; `by`, `ext` and `createdAt` otherwise).

## A workspace's vocabularies

- `topic.vocabs` is `{home, refs:[{id, policy, version, at}]}`. A workspace has one home vocabulary and any number of read-only references.
- When a word is in more than one, the nearest shelf wins: local terms first, then the client's shelf, then Global. Within one shelf the home vocabulary comes first.
- A vocabulary the workspace may not read is dropped from the list, even if an old record still names it.
- Each reference has a version policy:
  - Follow latest: always reads the vocabulary as it is now.
  - Upgrade on review (the default): holds the version it was set to. When the vocabulary's version changes, the reference waits in "Upgrades waiting" with an impact list: the concepts changed since then that this workspace uses. The workspace owner approves the upgrade.
  - Fixed: holds its version until changed by hand.

## Disambiguation

- Looking a word up returns every concept whose name or other name matches, ignoring case.
- They are ordered nearest shelf first, then home vocabulary, then references in their order. Each shows its shelf.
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

## Link rules

- Each rule says which kinds a verb may join: its domain (from) and range (to).
- implements: from a policy, control, process, procedure, workflow, guideline, document or standard, to a standard, framework, document, policy, guideline or process.
- satisfies: from a control, procedure, process, policy or workflow, to a standard, framework, document, policy or guideline.
- governs: from a policy, standard, framework, guideline or document, to a process, procedure, workflow or control.
- The reverse verbs (is implemented by, is satisfied by, is governed by) swap the two lists.
- A rule is checked only when one end is a research kind or a document. Other links are free.
- A sub-kind counts as its parent kind. A workspace's model kinds may name a `parent`.
- "is a kind of" is generic: it joins things of one kind (ISO 1087 generic relation; SKOS broaderGeneric).
- "is part of" is partitive: it may join different kinds.
- A loop in "is a kind of" or "is part of" breaks a rule. So does linking the same pair with both.

### Warn in draft, block Confirm

- A broken rule is a warning while a link is a draft. Claude's add-link answer names it.
- Link rules, on Master data, lists each broken rule with its reason.
- Confirm on a link, or on an item with such a link, is refused until the link is fixed or explained.
- A person explains an exception in Link rules. It is kept on the link as `ontoWhy`.
- The check runs in the save check (`guardWrite`), so a Claude tool meets it too.

## Research kinds

- A workspace adds the research kinds in one step from Link rules: standard, framework, policy, control, guideline, process, procedure and workflow.
- Each kind has a meaning and typed fields. For example, a control has type, mode and how often; a policy has approved by, in force from, next review and state.
- Each kind has a one-letter reference prefix (S, F, P, C, G, R, E, W), because item references are one letter and a number.
- Each kind also has a concept in a shared "Research kinds" vocabulary (`vocab.kit` is `research-kinds`). The workspace reads it as a reference that follows the latest version. So a kind's meaning can be mapped in a crosswalk like any other concept.
- `get_model` returns the link rules, each kind's parent, and how many links break a rule.

## Trees

- Items and links stay a graph. A tree is only a way to show it.
- There are two hierarchies: kinds ("is a kind of" and "has kind") and parts ("is part of" and "contains").
- Something with two parents shows under both, marked "also under".
- A loop shows once, marked as a loop, and stops there.
- Items in neither hierarchy are listed as not in a tree.
- Any container page can show its items as a Tree. The Library shows a vocabulary's tree.
- `get_tree` gives Claude the same tree as nested names.

## SKOS export

- SKOS export, in the Library, saves one vocabulary as W3C SKOS in Turtle. The `.ttl` file comes in a zip, because the platform's downloads refuse `.ttl`.
- The vocabulary is a `skos:ConceptScheme` with title, creator, version and source. Its top concepts are those with no parent.
- Each concept is a `skos:Concept` with preferred and other labels, definition, notation (code) and source.
- Qualifier, clause and trust status use this app's own properties, as SKOS has none.
- Kinds and parts both give `skos:broader` and `skos:narrower`. They also give the ISO 25964 generic or partitive form, so the difference survives.
- Crosswalk matches give the SKOS match property for their strength. A false friend uses this app's own property.
- Private Obsidian concepts are left out, with a comment saying how many. Links to them are left out too.
- Each concept's address is a stable URN made from the vocabulary and concept ids.

## Claude

- `get_vocabulary` returns the workspace's home and reference vocabularies, or the candidates for one word, nearest shelf first, each with its shelf. With a word, each candidate lists its crosswalk links, and the answer carries false-friend warnings.
- `propose_crosswalk` lets Claude propose a link. It is saved as not checked, with `by: claude`.
- The chat prompt tells Claude to read it before research and, when a word has several meanings, to use the nearest shelf's sense.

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

- Vocabularies, on Master data, opens the Library: every vocabulary with its shelf, owner, version, source label, concept count and the workspaces that use it. Use as home and Add as reference show only for vocabularies this workspace may read. It also offers New vocabulary, Use as home, Add as reference, a version policy per reference, and Upgrades waiting.
- Shelves and clients, in the Library, adds clients, sets this workspace's client and moves vocabularies between shelves.

## Standards that apply

- W3C SKOS: a vocabulary is a `skos:ConceptScheme`, a concept a `skos:Concept` `skos:inScheme` it. Exceptions: `qual`, `clause` and version policies are this app's own; SKOS export is step 5.
- ISO 704 and ISO 1087: concept-based terminology, one concept with many designations, each definition credited to its source.
- Copyright: definitions from others' standards are short quotes with a clause reference.
