---
bundle: semantic-layers
bundle_role: source
status: option B picked, words stage under way
date: 29 Nov 2026
---

# Semantic layers design: ontology, taxonomy, knowledge graph, semantic model, semantic layer

A design for review. The owner, rogerbucks, asked on 29 Nov 2026 for these five to be split, and for a design first. The
owner picked option B, staged, the same day. Fourteen decisions are still open: six from the design, eight from a review. Nothing is built, and no spec rule is changed
yet.

The report, [semantic-layers.report.html](semantic-layers.report.html), is the way to read this. It links every rule
and file named here. This file is its source.

![The five layers, bottom to top, with what each holds and how far ThoughtKnot has it](semantic-layers.stack.svg)

![Each layer mapped to what ThoughtKnot has today and where it lives](semantic-layers.map.svg)

## The short answer

- **Split it in two steps.** First the words, now. Then a home in the format for the two layers that have none yet:
  taxonomy and the semantic model. No new screens: each layer is a view of the same note.
- **Three layers exist already, under other names.** The schema is the ontology. The data blocks are the knowledge
  graph. Lenses, queries and views are the semantic layer.
- **Two are missing or mixed in.** There is no taxonomy. The semantic model is half built and lives inside the schema
  and the data blocks.
- **The controller's proposal mostly holds.** Two changes: the kind tree belongs in the ontology, not the taxonomy. And
  looks, layout, themes and boards are a sixth band, presentation, beside the semantic layer, not inside it.
- **Picked: option B, staged.** The owner chose it on 29 Nov 2026. Words first, about 2 days. Structure for taxonomy
  and the model next, before waves 17, 19 and 33 are built, about 2 to 3 weeks. All estimates.
- **Six decisions from the design are still open.** Where they matter, this design uses its own proposal, marked provisional.
- **A review against the original aims** adds a plain notation, where a sentence's shape gives its layer. It splits
  presentation into four bands, and adds eight more open decisions.

## The map

The diagrams above are drawn from this table. The state is `built`, `partial` or `missing`.

| Layer           | Holds                                                         | Today                                                                                        | Lives in                                                                                | State   |
| --------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------- |
| Semantic layer  | Lenses, saved queries, views, filters, AI and MCP access      | `lens_is_saved_query`, `views_in_the_note`, `discover_ask_plain`, `ai_systems_query`         | QUERY blocks, Lens things, view presets                                                 | built   |
| Semantic model  | Measures, calculated values, dimensions, data set bindings    | `calc_in_schema`, `calc_measures_shared`, `data_set_reference`, `packages/core/src/measures.ts` | Inside the schema, DataSet things in data blocks, mapping files                       | partial |
| Knowledge graph | Things, links, properties, certainty, provenance              | `text_is_the_store`, `type_instance_split`, `same_as_across_graphs`, `context_named`         | Data blocks, the mesh index (derived)                                                   | built   |
| Taxonomy        | Category trees: concepts, broader and narrower                | None authored. Views only: `level_layout`, `own_levels`                                      | Nowhere                                                                                 | missing |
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

The vocabulary of a graph: its kinds, link types and properties, what each means, and the rules they keep. As OWL and
RDFS use the word.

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
- **No category values.** Those are taxonomy.
- **No looks.** Colours stay in the style graph (`style_is_a_graph`).

### Where it lives

As now: an `ElementType` in the data block, a block whose graph line says `SCHEMA`, the vault schema or a standard
schema. The kind tree would be one new link, **SUBKIND_OF**, between two `ElementType` things.

## Layer 2: the taxonomy

### Definition

Controlled lists of categories, each a tree of concepts joined by broader and narrower. As SKOS uses the word.

### Today

- **Nothing authored.** A category is a plain property value, typed freely.
- **Groupings exist, but are views.** Levels of detail are found by clustering (`level_layout`, `level_colours`).
  A person can group by a property (`own_levels`). Lens buckets are exclusive groups (`req:15.exclusive`). All are
  derived or saved queries, not authored categories.
- **AI suggests categories** (`ai_suggest_values`), held in wave 19. It has no list to choose from.

### Gaps

- **No concept scheme.** No place to say Europe holds the United Kingdom, or that "High" and "Medium" are the only
  priorities.
- **No check of values.** A typo in a category is a new category.
- **No drill-down.** Filters, totals and cubes cannot roll up from country to region.

### Boundaries

- **A concept is not a kind.** It never types a thing. A thing names a concept as a property value.
- **A concept is not a thing.** Knowledge about the United Kingdom goes in the knowledge graph. The taxonomy holds only
  the name, its place in the tree and its synonyms.
- **No cycles.** Broader never loops back.
- **Found levels stay views.** A person may save a found level as a taxonomy, by a reviewed change. It is never written
  by itself.

### Where it lives

A new block role, **TAXONOMY**, in the note or a shared file, so several graphs share one list. It holds **Concept**
things joined by **BROADER**, each aligned with `skos:broader` through `req:5.aligns-with`. A property in the ontology
names the scheme its values come from.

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
- **No check that it keeps to its layer.** A Concept or a Measure written as a thing would read as data today.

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
- **Dimensions are only columns.** A dimension cannot name a taxonomy, so a cube cannot roll up by it.

### Boundaries

- **It never holds data.** It points at data (`data_set_reference`) and works values out each time (`calc_by_tools`).
- **It never writes into the knowledge graph.** A kept value is a proved cache (`req:11.cache-proved`).
- **It names only kinds, properties and concepts below it.** No lens, no look.

### Where it lives

A new block role, **MODEL**, beside the data block, or a shared file. It holds `Calculated`, `Quantity`, `DataSet`,
the mapping, and two new things: **Metric** (a named total with its filter) and **Dimension** (a property or a
taxonomy to group by).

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
- **Boards.** A board is a surface. Its items become knowledge graph things only when decomposed (`board_to_graph`).

### Four bands

Proposed in the review on 29 Nov 2026, and provisional. Presentation holds four different jobs, so it splits into four
bands. Each band reads only the band below it, and Look reads the semantic layer's lenses.

- **Story.** An ordered walk through a graph: paths and steps. Today it is the spec's section on views and paths. A
  person would type `step 1: show a, b`.
- **Surface.** Which picture is shown: a graph, a board, a table, a timeline or a sketch. Today: `board_is_text` and
  the spec's diagram types. A person would type `show as board`.
- **Layout.** Where each thing sits. Today: `layout_block`. A person would type `a left of b`.
- **Look.** Colour, shape, icon and theme, set by rule. Today: `style_is_a_graph`, `theme_graph`, `rule_look_when` and
  `level_colours`. A person would type `Person looks blue`.

### Why four

- **One question each.** "Make it blue" is a look. "Put it on the left" is a layout. Today both sit in one band.
- **Nothing reaches up.** A story may change the surface, but a look never moves a thing.
- **The same split elsewhere.** The grammar of graphics behind Vega-Lite and ggplot2 keeps marks, looks, position and
  layout apart.
- **The screen stays simple.** The Looks filter gains four everyday choices, not four screens.
- **Not certain.** Look and Layout are already separate blocks, so that split is sure. Story is a guess: it may sit
  better in the semantic layer, as a saved walk through lenses.

## How the layers depend on each other

Each layer names only the layers below it. Nothing points up.

- **Ontology** depends on nothing.
- **Taxonomy** depends on the ontology only for the property that names a scheme.
- **Knowledge graph** uses kinds from the ontology and values from the taxonomy.
- **Semantic model** totals properties of the knowledge graph and data sets, and groups by taxonomy concepts.
- **Semantic layer** asks for metrics, kinds and concepts by name.
- **Presentation** reads any layer, and nothing reads it.

A check would refuse an upward reference, as `layers_checked` does for the code's own layers.

## Effect on work in flight

### Wave 21: whiteboard board and graph (B1, B2)

- **Small.** A board is presentation, and `board_is_text` is unchanged.
- **One change.** When an item becomes a thing (`board_to_graph`), the kind list comes from the ontology. A new kind is
  offered as an ontology change, kept apart from the new thing.
- **Frames could become categories later.** A frame of stickies maps well onto a taxonomy concept. That is new work,
  not in wave 21.

### Wave 33: data tables and cubes (E1, CN2, DF1)

- **The biggest effect.** `DataSet` things and mappings move from the data block to the MODEL block. Connector-made
  things stay in the knowledge graph.
- **Cubes gain drill-down.** A dimension may name a taxonomy, so totals roll up.
- **No reversal.** The picked design (`wiki/Data-tables-design.md`, B and C, 6 Nov 2026) holds. Only its home changes.
- **Timing.** Decide the MODEL block before E1 is built further, or its references move twice.

### Line to GQL (PR 2451)

- **Little effect.** It writes knowledge graph statements only, and reuses the graph's kinds and link types.
- **One question.** A line such as "Europe > United Kingdom", or "Task is a kind of Work", is taxonomy or ontology.
  It should not land in a data block. Today it is not one of its shapes, so nothing breaks.
- **`RELATES_TO`.** The link type an unlabelled arrow gets is an ontology choice. In a locked graph it is warned of as
  GN716 unless declared.

### Other waves

- **Wave 16 (rules and looks).** Unchanged; looks are presentation and read lenses.
- **Wave 17 (calculated values).** `calc_in_schema` moves its home to the model. Decide before it is built.
- **Wave 19 (AI categories).** Gains a list to choose from. The AI suggests a concept, not free text.
- **Wave 20 (discovery).** `discover_group_by` gains grouping by taxonomy level.
- **Wave 24 (text to graph).** An AI's new kinds go in as ontology changes, apart from its things.
- **Waves 30 to 32 (graph spec).** The five terms go into the glossary (GS6). New block roles are a format change, under
  GS2's versioning.

## Options for the split

### Option A: words only

Name the five layers in the spec and the glossary, and say which existing rule belongs to which. No format change.

- **Pros.** Fast and safe. Shared words for every later design.
- **Cons.** Taxonomy stays missing. The model stays mixed into the schema. Waves 17, 19 and 33 build on the mix.
- **Estimates.** Cost: about 2 days. Risk: low. Time: this week.

### Option B: separate structure (recommended, staged)

Option A, then a home in the format for each layer: SUBKIND_OF in the ontology, a TAXONOMY block, a MODEL block, and a
reader check that no layer points up.

- **Pros.** Each layer is checked on its own. Taxonomy and metrics exist. Wave 33 lands in its final home.
- **Cons.** A format change: both readers, the grammar, problem codes and parity cases. Existing `Calculated` things
  need a move, offered as a reviewed change.
- **Estimates.** Cost: about 2 to 3 weeks after A. Risk: medium, mostly reader parity. Time: before wave 17.

### Option C: separate screens

Option B, plus a screen for each layer: an ontology editor, a taxonomy tree, a metric builder, beside the graph and
the board.

- **Pros.** Each layer is easy to see and edit on its own.
- **Cons.** Every host needs each screen: Obsidian, the app, the phone, VS Code and the web. More places to get lost,
  against principle 8 of the ethos. Delays every held wave.
- **Estimates.** Cost: about 5 to 8 weeks after B. Risk: high. Time: after R2 and wave 21.

### Recommendation

**Picked by the owner on 29 Nov 2026: option B, staged.** It was the recommendation (fairly sure). Do A now. Do B's taxonomy and MODEL block before waves 17, 19 and 33. Show each
layer as a view of the same note, a filter or a lens, not a screen of its own. Revisit C after people use B.

## Decisions for the owner

### Decided

- **Which option: B, staged.** Picked by the owner on 29 Nov 2026. Words now (SL1). The TAXONOMY and MODEL blocks come
  later, before waves 17, 19 and 33.

### Still open

Until each is decided, this design uses its own proposal, marked provisional.

- **Open: the kind tree.** In the ontology, as recommended, or in the taxonomy, as first proposed. Provisional: the
  ontology, by SUBKIND_OF.
- **Open: presentation.** A sixth band beside the stack, as recommended, or part of the semantic layer. Provisional: a
  band of its own.
- **Open: where calculated values are declared.** Moved to the MODEL block, or left in the schema. Provisional: the
  semantic model's layer, home not moved yet.
- **Open: where DataSet references live.** The MODEL block, or the data block as now. Provisional: the semantic model's
  layer, home not moved yet.
- **Open: type nodes.** Confirmed as knowledge graph data, not ontology. Provisional: knowledge graph data.
- **Open: SKOS.** Whether the taxonomy aligns with SKOS by name. Provisional: it does, by `req:5.aligns-with`.

### Open from the review

- **Open: the notation.** Convert once, keep the words beside, or read the plain notation directly. Provisional: read
  it directly.
- **Open: layer by shape.** A sentence's shape gives its layer, or a block does. Provisional: its shape.
- **Open: a link with no direction.** Allowed in the format or not. Provisional: allowed.
- **Open: a two-way link.** One link marked two way, or two links. Provisional: one link.
- **Open: what a group links to.** The first thing of each item, or every thing in it. Provisional: the first thing.
- **Open: presentation bands.** One band, two, or four: Story, Surface, Layout and Look. Provisional: four.
- **Open: a bare word in a bracket.** Looked up in the layers, always a kind, or always a tag. Provisional: looked up.
- **Open: the namespace mark.** A slash, a dot or a colon. Provisional: a slash.

## The words stage

This is SL1, the first step of option B: words only, no format change. It names the layers and says which layer each
rule serves.

### Done in this design

- **Glossary sentences, drafted.** One plain sentence for each layer, below.
- **Rules by layer.** Every rule this design cites, put in one layer, below.
- **Open decisions marked.** Each piece that rests on one is marked provisional.

### Glossary sentences

- **Ontology.** The kinds, link types and properties a graph may use, what each means, and the rules they keep.
- **Taxonomy.** A controlled list of categories, each a tree of concepts joined by broader and narrower.
- **Knowledge graph.** The things a graph is about, the links between them and their properties, as the data blocks
  hold them.
- **Semantic model.** The numbers defined once over a graph and its data sets: measures, calculated values and the
  dimensions to group them by.
- **Semantic layer.** The saved queries, views and governed access through which people, tools and AI ask a graph.
- **Presentation (provisional, on presentation).** How a graph is shown: looks, layout, themes and boards, kept apart
  from what it says.

### Rules by layer

- **Ontology.** `req:5.graphmeta`, `req:5.kind`, `req:5.name`, `req:5.reading`, `req:5.reverse-name`,
  `req:5.aligns-with`, `req:5.dublin-core`, `req:5.draft`, `req:5.marker`, `standard_schemas`,
  `schema_version_moves`, `schema_named_found`, `axioms_listed`.
- **Taxonomy.** None yet. The groupings that look like one are views, in the semantic layer.
- **Knowledge graph.** `text_is_the_store`, `edits_are_text`, `mesh_one_format`, `mesh_index_rebuilds`,
  `same_as_across_graphs`, `context_named`, `context_no_leak`, `certainty_drawn`, `req:8.two-times`,
  `connector_derived_kept_apart`.
- **Knowledge graph (provisional, on type nodes).** `type_instance_split`, `instance_inherits_type`.
- **Semantic model.** `calc_engines_agree`, `calc_by_tools`, `req:11.cache-proved`.
- **Semantic model (provisional, on calculated values and DataSet references).** `calc_in_schema`,
  `calc_measures_shared`, `data_set_reference`.
- **Semantic layer.** `lens_is_saved_query`, `lens_library`, `views_in_the_note`, `discover_ask_plain`,
  `discover_group_by`, `ai_query_highlight`, `ai_query_stale`, `ai_systems_query`, `ai_suggest_values`,
  `ai_never_draws`, `type_suggestion_bundle`, `level_layout`, `own_levels`, `req:15.exclusive`.
- **Presentation (provisional, on presentation).** `style_is_a_graph`, `layout_block`, `theme_graph`, `board_is_text`,
  `board_to_graph`, `rule_look_when`, `level_colours`.

### Waiting

- **The spec words.** The Questions and the layers_named rule go in `requirements/editor-requirements.md`. This work
  does not edit that file by hand, so the route is asked of the controller.
- **The glossary file.** A term in `requirements/graph-spec-glossary.json` must be used by a graph spec rule
  (`test/graph-spec-glossary.test.js`). No rule uses the five words yet, so the terms wait for one.
- **Not started.** The TAXONOMY and MODEL blocks, and SUBKIND_OF. They come before waves 17, 19 and 33.

## Review against the original aims

The owner asked for this on 29 Nov 2026. Two aims came first: simple words for showing relationships, and a simple
screen for people who are not technical. This checks the design against both.

### What breaks today

- **The simple words are kept only once.** Line to GQL (`line_to_gql_code`) turns a loose line into GQL. The person's
  own words are then gone, and GQL is what they read from then on.
- **Shapes are missing.** No two-way link, no link without a direction, no chain, no group, and no properties after a
  link.
- **Brackets clash.** Today `A (Person)` gives a kind, but the owner's `a (x:5)` gives a property. Both can hold: one
  word is a kind, and a key with a value is a property.
- **This design adds words to learn.** A TAXONOMY block and a MODEL block mean choosing a block for each line. That
  works against a simple screen.

### The plain notation

Proposed, nothing built. Each line means the same as the GQL it stands for.

```
a -> b                          a link from a to b
a <-> b      a <> b             a two-way link
a - b        a -- b             a link with no direction
a {x = 5}    a (x: 5)           a thing with x set to 5
a : Person {x: 5}               a thing of a kind, with a property
a -> b {likelihood: 3}          a link with a property
a -> b : likes {likelihood: 3}  a link of a type, with a property
a -> b -> c                     a chain: a to b, and b to c
a -> {b, c, d}                  one to many
{a, b} -> c                     many to one

a -> {
  (b -> c),
  (c -> d {sensitivity: 0.6, name: "test stuff"})
}

a ->
  b -> c
  c -> d {sensitivity: 0.6, name: test stuff}
```

The last two say the same: a group by braces, then by indent.

### Rules that keep it flexible

- **Name first, then its kind, then its properties.** What describes a thing or a link comes after it, as the owner
  asked.
- **Any separator.** A comma, a semicolon, a new line or a tab each end an item. Two in a row count as one, and a
  trailing one is fine.
- **Any bracket for properties.** Curly, round and square brackets all hold properties when they hold a key and a
  value. A bracket that holds an arrow is a group instead.
- **A colon and an equals sign mean the same** inside properties.
- **Quotes only when needed.** A value runs to the next separator or bracket. Quote it only when it holds one.
- **Spaces decide the dash.** With spaces round it, `a - b` is a link. With none, `well-being` is one name.
- **Arrows in any style.** Each of `->`, `-->`, `=>` and `→` is one way. Each of `<->`, `<>` and `↔` is two way.
- **Groups by braces or by indent,** and either may nest.
- **A group links to the first thing of each item.** In the group above, a links to b and to c.
- **Nothing is lost.** A line that cannot be read stays as typed. It is marked, with a suggestion in plain words.

### Brackets, types and names

Asked by the owner on 29 Nov 2026. Provisional.

- **A bare word in a bracket is looked up.** A known kind gives the thing its kind. A known category gives a category
  value. An unknown word is offered as a new kind, never added by itself.
- **A thing may have several kinds,** as in `a {Person, Employee}`. The format allows it already.
- **A link has one type.** Its type is its verb, and two verbs are two links. More goes in as properties or categories.
- **A bracket after a name holds data.** A bracket that starts a line is GQL, as now, so old notes read the same.
- **A line runs on by itself** when it ends in an open bracket, an arrow or a comma. A backslash at the end forces it.
- **Namespaces stay hidden.** A note names its sources once, as `use finance`. On a clash, write finance/Account.
- **Standard terms keep their colon,** as `skos:broader`, but only where a kind or link type is matched to one.

### How the layers make it simple

The person never picks a layer. The shape of a sentence says which layer it belongs to.

- **Things:** `a -> b {likelihood: 3}`. The knowledge graph.
- **Kinds:** `Task is a kind of Work`, or `likes goes from Person to Person`. The ontology.
- **Lists:** `Europe > United Kingdom`, or `Priority is one of High, Medium, Low`. The taxonomy.
- **Numbers:** `total cost = sum of cost`. The semantic model.
- **Questions:** `show open tasks by region`. The semantic layer.
- **Looks:** `Person looks blue`. Presentation.

The screen stays one note. A filter has six everyday names: Things, Kinds, Lists, Numbers, Questions and Looks. Picking
one dims the rest. The technical names stay in the spec and the tools.

### What it changes in this design

- **Layer by shape, not by block.** This replaces the TAXONOMY and MODEL blocks as the way in. A block may still group
  lines, but nobody has to use one. Provisional: it revises where layers 2 and 4 live.
- **The words stay the store.** Both readers read the plain notation as typed. GQL becomes a view, shown on request.
  This keeps `text_is_the_store`, with the typed text as the store.
- **Two link forms need the format.** A two-way link could be one link whose type the ontology marks as two way. A link
  with no direction has no GQL form today, so it needs a graph spec change.

### Options for the notation

- **Option 1, convert once, as now.** Cost: none. Risk: low. The first aim stays broken, because people read GQL after
  the first edit.
- **Option 2, convert and keep the words beside the GQL.** Cost: about 1 week. Risk: medium. Two copies of each line
  can drift apart, against the one store.
- **Option 3, both readers read the plain notation (recommended).** Cost: about 3 to 4 weeks. Risk: medium to high,
  mostly reader parity and ambiguous lines. Time: a grammar with examples first, about 3 days, then each reader.

All costs are estimates. **Recommendation: option 3, staged** (fairly sure). It is the only one that keeps the person's
words as the thing they read.

## Examples by layer

Every example of the plain notation, by layer and by presentation band. All are proposed and none is built. The words
after `//` say what each line means.

### Things: the knowledge graph

```
a                                          // a thing
"Bob Smith"                                // a name with spaces, quoted
a {Person}                                 // a thing of a kind
a {Person, Employee}                       // a thing of two kinds
a {Person, age: 42, city = Leeds}          // a kind and properties
a (age: 42)                                // round brackets work the same
a [age: 42]                                // and square ones
a {High}                                   // a category value from a list
a -> b                                     // a link from a to b
a --> b      a => b      a → b             // the same, other arrows
a <-> b      a <> b      a ↔ b             // a two-way link
a - b        a -- b                        // a link with no direction
a -> b : works at                          // a link with a type
a -> b {likelihood: 3}                     // a link with a property
a -> b : works at {since: 2021, Contract}  // a type, a property and a category
a -> b -> c                                // a chain: a to b, and b to c
a -> {b, c, d}                             // one to many
{a, b} -> c                                // many to one
a -> {
  (b -> c),
  (c -> d {sensitivity: 0.6, name: "test stuff"})
}                                          // a group, by braces
a ->
  b -> c
  c -> d {sensitivity: 0.6}                // the same group, by indent
a -> b {likelihood: 3,
        source: survey}                    // runs on: the line ended in a comma
a -> b : works at \
  {since: 2021}                            // runs on: the line ended in a backslash
a -> b; b -> c; c -> d                     // several on one line
(a:Person {age: 42})                       // GQL as now, still read
```

### Kinds: the ontology

```
Person is a kind                           // a kind
Task is a kind of Work                     // a kind tree
Employee is a kind of Person
works at goes from Person to Company       // a link type and its ends
works at reads back as employs             // its reading the other way
married to goes both ways                  // a two-way link type
knows has no direction                     // a link type with no direction
Person has age: number                     // a property and its type
Task has priority from Priority            // values come from a list
Task must have a due date                  // a rule
Person matches foaf:Person                 // matched to a standard term
use finance                                // take kinds from a shared source
finance/Account                            // a name from it, on a clash
```

### Lists: the taxonomy

```
Priority is one of High, Medium, Low       // a flat list
Europe > United Kingdom > England          // a tree, broad to narrow
Europe > {France, Germany, United Kingdom} // one broad, many narrow
UK also called United Kingdom, Britain     // other names for one entry
Region is a list of
  Europe
    United Kingdom
    France
  Asia
    Japan                                  // a tree by indent
Region matches skos:ConceptScheme          // matched to SKOS
```

### Numbers: the semantic model

```
total cost = sum of cost                     // a measure
head count = count of Person                 // a count
open cost = sum of cost where status is open // a metric with a filter
cost per head = total cost / head count      // worked out from others
cost is in pounds                            // a unit
group by Region                              // a dimension from a list
group by city                                // a dimension from a property
sales come from sales.csv, key order id      // a data set and its key
sales column amount is a measure             // a column's role
```

### Questions: the semantic layer

```
show Person                                  // things of a kind
show Task where priority is High             // a filter
highlight Task where overdue                 // a highlight, not a filter
show open cost by Region                     // a metric by a dimension
show Region > Europe                         // a part of a list, and what is under it
find a -> b -> c                             // a path
find who works at Acme                       // plain words, read by code
ask: who is busiest this month?              // plain words to an AI, shown first
save as My open work                         // a saved lens
```

### Story: presentation

```
step 1: show a, b                            // a step
step 2: add c, highlight a -> c
step 3: zoom to Team
path Onboarding: a -> b -> c                 // a named path to walk
```

### Surface: presentation

```
show as graph
show as board
show as table
show as timeline by start
show as map by city
sketch arrow from a to b                     // a freehand mark
```

### Layout: presentation

```
a left of b                                  // beside
a above b                                    // above or below
a near b                                     // close together
a far from b                                 // kept apart
pin a top left                               // fixed to a place
keep a where it is                           // fixed where it was dragged
a, b, c in a row                             // a row
a, b, c in a column                          // a column
a, b, c in a circle                          // a ring
group a, b, c as Team                        // a frame round them
Person on the left, Company on the right     // sides by kind
layout as tree from a                        // a whole-graph layout
layout as layers by Region                   // bands by a list
layout as circle
layout as force                              // spread by their links
```

### Look: presentation

```
Person looks blue                            // a kind's colour
Task looks like a square                     // a kind's shape
works at looks dashed                        // a link type's line
Task where overdue looks red                 // a look by rule
High looks bold                              // a category's look
a looks large                                // one thing's size
use theme Calm                               // a theme
```

## Spec changes it would need

A list only. None is applied. Names in bold are proposed.

### Questions to record

- **Q-31.** Which split: words, structure or screens. Answered by the owner on 29 Nov 2026: option B, staged.
- **Q-32.** Where the kind tree lives.
- **Q-33.** Whether presentation is a band of its own.
- **Q-34.** Where calculated values and DataSet references are declared.
- **Q-35.** Whether the taxonomy aligns with SKOS.

Q-30 is taken by PR 2451, so these start at Q-31.

### Rules to add

- **layers_named.** The spec names the five layers and presentation, and says which layer each rule serves.
- **layers_refer_down.** A statement names only its own layer or those below; an upward one is a problem with a fix.
- **kind_tree.** A kind may be a narrower kind of another by SUBKIND_OF, inheriting what it declares, with no loops.
- **taxonomy_block.** A TAXONOMY block holds Concept things joined by BROADER, with no loops, shared like a schema.
- **category_from_scheme.** A property may name a scheme; a value outside it is warned of, with the nearest concept.
- **model_block.** A MODEL block holds calculated values, quantities, data sets, mappings, metrics and dimensions.
- **metric_named.** A metric is a named total, defined once, that a lens, a board, a filter and an AI ask for by name.
- **graph spec §5.** A matching entry for the kind tree, and a new section for the layers.

### Rules to change

- `calc_in_schema`: "a kind's schema" becomes "the semantic model".
- `calc_measures_shared`: names the model as the one home.
- `data_set_reference`: the reference lives in the model.
- `ai_suggest_values`: a category is a concept from a scheme.
- `board_to_graph`: the kind list comes from the ontology.
- `discover_group_by`: adds grouping by taxonomy level.

### Waves

- **SL1, words.** Doc and spec words only. Wave 14, which is not held. About 2 days.
- **SL2, structure.** Before wave 17, as a held wave 16a. About 2 to 3 weeks.
- **SL3, screens.** Only if C is picked. After wave 21.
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
