---
bundle: semantic-layers
bundle_role: source
status: every decision answered, spec words in a draft PR
date: 29 Nov 2026
---

# Semantic layers design: ontology, taxonomy, knowledge graph, semantic model, semantic layer

A design for review. The owner, rogerbucks, asked on 29 Nov 2026 for these five to be split, and for a design first. The
owner first picked option B, staged, then option C, the same day. No decision is still open. Others were decided after an adversarial review. Nothing is built. The spec words are in a
draft PR.

The report, [semantic-layers.report.html](semantic-layers.report.html), is the way to read this. It links every rule
and file named here. This file is its source.

![The five layers, bottom to top, with what each holds and how far ThoughtKnot has it](semantic-layers.stack.svg)

![Each layer mapped to what ThoughtKnot has today and where it lives](semantic-layers.map.svg)

## The short answer

- **Split it in three steps.** First the words, now. Then a home in the format for the two layers that have none yet:
  taxonomy and the semantic model. Then a tab for each layer.
- **Three layers exist already, under other names.** The schema is the ontology. The data blocks are the knowledge
  graph. Lenses, queries and views are the semantic layer.
- **Two are missing or mixed in.** There is no taxonomy. The semantic model is half built and lives inside the schema
  and the data blocks.
- **The controller's proposal mostly holds.** Two changes: the kind tree belongs in the ontology, not the taxonomy. And
  looks, layout, themes and boards are a sixth band, presentation, beside the semantic layer, not inside it.
- **Picked: option C.** The owner chose it on 29 Nov 2026, after first picking B, staged. Words first, about 2 days.
  The notation next, about 3 to 4 weeks. Structure then, about 2 to 3 weeks. Layer tabs last, about 5 to 8 weeks. About
  11 to 16 weeks in all. All estimates.
- **One notation for every layer.** Each layer is written as things, links and brackets, as the knowledge graph is. A
  layer adds only a short list of its own words.
- **No decision is still open.** Every one is answered, and the spec records each as a Question.
- **Two reviews** shaped it. The first, against the original aims, added a plain notation and split presentation into
  four bands. The second fixed the rest, as set out in "Decided from review 2".

## The map

The diagrams above are drawn from this table. The state is `built`, `partial` or `missing`.

| Layer           | Holds                                                         | Today                                                                                        | Lives in                                                                                | State   |
| --------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------- |
| Semantic layer  | Lenses, saved queries, views, filters, AI and MCP access      | `lens_is_saved_query`, `views_in_the_note`, `discover_ask_plain`, `ai_systems_query`         | QUERY blocks, Lens things, view presets                                                 | built   |
| Semantic model  | Measures, calculated values, dimensions, data set bindings    | `calc_in_schema`, `calc_measures_shared`, `data_set_reference`, `packages/core/src/measures.ts` | Inside the schema, DataSet things in data blocks, mapping files                       | partial |
| Knowledge graph | Things, links, properties, certainty, provenance              | `text_is_the_store`, `type_instance_split`, `same_as_across_graphs`, `context_named`         | Data blocks, the mesh index (derived)                                                   | built   |
| Taxonomy        | Lists: entries, broader and narrower                          | None authored. Views only: `level_layout`, `own_levels`                                      | Nowhere                                                                                 | missing |
| Ontology        | Kinds, link types, properties, readings, rules                | `req:5.graphmeta`, `req:5.kind`, `standard_schemas`, `packages/core/src/schema-checks.ts`    | The data block, a SCHEMA block, the vault schema, the library's standard schemas         | built   |
| Presentation    | Looks, layout, themes, boards                                 | `style_is_a_graph`, `layout_block`, `theme_graph`, `board_is_text`                           | STYLE, LAYOUT, BOARD and SKETCH blocks                                                  | built   |

## How the words are used elsewhere

Checked on 29 Nov 2026. The spec uses none of the five terms today.

- **Ontology.** The W3C's OWL 2 is "an ontology language for the Semantic Web" (OWL 2 Overview, Recommendation, 11 Dec
  2012). It names classes, properties, individuals and their rules, with a formal meaning. RDF Schema 1.1 (25 Feb 2014)
  gives the core: `rdfs:Class`, `rdfs:subClassOf`, and the domain and range of a property.
- **Taxonomy.** The W3C's SKOS Reference (18 Aug 2009) models a concept scheme: concepts joined by `skos:broader` and
  `skos:narrower`. It says SKOS is not a formal knowledge representation language. Its concepts are not classes.
- **Knowledge graph.** No W3C document defines it. The usual source is Hogan and others, "Knowledge Graphs" (2021).
  It describes a graph of data whose nodes are things of interest, and whose edges are the relations between them.
- **Semantic model.** In dbt's semantic layer, MetricFlow defines semantic models: entities, dimensions and measures
  over a table. Metrics are defined once and reused by every tool. Cube's data model has cubes with measures,
  dimensions and joins.
- **Semantic layer.** dbt and Cube both use it for the layer between the data and its users. It gives every tool, and
  AI agents, the same governed metrics. Cube adds views over cubes, and access rules.

### The writer's words and the standards' words

The paragraphs above use the standards' own words. Everywhere else, this design uses the writer's word.

| The writer's word | The standard's word |
| ----------------- | ------------------- |
| list              | `skos:ConceptScheme` |
| entry             | `skos:Concept`       |
| under             | `skos:broader`       |
| kind              | `owl:Class`          |
| Lists block       | the taxonomy layer   |
| Numbers block     | the semantic model   |

## Two kinds of type, kept apart

ThoughtKnot has two things both called a type. The split needs them named apart.

- **A kind** is a schema entry: an `ElementType` with `kind: 'node'` (`req:5.kind`). It is ontology. `Person` is a kind.
- **A type node** is a thing in the data, such as a reader model, that instances link to by `INSTANCE_OF`
  (`type_instance_split`, `instance_inherits_type`). It is knowledge graph data. Its code is
  `packages/graph-spec/src/mesh/types-instances.js`.
- **Why it matters.** A type node may be an instance of a broader type node. That chain looks like a taxonomy, but it
  carries property values, not categories. It stays in the knowledge graph.

## Layer 1: the ontology

### Definition

The vocabulary of a graph: its kinds, link types and properties, what each means, and the rules they keep. The word is
used as OWL and RDFS use it. The rules it keeps are checks, as SHACL calls a constraint, since OWL and RDFS infer.

### Today

- **The schema is data in the graph.** One `GraphMeta` per graph names its schema (`req:5.graphmeta`). Each
  `ElementType` names a kind, link type or property (`req:5.kind`, `req:5.name`), with readings for links
  (`req:5.reading`, `req:5.reverse-name`).
- **Standards are already named.** An `ElementType` names the standard term it matches (`req:5.aligns-with`), Dublin
  Core where it fits (`req:5.dublin-core`).
- **Shared and standard schemas.** `standard_schemas` ships `decision@1` (`packages/core/src/standard-schemas.ts`). A
  graph line names one; `schema_version_moves` and `schema_named_found` handle versions.
- **Checks.** Undeclared kinds and link types are warned of, as GN715 and GN716 (`packages/core/src/schema-checks.ts`).
  A graph with no schema is a draft (`req:5.draft`). The axioms hold the rest (`axioms_listed`).

### Gaps

- **No kind tree.** One kind cannot be a narrower kind of another, as `rdfs:subClassOf` allows. So "every Task is a
  Work item" cannot be said.
- **No property range.** A property cannot say its values come from a list, such as a taxonomy.
- **Calculated values sit here** (`calc_in_schema`). They are model, not vocabulary. See layer 4.

### Boundaries

- **No instance data.** No things of a kind, no values. A `Meta` marker never types a thing (`req:5.marker`).
- **No list entries.** Those are in a Lists block.
- **No looks.** Colours stay in the style graph (`style_is_a_graph`).

### Where it lives

As now: an `ElementType` in the data block, a block whose graph line says `SCHEMA`, the vault schema or a standard
schema. The kind tree would be one new link, **SUBKIND_OF**, between two `ElementType` things.

## Layer 2: the taxonomy

### Definition

Controlled lists, each a hierarchy of entries joined by broader and narrower. An entry may have two parents. As SKOS uses the word.

### Today

- **Nothing authored.** A category is a plain property value, typed freely, with no list behind it.
- **Groupings exist, but are views.** Levels of detail are found by clustering (`level_layout`, `level_colours`).
  A person can group by a property (`own_levels`). Lens buckets are exclusive groups (`req:15.exclusive`). All are
  derived or saved queries, not authored categories.
- **AI suggests values** (`ai_suggest_values`), held in wave 19. It has no list to choose from.

### Gaps

- **No list.** No place to say Europe holds the United Kingdom, or that "High" and "Medium" are the only
  priorities.
- **No check of values.** A typo in a value is a new value.
- **No drill-down.** Filters, totals and cubes cannot roll up from country to region.

### Boundaries

- **An entry is not a kind.** It never types a thing. A thing names an entry as a property value.
- **An entry is not a thing.** Knowledge about the United Kingdom goes in the knowledge graph. The taxonomy holds only
  the name, its place in the tree and its synonyms.
- **No cycles.** A loop of broader links is shown as a problem naming the loop. The list is still read, never refused.
- **Found levels stay views.** A person may save a found level as a list, by a reviewed change. It is never written
  by itself.

### Where it lives

A new block, **Lists**, in the note or a shared file, so several graphs share one list. It holds lists, and each entry
is joined to the entry above it by an under link, stored narrower to broader as `skos:broader` is
(`req:5.aligns-with`). A property in the ontology names the list its values come from.

## Layer 3: the knowledge graph

### Definition

The things a graph is about and the links between them, with their properties. As Hogan and others describe it.

### Today

- **The text is the store.** The data block is the only store (`text_is_the_store`, `edits_are_text`).
- **The mesh joins notes.** One format for data, queries and structure (`mesh_one_format`). A rebuildable index
  (`mesh_index_rebuilds`). Names are ids, and `SAME_AS` joins graphs (`same_as_across_graphs`).
- **Contexts fence it.** A context is a named boundary (`context_named`), and nothing leaks across (`context_no_leak`).
- **Each statement carries trust.** Certainty (`certainty_drawn`) and two kinds of time (`req:8.two-times`).

### Gaps

- **Mixed blocks.** A data block may hold its own schema, calculated declarations and DataSet things. Each is
  legitimate, but nothing says which layer each statement is in.
- **No check that it keeps to its layer.** An entry or a Measure written as a thing would read as data today.

### Boundaries

- **No values worked out.** Calculated values are never written into the note (`calc_by_tools`).
- **No looks and no places.** Those are presentation (`style_is_a_graph`, `layout_block`).
- **No AI value until a person applies it** (`ai_suggest_values`, `ai_never_draws`).

### Where it lives

As now: the data blocks, and things made from data sets by connectors, kept apart as derived
(`connector_derived_kept_apart`).

## Layer 4: the semantic model

### Definition

The numbers defined once over the graph and its data sets: measures, calculated values and the dimensions to group them
by. As dbt's MetricFlow and Cube's data model use the idea.

### Today

- **Calculated values.** A schema declares `Calculated` and `Quantity` (`calc_in_schema`, `requirements/calc-language.md`).
  The engine works them out (`packages/graph-spec/src/calculated/calculated.js`), in both languages (`calc_engines_agree`).
- **One measure model.** Calculated values, number properties and table columns share it (`calc_measures_shared`,
  `packages/core/src/measures.ts`, `packages/core/src/csv-measures.ts`, `packages/core/src/facet-totals.ts`).
- **Data sets.** A `DataSet` thing names a file and version (`data_set_reference`,
  `packages/core/src/data-set-reference.ts`). A mapping marks columns as key, dimension or measure
  (`packages/core/src/csv-mapping.ts`, `wiki/Data-tables-design.md`).

### Gaps

- **No home of its own.** Declarations sit in the schema; DataSet things sit in the data block.
- **No named metric.** A total such as "open cost by region" cannot be defined once and reused by a lens, a board and
  an AI.
- **Dimensions are only columns.** A dimension cannot name a list, so a cube cannot roll up by it.

### Boundaries

- **It never holds data.** It points at data (`data_set_reference`) and works values out each time (`calc_by_tools`).
- **It never writes into the knowledge graph.** A kept value is a proved cache (`req:11.cache-proved`).
- **It names only kinds, properties and list entries below it.** No lens, no look.

### Where it lives

The Numbers block, beside the data block, or a shared file. Picked for Q-34. It holds `Calculated`, `Quantity`, the
mapping, and two new things: **Metric** (a named total with its filter) and **Dimension** (a property or a
list to group by).

## Layer 5: the semantic layer

### Definition

How people, tools and AI ask the graph: the saved queries, views and governed access that sit on top. As dbt and Cube
use the word.

### Today

- **Lenses and queries.** A lens is a saved query held as graph data (`lens_is_saved_query`, `lens_library`,
  `packages/graph-spec/src/lenses/saved-lenses.js`). Views are named query blocks (`views_in_the_note`).
- **Plain-word questions.** An AI writes a read-only query, shown first (`discover_ask_plain`, `ai_query_highlight`,
  `ai_query_stale`).
- **Outside tools.** External AI queries through the engine, under its permissions (`ai_systems_query`), through MCP.

### Gaps

- **It cannot name a metric.** A lens can filter, but not ask for "open cost by region" by name.
- **No single list of what it may ask.** Each surface reads the schema its own way.

### Boundaries

- **It holds no data of its own** (`lens_is_saved_query`).
- **It changes nothing below by itself.** An edit goes down as a reviewed change (`type_suggestion_bundle`).
- **Its looks are presentation.** A rule's look lives in the style graph (`rule_look_when`).

### Where it lives

As now: QUERY blocks, Lens things and view presets. It reads the model and the ontology.

## Beside the stack: presentation

Looks, layout, themes and boards are not one of the five. Industry semantic layers hold no colours.

- **Today.** The style graph (`style_is_a_graph`), the layout block (`layout_block`), the theme graph (`theme_graph`)
  and the board graph (`board_is_text`). All are kept apart from the data already.
- **Boundary.** A look reads a lens; a lens never reads a look.
- **Boards.** A board is a screen. Its items become knowledge graph things only when decomposed (`board_to_graph`).

### Four bands

Proposed in the review on 29 Nov 2026, and picked by the owner the same day. Presentation holds four different jobs, so it splits into four
bands. Each band may read any layer and any band, with the same guard against a loop of definitions.

- **Story.** An ordered walk through a graph: paths and steps. Today it is the spec's section on views and paths.
- **Screen.** Which picture is shown: a graph, a board, a table, a timeline or a sketch. Today: `board_is_text` and
  the spec's diagram types.
- **Layout.** Where each thing sits. Today: `layout_block`.
- **Looks.** Colour, shape, icon, badge and theme, set by rule. Today: `style_is_a_graph`, `theme_graph`, `rule_look_when` and
  `level_colours`.
- **Every view can be reached by keyboard** (`keyboard_reach`) and says which layer it reads. A map keeps
  `projection_map`.

### Why four

- **One question each.** "Make it blue" is a look. "Put it on the left" is a layout. Today both sit in one band.
- **Each band keeps to its job.** A story may change the screen, but a look never moves a thing.
- **The same split elsewhere.** The grammar of graphics behind Vega-Lite and ggplot2 keeps marks, looks, position and
  layout apart.
- **Each band has its words.** Examples of each are in "Examples by layer".
- **Not certain.** Looks and Layout are already separate blocks, so that split is sure. Story is a guess: it may sit
  better in the semantic layer, as a saved walk through lenses.

## How the layers depend on each other

Picked by the owner on 29 Nov 2026: any layer may name any other. The order below is the usual direction, the order
taught and drawn, not a wall.

- **Ontology** names a list where a property's values come from.
- **Taxonomy** needs nothing else. A list of words has no kinds.
- **Knowledge graph** uses kinds from the ontology and values from lists.
- **Semantic model** totals properties of the knowledge graph and data sets, and groups by list entries.
- **Semantic layer** asks for metrics, kinds and list entries by name.
- **Presentation** reads any layer, and nothing reads it.

The guards:

- **A loop in the data is fine.** Links, paths and an entry under two parents are what a graph is for.
- **A loop of definitions is refused.** If a measure needs a lens that needs the measure, neither can be worked out.
  The loop is shown, as the calculation language does now.
- **A loop of broader links is a problem.** It is shown naming the loop, and the list is still read.
- **Limits.** Depth and size reuse the calculation language's limits, so a shared note cannot run away.

## Effect on work in flight

### Wave 21: whiteboard board and graph (B1, B2)

- **Small.** A board is presentation, and `board_is_text` is unchanged.
- **One change.** When an item becomes a thing (`board_to_graph`), the kind list comes from the ontology. A new kind is
  offered as an ontology change, kept apart from the new thing.
- **Frames could become list entries later.** A frame of stickies maps well onto a list entry. That is new work,
  not in wave 21.

### Wave 33: data tables and cubes (E1, CN2, DF1)

- **A smaller effect, by Q-34.** `DataSet` things stay in the data block. Mappings, measures and metrics move to the
  Numbers block, which names each data set. Connector-made things stay in the knowledge graph.
- **Cubes gain drill-down.** A dimension may name a list, so totals roll up.
- **No reversal.** The picked design (`wiki/Data-tables-design.md`, B and C, 6 Nov 2026) holds. Only its home changes.
- **Timing.** Decide the Numbers block before E1 is built further, or its references move twice.

### Line to GQL (PR 2451)

- **A large effect.** Under the plain notation, both readers read the typed line. Most of the converter's job goes,
  and what is left is the way in for sentences.
- **Two sentences are misread today.** "Task is a kind of Work" becomes a thing of kind `KindOfWork`. "Person looks
  blue" becomes a LOOKS link. Each should go to its own layer: Kinds and Looks.
- **Some old shapes clash with the notation.** The owner picked, on 29 Nov 2026, to drop those, with a tidy of old
  notes. The shapes that go:
  - **Dropped:** Mermaid's `A[Alice]`, which clashes with the bracket. It becomes a name.
  - **Kept:** `A -- likes --> B` and `A -likes-> B`, kept by the owner on 29 Nov 2026. A labelled arrow opens with
    `--` or a dash that touches the word, and closes with `->` or `-->`. A lone dash with spaces round it is still
    the link with no direction.
  - **Kept too:** `A <- B`, the long dashes a Mac types for `--`, and `- A`, which is now a bullet.
  - **The tidy.** Offered once a note, shown before it is applied, and undone as any edit is. Never by itself.
- **`RELATES_TO`.** The link type an unlabelled arrow gets in Things is an ontology choice. In a locked graph it is warned of as
  GN716 unless declared.

### Other waves

- **Wave 16 (rules and looks).** Unchanged; looks are presentation and read lenses.
- **Wave 17 (calculated values).** `calc_in_schema` moves its home to the model. Decide before it is built.
- **Wave 19 (AI categories).** Gains a list to choose from. The AI suggests an entry, not free text.
- **Wave 20 (discovery).** `discover_group_by` gains grouping by list level.
- **Wave 24 (text to graph).** An AI's new kinds go in as ontology changes, apart from its things.
- **Waves 30 to 32 (graph spec).** The five terms go into the glossary (GS6). New block roles are a format change, under
  GS2's versioning.

## Options for the split

### Option A: words only

Name the five layers in the spec and the glossary, and say which existing rule belongs to which. No format change.

- **Pros.** Fast and safe. Shared words for every later design.
- **Cons.** Taxonomy stays missing. The model stays mixed into the schema. Waves 17, 19 and 33 build on the mix.
- **Estimates.** Cost: about 2 days. Risk: low. Time: this week.

### Option B: separate structure (first pick, replaced by C)

Option A, then a home in the format for each layer: SUBKIND_OF in the ontology, a Lists block, a Numbers block, and a
reader check against loops of definitions.

- **Pros.** Each layer is checked on its own. Taxonomy and metrics exist. Wave 33 lands in its final home.
- **Cons.** A format change: both readers, the grammar, problem codes and parity cases. Existing `Calculated` things
  need a move, offered as a reviewed change.
- **Estimates.** Cost: about 2 to 3 weeks after A. Risk: medium, mostly reader parity. Time: before wave 17.

### Option C: a tab for each layer

Option B, plus a tab for each layer: an ontology editor, a list tree, a metric builder, beside the graph and
the board.

- **Pros.** Each layer is easy to see and edit on its own.
- **Cons.** Every host needs each tab: Obsidian, the app, the phone, VS Code and the web. More places to get lost,
  against principle 8 of the ethos. Delays every held wave.
- **Estimates.** Cost: about 5 to 8 weeks after B. Risk: high. Time: after R2 and wave 21.

### Recommendation

**Picked by the owner on 29 Nov 2026: option C.** The owner first picked B, staged, the recommendation, then C. The
order holds: A now, then B's structure before waves 17, 19 and 33, then C's tabs.

- **The tabs edit one notation.** Each tab shows one layer's block, written as in "One notation for every layer". So no
  tab holds data the text does not.
- **The risk stays.** Every host needs each tab, and principle 8 of the ethos warns of more places to get lost. Each tab
  opens from the same note, and the note stays the way back.

## Decisions for the owner

### Decided

- **Which option: C.** Picked by the owner on 29 Nov 2026, after first picking B, staged. Words now (SL1). The Lists and
  Numbers blocks next, before waves 17, 19 and 33. A tab for each layer last.
- **The kind tree is in the ontology (Q-32).** Picked by the owner on 29 Nov 2026. A kind is a narrower kind of another
  by SUBKIND_OF, in the Kinds block, and inherits what it declares, as `rdfs:subClassOf` does. Lists hold categories.
- **Presentation is a band of its own, in four parts (Q-33, Q-39).** Picked by the owner on 29 Nov 2026. Story,
  Screen, Layout and Looks sit beside the five layers. A look never changes meaning.
- **Numbers get a block; data sets stay things (Q-34).** Picked by the owner on 29 Nov 2026. Calculated values and
  quantities move from the schema to the Numbers block, with Metric and Dimension. A DataSet stays a thing in the data
  block, and the Numbers block names it. Old notes still read, and a move is offered, never made by itself.
- **The notation is read directly, by block (Q-36, Q-37).** Picked by the owner on 29 Nov 2026. Both readers read the
  plain notation as typed, and GQL is a view shown on request. A line's layer comes from its block. On a screen, the
  block is a layer's tab.
- **A group links to the first thing of each item (Q-38).** Picked by the owner on 29 Nov 2026. The header heads each
  line, as an outline does, and adds no link that was not written.
- **Type nodes are knowledge graph data (Q-40).** Picked by the owner on 29 Nov 2026. A type node carries values that
  its instances inherit. Only kinds define shape.

### Decided from the review: the notation

All on 29 Nov 2026, from the adversarial review.

- **Groups by indent.** Picked by the owner on 29 Nov 2026, from the review. Lines indented under a line are a group, as
  an outline. Bullets and numbers may mark the items, nested as Markdown nests them. Numbered items are in a set order.
- **One colon rule for groups.** The colon at the head of a group is always followed by a link type, as in
  `Alice: works at`. A header in a bracket, as `{Person}:`, gives each item that bracket.
- **GQL is a view, never a replacement.** Picked by the owner on 29 Nov 2026, from the review. A line takes its layer
  from its block. A notation line is never replaced by GQL. A GQL line already in a note still reads as GQL, so old notes
  read the same. `gql:` before a line, or before the lines under it, makes it explicit.
- **The key decides; patterns go under.** Picked by the owner on 29 Nov 2026, from the review. A route a lens looks for,
  a step highlights or a sketch draws is taught as indented lines, and its block gives the meaning. Inside a bracket, an
  item with a key is a property even when its value holds an arrow. Items with no key are a group.
- **A key with no value takes the lines under it.** As in `{highlight:}` with an indented route below.
- **A comment starts only at a line start or after a space.** `//` is never a comment inside a quoted value or straight
  after a colon, so `https://` and `ni:///` are safe. A GQL line may end with such a comment.
- **A trailing comma ends a list.** Only a line ending in an arrow or `{` runs on, or a line ending in a backslash.

### Decided from the review: structure and words

- **Any layer may name any other, with guards.** Picked by the owner on 29 Nov 2026, from the review. A measure may use
  a lens, and a lens a measure. A loop in the data is always fine. A loop of definitions is refused with the loop shown.
  The layer order stays the order taught and drawn.
- **Conditions in plain words.** Picked by the owner on 29 Nov 2026, from the review. The calculation language gains
  conditions over a small fixed core: `=`, `≠`, `<`, `≤`, `>`, `≥`, `within`, `contains`, `and`, `or`, `not`. Phrases
  such as "at most" are a list of words mapped to the core. Each core mark has a typed form, in the condition table. A
  new phrase is offered a meaning, as set out in "Each layer's own words".
- **Lists in the SKOS shape (Q-35).** Picked by the owner on 29 Nov 2026, from the review. A list's name is the list,
  never an entry. "Under" is stored narrower to broader, as `skos:broader` is. An entry may sit under two parents.
  `matches` means an exact match unless closeness is written.
- **A loop of broader links is a problem, not a refusal.** It is shown naming the loop, and a file with a loop is read
  with that problem.
- **A list on one line.** Picked the same day. In a Lists block, `Priority: High, Medium, Low` gives its entries, with
  or without square brackets. The same form puts entries under an entry, as `Asia: Japan, Turkey`.
- **Values are checked against the list.** In a bracket, several values go in square brackets: `{tags: [red, blue]}`. A
  value list is never looked up as kinds. A value outside its list is warned of.
- **The nearest entry is a spelling distance.** At most 2 edits or a third of the length. Up to three entries are
  offered, in list order, and none if nothing is that close.
- **Limits.** A SUBKIND_OF chain is at most 32 deep, group nesting 16, list depth 32 and a `use` chain 8. Each metric is
  worked out once per draw. Over a limit, the item is refused with the reason and the rest still draws. First values,
  tuned in SL2a. Line length stays unlimited.

### Decided from the review: kinds and phrases

- **Kinds: first word, a bracket each, and implicit.** Picked the same day. The first word in a bracket is the kind,
  and each extra bracket adds one. Kinds may be worked out from a link type. They are not written or asked, and only a
  clash is flagged.
- **The end bracket is the link's.** Picked the same day. On a link line, the bracket at the end describes the link,
  and one in the middle the thing before it. A chain's type and end bracket go to each of its links. A bracket inside
  the arrow, as `a -{likelihood: 3}-> b`, is a second way, also kept.
- **Values by shape, tabs as spaces.** Picked the same day. A value is a number, yes or no, a date, a time, a link or
  text, by its shape. A declared type wins. Quotes are needed only round a separator, and a tab is a space.
- **No reserved words.** Picked the same day. Built-in words are a vocabulary, `tk`, always on. The block picks its
  vocabulary first, and a clash with a person's own word is flagged. Only the plain block names are taught.
- **A colon says what something is.** Picked the same day. After a key in a bracket, it gives a property. Spaced after a
  link, it gives the link type. At the head of a group, it gives the link type. In a Lists block, it gives entries.
- **A source prefix needs `use`.** `name:Word` with no space is a source only when `use` names that source. Otherwise it
  is a problem that offers `name: Word`. Tidy is an action a person picks, and is never offered by itself.
### Decided from the review: phrases and names

- **Phrases become the notation's marks.** Picked the same day. "is a", "is a kind of", "is part of" and the like are
  a list of phrases, as conditions are. Each maps to one mark: a kind, a kind of, under, or a link. New phrases are
  offered a meaning in the same way, and saved once picked.
- **A saved phrase shows its source and its reach.** It is marked as code, AI or person. The lines it would change are
  shown before it is saved.
- **A starter set of phrases for every layer, in the spec now.** Picked the same day. The spec names them all at once,
  as in "Starter phrases by layer". The build can still follow the layers.
- **The link type decides direction.** Picked the same day. A type says it is one way, both ways or neither. When the
  arrow agrees, it is one link. When they clash, as `a <-> b : works at`, it is offered as two links, shown first.
  A link with no direction is `a - b`, stored as one link with no direction.
- **Names are one thing after normalising.** Two names are the same when they match after Unicode NFC, trimming,
  folding case, and treating runs of spaces and underscores as one space. The rule is in the grammar.
- **Phrases travel with the note.** Vault phrases live in a file the note names by `use`. A note read without them
  shows those lines unread, with the reason. Sentence forms such as `Alice works at Acme` read only with a phrase from
  `tk` or a named source. `iso` must be named by `use`.

### Decided from the review: learning it

- **Teach one form, accept them all.** Picked the same day. Examples, help and tabs use one form for each job, from
  the table in "Examples by layer". Every other form still reads and is never refused.
- **Doubles are gone.** `Priority: High, Medium, Low` is taught, not `Priority > {…}`. `Person matches foaf:Person` is
  taught, with `foaf` named by `use`. `Asia: Japan, Turkey` is taught, not `>`.
- **Text is kept as typed.** A note is never rewritten on save. "Tidy to the taught form" is an action a person picks,
  never automatic, and it shows the change first.

### Decided from the review: AI

- **AI's rules reach all nine blocks.** Picked the same day. Things, Kinds, Lists, Numbers, Questions, Story, Screen,
  Layout and Looks. AI is off until chosen, seen before it is sent, and checked before it is offered.
- **An accepted AI line in Looks or Layout counts as applied.** It is a value a person applied (`ai_never_draws`).
- **AI's lines carry one exact mark.** A reserved trailing comment, in one form defined in the grammar file:
  `// by AI: claude-opus-5-5, 29 Nov 2026`. Both readers keep it as provenance on the line. It is not graph data.
- **The mark survives tidy and copy.** A hand edit to the line changes it to `// edited, from AI: <model>, <date>`. A
  many-line answer carries the mark on its first line, and it covers the group.
- **The send log is the record.** The mark is a courtesy for readers. Exports carry it as a note where the format has
  one, and otherwise list it as dropped. "Accepted" means the person pressed Accept.
- **The sentence stays until accepted.** A typed sentence is never lost. It is replaced only when the person accepts
  the notation shown.
- **A stored Question keeps its lens.** Picked the same day. The accepted lens is kept beside the words and runs every
  time, with AI off too. The words go to AI again only when the person presses "Ask AI again", shown first. This keeps
  `never_in_background` and `ai_queries_untrusted`.
- **The lens is shown before the answer.** The lens in plain words and the count of things it finds are shown first. It
  folds away only after Keep. A hand edit to the words or the lens marks the Question stale, and its mark changes to
  edited.
- **The one retry is part of the one send.** It sits inside the send's ceiling and is recorded in the send log. It
  carries only a fixed reason code and the model's own failed answer, never note text.
### Decided from the review: agreement and format

- **The two readers must agree.** Picked the same day. The notation's rules go in the shared grammar file,
  `requirements/graph-spec-grammar.json`. A notation agreement file joins `python/graph_spec/tests/agreement/`.
  Neither reader ships the notation until both pass it.
- **Every case carries its answer.** Each case holds its expected graph and problems. A test pulls every example from
  this design and fails on one without a case. Generated and changed cases are added, as the grammar test does.
- **A block names its format version.** On its first line (`format_version_named`). `tk`, the phrase list, the
  notation card and the JSON Schema carry the same version. An older reader shows a newer format plainly. SL2a bumps the
  format.

### Decided from the review: data, sources and looks

- **A data set's `file:` reads only from allowed places.** Picked the same day. The vault is allowed, but not its
  config folder. So are folders and web addresses the person allowed on this device. This covers a data set file, a
  shared Lists or Numbers file, a `use` source, an icon and a theme.
- **The allow-list is per device.** It is kept outside the vault, never synced and never shipped with a vault.
- **One core check guards the path.** It takes the host's fully resolved real path and compares it segment by segment
  after Unicode normalising. Every host and the Python reader use it, and the path is resolved and read in one step.
- **Refusals give a reason, not a path.** A redirect that leaves an allowed address is refused. Nothing echoes a real
  path from outside the vault.
- **Web data is still fetched only on request.** An allowed web address keeps `data_set_access`. It is https only and fetched
  when asked. It uses the host's sign-in, holds no password in a note, and stays within the note's classification.
- **A `use` source is never fetched.** Sources resolve only from the vault, the allowed folders, and the standard
  schemas shipped with ThoughtKnot. A web address in `use` is a name only.
- **Sources carry a version and a fingerprint.** `use finance@1` stays on version 1 until a move is offered and
  accepted (`schema_version_moves`). A version records a content fingerprint when first accepted. A change under the
  same version is offered as a move.
- **A bare `use finance` keeps the last accepted content** and offers to pin it, never automatically. A clash of names
  warns, with both sources shown.
- **A used source supplies kinds, lists, numbers and phrases only.** Never looks, questions or data set places. A `tk`
  phrase cannot be redefined. Text from a source is untrusted when sent to AI.
- **A look by rule is more than colour.** Picked the same day. Examples add a shape, an icon, a line, a weight or a
  badge. A colour-only look on anything but a kind is warned of, and drawn with a badge until a second sign is picked.
  This keeps `rule_look_not_colour_alone` and WCAG 1.4.1. A kind's own colour is not warned of, as its name also shows
  it (`colour_never_alone`).

### Decided from review 2

All on 29 Nov 2026, one line each. The owner approved fixing every finding.

- **X1.** GQL is a view. A notation line is never replaced by GQL, and the offer rewrites into the notation's form.
- **X2.** The AI mark has one exact form, kept by both readers, tidy and copy. The send log is the record.
- **X3.** The Lists block holds lists in the SKOS shape. The old block names go, and a word table maps the words.
- **X4.** The lens example is two ordinary taught lines in the Questions words.
- **X5.** AI's rules and four missing rules reach the spec: a kept lens, a wrong-block offer, tab labels, a link with no direction.
- **X6.** A stored Question shows its lens in plain words and a count before the answer, and folds only after Keep.
- **X7.** The one retry is part of the one confirmed send, and carries no note text.
- **X8.** One colon rule: a group header is followed by a link type, and a bracket header gives each item its bracket.
- **X9.** Numbers gains Calculated, Quantity and `of`, and `is` becomes `formula`. Things gains DataSet, file, key and also.
- **X10.** A kind may have several broader kinds, with clashes and loops shown as problems.
- **X11 and X27.** A colour-only look is drawn with a badge until a second sign is picked. A kind's colour is exempt.
- **X12.** A comment starts only at a line start or after a space. Grammar case GN103 is relaxed.
- **X13.** The AI answer is a list of `{block, line}` notation texts. It is one shape for the card and the schema.
### Decided from review 2: the second half

- **X14.** A block names its format version on its first line, and a header table sets the names.
- **X15.** Allowed places are checked by one core check on the real path, from a per-device allow-list.
- **X16.** A `use` source is never fetched, and a version is bound to a content fingerprint.
- **X17 and X18.** Exports, imports and packaging follow `lib_github_release`, never a registry.
- **X19.** Each agreement case carries its expected graph, and a test fails on any example without a case.
- **X20.** One taught form for each job, from a table, with every other example marked "also read".
- **X21.** Examples write `a {priority: High}` and `{since: 2021, contract: yes}`.
- **X22.** The first thing of an item is its leftmost thing. A labelled arrow is read before a chain.
- **X23.** Limits on depth and nesting are first values, tuned in SL2a, with cases for both readers.
- **X24.** Names match after normalising. Vault phrases travel with the note, and `iso` must be named.
- **X25.** The AI caller is tested for **metric_named**, and a proposal that changes a metric lists what names it.
- **X26.** The nearest entry is a spelling distance of at most 2 edits or a third of the length.
- **Minors and nits.** Stale text, the condition token table, source prefixes, default links, AI reach and layer tags.

### Decided by the owner on 30 Nov 2026

Each line below is decided by the owner on 30 Nov 2026. The rules are in "Rules to add: the owner's 30 Nov decisions".

- **A. Crossover block.** Decided by the owner on 30 Nov 2026. A `thoughtknot` fenced block's content is a valid
  Markdown outline (CommonMark and GFM).
  - A bullet's first line is the statement. Paragraphs after a blank line inside that bullet are its card, in ordinary
    Markdown: text, images `![alt](path)`, tables, quotes and standard links. Notation rules do not apply inside a card,
    so `//` is text there. Sub-bullets stay statements, read as the outline rules already read them.
  - The editor writes standard Markdown and reads Obsidian `[[…]]` and `![[…]]` too.
  - A look rule decides when a card shows, in the presentation layer: `Person shows as card when chosen`, and also
    always, at zoom N, or never.
  - Card text is data, never an instruction to an AI. A remote image keeps `remote_images_asked`.
  - Export writes card text as `dct:description` with media type text/markdown (RFC 7763) and images as `schema:image`.
    A `///` note stays as it is (`note_standard`).
  - A must-have test is planned: a prose sentence in a card ("Bob leads the design team") is never read as a link.
  - The unfenced form, the same outline between `<!-- thoughtknot -->` markers, is parked, not decided.

```text
- Bob is a Person with age: 42

  Joined in 2021 and leads the **design** team.

  ![Bob at the offsite](images/bob.jpg)

  - works at Acme
- Acme is a Company
```

- **B1. Repeated links.** Decided by the owner on 30 Nov 2026. The same link written twice is one link. Two links need a
  property that tells them apart (RDF set meaning).
- **B2. Two-way and no-direction links.** Decided by the owner on 30 Nov 2026. A two-way link exports as
  `owl:SymmetricProperty` and, in GQL and Neo4j, as two directed edges. A link with no direction becomes a GQL
  undirected edge where the target supports it, else two edges. Every export states what it lost.
- **B3. Value types.** Decided by the owner on 30 Nov 2026. "number" stays one type in the notation and is written as
  INT, FLOAT or DECIMAL by its form on export. `10:30` exports as `10:30:00` and `yes` as TRUE. A quoted "yes" is text.
- **B4. No value and unknown value.** Decided by the owner on 30 Nov 2026. Two reserved values, `none` and `unknown`,
  each different from leaving the property out, as Wikidata's no value and unknown value.
- **B5. Names per language.** Decided by the owner on 30 Nov 2026. One name per language plus `also` names, with an
  optional language mark (`name@fr`). The id does not change by language.
- **B6. Statements about statements.** Decided by the owner on 30 Nov 2026. RDF 1.2 triple terms on export, classic
  reification as the fallback.
- **B7. AI provenance.** Decided by the owner on 30 Nov 2026. The AI mark also records who accepted the line and the run
  id, and exports as PROV-O: wasAttributedTo the model and the accepter, wasGeneratedBy the run.
- **B8. Renames.** Decided by the owner on 30 Nov 2026. "schema" becomes "kinds" and "path" becomes "storyline", as a
  separate small wave after SN1, since code and tests use both words. Only the decision is recorded here. No code is
  renamed.

#### Planned into waves

Decided by the owner on 30 Nov 2026. Each is a held wave after Wave 45, so the Held-title test is unchanged.

- **Wave 46, exports (SL4).** Things to Turtle and JSON-LD, and a canonical form (RDFC-1.0) for export.
- **Wave 47, addresses.** A base IRI and namespaces for `use`, with D-30.
- **Wave 48, lists.** `skos:notation` codes, related, scope note, `hasTopConcept` and ordered lists
  (`OrderedCollection`). The order is lost in every other export, and each export says so.
- **Wave 49, numbers (33).** Additivity per measure and the rule for an entry with two parents, so nothing is counted
  twice. Units (UCUM and ISO 4217). Time dimension and grain. Joins and their cardinality. Synonyms, verified queries
  and AI notes on the model. Data bindings from a kind or property to a source column. Trust marks (certified,
  deprecated).
- **Wave 50, renames.** "schema" to "kinds" and "path" to "storyline", after SN1.

#### Parked

Decided by the owner on 30 Nov 2026. Parked, with no wave.

- **Apache Ossie export.** A draft spec. Revisit at 1.0.
- **Permissions on imported items.**
- **Sync state for imports.**
- **Copy or read in place.**
- **Write-back actions.**
- **SPARQL export.** Not offered.
- **The unfenced crossover form.**

### Still open

None. Every decision, from the design and from the review, is answered.

## The words stage

This is SL1, the first step of option C: words only, no format change. It names the layers and says which layer each
rule serves.

### Done in this design

- **Glossary sentences, drafted.** One plain sentence for each layer, below.
- **Rules by layer.** Every rule this design cites, put in one layer, below.
- **Open decisions marked.** Each piece that rested on one was marked provisional, until it was answered.

### Glossary sentences

- **Ontology.** The kinds, link types and properties a graph may use, what each means, and the rules they keep.
- **Taxonomy.** A controlled list, each a hierarchy of entries joined by broader and narrower.
- **Knowledge graph.** The things a graph is about, the links between them and their properties, as the data blocks
  hold them.
- **Semantic model.** The numbers defined once over a graph and its data sets: measures, calculated values and the
  dimensions to group them by.
- **Semantic layer.** The saved queries, views and governed access through which people, tools and AI ask a graph.
- **Presentation.** How a graph is shown: looks, layout, themes and boards, kept apart
  from what it says.

### Rules by layer

- **Ontology.** `req:5.graphmeta`, `req:5.kind`, `req:5.name`, `req:5.reading`, `req:5.reverse-name`,
  `req:5.aligns-with`, `req:5.dublin-core`, `req:5.draft`, `req:5.marker`, `standard_schemas`,
  `schema_version_moves`, `schema_named_found`, `axioms_listed`.
- **Taxonomy.** None yet. The groupings that look like one are views, in the semantic layer.
- **Knowledge graph.** `text_is_the_store`, `edits_are_text`, `mesh_one_format`, `mesh_index_rebuilds`,
  `same_as_across_graphs`, `context_named`, `context_no_leak`, `certainty_drawn`, `req:8.two-times`,
  `connector_derived_kept_apart`, `type_instance_split`, `instance_inherits_type`.
- **Semantic model.** `calc_engines_agree`, `calc_by_tools`, `req:11.cache-proved`, `calc_in_schema`,
  `calc_measures_shared`, `data_set_reference`.
- **Semantic layer.** `lens_is_saved_query`, `lens_library`, `views_in_the_note`, `discover_ask_plain`,
  `discover_group_by`, `ai_query_highlight`, `ai_query_stale`, `ai_systems_query`, `ai_suggest_values`,
  `ai_never_draws`, `type_suggestion_bundle`, `level_layout`, `own_levels`, `req:15.exclusive`.
- **Presentation.** `style_is_a_graph`, `layout_block`, `theme_graph`, `board_is_text`,
  `board_to_graph`, `rule_look_when`, `level_colours`.

### Waiting

- **The spec words.** The Questions and the layers_named rule are in a draft PR, which edits
  `requirements/editor-requirements.md`.
- **The glossary file.** A term in `requirements/graph-spec-glossary.json` must be used by a graph spec rule
  (`test/graph-spec-glossary.test.js`). No rule uses the five words yet, so the terms wait for one.
- **Not started.** The Lists and Numbers blocks, and SUBKIND_OF. They come before waves 17, 19 and 33.

## Review against the original aims

The owner asked for this on 29 Nov 2026. Two aims came first: simple words for showing relationships, and a simple
screen for people who are not technical. This checks the design against both.

### What breaks today

- **The simple words are kept only once.** Line to GQL (`line_to_gql_code`) turns a loose line into GQL. The person's
  own words are then gone, and GQL is what they read from then on. This design keeps them.
- **Shapes are missing.** No two-way link, no link without a direction, no chain, no group, and no properties after a
  link.
- **Brackets clash.** Today `A (Person)` gives a kind, but the owner's `a (x:5)` gives a property. Both can hold: one
  word is a kind, and a key with a value is a property.
- **This design adds words to learn.** A Lists block and a Numbers block mean choosing a block for each line. That
  works against a simple screen.

### The plain notation

Proposed, nothing built. Each line means the same as the GQL it stands for.

```
a -> b                          // a link from a to b
a <-> b      a <> b             // a two-way link
a - b                           // a link with no direction
a {x = 5}    a (x: 5)           // a thing with x set to 5
a : Person {x: 5}               // a thing of a kind, with a property
a -> b {likelihood: 3}          // a link with a property
a -> b : likes {likelihood: 3}  // a link of a type, with a property
a -> b -> c                     // a chain: a to b, and b to c
a -> {b, c, d}                  // one to many
{b, c} -> d                     // many to one

a -> {
  (b -> c),
  (c -> d {sensitivity: 0.6, name: "test stuff"})
}

a: RELATES_TO
  - b -> c
  - c -> d {sensitivity: 0.6, name: test stuff}
```

The last two say the same: a group by braces, then by indent. The indent form writes out the default link type.

### Rules that keep it flexible

- **`//` starts a comment only at the start of a line or after a space.** It runs to the end of the line and is never
  read as data. It is never a comment inside a quoted value, or straight after a colon, so `https://` and `ni:///` are
  safe. A GQL line may end with such a comment.
- **Name first, then its kind, then its properties.** What describes a thing or a link comes after it, as the owner
  asked.
- **On a link line, the end bracket is the link's.** In `a -> b {likelihood: 3}`, likelihood is the link's. A bracket in
  the middle, as in `a {Person} -> b`, is the thing's before it. To describe the last thing, give it its own line.
- **Or inside the arrow.** Kept by the owner on 29 Nov 2026 as a second way. `a -{likelihood: 3}-> b` and
  `a -- likes {since: 2021} --> b` put the link's bracket in its arrow. A bracket inside an arrow is always the link's.
- **Chains and groups share.** In `a -> b -> c : likes {source: survey}`, both links get the type and the property.
  `{a, b} -> {c, d}` gives every pair: four links.
- **Any separator.** A comma, a semicolon or a new line each end an item. Two in a row count as one. A trailing comma
  ends a list. A tab is a space, so indent is never lost.
- **Any bracket for properties.** Curly, round and square brackets all hold properties when they hold a key and a
  value. An item with a key is a property, even when its value holds an arrow. A bracket of items with no key is a
  group.
- **A colon and an equals sign mean the same** inside properties. The first key mark in a property wins.
### Rules for values and quotes

- **Quotes only when needed.** A name or value needs quotes only when it holds a mark: `,` `;` `:` an arrow, a
  bracket or `//`. The words `is a`, `is an` and `with` between spaces need them too. So `Bob Smith -> Acme` needs none, and
  `"Smith, Bob"` and `"Coffee with milk"` do. Either quote mark works, curly ones too. A quote
  inside is doubled, as in a spreadsheet.
- **A value is read by its shape.** `42` and `-3.5` are numbers, `yes` and `true` are yes or no, and `2026-11-29` is
  a date. `10:30` is a time, and a web address is a link. Anything else is text. Write a thousand as `1000`, since a
  comma separates. Large whole numbers stay exact.
- **A declared type wins.** When Kinds says age is a number, `forty` is flagged.
- **Spaces decide the dash.** With spaces round it, `a - b` is a link. With none, `well-being` is one name.

### Rules for arrows and groups

- **Arrows in any style and length.** Each of `->`, `-->`, `---->`, `=>`, `===>` and `→` is one way. So is any run of
  dashes, long dashes or `=` that ends in `>`. Each of `<->`, `<--->`, `<>` and `↔` is two way. The owner asked on 29
  Nov 2026 for no limit on length.
- **A link with no direction is `a - b`.** One dash, with a space each side. `--` always opens a label.
- **A labelled arrow is read before a chain.** So `a -- likes --> b` is one link, never two arrows.
- **Groups by braces or by indent,** and either may nest. Lines indented under a line are its group. No arrow is
  needed.
- **Indent as Markdown counts it.** Bullets (`-`, `*`, `+`) and numbers (`1.`) may mark the items. Nesting, tabs and
  blank lines follow the Markdown rules, so both readers count alike.
- **Numbers mean order.** Numbered items keep their order. Bullets and plain indent do not.
- **A group header colon is followed by a link type,** as in `Alice: works at`. A header with none is a problem that
  offers one. A header in a bracket, as `{Person}:`, gives each item that bracket.
- **A colon line with nothing under it** gives a kind, as `Alice: Person` does now. It is also read, not taught.
- **A group links to the first thing of each item.** The first thing is the leftmost thing written in the item. In the
  group above, a links to b and to c. `{b, c} -> d` gives both b and c. `b <- c` gives b.
- **A line that cannot be read stays as typed.** It is marked, with a suggestion in plain words.

### A kind and properties in words

Asked by the owner on 30 Nov 2026, and taught.

- **A kind and properties in words.** `Bob is a Person` and `Bob is an Employee` give a kind, and
  `Bob is a Person and an Employee` gives two. `with` starts the properties, as `Bob is a Person with age: 42` or
  `Bob with age: 42, city: Leeds`. A link takes them too, as `Alice -> Acme : works at with since: 2021`. The items
  are a bracket's: the first key mark wins, `:` and `=` alike.
- **The words count only whole.** They count in any case of the letters a to z, with spaces round them, outside
  quotes and values. So in `where: priority is High`, `is` still compares. In Kinds, `A is a kind of B` is the
  kind-of link. A kind holding a colon, an arrow or a bracket needs quotes, as `Bob is a "Person: Employee"`.

### Brackets, types and names

Asked by the owner on 29 Nov 2026.

- **The first word in a bracket is the kind.** Also read. In `a {Person, age: 42}`, Person is the kind. Any other item needs a
  key. A bare list entry later in the bracket is offered with its key, as `priority: High`.
- **One bracket for each kind.** `a {Person} {Employee, since: 2021}` gives two kinds, each with its own properties.
- **A bracket header gives a kind.** Under `{Person}:`, each item is a Person.
- **Kinds may be implicit.** `Alice works at Acme` makes Alice a Person and Acme a Company, when `works at` says so.
  Nothing is written or asked. Only a clash is flagged, such as Alice already being a Company.
- **A link has one type.** Its type is its verb, and two verbs are two links. More goes in as properties or lists.
- **A bracket after a name holds data.** A line is read as the notation, in its block. A GQL line already in a note
  still reads as GQL, so old notes read the same. A `gql:` mark makes it explicit.
- **A line runs on in two cases.** It ends in an arrow or `{`, or it ends in a backslash. A trailing comma ends a list
  and never runs a line on.
- **A colon says what something is.** Where it sits says what it reads. After a key inside a bracket, it gives a
  property. Spaced after a link, it gives the link type. At the head of a group, it gives the link type. In a Lists
  block, it gives entries.
- **A colon with no spaces names a source** only when `use` names it. `finance:Account` and `foaf:Person` read alike. A
  note names its sources once, as `use finance@1` or `use foaf = https://xmlns.com/foaf/0.1/`. Otherwise it is a
  problem that offers `name: Word`.
- **A value may hold a colon.** After a key, `10:30` or a web address is one value.
- **Default links.** Things uses RELATES_TO for an unlabelled arrow. The other blocks have none.

### How the layers make it simple

The person never has to learn a second notation. Every layer is written as the knowledge graph is: things, links and
brackets. "One notation for every layer" below says how.

### What it changes in this design

- **Layer by block, in one notation.** Each layer has its block, as the Lists and Numbers blocks proposed. Inside each,
  the notation is the same. On a screen the person picks a layer's tab, which names its block.
- **The words stay the store.** Both readers read the plain notation as typed. GQL becomes a view, shown on request.
  This keeps `text_is_the_store`, with the typed text as the store.
- **Two link forms need the format.** A two-way link is one link whose type the ontology marks as both ways. A link
  with no direction has no form in this project's GQL today, so it needs a graph spec change.

### Proof: the spec in the notation

The whole editor spec can be held in the notation with nothing lost. `scripts/spec-to-notation.mjs` writes each
section out and reads it back, and a test runs it on every section. ES§77 is written out in full in
[semantic-layers.section-77.md](semantic-layers.section-77.md). Its reader covers only the forms it writes. It is not
one of the two planned readers.

### Options for the notation

- **Option 1, convert once, as now.** Cost: none. Risk: low. The first aim stays broken, because people read GQL after
  the first edit.
- **Option 2, convert and keep the words beside the GQL.** Cost: about 1 week. Risk: medium. Two copies of each line
  can drift apart, against the one store.
- **Option 3, both readers read the plain notation (recommended).** Cost: about 3 to 4 weeks. Risk: medium to high,
  mostly reader parity and ambiguous lines. Time: a grammar with examples first, about 3 days, then each reader.

All costs are estimates. **Picked: option 3, staged** (Q-36, 29 Nov 2026). It is the only one that keeps the person's
words as the thing they read.

## One notation for every layer

The owner asked on 29 Nov 2026 why the other layers do not use the notation of things. They can, and should. Sentences
are hard to read the same way twice, so they are not the store.

### Why one notation fits

- **Every layer is a graph already.** The schema is `ElementType` things (`req:5.kind`). A lens is graph data
  (`lens_is_saved_query`). The style is a graph (`style_is_a_graph`).
- **So each layer is things, links and brackets.** A kind is a thing. "Kind of" is a link. What a measure adds up is a
  property in brackets.
- **One reader, one set of rules.** The arrows, brackets, separators and run-on rules hold in every layer.
- **Structured, not sentences.** A sentence such as "Task is a kind of Work" is only a way in. It is turned into the
  notation, by code first and AI second, and shown before it is kept. The notation is what is stored. AI's lines
  follow the same rules in every layer, and carry the AI mark.

### How a line's layer is given

- **By its block.** Each block names its layer on its first line. Things is the default. The others are Kinds, Lists,
  Numbers, Questions, Story, Screen, Layout and Looks.
- **A line in the wrong block is offered a move.** A line that uses another block's built-in words, or a sentence that
  reads as another layer's, is shown with a move to that block. The offer creates the block if needed. It never moves
  anything by itself, is reachable by keyboard (`keyboard_reach`) and is announced (`problems_announced`).
- **Why not by the words alone.** The same name means different things in different layers. `Person {Kind}` declares a
  kind, and `Person {colour: blue}` gives it a look. The block says which is meant.
- **On a screen, each layer has a tab.** The tab names its layer and its block, and is reachable by keyboard
  (`keyboard_reach`). A tab appears only when its block exists or the person adds it. The presentation tabs are grouped.
- **Today's block roles fit.** A graph line already names `SCHEMA`, `STYLE`, `LAYOUT`, `BOARD` and `QUERY` roles
  (`packages/core/src/blocks.ts`). The new names extend those.

### Each layer's own words

No word is reserved. Each layer's built-in words are a vocabulary that ships with ThoughtKnot, as a source called
`tk` that is always on. The block picks its own vocabulary first, so `Lens` in a Questions block is the built-in one.
Elsewhere it is just a name. If a person defines a word of the same name, the clash is flagged, and `tk:Lens` says
which.

The words are one data file both readers share, and every example is tested against it.

- **Things.** Kind: DataSet. Properties: file, key, also. Its other kinds come from the Kinds block.
- **Kinds.** Kinds: Kind, LinkType, Property. Links: kind of, matches. Properties: from, to, back, direction, of,
  type, values, required, use.
- **Lists.** Kind: List. Properties: also, order, matches. The colon gives entries.
- **Numbers.** Kinds: Measure, Metric, Dimension, Calculated, Quantity, Column. Properties: sum, count, average, least,
  most, where, formula, unit, role, measure, of.
- **Questions.** Kinds: Lens, Question. Properties: show, where, by, path, mode, words, lens, sort, limit.
- **Story.** Kinds: Story, Step. Link: step. Properties: of, show, add, highlight, zoom.
- **Screen.** Kinds: Screen, Sketch. Properties: as, by, show, arrow.
- **Layout.** Kinds: Frame, Row, Column. Links: left of, above, near, far from. Properties: at, pinned, x, y, holds,
  layout, root, by, side.
- **Looks.** Properties: colour, shape, icon, line, weight, size, badge, theme.
- **Layout and Looks.** "the graph" is a built-in thing: the whole picture.
- **Sort.** `sort: most tasks` and `sort: least tasks` rank by a count. The word is part of the Questions vocabulary.

### Block names

Each block's first line names it, and names its format version, as `// graph: trip · Kinds · format 1`. The separator
may be `·` or `|`, so it can be typed. Only these names are taught. The old role words still read, so old notes do not
change. A name is matched in any case.

| Block     | First-line name | Names its graph          | Old name |
| --------- | --------------- | ------------------------ | -------- |
| Things    | none, default   | no                       | none     |
| Kinds     | Kinds           | no                       | SCHEMA   |
| Lists     | Lists           | no                       | new      |
| Numbers   | Numbers         | no                       | new      |
| Questions | Questions       | no                       | QUERY    |
| Story     | Story           | no                       | new      |
| Screen    | Screen          | no                       | new      |
| Layout    | Layout          | yes, `for <graph>`       | LAYOUT   |
| Looks     | Looks           | yes, `for <graph>`       | STYLE    |

The names TAXONOMY and MODEL were replaced by Lists and Numbers, and are never introduced.

**A block says its layer.** Asked for by the owner on 29 Nov 2026. A block's second line is a comment that names its layer and its job. For example, `// Kinds is the ontology: the kinds of thing, the link types and the properties.` The app
writes it, so a person or a model reading the block knows what it holds. Readers drop comments, so it never changes the
graph, and a model is told it is never an instruction. One table in `scripts/spec-to-notation.mjs` holds the sentences
until the grammar file does.

### Conditions

A condition, as in `where`, is written in the calculation language (`requirements/calc-language.md`), so a filter and a
calculated value read alike. Today that language holds only numbers. It gains conditions in plain words, with no quotes
needed, as decided above. Its limits stay, and it is still never run as code.

- **A fixed core.** Every phrase means one of `=`, `≠`, `<`, `≤`, `>`, `≥`, `within`, `contains`, `and`, `or`, `not`.
  Both readers work out only the core, so they agree.
- **`<>` and `!=` in a condition mean not equal.** A condition never holds a link, so they cannot be read as
  arrows. "is not" is the taught form.
- **Phrases are a list.** "is", "at most", "over", "part of" and "this month" ship in the shared grammar. A vault may
  add its own, in a file the note names by `use`.
- **A new phrase is offered a meaning.** Code looks for near matches, then the AI in use proposes, when AI is on and
  the person asks. Other meanings are shown, ranked. Nothing is kept until the person picks.
- **Then it is fixed.** A picked phrase is saved to the list, marked by its source: code, AI or person. The lines it
  would change are shown before it is saved. It reads the same way every time.
- **Guards.** One phrase has one meaning. A property name wins over a phrase. A phrase this vault does not know is
  shown as unknown, never read another way. A phrase from `tk` cannot be redefined.
- **A condition that cannot be read shows nothing.** The lens shows no things and gives the reason, never every thing.

The condition token table, in the grammar file:

| Typed form       | Core mark |
| ---------------- | --------- |
| `=`              | `=`       |
| `<>` and `!=`    | `≠`       |
| `<`              | `<`       |
| `<=`             | `≤`       |
| `>`              | `>`       |
| `>=`             | `≥`       |
| "at most"        | `≤`       |
| "at least"       | `≥`       |

The longest phrase wins for every phrase. The word `is` is only the condition word. A Numbers property that holds a
formula is `formula`.

### Names, phrases and limits

- **Name identity is in the grammar.** Two names are the same when they match after Unicode NFC, trimming, folding case,
  and treating runs of spaces and underscores as one space.
- **Phrases travel with the note.** Vault phrases live in a file the note names by `use`. A note read without them
  shows those lines unread, with the reason.
- **Sentence forms need a phrase.** `Alice works at Acme` reads only with a phrase from `tk` or a named source. `iso`
  must be named by `use`.
- **Limits stop a runaway note.** A SUBKIND_OF chain is at most 32 deep. Group nesting is at most 16, list depth 32 and
  a `use` chain 8. Each metric is worked out once per draw.
- **Over a limit, the rest still draws.** The item is refused with the reason. Line length stays unlimited. The cases
  go in the shared agreement file, so both readers run them.

### Sources and namespaces

Picked by the owner on 29 Nov 2026. A graph takes names from other sources by `use` lines, under **use_line**.

```
Kinds
use finance@1                         // a shared or shipped source, by version
use foaf = https://xmlns.com/foaf/0.1/  // a prefix for a standard; the address is a name only
Person matches foaf:Person            // a prefixed name, read only because foaf is named
```

- **Where it sits.** A `use` line sits in a Kinds or Lists block. It reaches every block of that graph, in every note.
- **The old schema is a use.** A schema named on a graph line, such as `decision@1`, is read as `use decision@1`. Old
  notes do not change.
- **`tk` is always used.** It ships with ThoughtKnot and cannot be redefined.
- **The graph's own name wins.** A name the graph declares beats the same name in any source.
- **A clash is a problem.** When two sources define one name, it is shown as a problem naming both. Neither types the
  name until it is written with a prefix, such as `finance:Person`.
- **A prefix needs a use.** `name:Word` with no space is a source term only when a `use` line names `name`. Two `use`
  lines that give one prefix are a problem.
- **Never fetched.** A source resolves only from the vault, the allowed places and the shipped schemas
  (**source_versioned**, **data_set_allowed_places**). A `use` chain is at most 8 deep (**notation_limits**).
- **Picked on screen.** The Kinds tab lists the graph's sources. Adding one offers the shipped and vault sources, and
  shows the `use` line before it is kept.
- **AI may propose one.** The card lists the graph's sources and the names each defines. A model may propose a `use`
  line, only for a source on hand. It is shown and accepted as any AI line, and marked. Any other is refused.
- **Exports keep prefixes.** OWL and SKOS exports write each prefix as a standard prefix line.

## Examples by layer

Every example of the plain notation, by layer and by presentation band, all in one notation. All are proposed and
none is built. The words after `//` say what each line means. In an example that spans layers, a line with only a
block's name starts that block's lines. Each example is a case in the readers' agreement file
(**notation_readers_agree**).

### The taught form of each job

Help, examples and tabs teach exactly one form for each job. Every other form still reads, and is marked "also read"
in the examples below. The help teaches this table, and a test enumerates it.

| Layer     | Job                  | Taught form                                            |
| --------- | -------------------- | ------------------------------------------------------ |
| Things    | a link               | `a -> b`                                               |
| Things    | a two-way link       | `a <-> b`                                              |
| Things    | no direction         | `a - b`, once **link_no_direction** is built           |
| Things    | a thing and its kind | `a is a Person with age: 42`                           |
| Things    | a group              | an outline under `Alice: works at`                     |
| Kinds     | a kind               | `Person is a Kind`                                     |
| Kinds     | a kind tree          | `Task -> Work : kind of`                               |
| Kinds     | a standard match     | `Person matches foaf:Person`                           |
| Lists     | entries              | `Priority: High, Medium, Low`                          |
| Lists     | entries under one    | `Asia: Japan, Turkey`                                  |
| Numbers   | a measure            | `total cost is a Measure with sum: cost, unit: GBP`    |
| Questions | a lens               | `urgent is a Lens with show: Task, where: priority is High` |
| Questions | a route              | indented lines under `works near is a Lens with show: Person` |
| Story     | steps                | numbered lines under `Onboarding: step`                |
| Screen    | a screen             | `list is a Screen with as: table, show: people`        |
| Layout    | a placement          | `a -> b : left of`                                     |
| Looks     | a look               | `late with colour: red, shape: diamond`                |

Asked by the owner on 30 Nov 2026: `is a`, `is an` and `with` are the taught forms for a kind and properties. The
bracket forms, as `a {Person, age: 42}`, are also read.

### Things: the knowledge graph

```
a                                          // a thing
Bob Smith                                  // a name with spaces: no quotes needed
"Smith, Bob"                               // quoted, since it holds a comma
"Coffee with milk"                         // quoted, since it holds with
a is a Person                              // a thing of a kind
a {Person}                                 // also read: the kind in a bracket
a is a Person and an Employee              // a thing of two kinds
a {Person} {Employee}                      // also read: a bracket each
{Person}:
  - Alice
  - Bob                                    // each is a Person
a is a Person with age: 42, city = Leeds   // a kind and properties
a {Person, age: 42, city = Leeds}          // also read: the kind and properties in a bracket
a (age: 42)                                // also read: round brackets
a [age: 42]                                // also read: square brackets
a with priority: High                      // a property whose value is a list entry
a -> b                                     // a link from a to b
a --> b      a => b      a → b             // also read: other arrows
a <-> b                                    // a two-way link
a <> b       a ↔ b                         // also read: other two-way arrows
a - b                                      // a link with no direction
a -> b : works at                          // a link with a type
a -> b {likelihood: 3}                     // a link with a property
a -> b : works at {since: 2021, contract: yes}  // a type and two properties
a -> b : works at with since: 2021         // a link's properties, in words
a -> b -> c                                // a chain: a to b, and b to c
a -> {b, c, d}                             // one to many
{b, c} -> d                                // many to one
a -> {
  (b -> c),
  (c -> d {sensitivity: 0.6, name: "test stuff"})
}                                          // a group, by braces
a: RELATES_TO
  - b -> c
  - c -> d {sensitivity: 0.6, name: "test stuff"} // the same group, by indent
Alice: works at
  - Acme
  - Beta                                   // Alice works at each
a -> b {
  likelihood: 3,
  source: survey
}                                          // runs on: the first line ended in {
a -> b : works at \
  {since: 2021}                            // runs on: the line ended in a backslash
a -> b; b -> c; c -> d                     // several on one line
sales is a DataSet with file: sales.csv, key: order id  // a data set, from an allowed place
Alice with also: Ali                       // another name for one thing
(a:Person {age: 42})                       // also read: GQL as now
gql: (b:Person {age: 30})                  // also read: GQL, marked
```

### Kinds: the ontology

In a Kinds block.

```
use finance@1                                           // take kinds from a shared source, by version
use foaf = https://xmlns.com/foaf/0.1/                  // names a source only; it is never fetched
Person is a Kind                                        // a kind
Company is a Kind
Task is a Kind
Task -> Work : kind of                                  // a kind tree
Employee -> Person : kind of
works at is a LinkType with from: Person, to: Company   // a link type and its ends
works at with back: employs                             // its reading the other way
married to is a LinkType with from: Person, to: Person, direction: both  // a two-way link type
knows is a LinkType with direction: none                // a link type with no direction
age is a Property with of: Person, type: number         // a property and its type
priority is a Property with of: Task, values: Priority  // values come from a list
due date is a Property with of: Task, required: yes     // a rule
Person matches foaf:Person                              // matched to a standard term
```

### Lists: the taxonomy

In a Lists block.

```
Priority is a List with order: fixed                    // a list in a set order
Priority: High, Medium, Low                             // its entries, on one line
Priority: [High, Medium, Low]                           // also read: the same, with brackets
Region is a List
Region: Europe, Asia                                    // the entries at the top
Europe: United Kingdom, France                          // entries under Europe
Asia: Japan, Turkey
Europe: Turkey                                          // one entry under two parents
United Kingdom with also: [UK, Britain]                 // other names for one entry
use iso@1                                               // names the source
Region matches iso:regions                              // an exact match to a standard list
Region:
  * Europe
    * United Kingdom
    * France
  * Asia
    * Japan                                             // also read: the same tree, by indent
```

### Numbers: the semantic model

In a Numbers block.

```
total cost is a Measure with sum: cost, unit: GBP       // a measure and its unit
head count is a Measure with count: Person              // a count
open cost is a Metric with measure: total cost, where: status is open  // a metric with a filter
cost per head is a Calculated with of: Person, formula: "total cost / head count"  // worked out from others
weight is a Quantity with of: Parcel, unit: kg          // a number with a unit
Region is a Dimension                                   // group by a list
city is a Dimension                                     // group by a property
amount is a Column with of: sales, role: measure        // a column's role: sales is a thing in the Things block
```

The data set itself stays a thing, in a Things block. See `sales` in the Things examples above.

### Questions: the semantic layer

In a Questions block.

```
people is a Lens with show: Person                      // things of a kind
urgent is a Lens with show: Task, where: priority is High  // a filter
late is a Lens with show: Task, where: overdue, mode: highlight  // a highlight, not a filter
cost by region is a Lens with show: open cost, by: Region  // a metric by a dimension
in Europe is a Lens with show: Task, where: region within Europe  // a part of a list, and what is under it
chain {Lens, path: a -> b -> c}                         // also read: a path, on one line
works near is a Lens with show: Person
  - Person -> Company -> City                           // a path, as taught: indented
My open work is a Lens with show: Task, where: status is open  // a saved lens, by its name
busiest is a Question with words: "Who is busiest this month?", lens: busiest lens  // by AI: claude-opus-5-5, 29 Nov 2026
busiest lens is a Lens with show: Person, sort: most tasks, where: due is this month
```

The person types the question and sees the lens in plain words, with a count of the things it finds. Then comes the
answer, and the person presses Keep. The lens line folds away only after Keep. A stored Question runs its accepted lens
every time, with no AI. "Ask AI again" sends the words only when the person presses it, shown first.

### Story: presentation

In a Story block.

```
Onboarding is a Story
Onboarding: step
  1. step 1
  2. step 2
  3. step 3                                             // numbered, so in a set order
step 1 is a Step with show: [a, b]
step 2 is a Step with add: c, highlight: a -> c         // on one line
step 3 is a Step with zoom: Team
step 4 is a Step with add: d
step 4 with highlight:
  - a -> d                                              // as taught: indented under a key with no value
```

### Screen: presentation

In a Screen block.

```
main is a Screen with as: board
overview is a Screen with as: graph
list is a Screen with as: table, show: people          // a screen shows a lens
schedule is a Screen with as: timeline, by: start
places is a Screen with as: map, by: city
note 1 {Sketch, arrow: a -> b}                          // also read: a freehand mark, on one line
note 2 is a Sketch
  - a -> b                                              // as taught: indented
```

### Layout: presentation

In a Layout block.

```
a -> b : left of                                        // beside
a -> b : above                                          // a placement word: above, below, left of
a -> b : near                                           // close together
a -> b : far from                                       // kept apart
a with at: top left, pinned: yes                        // fixed to a place
a with x: 120, y: 40                                    // fixed where it was dragged
row 1 is a Row with holds: [a, b, c]                    // a row
column 1 is a Column with holds: [a, b, c]              // a column
Team is a Frame with holds: [a, b, c]                   // a frame round them
Person with side: left                                  // sides by kind
Company with side: right
the graph with layout: tree, root: a                    // a whole-graph layout
the graph with layout: layers, by: Region               // bands by a list
the graph with layout: circle                           // a ring
the graph with layout: force                            // spread by their links
```

### Looks: presentation

In a Looks block.

```
Person with colour: blue                                // a kind's colour: its name also shows it
Task with shape: square                                 // a kind's shape
works at with line: dashed                              // a link type's line
late with colour: red, shape: diamond                   // a look by rule: it names a lens, and is more than colour
overdue with colour: red, badge: clock                  // a badge as the second sign
overdue with colour: red                                // colour only: drawn with a badge until a second sign is picked
High with weight: bold                                  // a list entry's look
a with size: large                                      // one thing's size
the graph with theme: Calm                              // a theme
```

### Sentences, as a way in

Each of these is typed as words, turned into the notation above and shown before it is kept. The sentence stays as
typed until the person accepts the notation. A line AI wrote ends with the mark, such as
`// by AI: claude-opus-5-5, 29 Nov 2026`.

```
Kinds
Task -> Work : kind of                                  // "Task is a kind of Work"

Lists
Priority: High, Medium, Low                             // "Priority is one of High, Medium, Low"

Numbers
total cost is a Measure with sum: cost                  // "total cost = sum of cost"

Questions
open by region is a Lens with show: Task, where: status is open, by: Region  // "show open tasks by region"

Layout
a -> b : left of                                        // "a left of b"

Looks
Person with colour: blue                                // "Person looks blue"
```

### Starter phrases by layer

Picked by the owner on 29 Nov 2026 for the spec. Each phrase maps to one mark of the notation. The layer and the
article decide which: "is a" gives a kind, but "is" in a condition compares. The longest phrase wins, and the phrase
picks the block.

```
Things
Alice is a Person                                       // the core notation itself: no phrase is needed
Alice with also: Ali                                    // "Alice is also known as Ali"
Alice -> Acme : works at                                // "Alice works at Acme"
Alice with age: 42                                      // "Alice's age is 42"
Alice <-> Bob : married to                              // "Alice and Bob are married"
Leeds - York : near                                     // "Leeds is near York"

Kinds
Manager -> Person : kind of                             // "A Manager is a kind of Person"
due date is a Property with of: Task, required: yes     // "Every Task has a due date"
works at is a LinkType with from: Person, to: Company   // "Works at goes from a Person to a Company"
Person matches foaf:Person                              // "A Person is the same as foaf:Person"

Lists
Europe: UK                                              // "UK is part of Europe"; also 'is in', 'belongs to'
Priority: High, Medium, Low                             // "Priority is one of High, Medium, Low"
UK with also: Britain                                   // "UK is also called Britain"
Priority is a List with order: fixed                    // "High comes before Medium"

Numbers
total cost is a Measure with sum: cost                  // "Total cost is the sum of cost"
{Measure, count: Task}                                  // "The number of tasks"
by: month                                               // "Cost per month"
{unit: GBP}                                             // "Cost is in pounds"

Questions
{Lens, show: Task, where: priority is High}             // "Show tasks where priority is high"
{Lens, show: Task, by: Region}                          // "Tasks by region"
{Lens, show: Person, sort: most tasks, limit: 5}        // "The top 5 busiest people"

Story
1. sign up                                              // "First sign up"
2. confirm                                              // "Then confirm"
{Step, highlight: Alice}                                // "Highlight Alice"

Screen
{Screen, as: table}                                     // "Show it as a table"

Layout
Alice -> Bob : above                                    // "Alice is above Bob"

Looks
late with colour: red, weight: bold                     // "Late tasks are red and bold"
```

Three marks are new to the core: sort, limit and a time grain such as "per month".

## Taking it into any app

Picked by the owner on 29 Nov 2026: a package of its own, with standard exports. It serves the owner's apps and
other people's alike.

- **One portable core.** The grammar, the agreement cases, the TypeScript reader and the Python reader. The core
  imports no Obsidian, browser page, file system or network module. Such code is host code.
- **Released as the library is.** The core is installable with npm and pip from the GitHub release, as
  `lib_github_release` says, and is never published to a registry. Any app can embed it and read a note to the same
  graph.
- **Standard exports from each layer.** Things go out as GQL, kinds as OWL and SHACL, and lists as SKOS. Numbers go out
  as a ThoughtKnot metric file, in JSON, with no standard. Questions, Story, Screen, Layout and Looks stay in the note
  format.
- **Each export says what it keeps and drops.** The list is in `graph-spec-formats.json` (`export_lossless`). Each has
  a matching import, and what it keeps reads back to the same canonical form (`spec_canonical_form`).
- **The `matches` export.** A kind's match exports as `rdfs:seeAlso`, with no inference. An entry's match exports as
  `skos:exactMatch`. A list's match records its source, as `dct:source`.
- **The hosts get thin.** Obsidian, VS Code, the web editor and iOS each add only their layer tabs on top of the core.
### The AI's answer

- **The shape of an AI's answer.** Picked the same day. A model is asked to answer in the notation. Its answer then
  drops into a note as a graph. Two things are generated from the grammar file, so they never drift:
  - **A notation card.** One page of rules and an example for each layer, given to a model as its prompt.
  - **A JSON Schema.** An object with a list of lines, each `{block, line}`, with the line given as notation text.
- **Notation first, JSON as a fallback.** Picked by the owner on 29 Nov 2026, as JSON from a model breaks easily. A
  model answers in plain notation, each block under its header line, as a note is. Only a model held to a JSON Schema
  answers in JSON, as the service then keeps the JSON well formed. One fence round a plain answer is taken away.
- **The draft card.** [semantic-layers.ai-card.md](semantic-layers.ai-card.md) is the card as a model would get it,
  with its schema in [semantic-layers.ai-answer.schema.json](semantic-layers.ai-answer.schema.json). It is written by
  hand until the generator is built, and a test holds the two together.
- **One answer shape.** Both forms are the notation lines, the one answer shape of `text_to_graph_one_contract`. A
  plain answer is read as a note is, and taking the strings is the whole step from JSON. There is no second reader.
- **Every answer is checked.** The readers read it under `line_to_gql_checked`. A failed answer may be retried once,
  inside the one confirmed send, before it is refused with the reason. What passes is shown first and marked as AI's.
- **Public is the owner's call.** The packages stay private until the owner makes them public and cuts a release.
- **Cost.** About 2 to 3 weeks after SL2a, with the AI card and schema, and about 1 week more for the checked answer.
  All estimates. Risk: low to medium. A service for AI agents can follow, built on the same core.

## Spec changes it would need

The spec words are in a draft PR, and follow this list. Names in bold are proposed. Each new requirement also carries a
**layer** property: ontology, taxonomy, knowledge graph, semantic model, semantic layer or presentation. If the spec's
checks refuse the extra property, it is left out and the draft PR says so.

### Questions to record

- **Q-31.** Which split: words, structure or screens. Answered by the owner on 29 Nov 2026: option C, after first
  picking B, staged.
- **Q-32.** Where the kind tree lives. Answered by the owner on 29 Nov 2026: the ontology, by SUBKIND_OF.
- **Q-33.** Whether presentation is a band of its own. Answered by the owner on 29 Nov 2026: yes, beside the stack.
- **Q-34.** Where calculated values and DataSet references are declared. Answered by the owner on 29 Nov 2026:
  calculated values in the Numbers block, data sets as things in the data block.
- **Q-35.** Whether the taxonomy aligns with SKOS. Answered by the owner on 29 Nov 2026: the SKOS shape for lists, with
  a loop of broader links shown as a problem.
- **Q-36.** Whether both readers read the plain notation directly, or convert it once. Answered by the owner on 29 Nov
  2026: directly.
- **Q-37.** How a line's layer is given: by its block, or by the shape of a sentence. Answered by the owner on 29 Nov
  2026: by its block.
- **Q-38.** What a group links to: the first thing of each item, or every thing in it. Answered by the owner on 29 Nov
  2026: the first thing.
- **Q-39.** How many presentation bands: one, two, or four. Answered by the owner on 29 Nov 2026: four.
- **Q-40.** Whether type nodes are knowledge graph data or ontology. Answered by the owner on 29 Nov 2026: knowledge
  graph data.

Q-30 is taken by PR 2451, so these start at Q-31.

### Rules to add

- **layers_named.** The spec names the five layers and presentation, and says which layer each rule serves.
- **layers_no_definition_loop.** A layer may name any other. A loop of definitions is a problem that shows the loop.
- **kind_tree.** Kinds may have more than one broader kind.
  - A kind may have one or more broader kinds by SUBKIND_OF links between kinds.
  - A thing of a narrower kind counts as each broader kind wherever a kind is asked for. It inherits the properties and
    link rules they declare.
  - Two inherited declarations that clash must be shown as a problem naming both. The kind's own declaration wins.
  - A loop of SUBKIND_OF links must be shown as a problem naming the loop. Its kinds inherit nothing through it.
  - The test covers several parents, a clash, a loop, and `show: Person` finding an Employee.
- **lists_block** (ES§77, must). A Lists block must hold lists. A list is a name with entries joined by broader links in
  the SKOS shape. An entry may sit under two parents. A loop of broader links must be shown as a problem naming the
  loop. A SKOS file with a loop must be read with that problem, never refused. Test **test_lists_block**, in
  test/lists-block.test.js. It replaces an earlier draft rule.
- **category_from_scheme.** A property may name a list. A value outside it is warned of, with the nearest entries.
  Nearest means spelling distance of at most 2 edits or a third of the length. Up to three entries are offered, in list
  order, and none if nothing is that close. The test adds a no-match case and a Python case.
### Rules to add: the model and looks

- **model_block.** A Numbers block holds calculated values, quantities, column mappings, metrics and dimensions, and
  names data sets. A DataSet is a thing in the Things block. The test covers calculated values, quantities, column
  mappings, metrics and dimensions, and that a move is never made by itself.
- **look_rule_checked.** A look must never change only colour.
  - A look that changes only colour, on anything other than a kind, must be warned of, with an offer to add a second
    sign.
  - Until one is picked, the look must be drawn with a badge, so it never changes only colour
    (rule_look_not_colour_alone).
  - The second signs are one list in the grammar file: shape, icon, line, weight and badge.
  - A kind's own colour is not warned of, because a kind is always also shown by its name (colour_never_alone).
  - The test covers a rule, a list entry, a link type and a single thing, plus the default badge.
### Rules to add: data and sources

- **source_versioned.** A `use` source is never fetched. Sources resolve only from the vault, the allowed folders, and
  the standard schemas shipped with ThoughtKnot. A web address in `use` is a name only. A version records a content
  fingerprint when first accepted, and a change under the same version is offered as a move (schema_version_moves). A
  bare name keeps the last accepted content and offers to pin it. The test adds "the same version changed".
- **use_line** (ES§27, must). A `use` line names a source, by version, or a prefix whose address is a name only.
  - It sits in a Kinds or Lists block and reaches every block of that graph, in every note.
  - A schema named on a graph line is read as a use of it. `tk` is always used and cannot be redefined.
  - The graph's own name wins. A name two sources define is a problem naming both until it is prefixed.
  - A prefix is a source term only when a `use` line names it. Two `use` lines giving one prefix are a problem.
  - A model may propose a `use` line only for a source on hand, accepted as any AI line. Planned test in
    packages/graph-spec/test/use-line.test.mjs and its Python twin.
- **data_set_allowed_places.** A named place must be an allowed one.
  - Any place a note names must resolve only inside the vault, not its config folder. Or it must resolve inside a folder
    or web address the person allowed on this device.
  - That covers a data set file, a shared Lists or Numbers file, a `use` source, an icon and a theme.
  - The allow-list is kept per device, outside the vault. It is never synced or shipped with a vault.
  - One core check takes the host's fully resolved real path and compares it segment by segment after Unicode
    normalising. Every host and the Python reader must use it. The path is resolved and read in one step.
  - A redirect that leaves an allowed address is refused. Anything else is refused with the reason, never echoing a real
    path from outside the vault.
  - Web data keeps `data_set_access`, https only.
  - The test adds a real symlink on a host, a synced allow-list, a redirect, `/data` against `/data-private`, Unicode
    forms, and a Python case.
### Rules to add: the notation

- **notation_read_directly.** Both readers must read the plain notation as typed, in every layer, and a line must take
  its layer from the block it sits in. A notation line must never be replaced by GQL. GQL is a view shown on request,
  and a GQL line already in a note still reads as GQL. The test runs through the shared cases in both readers.
### Rules to add: the core and AI output

- **notation_portable_core.** The core ships with standard exports.
  - The core is the grammar, the cases, the TypeScript reader and the Python reader. It imports no Obsidian, browser
    page, file system or network module.
  - It is released as `lib_github_release` says, installable with npm and pip from the GitHub release, never published
    to a registry.
  - The exports are Things to GQL, Kinds to OWL and SHACL, Lists to SKOS, and Numbers to a ThoughtKnot metric file in
    JSON. Questions, Story, Screen, Layout and Looks stay in the note format.
  - Each export lists what it keeps and drops in `graph-spec-formats.json` (export_lossless).
  - Each has a matching import that reads back to the same canonical form (spec_canonical_form).
### Rules to add: the AI's answer

- **notation_ai_output.** A model's answer must be in the notation and checked.
  - A notation card and a JSON Schema are generated from the grammar.
  - A model answers in the notation itself, as plain text, with each block under its header line, as a note is. No
    JSON is needed. One fence round the whole answer is taken away.
  - A model held to a JSON Schema may instead answer with an object holding a list of lines, each `{block, line}` as
    notation text. Taking the strings is the whole step from JSON to notation.
  - Both are the one answer shape of `text_to_graph_one_contract`: the notation lines.
  - Each answer is checked. It may be retried once, as part of the one confirmed send, inside its ceiling and recorded
    in the send log.
  - The retry carries only a fixed reason code and the model's own failed answer, never note text.
  - The test covers all five clauses, with one case for each block taken from the schema through both readers.
- **notation_readers_agree.** Both readers read every notation case to the same graph and problems before either ships
  it. Each case carries its expected graph and problems. A test pulls every example from this design and fails on one
  without a case. Generated and changed cases are added, as the grammar test does.
- **notation_taught_form.** Help teaches the table of jobs in this design, with exactly one form for each job. Every
  form reads, and a tidy is only on request. The test enumerates the table.
- **metric_named.** A metric is a named total, defined once, that a lens, a board, a filter and an AI ask for by name.
  A proposal that defines or changes a metric, measure or kind lists what names it before it is accepted. The test adds
  the AI caller.
### Rules to add: AI, tabs and the format

- **ai_mark_kept** (ES§77, must). AI's mark is a reserved trailing comment, in the one form `// by AI: <model>, <d Mon
  yyyy>`. Both readers keep it as provenance. Tidy and copy keep it, and a hand edit changes it to `// edited, from AI:
  <model>, <date>`. A many-line answer carries it on its first line. Exports carry it as a note, or list it as dropped.
  Test **test_ai_mark_kept**, in test/ai-mark-kept.test.js.
- **question_keeps_lens** (ES§77, must). A stored Question keeps its accepted lens and runs with AI off. Its words are
  sent only on "Ask AI again", shown first. The lens in plain words and the count of things it finds are shown before
  the answer. The lens folds only after Keep. A hand edit to the words or the lens marks the Question stale and changes
  its mark to edited. Planned test in test/question-keeps-lens.test.js.
- **line_wrong_block_offer** (ES§77, must). A line using another block's built-in words, or a sentence reading as another
  layer's, is offered a move to that block. The offer creates the block if needed and never moves anything by itself.
  It is reachable by keyboard (keyboard_reach) and announced (problems_announced). Planned test in
  test/line-wrong-block-offer.test.js.
- **layer_tab_labelled** (ES§77, must). Each layer's tab names its layer and its block, and is reachable by keyboard
  (keyboard_reach). A tab appears only when its block exists or the person adds it. The presentation tabs are grouped.
  Planned test in test/layer-tab-labelled.test.js.
### Rules to add: links, comments and limits

- **link_no_direction** (ES§77, must). A link with no direction, written `a - b`, is stored as one link with no
  direction. Every export lists it as kept or dropped. Until this rule is built, `a - b` is not a taught form. Planned
  test in test/link-no-direction.test.js.
- **comment_after_space** (ES§77, must). `//` starts a comment only at the start of a line or after a space. It is never
  a comment inside a quoted value or straight after a colon, so web addresses and `ni:///` hashes are safe. A GQL line
  may end with such a comment. Planned test in test/comment-after-space.test.js.
- **notation_format_named** (ES§27, must). A block in the plain notation must name its format version on its first line
  (format_version_named). `tk`, the phrase list, the notation card and the JSON Schema must carry the same version. An
  older reader must show a newer format plainly, never as broken lines. Planned test in
  test/notation-format-named.test.js.
- **notation_limits** (ES§77, must). A SUBKIND_OF chain is at most 32 deep. Group nesting is at most 16, list depth at
  most 32 and a `use` chain at most 8. Each metric is worked out once per draw. Over a limit, the item is refused with the
  reason and the rest still draws. These are first values, tuned in SL2a. The cases go in the shared agreement file.
  Planned test in test/notation-limits.test.js.
- **name_identity** (ES§77, must). Two names are the same thing when they match after Unicode NFC, trimming, folding
  case, and treating runs of spaces and underscores as one space. Planned test in test/name-identity.test.js.
- **graph spec §5.** A matching entry for the kind tree, and a new section for the layers.

### Rules to add: the owner's 30 Nov decisions

All ES§77, from the owner's decisions of 30 Nov 2026. Each has a planned test in test/ named for the rule with hyphens,
for example test/card-text-not-read.test.js.

- **crossover_card_block**, **card_text_not_read** (a prose sentence in a card is never read as a link),
  **card_look_rule**, **link_repeat_one**, **value_types_named**, **value_none_unknown**, **names_per_language** and
  **ai_mark_provenance** (must). They fix the grammar the SN1 readers lock in.
- **card_export_description**, **link_export_direction** and **statement_about_statement** (must). The export rules.
- **export_turtle_jsonld**, **export_canonical_form**, **addresses_base_iri**, **lists_skos_extras**,
  **numbers_additivity**, **numbers_units**, **numbers_time_grain**, **numbers_joins**, **numbers_model_notes**,
  **numbers_data_bindings**, **numbers_trust_marks** and **rename_kinds_storyline** (should). One for each item of
  Waves 46 to 50.

### The layer of each new rule

| Layer           | Rules                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Ontology        | **kind_tree**, **notation_limits**, **use_line**                                                                                        |
| Taxonomy        | **lists_block**, **category_from_scheme**                                                                                 |
| Knowledge graph | **name_identity**, **link_no_direction**, **comment_after_space**                                                         |
| Semantic model  | **model_block**, **metric_named**                                                                                         |
| Semantic layer  | **question_keeps_lens**, **ai_mark_kept**, **notation_ai_output**                                                         |
| Presentation    | **look_rule_checked**, **layer_tab_labelled**                                                                             |
| All layers      | **layers_named**, **layers_no_definition_loop**, **notation_read_directly**, **notation_format_named**, **line_wrong_block_offer**, **source_versioned**, **data_set_allowed_places**, **notation_portable_core**, **notation_readers_agree**, **notation_taught_form** |

### Rules to change

- `calc_in_schema`: "a kind's schema" becomes "the semantic model".
- `line_to_gql_offer`: a line neither reader can
  read gets an offer to rewrite it in the taught form of the plain notation for its block. GQL is only one form the
  offer may show on request.
- `line_to_gql_code`: the common shapes are rewritten into the taught notation form, not into GQL statements. It also
  drops the shapes that clash, and sends sentences to their own layer.
- `line_to_gql_ai` and `line_to_gql_checked`: cover every block (Things, Kinds, Lists, Numbers, Questions, Story,
  Screen, Layout, Looks). An accepted line carries the AI mark (ai_mark_kept), and the typed sentence stays until
  accepted. A failed answer may be retried once, as **notation_ai_output** says, before it is refused with the reason.
- `text_to_graph_checked`: the same one retry, before the answer is refused with the reason.
- `calc_measures_shared`: names the model as the one home.
- `data_set_reference`: the DataSet stays a thing in the data block, and the Numbers block names it.
- `ai_suggest_values`: a value is an entry from a list.
- `ai_never_draws`: an accepted AI line in Looks or Layout counts as a value a person applied.
- `board_to_graph`: the kind list comes from the ontology.
- `discover_group_by`: adds grouping by list level.
- Grammar case GN103, a comment after code: relaxed to the rule in comment_after_space.

### Waves

- **SL1, words.** Doc and spec words only. Wave 14, which is not held. About 2 days.
- **SL2a, notation.** Before structure, as a held wave 16a. The grammar, both readers and the agreement gate. It bumps
  the format version. About 3 to 4 weeks, plus 1 to 2 days for the gate.
- **SL2b, structure.** After the notation, as a held wave 16b, before wave 17. About 2 to 3 weeks.
- **SL3, layer tabs.** C is picked, so this follows wave 21.
- **SL4, any app.** The core released from GitHub, standard exports, and the AI card and schema. After SL2a. About 2 to
  3 weeks.
- **Total for option C.** About 11 to 16 weeks, as an estimate: 2 days, then 3 to 4 weeks, 2 to 3 weeks and 5 to 8. SL4
  adds 2 to 3.
- **Waves 46 to 50.** Added 30 Nov 2026 as held waves: exports, addresses, lists, numbers and renames. See "Planned
  into waves".
- **Note.** A new held wave after R2 keeps the 17 Oct 2026 rule that every wave after R2 is held.

## Not done, and assumed

- **Nothing built.** No code, spec or wave is changed by this design. The words stage so far is in this file only.
- **Home of design docs.** Other designs live in `wiki/`. This one is in `docs/design/` as asked. It can move.
- **Estimates are estimates.** They come from the sizes in `requirements/workstreams.json`, not a measurement.
- **Hogan's definition** is paraphrased from the paper's own summary.

## This bundle

| Member                                                | Role                                       |
| ----------------------------------------------------- | ------------------------------------------ |
| `docs/design/semantic-layers.md`                      | Source: the only file edited by hand       |
| `docs/design/semantic-layers.style.json`              | Sidecar: colours and fonts                 |
| `scripts/design-report.mjs`                           | Generator: `node scripts/design-report.mjs docs/design/semantic-layers.md` |
| `scripts/design-report-svg.mjs` | Generator: draws the two diagrams |
| `docs/design/semantic-layers.stack.svg`               | Derived: the stack                         |
| `docs/design/semantic-layers.map.svg`                 | Derived: the map                           |
| `docs/design/semantic-layers.report.html`             | Derived: the report, three views           |
| `docs/design/semantic-layers.section-77.md` | Derived: ES§77 in the notation, by `scripts/spec-to-notation.mjs --section 77` |
| `docs/design/semantic-layers.ai-card.md` | Draft: the notation card a model is given |
| `docs/design/semantic-layers.ai-answer.schema.json` | Draft: the JSON Schema of the model's answer |
