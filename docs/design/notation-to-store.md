---
status: draft for the owner's review, nothing built
date: 1 Dec 2026
---

# Notation to store design: format 2 in the store and the engines

A design for review. It says how a block in the plain notation gets from a note into the store and both engines. Nothing
here is built. Three pieces of work wait on it:

- **FORMAT_READ 2.** The store and the engines read format 2 blocks, the notation, as well as format 1, GQL (decision
  D-03).
- **D-15, list values held.** How a list value is held in the store and in both engines (rule `list_values_held`).
- **D-20, the layer line.** How the app writes a block's layer line when it makes a block (rule `block_says_layer`).

It keeps to D-13 throughout. An unread line is a problem below an error. The rest of its block is still read. An engine
gets only the lines that were read, and an unread line never stops sync. Another builder is doing D-13 now, in
`packages/sync/src/engine.ts` and `packages/sync/test/five-layers.test.js`. This design builds on that work, not
beside it.

The terms and decisions are in [semantic-layers.md](semantic-layers.md). The rules are in
`requirements/editor-requirements.md`, section 77. The grammar is `requirements/graph-spec-grammar.json`.

## The short answer

- **One switch, by format, in the store.** `Store.apply` looks at the block's format first. Format 2 goes to the
  notation reader. Format 1, or none, goes to the GQL reader, as today.
- **The store takes a reading, not GQL.** A new `applyReading` writes things and links straight from the notation
  reader's reading. Nothing is turned into GQL to be read again.
- **Engines get a GQL view of the read lines.** `Store.corrected` gives the GQL view for a format 2 block. It holds only
  the lines that were read. Grafeo and the sync join read that, as they read GQL today.
- **A list is a new value form.** It holds stored values in order. Format 1 can never make one, so every old block
  hashes as before.
- **A Kinds `type` is stored as `value_type`.** So a person's own property called `type` is free, as the rule asks.
- **The layer line comes from one helper.** Every path that makes a format 2 block calls it. Its words come from the
  catalogue, in the person's language. No reader ever matches them.
- **Old apps show a format 2 block plainly.** They give one problem, GN106, keep the text, and keep syncing.
- **Four PRs, in order.** The grammar's stored rules first, then the store, then the engines, then the layer line.

## The data flow

The note is the one truth. Everything below it is derived again whenever the text changes.

```mermaid
flowchart TD
  note["Note text<br/>gql fence, // graph: g · Things · format 2"]
  fence["Fence finder<br/>core fences.ts gqlBlocks"]
  fmt{"formatOf(block)<br/>one rule, both readers"}
  gql["GQL reader<br/>tokens, parser"]
  notation["Notation reader<br/>readNotation, read_notation"]
  reading["Reading<br/>things, links, uses, problems"]
  unread["Unread lines<br/>problems below an error"]
  store["Store<br/>graph g, plus Kinds g, Lists g, Numbers g"]
  view["GQL view of read lines<br/>Store.corrected"]
  ts["TypeScript sync engine<br/>engine.ts: errors, join"]
  py["Python engine<br/>queries.load, Grafeo"]
  draw["Drawing and checks<br/>core readNote, Python drawing"]
  proj["Flat projection, section 18<br/>form 2 when a list or type is held"]

  note --> fence --> fmt
  fmt -- "format 1 or none" --> gql --> store
  fmt -- "format 2" --> notation --> reading
  reading -- "read lines" --> store
  reading -- "unread lines" --> unread
  unread --> draw
  store --> view
  view --> ts
  view --> py
  store --> draw
  py --> proj

  classDef new fill:#e6f4ea,stroke:#2e7d32,color:#1b3d1f
  classDef old fill:#eef1f6,stroke:#4a5a78,color:#1f2a3d
  classDef warn fill:#fff4e0,stroke:#b26a00,color:#3d2a00
  class fmt,notation,reading,view,proj new
  class note,fence,gql,store,ts,py,draw old
  class unread warn
```

- **Green:** new or changed by this design.
- **Grey-blue:** there today, reached by a new path.
- **Amber:** the unread lines of D-13, which go to the person, never to an engine.

### Step by step

- **The fence.** A notation block stays inside a `gql` fence, as every block does today. `gqlBlocks` finds it with no
  change. See open question Q1.
- **The switch.** `formatOf(block)` reads the header's format with the notation header's rule. That rule takes `·` or
  `|` as a separator. It returns 2 for `format 2` and 2.x, 1 for `format 1` or none, and the number for anything
  newer.
- **Format 1 or none.** The block goes to the GQL reader, unchanged. It is applied whole or not at all, as today.
- **Format 2.** The block goes to `readNotation`. Its reading holds the read things, links and uses, plus a problem for
  each unread line.
- **Newer than 2.** GN106, as today. Its text is kept and nothing is read from it.
- **Into the store.** `applyReading` writes the reading's things and links. Unread lines add nothing. Their problems go
  on `store.unread`, beside `store.commas` and `store.bares`.
- **Out to an engine.** `Store.corrected(block)` gives the GQL view for a format 2 block. It is written from the stored
  reading, so an unread line can never reach an engine.

## What is stored, block by block

A format 2 block's header names its block. Each block goes to one place.

- **Things.** Into graph `g`, the same graph a GQL data block of `g` fills. A GQL block and a Things block of one graph
  add to one graph.
- **Kinds, Lists and Numbers.** Into a layer graph keyed by the block name and the graph, as `Kinds g`. The space means
  no GQL graph can have that name. It follows the `schema NAME` key the store already uses.
- **Questions, Story, Screen, Layout and Looks.** Not into the store. They are not data, as `QUERY`, `BOARD` and
  `STYLE` blocks are not today. `dataKind` returns null for them. Their own readers come in SN4 and later.
- **Uses.** `use` lines are kept on the layer graph as read. Resolving them is `use_line` work, not this design.

### A thing and a link, as stored

- **A thing's key is its name.** The name as first written becomes `props.id`, as a GQL thing's name is its id. Its
  kinds become its labels.
- **One thing, one name.** Within a graph, a notation name finds a stored thing whose id matches it by `nameKey`. That
  is NFC, lower case, and runs of spaces and underscores as one space. See open question Q3.
- **A link keeps its type as first written.** For example `works at`, not `WORKS_AT`. See open question Q4.
- **A link's direction and order.** A link with direction `one` and no order is stored as today, four parts.
  Direction `both` or `none`, or a set order, adds a fifth part. Old links have no fifth part, so they hash as before.
- **A link with no type.** In Things it is `RELATES_TO`, as the grammar's `default_type` says. Elsewhere the type is
  null, and the link stays on the layer graph for SN4 to use.

## List values held (D-15)

The rule `list_values_held` asks for three things. A property can hold a list of values in square brackets. A property
can be called `type`. A block in the old format hashes as before.

### The value forms

Each notation value is stored as the GQL reader would store the same value. So a Things block and the GQL block that
says the same hash alike.

- **Text:** a string.
- **Number:** the number the GQL reader makes from the same digits.
- **Yes or no:** true or false.
- **Date:** the same date value a GQL `DATE '…'` gives: `GTime` in TypeScript, `datetime.date` in Python.
- **Time:** a string, such as `10:30`. The GQL profile has no time of day. See "Not covered".
- **Link:** a string.
- **List (new):** an array of stored values, in written order. A list may hold lists, up to the group nesting limit,
  GN565.

### What changes for a list

- **The value type.** `Value` in `packages/graph-spec/src/reader/parser.js` gains `Value[]`. The Python store's values
  may be a `list`.
- **The hash.** `canon` in `packages/graph-spec/src/graph/graph.js` and `canonical_hash.py` normalise values inside a
  list, as they do outside one. A date in a list becomes ISO text. A scalar is normalised exactly as today.
- **Why old blocks hash as before.** The GQL profile has no list literal, so a format 1 block never holds a list. Every
  scalar takes the same path as today.
- **Equality in the join.** The sync join compares a list by its items, in order. Two lists with the same items in
  another order are different values.
- **The GQL view.** A list is written as a GQL list literal, such as `tags: ['red', 'blue']`. Grafeo reads list
  values. PR B proves it with one case.

### A property called type

- **In Things, `type` is the person's own.** `Alice {type: contractor}` is stored as `type: 'contractor'`.
- **In Kinds, `type` is the ontology's word.** `due date is a Property with type: date` says the value type of a
  property. The store keeps it as `value_type`, so the two never meet. See open question Q5.
- **The grammar says so.** A new `notation.stored` part of the grammar file holds this rename and the value table
  above. Both readers follow it. The rule asks for the grammar to say how each is stored.

### The flat projection (section 18)

The flat projection writes one block per thing. Today its `type` key holds the labels, and a list means links. A list
value or a property called `type` would clash with both.

- **Form 1 stays as it is.** A graph with no list value and no `type` property projects byte for byte as today.
- **Form 2 is used only when needed.** It names itself with `projection: 2`. Labels go under `kinds`. A list value is
  written as `{list: [...]}`, so a bare list still means links.
- **Rebuild reads both.** `rebuild` in both `projection.py` files reads form 1 and form 2 to the same graph.
- See open question Q6.

## The layer line (D-20)

The rule `block_says_layer` asks that a block the app makes opens with its header line. A comment naming its layer and
its job comes next, written from one shared table. Decision D-20 says the comment is in the person's language and never
matched.

### What is written

```text
// graph: trip · Kinds · format 2
// Kinds is the ontology: the kinds of thing, the link types and the properties
```

- **The header** names the graph, the block and `format 2`, always with `·`. An old reader then sees the format and
  says GN106. A `|` would hide the format from an old reader. It would read the block as broken GQL instead.
- **The layer line** follows the grammar's `layer_line.form`. For a presentation block the form is "is part of the
  presentation".
- **Things may leave out its block name.** The app still writes `Things` in the header, so every header the app makes
  says its block.

### Where the words come from

- **One table.** The grammar's `notation.blocks` holds each block's layer and job. It is the one source.
- **One key per block.** `layer-line.<Block>` in `packages/core/src/blocks-source-words.ts`, in UK English. A test
  holds each English word equal to the grammar's form.
- **The person's language.** The line is said with `word()`, not `sourceWord()`. A translation file gives other
  languages. A missing one falls back to UK English.
- **Written once.** The line is written when the block is made. It is never rewritten when the language changes. Tidy
  never touches it.
- **Never matched.** Both readers drop it as a comment. No code reads its words, so a line in any language reads the
  same.
- **A clash to settle.** `locale_never_changes_bytes` says no language setting may change a byte the editor writes.
  D-20 asks for exactly that, for one comment. See open question Q2.

### The paths that make a block

Each path calls one helper, `blockHead(graph, block)`, in a new `packages/core/src/block-head.ts`. It returns the header
line and the layer line.

- **A new note in the app.** `newNoteText` in `packages/app/src/app-start.ts` writes `// graph: first` today. It
  becomes a Things block in format 2, headed by `blockHead`.
- **The first graph example.** `exampleBlock` and `withExample` in `packages/core/src/first-run.ts`. The example lines
  move to the notation's taught form, under `blockHead`. The Obsidian twin in `packages/obsidian/src/first-run.ts` calls
  the same functions.
- **Adding a block for a layer.** The move offer of `line_wrong_block_offer` and the add button of `layer_tab_labelled`
  both make a block. Both call `blockHead` when they are built.
- **Writing a block after another.** `insertBlockAfter` in `packages/core/src/store.ts` takes the text it is given. It
  does not change. The callers above give it a headed block.
- **Paths that stay format 1 for now.** Boards, sketches, layouts, styles, AI blocks, change sets, CSV, database and
  web imports keep writing GQL. Each moves when its own reader reads the notation, in SN4 and SN5. The grammar lets a
  format 1 block stay as it is.

## What changes in each package

### packages/graph-spec

- **`src/reader/notation/text.js`.** Exports `formatOf`, built on `notationHeader`'s separator rule.
- **`src/reader/tokens.js`.** `FORMAT_READ` becomes 2. `header()` is never given a format 2 block, because the store
  switches first. It still says GN106 for 3 and above.
- **`src/reader/store.js`.** `apply` switches on `formatOf`. Adds `applyReading`, `unread`, and the layer graph keys.
  `corrected` returns the GQL view for a format 2 block.
- **`src/reader/notation/gql.js` (new).** The GQL view of a stored reading. It is the same view `notation_read_directly`
  shows on request.
- **`src/reader/parser.js`.** `Value` gains the list form.
- **`src/graph/graph.js`.** `canon` normalises inside a list. `worldFromStore` keeps layer graphs apart, as it keeps
  shared schemas apart.
- **`src/graph-spec.d.ts`.** The new types and functions.

### python/graph_spec

- **`reader/notation_text.py`.** `format_of`, the twin of `formatOf`.
- **`reader/lexer.py`.** `FORMAT_READ = 2`, as in TypeScript.
- **`reader/store.py`.** `apply` switches; `apply_reading`, `unread`, layer graphs, and `corrected` as in TypeScript.
- **`reader/notation_gql.py` (new).** The GQL view, function for function with `gql.js`.
- **`reader/canonical_hash.py`** and **`engine/queries.py`.** `_norm` and `canon_graph`'s `norm` go inside lists.
- **`reader/drawing.py`.** A format 2 block is not read again in part. The notation reader has already kept its unread
  lines apart.
- **`engine/queries.py` `load`** and **`engine/documents/reading.py`.** No change. They call `Store.apply` and
  `Store.corrected`, which now switch.
- **`engine/changesets.py`.** No change. A change set stays format 1. It finds a format 2 thing by its id, its name.
- **`engine/projection.py`** and **`rules/projection.py`.** Form 2 of the flat projection, and `rebuild` of both.

### packages/core

- **`src/blocks.ts`.** `dataKind` asks `formatOf` first. A Things, Kinds, Lists or Numbers block in format 2 is data.
  The other five blocks are not.
- **`src/partial-read.ts`.** `readBlocks` does not read a format 2 block again in part. It turns `store.unread` into
  problems below an error.
- **`src/drawing.ts`.** No change to `readNote` itself. It draws what the store holds.
- **`src/block-head.ts` (new)** and **`src/blocks-source-words.ts`.** The layer line helper and its words.
- **`src/first-run.ts`.** The example in the notation.

### packages/sync

- **`src/engine.ts`.** `errorsOf` counts only errors, so D-13's unread lines never refuse an edit. `docsOf` gives the
  join each format 2 block's GQL view, through `Store.corrected`.
- **`src/projection.ts`.** No change. It reads through `readNote`.
- **`test/five-layers.test.js`.** Gains cases for a format 2 block, after the D-13 builder's cases land.

### packages/app

- **`src/app-start.ts`.** `newNoteText` writes a headed Things block.

### requirements

- **`graph-spec-grammar.json`.** A `notation.stored` part: block to graph, the value table, the list form, the Kinds
  `type` rename and the link's fifth part.
- **`python/graph_spec/tests/notation/stored.json` (new).** Agreement cases for what is stored. Each holds a block, the
  stored graph and its hash.

## Versions and migration

### Old app versions

- **A format 2 block reads as GN106.** An old reader reads `format 2` with `·` and gives one problem, GN106. It says the
  format is newer, keeps the text and draws nothing from that block. Other blocks draw as before.
- **Sync goes on.** Text is what syncs. The old CRDT merges a format 2 block like any text. A merge is never refused.
- **Edits elsewhere are kept.** An old engine refuses only new errors. The GN106 already there is not new, so editing
  around it, or inside it, is not refused.
- **One edit an old app refuses.** Pasting a new format 2 block on an old device brings a new GN106, so that device
  refuses the paste. The message says to upgrade. This is today's behaviour and is kept.
- **A bar separator.** An old reader does not see `| format 2`, so it reads the block as broken GQL. The app always
  writes `·`. A person who types `|` sees the broken GQL problem on an old app only.

### Old stores

- **The store is derived.** Each store is built again from text when the text changes. The projection, the altitude
  index and the drawings say so in their own comments. No store is saved, so none needs moving.
- **Saved caches.** Any cache of a reading must name the reader's `FORMAT_READ` in its key. PR C checks each cache in
  the Python engine and core, and adds the format where it is missing.
- **Saved hashes.** Named states, signed change sets and the canonical hash of a format 1 graph stay the same. A golden
  test holds the hash of every format 1 graph in the test corpus, before and after.

### The version numbers

- **Both readers move together.** `FORMAT_READ` becomes 2 in TypeScript and Python in one PR. The agreement gate stops
  either shipping alone.
- **A newer minor reads.** `format 2.1` reads as format 2, as `format_version_named` asks.
- **The cases file grows.** `packages/graph-spec/test/format-version-cases.json` gains format 2 as read and format 3 as
  GN106.

## Rules and the tests that prove them

- **`list_values_held`.** `test/list-values-held.test.js`, planned in the spec. It covers a list in square brackets,
  a list in a list, a property called `type` in Things, and a Kinds `type` stored as `value_type`. It also covers the
  grammar's `stored` part, and a format 1 corpus whose hashes do not change. A Python twin,
  `python/graph_spec/tests/test_list_values_held.py`, reads the same cases.
- **`block_says_layer`.** `test/block-says-layer.test.js`, planned in the spec. Every path that makes a format 2 block
  opens with the header and the layer line. Each line's English equals the grammar's form. A pseudo-language writes
  its own words, and both readers read the block the same either way.
- **`unread_line_stays`.** `test/unread-line-stays.test.js`, from the D-13 builder. This design adds store cases. An
  unread line adds nothing, and its problem sits on `store.unread`. The GQL view leaves it out.
- **`five_layer_stack`.** `packages/sync/test/five-layers.test.js` adds two cases. An edit that leaves a line unread is
  kept and syncs. An edit that adds a GQL error is still refused.
- **`format_version_named` and `notation_format_named`.** The format version cases, in both readers, with format 2 read
  and format 3 refused.
- **`notation_readers_agree`.** The new stored cases join the agreement gate. Both readers must give the same stored
  graph and hash.
- **`block_names_table`.** The store's switch puts each block name in its place. A case for each of the nine names, and
  for each old word, says where it is stored.
- **`locale_never_changes_bytes`.** Its test gains the layer line as its one named exception, if Q2 is answered that
  way.

## Open questions for the owner

Each has a recommendation, with how sure it is.

- **Q1. Which fence holds a notation block?** Recommended: keep `gql`. Fairly sure. An old app then finds the block and
  says GN106. A new fence word, such as `notation`, would hide the block from old apps without a word. The wiki's
  `notation Things` fences are for show and stay so.
- **Q2. The layer line and `locale_never_changes_bytes`.** Recommended: add a named exception to that rule for the
  layer line alone. Fairly sure. The line is a comment no reader matches. It is written once, by the person's own act,
  and never rewritten. The other choice is UK English always, which goes against D-20.
- **Q3. Does a notation name find a GQL thing?** In one graph, a Things block may name a thing a GQL block wrote.
  Recommended: yes, by `nameKey`, so `open_risk` and `open risk` are one thing. Fairly sure. GQL `MATCH` stays exact,
  as today.
- **Q4. How a link type is stored.** Recommended: as first written, such as `works at`, and compared by `nameKey`.
  Fairly sure. The other choice turns it into `WORKS_AT`, which the person never wrote and the AI mark could not follow.
- **Q5. The name for a Kinds `type`.** Recommended: `value_type`. Guessing. `datatype` is the RDF word and would export
  well, but reads less plainly.
- **Q6. The flat projection's form.** Recommended: form 2 only when a graph needs it. Fairly sure. Every old projection
  stays byte for byte the same. The other choice moves every graph to form 2 at once.
- **Q7. A notation block with no format.** D-03 makes it GQL, so it fails as GQL. Recommended: when the notation reader
  reads it cleanly, add a hint offering `· format 2`. Fairly sure. It is never applied by itself.
- **Q8. A stale line in semantic-layers.md.** Its "Block names" section shows `// graph: trip · Kinds · format 1`. D-03
  makes that format 2. Recommended: fix it in PR A. Confident.

## Suggested pull requests, in build order

- **PR A, the stored rules (size S).** The grammar's `notation.stored` part and `formatOf` in both readers, with their
  agreement cases. Also the fix of Q8. Proves part of `list_values_held`: the grammar says how each is stored.
- **PR B, the store reads format 2 (size M).** `FORMAT_READ` 2, the switch in `Store.apply`, `applyReading`, layer
  graphs, the list value, the hash inside lists, the `value_type` rename and the GQL view. In both readers. Proves
  `list_values_held`, `notation_readers_agree` for storing, and the format version cases.
- **PR C, the engines (size M).** `dataKind`, `readBlocks`, `engine.ts`, the Python drawing and the flat projection's
  form 2. Lands after the D-13 builder's PR. Proves `five_layer_stack` for format 2 and adds store cases to
  `unread_line_stays`.
- **PR D, the layer line (size S).** `blockHead`, its words, and the new note and first graph paths. It needs only PR
  A, so it may run beside B and C. Proves `block_says_layer`.
- **Estimate.** About 2 to 3 weeks in all, as an estimate, from the sizes above. The work falls in SN2, beside the
  readers already built.

## Not covered, and assumed

- **The meaning of Kinds, Lists and Numbers.** They are stored as read, on layer graphs. Turning a Kinds block into
  checks, and a list into checked values, is SN4.
- **Change sets in the notation.** A change set stays GQL. So a change set cannot yet set a list value. That waits for
  SN5's answer shape.
- **A time of day.** It is stored as text. Its type in RDF and GQL is later work in semantic-layers.md.
- **Grafeo and lists.** Assumed to read list literals in a property map. PR B proves it before anything relies on it.
- **The D-13 code.** Assumed to make an unread line a warning on `readNote`, and to leave `errorsOf` counting errors
  only. If it lands another way, PR C follows it.
