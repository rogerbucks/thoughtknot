---
title: Knowledge-Modeling Codebase Audit & Modular Spec Split Proposal
status: audit-and-proposal
issue: '#3153'
baseline_commit: '9dd15ce49^'
active_commit: fdf85b723
scope: docs-only (no runtime code changes)
---

# Knowledge-Modeling Codebase Audit & Modular Spec Split Proposal

This document audits the active **ThoughtKnot** codebase (`packages/thoughtknot/` on `origin/main` at `fdf85b723`) against **topology, ontology, glossary**, and the wider family of knowledge-organization and graph-structure terms. It follows a **spec-first baseline**: the pre-streamline blueprint at `9dd15ce49^` (`docs/design/semantic-layers.md` and its companion files, `packages/core`, `packages/graph-spec`, `requirements/graph-spec-glossary.json`, and `packages/research`) is treated as the target design.

> Historical naming note: prior to PR `#3177`, the active package lived at `packages/studio`. References to `packages/studio` in issue `#3153` and pre-streamline commits map directly to `packages/thoughtknot`. All active guidance below uses the canonical name **ThoughtKnot**.

> Historical audit note: this audit records baseline `fdf85b723`. Subsequent remediation updates shipped the declarative
> Type & Field Registry (47 collections, 16 live Mission stores r/w), `glossary` read/write parity in
> `ALLOWED_READ_COLLECTIONS` and `APP_WRITABLE_COLLECTIONS`, and migrations `003_nodes_fts_integrity.sql` and
> `004_scale_indexes.sql`.

> Scope boundary: this is an audit and design proposal only. No runtime code, database schemas, or follow-up issues are modified or created by this document.

## Executive Summary

- **Strong foundation on storage, provenance, and basic querying:** ThoughtKnot's SQLCipher 4 core (`nodes`, `edges`, `placements`, `snapshots`, `spans`, `revisions`, `datasets`, `node_tags`) already enforces closed-world row validation, human-gated trust promotion (`not checked` -> `my link` -> `official`), RFC 8785 canonical digests, declarative queries (`guard_v1` / `kv_v1`), 0–3 hop Focus Filter traversal (`#3117`), system-wide tags (`#3116`), parameterized search (`#3118`), and non-destructive Research Groupings (`#3119`).
- **Major drift on vocabulary, taxonomy, and formal ontology rules:** The rich pre-streamline capabilities specified and built in `packages/research` (`spec/17-vocabularies.md`, `spec/25-vocabulary-health.md`, `spec/32-tags.md`) and designed in `docs/design/semantic-layers.md`—controlled vocabularies, shelf isolation (`global`/`client`/`local`), SKOS crosswalks, false-friend warnings, `is a kind of` vs. `is part of` rules, domain/range checks, vocabulary health scoring, and nested `#parent/child` tag inheritance—are **missing from `packages/thoughtknot`**.
- **Two structural gaps require explicit spec modules:** Neither `semantic-layers.md` nor `packages/thoughtknot` yet defines a dedicated **Topology** contract (graph invariants vs. spatial board layout) or unifies **Glossary** across the app's `glossary` store, the spec's `graph-spec-glossary.json`, and Research vocabularies.
- **Monolith risk is real:** At `9dd15ce49^`, `docs/design/semantic-layers.md` alone is **1,879 lines** (and its four markdown companions total another **3,271 lines**). Splitting the spec into focused, versioned modules lets compatible host apps (Microsoft 365 / Office 365, Google Workspace, web, mobile, MCP hosts) adopt only the core layers they need.

---

## 1. Applicability & Portability Matrix

Each term across all five groups is graded:

- **Applicable** — core concept ThoughtKnot must explicitly model, validate, or specify.
- **Partially applicable** — useful subset or adjacent view applies; full standard machinery is optional or host-level.
- **Out of scope** — not a goal of ThoughtKnot's core spec (avoid over-building).

Portability splits every concept into:

- **Portable Spec Surface** — identical data shapes, invariants, and export contracts required across **every compatible ThoughtKnot host** (desktop/local, Antigravity MCP app, future Microsoft 365 / Office 365 add-ins, Google Workspace add-ons, web/mobile).
- **Host-Specific Surface** — storage adapters, authentication, UI chrome, canvas rendering, OS integrations, or tenant policies left to each host.

### Group 1: Words & Definitions

| Term | Grade | ThoughtKnot Meaning | Active State (`packages/thoughtknot`) vs. `9dd15ce49^` | UI Label vs. Formal Standard | Portable Spec Surface vs. Host-Specific |
| --- | --- | --- | --- | --- | --- |
| **Glossary** | **Applicable** | Human-readable definitions, acronyms, aliases, scope notes, and false-friend warnings for domain terms **and** spec terms. | **Active:** `glossary` is in `MISSION_COLLECTIONS` (`src/schema.mjs`) and `LIVE_MISSION_STORES` (`src/mcp-tools-schema.mjs`), rendered as inline ELI12 popovers in `web/mm-stage4.js` (`renderGlossaryCard`, substring filter, 40-chip cap). Read/write parity is now enabled in `ALLOWED_READ_COLLECTIONS` and `APP_WRITABLE_COLLECTIONS`; `qual`, `clause`, `aka`, and `usedIn` remain future enhancements. **Archived (`9dd15ce49^`):** `requirements/graph-spec-glossary.json` (535 lines, 30 spec terms with `usedIn` back-links checked by test); `packages/research/spec/17-vocabularies.md` (concept definitions with `qual` + `clause` <= 400 chars). | UI: **`Glossary`** (widely known formal term). Standard: ISO 1087 / ISO 704 terminological entries; W3C SKOS `skos:definition`, `skos:scopeNote`. | **Portable:** Term entry JSON/table shape (`term`, `aka`, `definition`, `qual`, `clause`, `scopeNote`, `falseFriends`, optional `usedIn`), popover text contract, quote-length limit. **Host-Specific:** Where popovers anchor (Excel cell tooltip, Docs sidebar, canvas chip), keyboard shortcut, search index backend (SQLite FTS5 vs. host search). |
| **Controlled vocabulary & crosswalks** | **Applicable** | Canonical term lists with version policies (`follow`, `review`, `fixed`), visibility shelves (`global`, `client`, `local`), disambiguation (nearest shelf wins), and explicit mappings (`exact`, `close`, `broader`, `narrower`, `related`, plus `differs from` false friends). | **Active:** **Missing.** No vocabulary workspace flag, no shelves/client walls, no version policies, no crosswalk relation rules, no SKOS export, no health check. **Archived (`9dd15ce49^`):** Fully specified and built in `packages/research/spec/17-vocabularies.md` (`73-vocabulary.js`, `73a-skos.js`, `74-crosswalk.js`) and `spec/25-vocabulary-health.md` (`75b-vocab-health.js`, `75c-vocab-coverage.js`, `75g-vocab-superseded.js`). | UI: **`Vocabularies`** / **`Crosswalks`** / **`Shelves`** / **`Health check`**. Standard: W3C SKOS (`skos:ConceptScheme`, `skos:Concept`, `*Match` properties), ISO 25964-2 (interoperability/mappings). | **Portable:** Shelf boundary invariants (no cross-client links; nearest shelf wins), version policy state machine, crosswalk strength enum, false-friend rule (`differs from` requires `why`), SKOS Turtle export/import loss manifest, health-check signal definitions. **Host-Specific:** Tenant/directory mapping for `client` ids (e.g., Entra ID tenant vs. Google Workspace domain vs. local settings), role-holder identity lookup, file download packaging. |
| **Data dictionary** | **Applicable** | Registry of field/property names, value types, allowed enums, nullability, units, and synthetic column mappings for structured data and datasets. | **Active:** Partially implemented across scattered code: `src/schema.mjs` (`TRUST_LABELS`, `PRIVACY_TIERS`, `LIFECYCLE_STATUSES`, `ROUTING_MODES`, `LONG_FIELDS`, `validateSpan`), `src/core-constraints.mjs` (enum guards), `src/core-repo-helpers.mjs` (`QUERY_ALLOWLIST`, `buildDatasetSchema` mapping raw headers to `c_1..c_n` in `ds_<id>` tables with SQLite types `TEXT/INTEGER/REAL/BLOB/NUMERIC`). **No units, no canonical field registry document, no exportable dictionary artifact.** **Archived (`9dd15ce49^`):** `packages/research/spec/02-data-model.md` (table of collection fields); `semantic-layers.md` Wave 49 planned UCUM / ISO 4217 units and `none` vs. `unknown` values (B4). | UI: **`Fields`** / **`Columns`** / **`Details`** (avoid bare "data dictionary" in end-user editors; allow in spec/admin). Standard: ISO/IEC 11179 (metadata registries), JSON Schema Draft 2020-12, UCUM, ISO 4217. | **Portable:** Core field catalog (name, value type, allowed values, requiredness, unit code, `none` vs. `unknown` semantics), `datasets` column metadata (`col`, `header`, `type`), JSON Schema export. **Host-Specific:** Physical SQLite column constraints, Excel/Sheets data-validation dropdowns, SharePoint column bindings. |

### Group 2: Grouping & Classification

| Term | Grade | ThoughtKnot Meaning | Active State (`packages/thoughtknot`) vs. `9dd15ce49^` | UI Label vs. Formal Standard | Portable Spec Surface vs. Host-Specific |
| --- | --- | --- | --- | --- | --- |
| **Folksonomy / Tags** | **Applicable** | Freeform bottom-up user labels for cross-cutting finding across collections, never altering trust status or defining entity kinds. | **Active:** Built in `src/migrations/002_node_tags.sql` and `src/core-repo-tags-focus.mjs` (`#3116`): `node_tags` table synced with `properties_json.tags`, `normalizeTag` (lowercase, strips `#`, spaces -> `-`, max 64 chars, allows `a-z0-9._:/-`). **Gaps vs. `spec/32-tags.md`:** no Unicode NFC normalization, no `#1a2b3c` hex-color rejection, no inline `#word` extraction from body text, no `/` nested parent-matches-child filter expansion, no boolean `or`/`not` filter parser, no rename/merge/delete-with-Undo batch flow, no "Make a term" promotion into a vocabulary. **Archived (`9dd15ce49^`):** `packages/research/spec/32-tags.md` (`44a-tags.js`, `89zh-tag-views.js`, `89zi-tag-pick.js`). | UI: **`Tags`** (translate *folksonomy* out of UI; never display it). Standard: W3C SKOS `skos:broader` (for `/` nesting only), Unicode UAX #15 (NFC). | **Portable:** Tag normalization rule (NFC + case fold + charset + length cap + hex-color guard), nesting match semantics (`a/b` matched by filter `a`), boolean filter syntax, invariant that tags never alter `trust_status`, "promote tag to vocabulary term" draft contract. **Host-Specific:** Autocomplete popup UI, OS/host hashtag parsing (e.g., Outlook categories, Drive labels), keyboard shortcuts, saved personal filters. |
| **Taxonomy** | **Applicable** | Authored broader/narrower concept hierarchies (including polyhierarchy—one concept with two parents—and flat controlled lists) separate from entity kinds. | **Active:** **Missing.** No authored taxonomy/Lists collection, no `broader`/`narrower` enforcement, no cycle detection on broader links. Only ad-hoc flat strings (`topic`, `kind`, `tags`). **Archived (`9dd15ce49^`):** `docs/design/semantic-layers.md` marks Layer 2 **Taxonomy (`Lists` block)** as `missing`; `packages/research/spec/17-vocabularies.md` built generic (`is a kind of`) and partitive (`is part of`) trees with loop flagging and "also under" polyhierarchy (`51-vocab-tree.js`). | UI: **`Lists`** (per `semantic-layers.md` block name) or **`Categories`** (translate *polyhierarchy* as "under two parents"). Standard: W3C SKOS (`skos:broader`, `skos:narrower`, `skos:hasTopConcept`, `skos:OrderedCollection`), ISO 25964-1. | **Portable:** List/entry structure, polyhierarchy rules ("shows under both; loop warns without refusing read"), `skos:notation` codes, ordered list flag with export loss notice, SKOS export/import. **Host-Specific:** Tree widget interactions, drag-to-reparent gestures, host-specific managed metadata stores (e.g., SharePoint Term Store sync adapter). |
| **Faceted classification** | **Applicable** | Slicing items along **independent, orthogonal axes** simultaneously (e.g., `topic`, `context_id`, `kind`, `trust_status`, `lifecycle_status`, `tags`, `altitude`, `goal_ids`). | **Active:** Well supported operationally in `src/core-repo-tags-focus.mjs` (`evaluateFocusFilterDb`: `topic`, `context_id`, `kind`, `tags`) and `src/core-repo-search-groupings.mjs` (`searchCoreNodes`: adds `role`, `trust_status`, `lifecycle_status`, `grouping_id`, `fields`). **Gap:** facets are fixed code columns rather than declared taxonomy-backed dimensions; no OR within a single facet or count-per-facet breakdown. **Archived (`9dd15ce49^`):** `semantic-layers.md` notes views/buckets (`own_levels`, `req:15.exclusive`) existed as derived queries, not authored facets. | UI: **`Filter`** / **`Focus Filter`** / **`Dimensions`** (avoid "faceted classification" in everyday UI; ok in spec). Standard: Ranganathan / ISO 25964-1 (facet analysis); OLAP dimensions for analytic slices. | **Portable:** Filter predicate model (conjunction across independent axes, explicit `and`/`or`/`not` semantics), distinction between view-only filtering vs. stored membership, facet cardinality/exclusivity declaration. **Host-Specific:** Ribbon/sidebar filter controls, viewport tint/dimming ("Peek all"), spreadsheet slicer widgets. |
| **Thesaurus** | **Partially applicable** | Taxonomy **plus** preferred/alternate labels (`prefLabel`/`altLabel`), associative "related to" links, and scope notes. | **Active:** **Missing** as a first-class artifact. `glossary` holds bare term + definition; `edges` accepts arbitrary `kind` strings (no equivalence/associative semantics). **Archived (`9dd15ce49^`):** Nearly complete in `packages/research/spec/17-vocabularies.md` + `spec/25-vocabulary-health.md` (preferred name, `aka`, `definition`, `qual`, `clause`, crosswalk matches, hidden-synonym checks citing ISO 25964-1). | UI: **`Vocabularies`** (with plain labels: *Main name*, *Other names*, *Related terms*, *Usage note*). Do **not** surface "Thesaurus" as a top-level tab; mention ISO 25964 in spec only. Standard: ISO 25964-1, W3C SKOS. | **Portable:** Equivalence (`prefLabel` / `altLabel` / hidden-synonym check), associative (`related` vs. hierarchical `broader`/`narrower`), scope note field, SKOS serialization. **Host-Specific:** Synonym-merge confirmation UX, search query expansion tuning. |
| **Partonomy / Meronymy** | **Applicable** | Whole-part and containment relations (`is part of`, `contains`, container-to-element placements, and non-destructive Research Groupings) **strictly distinct** from classification (`is a kind of`). | **Active:** **Partially built via `placements` & `grouping`.** `placements` (`001_init.sql`, `core-repo-entities.mjs`) models container-to-child membership with spatial/order metadata; `core-repo-search-groupings.mjs` (`#3119`) adds `kind='grouping'` non-destructive working sets (with `ephemeral` vs. `saved` -> `paused_linked` protection). **Gaps:** no explicit semantic `is_part_of` vs. `is_a_kind_of` relation rule; `placements` conflates logical whole-part containment, working-set grouping, and canvas position (`x,y,w,h`); no cycle/pair-conflict check (`is part of` + `is a kind of` on same pair). **Archived (`9dd15ce49^`):** `spec/17-vocabularies.md` explicitly kept `is a kind of` (`broaderGeneric`) and `is part of` (`broaderPartitive`) distinct and forbade loops or dual edges. | UI: **`Containers`**, **`Groupings`**, **`Parts`** / **`is part of`** (translate *meronymy* and *partonomy* out of UI). Standard: ISO 1087 / ISO 25964-1 (`broaderPartitive` / `narrowerPartitive`). | **Portable:** Strict separation between logical whole-part (`partitive`), ephemeral/saved non-destructive grouping (`working set`), and classification (`generic` / `is a kind of`); loop detection rule; dual-relation prohibition; delete-groupings-never-deletes-members invariant. **Host-Specific:** Drag-and-drop nesting, visual frame chrome (`unbounded`/`whisper`/`boxed`), tab/grid layout inside a container. |
| **Typology / Morphology** | **Partially applicable** | Multi-trait archetypes and classification matrices (e.g., 2x2 risk matrix, decision comparison tables, morphological boxes combining independent trait axes). | **Active:** Emerges only as host widgets (`web/mm-stage4.js` Risk Appetite Heatmap, `mission-derived.mjs` governance lenses/scenario assumptions). No general typed matrix schema. **Archived (`9dd15ce49^`):** Research planning views (`spec/38-planning-views.md` Matrix / Decision table) and blind-spot quadrant probes (`spec/27-theses-and-blind-spots.md`: `uk`, `uu`, `fk`). | UI: **`Matrix`** / **`Comparison table`** / **`Heatmap`** / **`Archetypes`** (translate *typology* and *morphology* out of UI). Standard: none universally required (tabular / faceted view over taxonomy + ontology). | **Portable:** Optional matrix view definition binding two or more discrete axes (taxonomy lists or ontology enums) to cell filters/counts. **Host-Specific:** Rendering as heatmap, Excel pivot/table, slide matrix, or interactive board grid. |

### Group 3: Formal Structure & Analytics

| Term | Grade | ThoughtKnot Meaning | Active State (`packages/thoughtknot`) vs. `9dd15ce49^` | UI Label vs. Formal Standard | Portable Spec Surface vs. Host-Specific |
| --- | --- | --- | --- | --- | --- |
| **Ontology (OWL/RDFS vs. SHACL)** | **Applicable** | Formal **kinds** (classes), **link types**, properties, readings/inverses, and kind hierarchy (`SUBKIND_OF`), **plus** closed-world validation **checks** kept separate from open-world inference. | **Active:** **Severely drifted.** `nodes.kind` and `edges.kind` are free non-empty strings (`core-constraints.mjs`). Only structural enums (`role`, `lifecycle_status`, `trust_status`, `persistence`, `bin_state`) are validated. No `ElementType` registry, no `SUBKIND_OF` kind tree, no verb domain/range rules, no `ontoWhy` exception field, no SHACL or RDFS/OWL export, no distinction between `kind` (ontology entry) and `type node` (data instance). **Archived (`9dd15ce49^`):** `docs/design/semantic-layers.md` Layer 1 (`Kinds` block) clearly splits open-world vocabulary (RDFS/OWL) from closed-world checks (SHACL: `required`, `values:`, `from`/`to`, `of:`); `packages/core/src/standard-schemas.ts` (`decision@1`, `intent@1`), `schema-checks.ts` (GN715/GN716); `packages/research/spec/17-vocabularies.md` (`implements`/`satisfies`/`governs` domain+range, warn in draft / block Confirm with `ontoWhy`). | UI: **`Kinds`** (block/tab name) or **`Ontology`** (permitted as formal term where helpful, e.g. advanced/model inspector). Never conflate OWL inference with validation checks. Standard: W3C RDFS 1.1, OWL 2 (open world), W3C SHACL (closed world checks; avoid `sh:rule` inference confusion). | **Portable:** Kind/link-type/property definitions, readings & inverse names, `SUBKIND_OF` membership semantics, disjointness check rules, open-world vs. closed-world export contract (RDFS/OWL vs. SHACL), `warn in draft / block Confirm` rule with `ontoWhy` exception, standard schema packs (`decision@1`, `intent@1`). **Host-Specific:** Graph-model editor UI, inline squiggle/warning badges, engine-specific constraint storage (SQLite triggers vs. in-memory validator). |
| **Metamodel / Schema / Graph Type** | **Applicable** | The store/format rules defining what structural primitives (`node`, `edge`, `placement`, `span`, `dataset`, `revision`) and declared kinds are legal in a ThoughtKnot graph. | **Active:** Defined by `src/migrations/001_init.sql` (15 tables + `nodes_fts`), `002_node_tags.sql` (`node_tags`), `003_nodes_fts_integrity.sql`, `004_scale_indexes.sql`, the declarative Type & Field Registry in `src/schema.mjs` (`ALL_COLLECTIONS` = 47 collections, 3-layer metadata: `control`, `classification`, `properties`), and `src/core-constraints.mjs`. **Archived (`9dd15ce49^`):** `requirements/graph-spec-glossary.json` flagged two ISO/IEC 39075 (GQL) clashes: **`schema`** (ThoughtKnot meant list of kinds; GQL calls that **`graph type`** and uses `schema` for a catalog container) and **`path`** (ThoughtKnot meant ordered steps node; GQL means matched run of nodes and edges). Decision B8 planned renaming `schema` -> `kinds` and `path` -> `storyline` (Wave 50). Note: active code still uses `schema_ver`, `schema.mjs`, and `schema` error code. | UI: **`Kinds`** / **`Model`** (end-user); **`Graph Type`** / **`Metamodel`** (spec & GQL exports). Reserve **`schema`** for catalog/SQL/JSON Schema contexts. Standard: ISO/IEC 39075 (GQL `graph type`), JSON Schema. | **Portable:** Canonical core metamodel (elements, containers, lenses, typed edges with sub-element anchors, placements, spans, revisions, datasets), format version header (`format N`), GQL `graph type` export mapping, canonicalization (RFC 8785). **Host-Specific:** Physical SQLite DDL, SQLCipher encryption, migration runner, legacy `_legacy_collection` envelope mapping. |
| **Semantic model** | **Applicable** | Governed measures (aggregation over a column/property), metrics (named total + filter), dimensions, time grains, additivity/double-counting rules, units, and dataset bindings—computed, never written back as raw facts. | **Active:** **Partially built, hardcoded.** `src/mission-derived.mjs` computes fixed Mission rollups (`spend_plan`, `spend_12m`, `assets`, `contracts`, `proof_registry` with 4 hardcoded KPI recipes). `datasets` tables exist (`c_1..c_n`) with no governed measure/dimension layer. No UCUM/ISO 4217 registry enforcement, no polyhierarchy double-counting guard, no user-authored metrics. **Archived (`9dd15ce49^`):** `docs/design/semantic-layers.md` Layer 4 (`Numbers` block) was `partial` (`packages/core/src/measures.ts`, `calc_in_schema`, `data_set_reference`), with Wave 49 planning additivity, units, time grain, join cardinality, synonyms, and trust marks (`certified`, `deprecated`). | UI: **`Numbers`** (block/tab name) or **`Metrics`** / **`Measures`**. Standard: MetricFlow-style measure/metric split; UCUM & ISO 4217 for units/currency. (Note `semantic-layers.md`: W3C RDF Data Cube `qb:MeasureProperty` is **not** an exact match for aggregation measures.) | **Portable:** Declarative Measure/Metric/Dimension spec (JSON/notation), additivity & double-counting policy for polyhierarchy, unit & currency codes, `proof_registry` formula-input lineage contract, derived-never-mutates-facts invariant. **Host-Specific:** Excel formula transpilation, Power BI / Looker Studio connectors, local compute engine caching, currency display locale. |
| **Semantic layer** | **Applicable** | Governed query/access surface on top of the ontology, taxonomy, knowledge graph, and semantic model: saved lenses, declarative queries, view presets, and AI/MCP query contracts. | **Active:** **Built (fragmented across 3 surfaces).** (1) `role='lens'` nodes (`assertLensNoData`) + `validateDeclarativeQuery` (`guard_v1` / `kv_v1`, raw SQL banned, 14-column allowlist, implicit `privacy_tier` + `trust_status` + `kind != 'altitude_band'`, mandatory `limit`). (2) `core-repo-search-groupings.mjs` (`searchCoreNodes`) and `evaluateFocusFilterDb`. (3) MCP tool catalog (`src/mcp-tools-schema.mjs`, Tier 2 only, `thoughtknot_core_query`, `thoughtknot_core_request`, `thoughtknot_search`). **Gaps:** cannot query named metrics; no unified catalog of what AI/hosts may ask; lens naming overloaded (saved query vs. atlas view vs. mission governance lens). (`glossary` read/write parity is now enabled in `ALLOWED_READ_COLLECTIONS` and `APP_WRITABLE_COLLECTIONS`.) **Archived (`9dd15ce49^`):** `semantic-layers.md` Layer 5 (`Questions` block) + `packages/graph-spec/src/lenses/saved-lenses.js` + `ai-card.md` / `ai-answer.schema.json`. | UI: **`Questions`** (block/tab) / **`Lenses`** / **`Saved views`** (disambiguate saved query lens vs. fisheye visual lens). Standard: dbt/Cube semantic layer pattern; MCP tool contract. | **Portable:** Safe declarative query AST (`guard_v1` / `kv_v1`), mandatory privacy/trust filter injection, `lens holds no inline data` invariant, AI answer contract (notation + JSON Schema fallback + checked retry), read-only query permission model. **Host-Specific:** Transport (stdio MCP, HTTPS REST, Office.js, Apps Script), OAuth/WebAuthn passkey gating, rate limits, host UI chrome. |

### Group 4: Shape & Connectivity

| Term | Grade | ThoughtKnot Meaning | Active State (`packages/thoughtknot`) vs. `9dd15ce49^` | UI Label vs. Formal Standard | Portable Spec Surface vs. Host-Specific |
| --- | --- | --- | --- | --- | --- |
| **Topology (graph / structural)** | **Applicable** | Abstract connectivity properties independent of screen coordinates: cycles vs. DAGs, trees, hubs, bridges, connected components, 0–3 hop neighbourhoods, altitude/detail levels, and dependency/topological ordering. | **Active:** **Partial, ad-hoc.** (1) 0–3 hop BFS neighbourhood traversal exists in `evaluateFocusFilterDb` (`src/core-repo-tags-focus.mjs`, treats `edges` + `placements` as undirected). (2) `altitude_band` nodes + `at_altitude` edges with BFS placement-depth fallback (`src/core-repo-slice5.mjs`). (3) Mission dependency rollups (`depends_on` / `feeds_into` in `src/mission-derived.mjs`). **Gaps:** **no cycle detector** (for `is a kind of`, `is part of`, or `depends_on`), no topological sort, no connected-components / hub / bridge analysis, no clustering/summary metric, and Focus Filter mixes logical `edges` with container `placements` indiscriminately. **Archived (`9dd15ce49^`):** `packages/research/spec/17-vocabularies.md` checked cycles on `is a kind of` / `is part of`; `packages/graph-spec/src/clusters/` & `altitude/` handled clustering/detail levels; `semantic-layers.md` guarded definition loops vs. allowed data loops—but had **no dedicated Topology module**. | UI: **`Topology`** (allowed formal term for graph structure/map diagnostics) and plain terms: **`Connections`**, **`Hops`**, **`Loops`**, **`Depends on`**, **`Level of detail`**. Standard: Graph theory / ISO/IEC 39075 (GQL paths & subgraphs); DAG ordering. | **Portable:** Clear rules for which relations **must be acyclic** (`is a kind of`, `is part of`, definition refs, optional DAG check on `depends_on`) vs. **may cycle** (general knowledge-graph links); hop-expansion contract (explicit edge-kind filter + direction mode + depth 0–3); deterministic topological sort; structural metrics definitions (degree/hub, bridge, component). **Host-Specific:** Graph computation engine (in-memory JS vs. SQL recursive CTE vs. Neo4j/graph engine), canvas animation, large-graph WebWorker partitioning. |
| **Topology (spatial & domain)** | **Partially applicable** | Two distinct sub-meanings: **(a) Spatial board topology** — containment, adjacency, and edge routing on a canvas; **(b) Domain topology maps** — real-world system, network, organizational, or deployment maps authored as ThoughtKnot data. | **Active:** **(a) Spatial:** `placements` stores `x, y, w, h, col, order_idx, col_span, row_span`; `edges` stores `anchor_space` (`element`/`container`), `anchor_json`, `direction_mode`; `ROUTING_MODES` (`auto_orthogonal`, `auto_curved`, `manual`) in `schema.mjs`; `view_overrides` separates personal layout deltas from canonical structure. **(b) Domain:** No dedicated network/org topology schema—modeled generically as `nodes` + `edges` (e.g., 5-lens Connection Atlas in `mission-derived.mjs`). **Archived (`9dd15ce49^`):** `semantic-layers.md` placed Layout and Looks in **Presentation** (beside the semantic stack); `packages/core/src/board-nest.ts`, `board-route.ts`, `space-*.ts` handled spatial layout; `view_overrides` wasn't yet unified under `one-store.md`. | UI: **`Layout`** (for spatial position/routing), **`Map`** / **`Atlas`** / **`Topology map`** (for domain system/network/org diagrams). Keep "Topology" clear about whether it means structural links or a physical/system map. Standard: SVG / CSS layout models (spatial); domain standards (C4, ArchiMate, BPMN) via optional crosswalks/packs. | **Portable:** Separation invariant (`Presentation Layout` never changes `Graph Topology` or meaning); placement & anchor-space schema (`element` vs. `container`); routing-mode enum; optional domain topology schema packs (e.g., `system-topology@1`, `org-topology@1`). **Host-Specific:** Pixel rendering engine (Canvas/SVG/DOM/WebGL), pan/zoom physics, snap-to-grid, Office/Workspace diagram surface APIs, manual ink stroke smoothing. |

### Group 5: Truth & Context (Adjacent ThoughtKnot Pillars)

| Term | Grade | ThoughtKnot Meaning | Active State (`packages/thoughtknot`) vs. `9dd15ce49^` | UI Label vs. Formal Standard | Portable Spec Surface vs. Host-Specific |
| --- | --- | --- | --- | --- | --- |
| **Epistemology / Provenance & Trust** | **Applicable** | How ThoughtKnot knows what it holds, who asserted or attested it, how sure it is, what source span backs it, and its human-gated trust lifecycle (`not checked` -> `my link` -> `official`). Also covers who owns/attests a definition, crosswalk, or schema. | **Active:** **Strongest pillar in core.** `nodes` & `edges` carry `trust_status`, `verified_at`, `created_by_kind` (`human`, `ai`, `importer`, `system`), `valid_from`/`valid_to`, `rev`. Raising to `official` requires human actor + matching 64-hex SHA-256 `confirm_digest` over RFC 8785 canonical JSON (`core-repo.mjs`, `core-repo-entities.mjs`). `spans` anchors claims to exact `text_block_range`, `region_box`, `card_block`, `media_time` + `excerpt_sha256`. `revisions` logs append-only diffs/snapshots with `pinned_reason` (`official`/`frozen`). `derived_from` edges stamp AI/OCR extractions `not checked`. One-way `external_ref` stubs enforce Tier 1 -> Tier 2 privacy isolation. **Gaps vs. `9dd15ce49^`:** no structured `claim`/`assessment`/`judgement`/`paradox`/`contested` record semantics from `graph-spec-glossary.json`; no `vocab.roles` (`owners`, `editors`, `viewers`) attesting definitions/crosswalks; no `prov:Activity` run records for AI search/generation; no `released` flag for sharing private notes/concepts. **Archived (`9dd15ce49^`):** `requirements/graph-spec-glossary.json`, `packages/research/spec/03-research-and-trust.md`, `15-provenance.md`, `17-vocabularies.md` (roles + `released`), `27-theses-and-blind-spots.md`, `semantic-layers.md` B6/B7 (`RDF 1.2` triple terms, `PROV-O` export). | UI: **`Trust`**, **`Checked by`**, **`Sources`**, **`History`**, **`Claims`**, **`Official`** (translate *epistemology* out of UI; never display it). Standard: W3C PROV-O (`prov:Entity`, `prov:Activity`, `prov:wasAttributedTo`, `prov:wasDerivedFrom`), RDF 1.2 triple terms (for statements about statements), RFC 8785 (canonical JSON). | **Portable:** 3-state trust ladder & fail-closed promotion gate (`official` requires human `confirm_digest` + UTC `verified_at`), actor-kind taxonomy, bitemporal timestamps (`valid_from`/`valid_to` vs. `recorded_at`), span locator schema + `excerpt_sha256`, revision/audit-log contract, one-way Tier 1 -> Tier 2 `external_ref` rule, PROV-O export contract, definition/crosswalk ownership roles. **Host-Specific:** Confirmation dialog UI (host-owned Confirm button), WebAuthn/passkey/SSO identity proof, SQLCipher key-ring storage, backup retention schedule, DLP/sharing controls inside M365 or Google Workspace. |

---

## 2. Term Interaction Map & Non-Overlap Rules

The diagram below shows how the layers and adjacent pillars connect, depend on one another, and stay separated. Solid arrows mean *"uses or validates against"*; dashed arrows mean *"constrains or annotates across"*.

```mermaid
flowchart TD
  subgraph Meta["Meta & Storage Contract"]
    MM["Metamodel / Graph Type (ISO/IEC 39075)"]
    DD["Data Dictionary (field types, enums, units)"]
  end

  subgraph Words["Words & Definitions"]
    GL["Glossary (human terms, aliases, scope notes)"]
    CV["Controlled Vocabulary & Crosswalks (SKOS, shelves)"]
    TH["Thesaurus rules (pref/alt labels, related)"]
  end

  subgraph Class["Classification vs. Containment"]
    TAX["Taxonomy / Lists (broader/narrower, polyhierarchy)"]
    TAG["Tags (freeform user labels; nested '/')"]
    PART["Partonomy (Containers, Groupings, is-part-of)"]
  end

  subgraph Formal["Formal Structure"]
    ONT["Ontology / Kinds (RDFS/OWL open + SHACL checks)"]
    KG["Knowledge Graph (nodes, edges, values, type nodes)"]
    TYP["Typology / Matrices (2+ independent axes)"]
  end

  subgraph Analytics["Analytics & Access"]
    SM["Semantic Model / Numbers (measures, metrics, units)"]
    SL["Semantic Layer / Questions (lenses, guard_v1/kv_v1, MCP)"]
  end

  subgraph Shape["Shape & Connectivity"]
    GTOP["Graph Topology (cycles, DAG, 0-3 hops, altitude)"]
    PRES["Presentation (Story, Screen, Layout, Looks)"]
    STOP["Spatial Layout (x, y, anchors, routing)"]
  end

  subgraph Truth["Truth & Privacy Pillar"]
    PROV["Provenance & Trust (not checked -> official, spans, roles)"]
  end

  MM --> DD
  MM --> ONT
  MM --> KG
  GL --> CV
  CV --> TH
  CV --> TAX
  CV --> ONT
  DD --> ONT
  DD --> SM
  TAG -. "optional promote (draft)" .-> CV
  ONT --> KG
  TAX --> KG
  PART --> KG
  TYP --> TAX
  TYP --> ONT
  KG --> GTOP
  GTOP --> SL
  KG --> SM
  TAX --> SM
  SM --> SL
  ONT --> SL
  SL --> PRES
  PRES --> STOP
  PROV -. "gates promotion & attests" .-> CV
  PROV -. "gates promotion & attests" .-> ONT
  PROV -. "gates promotion & attests" .-> KG
  PROV -. "gates promotion & attests" .-> SM
  PROV -. "filters visible scope" .-> SL
```

### Non-Overlap Rules (Enforceable Contracts)

1. **Tags vs. Taxonomy vs. Ontology:**
   - A **Tag** is an informal, bottom-up label for *finding* records. Tags never define what a record *is* (kind), never enforce required fields, and never change `trust_status`.
   - A **Taxonomy (List)** entry is an authored category value with `broader`/`narrower` links (and optional two-parent polyhierarchy). A thing *references* an entry via a property value—an entry never types a thing.
   - An **Ontology Kind** defines *what a thing is* (form, link domain/range, checks). A kind hierarchy (`SUBKIND_OF`) means strict membership: every instance of a narrower kind is also an instance of every wider kind and must satisfy all their checks.
   - Promotion flows one way through human review: `Tag -> draft Vocabulary Concept (not checked) -> Confirmed Term`, never silently.
2. **Partonomy / Containers / Groupings vs. Kind Trees:**
   - **Logical whole-part (`is part of`)** relates a component to its whole (may join *different* kinds, e.g., a *Control* is part of a *Framework*).
   - **Kind trees (`is a kind of` / `SUBKIND_OF`)** relate a subtype to its supertype (same conceptual family).
   - **Rule:** a pair of nodes may never be linked by both `is a kind of` and `is part of`, and neither relation may form a cycle.
   - **Research Groupings (`kind='grouping'`)** are non-destructive working sets (via `placements`), *not* ontological classification and *not* physical ownership—deleting or closing a grouping never deletes or relocates member nodes.
3. **Glossary vs. Controlled Vocabulary vs. Data Dictionary:**
   - **Glossary** holds plain-English meaning, acronyms, aliases, and false-friend warnings for humans (both domain terms and ThoughtKnot's own spec terms).
   - **Controlled Vocabulary** wraps those terms into versioned, shelf-scoped (`global`/`client`/`local`) concept schemes with SKOS crosswalks and owner/editor/viewer roles.
   - **Data Dictionary** defines machine-level property names, value types, allowed enums, units (UCUM / ISO 4217), and `none` vs. `unknown` rules. A glossary entry explains a concept; a data dictionary row constrains a field.
4. **Graph Topology vs. Spatial Layout:**
   - **Graph Topology** governs connectivity facts (`edges`, hop neighborhoods, cycle rules, DAG ordering, altitude levels, connected components). Moving a card on a canvas **never** changes Graph Topology.
   - **Spatial Layout** (`placements.x/y/w/h`, `view_overrides`, `routing_mode`) is Presentation. A `view_override` may rearrange or hide nodes for one user without altering underlying graph edges or containment truth.
   - **Focus Filter traversal rule (drift fix needed):** Focus Filter `#3117` currently expands hops across *both* `edges` and `placements` unconditionally. Future spec must expose edge-kind / relation-family toggles (e.g., *semantic edges only* vs. *include container placements*) so structural topology stays distinct from grouping membership.
5. **Kind vs. Type Node (from `semantic-layers.md`):**
   - A **Kind** is an ontology entry (`ElementType` / `Kinds` block) specifying shape and checks.
   - A **Type Node** is a knowledge-graph instance carrying default property values that instances inherit via `INSTANCE_OF`. They must stay visually and structurally distinct.
6. **Provenance & Trust Across Definitions:**
   - Trust (`not checked` -> `my link` -> `official`) applies not only to research `items`/`relations`/`sources`, but equally to **vocabulary concepts, crosswalks, glossary definitions, ontology link rules, and semantic-model metrics**.
   - Changing a definition, crosswalk strength, link domain/range, or metric formula on an `official` record drops it back to `not checked` (or queues a draft proposal) until a human with the appropriate role confirms it with a matching digest.
   - AI actors may draft concepts, tags, crosswalks, and fixes, **never** promote to `official`, move items across shelves, or bypass `guardWrite`.
7. **Privacy Tier Wall (Hard Boundary):**
   - Tier 1 (`tier1_private`) and Tier 2 (`tier2_research`) remain separate encrypted stores. Only one-way `external_ref` stubs (`Tier 1 -> Tier 2` with `snapshot_hash`) are permitted; Tier 2 vocabularies, crosswalks, tags, and queries never leak or index Tier 1 records.

---

## 3. Drift Scorecard (vs. `docs/design/semantic-layers.md` at `9dd15ce49^`)

Grades reflect how closely `packages/thoughtknot` (at `fdf85b723`) matches the target blueprint in `docs/design/semantic-layers.md` and the companion pre-streamline packages (`packages/research`, `packages/core`, `packages/graph-spec`).

| Blueprint Area | Blueprint Target (`9dd15ce49^`) | Active State (`packages/thoughtknot`) | Drift Grade | Patterns Worth Porting Back |
| --- | --- | --- | --- | --- |
| **Layer 1: Ontology (`Kinds`)** | Declared kinds, link types, readings/inverses, `SUBKIND_OF` tree, open-world RDFS/OWL vs. closed-world SHACL checks, standard schemas (`decision@1`, `intent@1`), domain/range rules (`implements`/`satisfies`/`governs`), `warn in draft / block Confirm` + `ontoWhy`. | Free-text `nodes.kind` & `edges.kind`; closed-world checks only on fixed SQLite structural enums. No registry, kind tree, domain/range checks, or standard schema packs. | **High drift (1/5)** | Port `packages/research/spec/17-vocabularies.md` link rules + `ontoWhy` exception + research kind kit (`S/F/P/C/G/R/E/W`); port `packages/core/src/standard-schemas.ts` (`decision@1`, `intent@1`) and `schema-checks.ts` warning codes. |
| **Layer 2: Taxonomy (`Lists`)** | Authored controlled lists, `broader`/`narrower`, polyhierarchy ("also under"), loop flagging, `skos:notation`, ordered lists, SKOS export. | Not present. Only free-text `topic`/`kind`/`tags`. | **Missing (0/5)** | Port `packages/research/src/js/51-vocab-tree.js` tree projection (loop mark + dual-parent "also under") and `73a-skos.js` Turtle export with loss reporting. |
| **Layer 3: Knowledge Graph (`Things`)** | Nodes, typed edges (directed/undirected/bidirectional), properties, bitemporal validity, `none` vs. `unknown`, type-node split, canonical JSON, RFC/RDF export. | **Strong core.** `nodes`, `edges` (with sub-element anchors & `direction_mode`), `placements`, `spans`, `datasets`, `revisions`, `snapshots`, RFC 8785 canonical digests. Gaps: no `type_instance_split`, no `none` vs. `unknown`, no RDF/GQL export, `entities`/`items` legacy overlap. | **Low–Medium drift (4/5)** | Port `packages/graph-spec/src/mesh/types-instances.js` (type nodes distinct from kinds) and `semantic-layers.md` B4 (`none` vs. `unknown`) + B1/B2 export rules. |
| **Layer 4: Semantic Model (`Numbers`)** | User-authored Measures, Metrics, Dimensions, Units (UCUM/ISO 4217), additivity & double-counting guard, dataset bindings, proof lineage. | Hardcoded Mission rollups in `src/mission-derived.mjs` + 4 fixed `proof_registry` KPIs. `datasets` tables exist without metric/dimension bindings. | **High drift (2/5)** | Port `packages/core/src/measures.ts` and `semantic-layers.md` Wave 49 contract (additivity, polyhierarchy anti-double-count, UCUM/ISO 4217, `certified`/`deprecated`). |
| **Layer 5: Semantic Layer (`Questions`)** | Saved query Lenses (`lens holds no data`), declarative queries, plain-word AI Q&A, single catalog of queryable surfaces, AI notation card + JSON Schema fallback. | Strong safety (`guard_v1`/`kv_v1`, SQL ban, allowlist, mandatory `limit`, `assertLensNoData`, MCP bridge). Gaps: cannot query named metrics; lens term overloaded 3 ways; no AI answer notation card. (`glossary` read/write parity is now enabled.) | **Medium drift (3/5)** | Port `packages/graph-spec/src/lenses/saved-lenses.js`, `semantic-layers.ai-card.md` + `.ai-answer.schema.json`, and expose `glossary` via MCP read allowlist (write still human-gated). |
| **Presentation (4 bands: Story, Screen, Layout, Looks)** | Split presentation into **Story**, **Screen**, **Layout**, **Looks**; each view declares which layer it reads; `view_overrides` separate from meaning. | `view_overrides`, `default_layout`, `default_chrome`, `nesting_style`, `timeline_tracks`/`timeline_cues` exist cleanly. Missing unified `view_layer_table` telling users which layer each view reads. | **Medium drift (3/5)** | Port `packages/core/src/view-types/view-layer-table.ts` (one registry mapping every view/panel to its layer + band, with a completeness test). |
| **Glossary & Controlled Vocabularies** | Unified glossary (`usedIn` back-links), multi-shelf vocabularies (`global`/`client`/`local`), walls, version policies, crosswalks, false friends, health score (9 signals). | Basic `glossary` collection & 40-chip ELI12 popover (`web/mm-stage4.js`); zero shelves, crosswalks, version policies, or health checks. | **High drift (1/5)** | Port `packages/research/spec/17-vocabularies.md` (`73-vocabulary.js`, `74-crosswalk.js`) and `spec/25-vocabulary-health.md` (`75b/75c/75g`) wholesale into modular specs + incremental implementation. |
| **Tags (`#3116` vs. `spec/32`)** | NFC + lowercase, hex-color guard, `/` nesting (`skos:broader`), inline `#tags`, boolean `and/or/not`, rename/merge/delete w/ Undo, "Make a term". | `node_tags` table + `properties_json.tags` sync + lowercase/strip `#`/64-char regex. Missing NFC, hex-color guard, nesting match, inline parse, boolean ops, rename/merge Undo, "Make a term". | **Medium drift (2.5/5)** | Port `packages/research/spec/32-tags.md` rules (NFC, hex guard, `/` broader matching, Undo batch rename/merge, "Make a term"). |
| **Topology (new pillar)** | Not dedicated in `semantic-layers.md` (scattered across axioms, clusters, altitude). | 0–3 hop Focus Filter (`edges` + `placements` mixed), `altitude_band` + depth fallback, Mission dependency arrays. No cycle checks or graph metrics. | **Under-specified (2/5)** | Define new **Topology** module separating structural edges from placements, cycle policies, and optional domain-map packs (`system-topology@1`, `org-topology@1`). |
| **Epistemology / Provenance & Trust** | Human Confirm gate, actor kinds, spans, immutable audit log, PROV-O export, `claim`/`assessment`/`judgement`/`paradox`/`contested`, vocab `roles` + `released`. | **Strongest pillar.** SHA-256 `confirm_digest`, `revisions` log, `spans` w/ `excerpt_sha256`, `derived_from`, one-way `external_ref`. Missing `vocab.roles`, `released`, structured claim/paradox types, AI `prov:Activity` run records. | **Low drift (4/5)** | Port `vocab.roles` (`owners`/`editors`/`viewers`), `released` share flag, and B7 AI provenance fields (`accepted_by`, `run_id` -> PROV-O). |
| **Naming & GQL Alignment (`B8` / `#2551`)** | Resolve `schema` -> `kinds` and `path` -> `storyline`; `D-21` rule: tabs named by block (`Things`, `Kinds`, `Lists`, `Numbers`, `Questions`); `Layers` reserved for board; `Tiers` for sync stack. | Still uses `schema.mjs`, `schema_ver`, error code `'schema'`. UI mixes `Atlas`, `Lens`, `Mission`, `Glossary`, `Focus`, `Groupings` without block-name labels. | **Medium drift (2.5/5)** | Apply refined UI vs. Architecture naming policy below; schedule non-breaking alias/wording migration for `schema` (`graph type`/`kinds`) and `path` (`storyline`). |

### Audit of UI vs. Architecture Naming Policy vs. `#2551` / `D-21`

In `9dd15ce49^`, requirement `layer_word_one_meaning` (`#2551`) adopted **D-21**:

> *"Tabs are named by block (`Things`, `Kinds`, `Lists`, `Numbers`, `Questions`), `Layers` stays for the board, and the sync stack's parts are `tiers`."*

Issue `#3153` refines this policy for modern ThoughtKnot:

- **Allow widely known formal terms in the UI where helpful:** `Glossary`, `Tags`, `Ontology`, `Topology`.
- **Translate obscure academic terms into plain everyday ThoughtKnot wording:**
  - *meronymy / partonomy* -> `Parts` / `is part of` / `Containers` / `Groupings`
  - *folksonomy* -> `Tags`
  - *epistemology* -> `Trust` / `Sources` / `Checked by`
  - *polyhierarchy* -> `Under two parents` / `Also under`
  - *typology / morphology* -> `Matrix` / `Comparison table` / `Heatmap`
  - *metamodel* -> `Kinds` / `Model` (end-user) · `Graph Type` (GQL/spec)

**How this refines `#2551` / `D-21` (no breaking conflict—three explicit updates needed):**

| Surface | `#2551` / `D-21` Rule | Refined Policy (`#3153`) | Why |
| --- | --- | --- | --- |
| Primary editing tabs / blocks | Block names only: `Things`, `Kinds`, `Lists`, `Numbers`, `Questions` | **Keep block names as primary tab labels**, and allow optional subtle subtitle/tooltip naming the formal concept (e.g., `Kinds · Ontology`, `Lists · Taxonomy`, `Numbers · Metrics`). | Preserves D-21's plain, uncluttered tab bar while letting technical users map straight to industry standards. |
| Standalone well-known tools/views | Not explicitly covered (focused on the 5 semantic-layer tabs) | Explicitly allow **`Glossary`**, **`Tags`**, **`Ontology`** (model inspector), and **`Topology`** (connection structure / domain map) as clear UI labels. | Those four words are already widely understood outside academia; hiding them hurts discoverability and interoperability. |
| Reserved collision words | `Layers` = board only; `tiers` = sync stack | **Keep both**, **plus** note active `privacy_tier` (`tier1_private` / `tier2_research`) explicitly as **Privacy Tier** (distinct from sync tiers) and reserve **`Lens`** with qualifiers (**Saved Query Lens** vs. **Atlas View** vs. **Governance Lens**). | Prevents new collisions introduced since `9dd15ce49^` (e.g., `privacy_tier` and 3 uses of "lens" in `packages/thoughtknot`). |
| GQL clashes (`schema`, `path`) | Flagged in `semantic-layers.md` (B8: rename to `kinds` / `storyline`) | Retain `schema` in JSON/SQL API error codes only for backward compatibility until a coordinated rename wave; in docs/UI/exports, say **`Kinds` / `Graph Type`** (not bare "schema") and **`Storyline` / `Walk`** (not bare "path"). | Aligns with ISO/IEC 39075 (GQL) without breaking existing tests or stored records. |

---

## 4. Modular Spec Split Proposal & Follow-Up Backlog

At `9dd15ce49^`, `docs/design/semantic-layers.md` grew to **1,879 lines** (plus **3,271 lines** across companion docs). Compatible-app implementers (for example, an Excel add-in needing only **Data Dictionary + Numbers**, a Google Docs sidebar needing only **Glossary + Citations + Tags**, or a diagram host needing **Core Graph + Topology + Spatial Layout**) should **never** have to parse a monolith.

### Proposed Modular Spec Layout (`docs/spec/`)

Each module is **<= ~400 lines**, independently versioned (e.g., `core-metamodel v1.0`), carries explicit `Must` / `Should` conformance tests, and declares its **Portable Surface** vs. **Host Responsibilities** section.

```mermaid
flowchart TD
  IDX["00-index.md (charter, conformance tiers, cross-links)"]
  CORE["01-core-metamodel.md (nodes, edges, placements, privacy tiers, formats)"]
  PROV["02-provenance-and-trust.md (trust ladder, confirm_digest, spans, roles, PROV-O)"]
  GLOS["03-glossary-and-vocabularies.md (glossary, shelves, version policies, SKOS crosswalks, health)"]
  TAGS["04-tags-and-taxonomy.md (NFC tags, nesting, Lists, polyhierarchy, facets)"]
  ONTO["05-ontology-and-checks.md (Kinds, SUBKIND_OF, RDFS/OWL vs SHACL, link rules)"]
  PART["06-partonomy-and-groupings.md (is-part-of vs is-a-kind-of, Containers, Groupings)"]
  TOPO["07-topology-and-layout.md (graph topology, cycles, hops, altitude vs spatial layout)"]
  NUM["08-semantic-model.md (measures, metrics, dimensions, units, additivity, datasets)"]
  QRY["09-semantic-layer-and-ai.md (saved lenses, guard_v1/kv_v1, MCP, AI notation card)"]
  EXP["10-interchange-and-loss-manifest.md (GQL, SKOS, OWL/SHACL, PROV-O, JSON Schema, RDFC-1.0)"]
  NAME["11-naming-and-ui-policy.md (D-21 block names, allowed formal terms, GQL clashes)"]

  IDX --> CORE
  CORE --> PROV
  CORE --> GLOS
  CORE --> TAGS
  CORE --> ONT
  CORE --> PART
  CORE --> TOPO
  CORE --> NUM
  CORE --> QRY
  CORE --> EXP
  CORE --> NAME
  GLOS --> ONT
  GLOS --> TAGS
  PART --> TOPO
  ONT --> QRY
  NUM --> QRY
```

| Module | Replaces / Consolidates | Target Size | Required For (Host Conformance Profile) |
| --- | --- | --- | --- |
| `docs/spec/00-index.md` | Top of `semantic-layers.md` + `semantic-layers-next.md` map | ~180 lines | All compatible apps (entry point + profile matrix) |
| `docs/spec/01-core-metamodel.md` | `001_init.sql` contract + `schema.mjs` 3-layer meta + GQL `graph type` + `B1–B5` | ~350 lines | **Profile A: Minimal Reader/Writer** |
| `docs/spec/02-provenance-and-trust.md` | `spec/03`, `spec/15`, `confirm_digest`, `spans`, `vocab.roles`, `released`, `B6/B7` | ~320 lines | **Profile A** (core trust invariant) |
| `docs/spec/03-glossary-and-vocabularies.md` | `glossary` + `graph-spec-glossary.json` + `spec/17` (shelves/crosswalks) + `spec/25` (health) | ~380 lines | **Profile B: Research & Terminology** |
| `docs/spec/04-tags-and-taxonomy.md` | `#3116` + `spec/32` (tags) + `semantic-layers.md` Layer 2 (`Lists`, facets) | ~280 lines | **Profile B** |
| `docs/spec/05-ontology-and-checks.md` | `semantic-layers.md` Layer 1 (`Kinds`) + `spec/17` link rules + `standard-schemas.ts` | ~350 lines | **Profile C: Formal Modeling** |
| `docs/spec/06-partonomy-and-groupings.md` | `#3115` Containers + `#3119` Groupings + `is part of` vs. `is a kind of` rules | ~220 lines | **Profile A / B** |
| `docs/spec/07-topology-and-layout.md` | **New** — `#3117` hops, cycle/DAG rules, `altitude_band`, spatial vs. domain topology | ~300 lines | **Profile D: Canvas / Diagram Host** |
| `docs/spec/08-semantic-model.md` | `semantic-layers.md` Layer 4 (`Numbers`) + Wave 49 + `datasets` + `proof_registry` | ~320 lines | **Profile E: Analytics / Spreadsheet Host** |
| `docs/spec/09-semantic-layer-and-ai.md` | `semantic-layers.md` Layer 5 (`Questions`) + `guard_v1`/`kv_v1` + `ai-card.md` + MCP | ~320 lines | **Profile F: AI / MCP Host** |
| `docs/spec/10-interchange-and-loss-manifest.md` | `graph-spec-formats.json` + `semantic-layers.md` exports (SKOS/OWL/SHACL/GQL/PROV-O) | ~280 lines | All exporters / importers |
| `docs/spec/11-naming-and-ui-policy.md` | `#2551` / `D-21` + refined `#3153` policy + `B8` GQL rename table + `view_layer_table` | ~220 lines | All UI hosts |

### Example Compatible-App Adoption Profiles

- **Microsoft 365 Excel / Power BI add-in:** adopts `01 + 02 + 08 + 10` (reads `datasets`, computes governed Metrics with units/additivity, preserves `confirm_digest` and `proof_registry`).
- **Google Docs / Word sidebar:** adopts `01 + 02 + 03 + 04` (inline Glossary popovers, NFC Tags, shelf-scoped Vocabularies, exact `spans` citations).
- **Whiteboard / Diagram host (e.g., Visio / Miro / Excalidraw adapter):** adopts `01 + 02 + 06 + 07 + 11` (Containers/Groupings, graph vs. spatial topology separation, `view_overrides`, D-21+ labels).
- **AI / MCP assistant host:** adopts `01 + 02 + 09 + 10` (`guard_v1`/`kv_v1`, `not checked` AI writes, notation card + JSON Schema fallback, `PROV-O` attribution).

---

### Proposed Follow-Up Backlog (For Review — Not Yet Created)

All items below are scoped, dependency-ordered proposals ready for owner approval before opening GitHub issues.

1. **`docs(spec): scaffold docs/spec/ modular layout and index (00, 01, 02, 11)`** — Priority: **High** · Area: Spec/Docs
   - Create `docs/spec/00-index.md`, `01-core-metamodel.md`, `02-provenance-and-trust.md`, and `11-naming-and-ui-policy.md` (capturing the refined `#3153` / `D-21` naming table and disambiguating `privacy_tier`, `sync tier`, and the 3 uses of `lens`).
   - Dependency: None (unblocks all other spec modules).
2. **`feat(mcp): expose read-only glossary collection in ALLOWED_READ_COLLECTIONS`** — **Done** (shipped with `glossary` read/write parity in `ALLOWED_READ_COLLECTIONS` and `APP_WRITABLE_COLLECTIONS`).
3. **`docs(spec): author 03-glossary-and-vocabularies.md (porting spec/17 & spec/25)`** — Priority: **High** · Area: Spec/Docs
   - Unify `glossary` records, `graph-spec-glossary.json` (`usedIn` contract), shelves (`global`/`client`/`local`), version policies, SKOS crosswalks, false-friend rules, and 9-signal health scoring.
   - Dependency: Blocked by #1.
4. **`feat(thoughtknot): align tags (#3116) with spec/32 rules (NFC, hex guard, '/' nesting)`** — Priority: **Medium** · Area: ThoughtKnot Core
   - Add Unicode NFC normalization, `#1a2b3c` hex-color rejection, parent-matches-child `/` tag filtering, boolean `or`/`not` filter parsing, and batch rename/merge/delete with revision-backed Undo.
   - Dependency: Informed by `04-tags-and-taxonomy.md`.
5. **`docs(spec): author 04-tags-and-taxonomy.md and 06-partonomy-and-groupings.md`** — Priority: **Medium** · Area: Spec/Docs
   - Formalize Lists/polyhierarchy/facets (separate from tags and kinds) and non-destructive Groupings vs. `is part of` vs. `is a kind of` invariants.
   - Dependency: Blocked by #1.
6. **`feat(thoughtknot): separate edge kinds from placements in Focus Filter (#3117) + add cycle check`** — Priority: **Medium** · Area: ThoughtKnot Core
   - Add explicit relation-scope option (`edges_only` vs. `edges_and_placements`) to `evaluateFocusFilterDb` and introduce a reusable cycle detector helper for `is_a_kind_of` / `is_part_of` / `depends_on`.
   - Dependency: Informed by `07-topology-and-layout.md`.
7. **`docs(spec): author 05-ontology-and-checks.md and 07-topology-and-layout.md`** — Priority: **High** · Area: Spec/Docs
   - Document `Kinds` registry, `SUBKIND_OF` membership, RDFS/OWL vs. SHACL split, `implements`/`satisfies`/`governs` domain/range checks (`ontoWhy`), `decision@1`/`intent@1` packs, and the new Topology module (structural vs. spatial vs. domain maps).
   - Dependency: Blocked by #1.
8. **`feat(thoughtknot): port controlled vocabularies, shelves, crosswalks, and health check (phase 1)`** — Priority: **High** · Area: ThoughtKnot Core + MCP App UI
   - Implement shelf-scoped vocabulary records, crosswalk `maps to` / `differs from` validation, nearest-shelf disambiguation, and confirm-gated health-check fix proposals (with matching Antigravity MCP App UI).
   - Dependency: Blocked by #3 (`03-glossary-and-vocabularies.md`).
9. **`docs(spec): author 08-semantic-model.md, 09-semantic-layer-and-ai.md, and 10-interchange-and-loss-manifest.md`** — Priority: **Medium** · Area: Spec/Docs
   - Define Measure/Metric/Dimension + UCUM/ISO 4217 + anti-double-counting, unified query/AI answer contract, and lossless/loss-reporting export contracts (GQL, SKOS, OWL/SHACL, PROV-O, JSON Schema).
   - Dependency: Blocked by #1, #3, #5, #7.
10. **`chore(thoughtknot): non-breaking terminology sweep for GQL clashes (schema -> kinds/graph type, path -> storyline)`** — Priority: **Low** · Area: ThoughtKnot Docs + Code
    - Align prose, UI labels, and new API fields with ISO/IEC 39075 (GQL) per `semantic-layers.md` B8 while keeping backward-compatible aliases for stored records and error codes during transition.
    - Dependency: Blocked by #1 (`11-naming-and-ui-policy.md`).

---

## Verification Sources Inspected

- **Active codebase (`origin/main` at `fdf85b723`):** `packages/thoughtknot/src/schema.mjs`, `core-constraints.mjs`, `core-repo.mjs`, `core-repo-crud.mjs`, `core-repo-entities.mjs`, `core-repo-helpers.mjs`, `core-repo-tags-focus.mjs`, `core-repo-search-groupings.mjs`, `core-repo-slice5.mjs`, `sqlite-vault-store.mjs`, `sqlite-vault-helpers.mjs`, `mission-derived.mjs`, `mcp-tools-schema.mjs`, `server-core-tags-routes.mjs`, `server-core-search-routes.mjs`, `migrations/001_init.sql`, `migrations/002_node_tags.sql`; `packages/thoughtknot/web/mcp-app.js`, `mm-stage4.js`, `tags-ui.js`, `focus-filter.js`, `research-groupings-ui.js`.
- **Archived pre-streamline baseline (`9dd15ce49^`):** `docs/design/semantic-layers.md` (1,879 lines), `docs/design/semantic-layers-next.md` (1,196 lines), `requirements/graph-spec-glossary.json` (535 lines, 30 terms), `requirements/editor/77-semantic-layers-one-name-for-each.md`, `packages/research/spec/02-data-model.md`, `17-vocabularies.md`, `25-vocabulary-health.md`, `32-tags.md`, `packages/research/src/js/{51-vocab-tree,73-vocabulary,73a-skos,74-crosswalk,75-ontology,75b-vocab-health,75c-vocab-coverage,75g-vocab-superseded,44a-tags}.js`, `packages/core/src/{standard-schemas,schema-checks,measures}.ts`, `packages/core/src/view-types/view-layer-table.ts`, `packages/graph-spec/src/{mesh/types-instances,lenses/saved-lenses,axioms/axioms}.js`.
- **Issue references:** `#3153` (audit scope), `#2551` (`layer_word_one_meaning` / `D-21`), `#3115`–`#3119` (Containers/Elements, Tags, Focus Filter, Search & Filter, Research Groupings), `#3177` (`packages/studio` -> `packages/thoughtknot` rename).
