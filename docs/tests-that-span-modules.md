# Tests that span modules

A module's tests sit in a file named after it (CONTRIBUTING.md, "Naming"). The tests below test behaviour across
modules, or the repository itself. They are named after their subject and listed here instead, each with what it
proves. A new one goes in the group of its subject. `test/conventions.test.js` fails on a test file that is neither named
after a module nor listed here, and on a listed file that is missing.

## Open and portable

- `test/open-no-lock-in.test.js` — the library is open source, with no vendor's SDK, and builds on each platform
  (open_no_lock_in). It reads the repository.
- `test/portability.test.js` — the app works offline, and a corporate install starts no server (portable_no_servers).
  It draws with the core and reads the repository.

## The repository

- `test/old-editors-gone.test.js` — the retired editors stay out: no file, workflow, import or workspace of them is left
  (ES§13, old_editors_retired).

## The core: test runs

- `packages/core/test/test-run-source.test.js` — what a test run reads: live, a snapshot or a copy (editor spec §35).
- `packages/core/test/test-run-certainty.test.js` — a test run leaves certainty as it is, unless it opted in (§35).
- `packages/core/test/side-effects-stubbed.test.js` — a test run stubs each side effect and reaches nothing outside
  (§35).
- `packages/core/test/saved-scenarios.test.js` — a scenario saved from a test run is never rerun, faded or enforced
  (editor spec §35). It spans `scenarios.ts`, `test-runs.ts` and `process-core.ts`.

## The core

- `packages/core/test/connector-contract.test.js` — every connector meets one contract: statements that cite the
  place, its version and line. The join is the same for every kind of place (editor spec §63, connector_contract).
- `packages/core/test/abuse.test.js` — no sequence of edits or text crashes the viewer (spec §12).
- `packages/core/test/kind-lanes.test.js` — kinds that link in order each get a lane in rows and a plane in space. The
  View menu says so, and its switch turns it off (editor spec §68, layout_kind_lanes).
- `packages/core/test/progressive-draw.test.js` — a massive graph is drawn in steps. The overview comes first. Then
  come the chosen group and those nearest the middle, each added to the picture (editor spec §53, scale_progressive).
- `packages/core/test/level-of-detail.test.js` — a massive graph opens as one box for each group. A group shows its
  things only when zoomed in on. The screen is never given more than it holds (scale_level_of_detail).
- `packages/core/test/mesh-work-in-engine.test.js` — pathfinding, centroids, altitude and transitions are the engine's.
- `packages/core/test/no-upkeep.test.js` — an edit refreshes a note's clusters, centroids, groups and lens lists. The
  person takes no step (editor spec §31, derivations_need_no_upkeep).
- `packages/core/test/bidi-labels.test.js` — each element of the display layer that shows the person's own names,
  labels or values is read from its first strong letter. It is set apart from the words around it
  (`unicode-bidi: plaintext`). Each is an element the layer makes (editor spec §42, bidi_labels).
  - In the drawing and every picture of it, a label with a right-to-left letter is wrapped in Unicode's first strong
    isolate. The Python library does the same to the same cases (`bidi-label-cases.json`).
  - It stays partial until a real browser checks that each label fits its box.
- `packages/core/test/words-files.test.js` — the translation files in `packages/core/translations/` (editor spec §42,
  translations_as_files). Each is named by its language tag and holds the source's keys and placeholders. Each is
  listed for the core. The folder's README.md is the translators' guide.
- `packages/core/test/words-in-code.test.js` — the display layer's code holds no words a person reads: each comes
  from the catalogue by key (editor spec §42, words_catalogue). The few kept are listed, each with why.
- `packages/core/test/locale-bytes.test.js` — the editor writes the same bytes in every setting. No language, locale
  or direction changes an edit, an export's data or the layout source (editor spec §42, locale_never_changes_bytes).

## Core tests kept from the old drawing screens

- `packages/core/test/level-space.test.js` — each thing in space has its box on the screen (ES§68, level_space).
- `packages/core/test/space-mini-map.test.js` — the plan of the view in space and what the camera sees of it (ES§24).
- `packages/core/test/stage-cards-fit.test.js` — cards make room for one that grows (ES§73, render_cards).
- `packages/core/test/view-types/table-view.test.js` — the table view's rows and columns.
- `packages/core/test/viewport-size.test.js` — the setting for how tall a drawing may be (ES§24).

## The core: connectors

- `packages/core/test/connector-database.test.js` — a table of a SQLite database after FROM, read by its mapping
  (editor spec §63, connector_files_to_gql).
- `packages/core/test/connector-workbook.test.js` — a sheet of an Excel workbook after FROM, read by its mapping
  (editor spec §63, connector_files_to_gql).
- `packages/core/test/connector-files.test.js` — files other than GQL broken into cited statements (editor spec
  §63, CN2). It spans the CSV reader, its mapping, its connector and the join.

## The core's views

- `packages/core/test/stay-put.test.js` — a thing already shown stays where it is (editor spec §68, things_stay_put).
  Its check, in `stay-put-fixtures.js`, fails on a shown thing that moved on its own. Every view type and the
  exploration pass it.
- `packages/core/test/multi-member-drawn.test.js` — a thing in two clusters is drawn in each region, with the same
  marker. So is a part with two wholes (editor spec §36, multi_member_drawn).
- `packages/core/test/view-names-fit.test.js` — a name drawn in a box or a names column is cut to its room with an
  ellipsis. It spans `fit-text.ts` and the grid, block, centroid, plan, treemap, containment and matrix views (editor
  spec §36, view_types_offered).
- `packages/core/test/views-as-scaffolds.test.js` — a view says what a complete version needs. Each field a thing lacks
  is drawn as a prompt, and filling one writes it into the graph (editor spec §36, views_as_scaffolds).
- `packages/core/test/display.test.js` — styled views and paths change only what they choose, and keep the locked hues, contrast and legend (editor spec §7).
- `packages/core/test/view-parity.test.js` — every view of the shared table (`python/graph_spec/tests/view_cases.json`)
  is found in its note, read, and returns the things the table gives. Every query outside the view profile gets the
  table's refusal (editor spec §7, views_agree_with_grafeo).
- `packages/core/test/views-across.test.js` — a view saved as shown is written in the style graph, never the data, and reopens the same (editor spec §7).
- `packages/core/test/large-drawing.test.js` — a graph of more than 300 things is laid out the quick way, in one
  direction. It is still drawn whole by the engine, and a person's routing still wins (editor spec §11,
  large_drawn_quick).
- `packages/core/test/edge-cases.test.js` — empty, broken and oversized inputs each give a stated result, never a blank or a crash (spec §9).
- `packages/core/test/edits.test.js` — every edit from the pane round-trips; locking writes a schema the checks pass.
- `packages/core/test/proposals-checked.test.js` — a proposal is run through the graph spec's own change-set check, and
  the answer shown.
  - Every proposal written, removals and decisions included, passes it.
  - A removal is a DELETE, a change of a value a SET, and a change's id is derived from its statement.
  - A decision is kept as a Decision in the note's judgement graph, and a rejected addition leaves the live graph.
  - The decider is the settings' text as typed or "you" (editor spec §17, proposals_checked, decider_named; the graph
    spec's cs-rejected-out).

## The core: undo, copies and exports

- `packages/core/test/undo-over-theirs.test.js` — undo never undoes over a change another program, a sync or another
  pane made to the block. The history starts again from the note as it now is, and Undo and Redo say why there is
  nothing to take back. A change elsewhere in the note leaves undo working (editor spec §9, undo_never_over_theirs;
  §26, cc_undo_safe).
- `packages/core/test/undo-one-block.test.js` — undo stays in its block. Switching the pane to another block starts
  that block's own history, so Undo and Redo never write one block's text into another. A reason that held for the
  block left is not given for the one chosen (editor spec §9, undo_stays_in_its_block).
- `packages/core/test/block-copy.test.js` — the block followed, not its copy. Another program may paste a copy of the
  open block and then edit the original. The session keeps to the original, so Undo never reverts the copy while their
  edit survives. A copy it cannot tell from the block stops it. Every write and Undo is refused, saying so, until a
  block is chosen again (editor spec §9, block_followed_not_its_copy).
- `packages/core/test/notes-export.test.js` — each data export keeps the `///` notes where its format has comments: a
  GQL block's `///` lines and GraphML's XML comments. They are read back as written however hostile. CSV has no
  comments, so it leaves them out. The text an engine is given keeps them too (editor spec §24, note_standard).
- `packages/core/test/sketch-picture.test.js` — an exported image shows the drawings over its graph, pinned where the
  card draws them, in the export's fixed colours. A graph with no drawings exports as before (editor spec §70,
  sketch_reader_picture). It spans export.ts and sketch-marks.ts.
- `test/reader-pictures.test.js` — the command line `scripts/reader-pictures.mjs` brings every picture for readers in a
  folder up to date. Its check fails while one is out of date (editor spec §62, picture_outside_tools). It runs the
  core's folder refresh and its layout engine.
- `packages/core/test/imports.test.js` — the core imports no host.
- `packages/core/test/hosts-boundary.test.js` — the host-side modules of the core (`src/hosts/`, reached as
  `@thoughtknot/core/hosts/<module>`) are imported by no gate or other core module. They are not exported by the entry,
  and import only types from the core (editor spec §19, model_ceiling).

## The graph format library

- `packages/graph-spec/test/characterisation.test.mjs` — the library gives the answers recorded before it moved here.
- `packages/graph-spec/test/changesets.test.mjs` — a change set's author is the session that sent it, never the name in
  its header (editor spec §51, spec_author_from_session; GS4). A header naming anyone else fails, and the set is checked
  as the session's.
- `packages/graph-spec/test/limits.test.mjs` — the reader, the check and a join stop at stated limits. Each limit is on
  size, nesting or join size, with a clear refusal (editor spec §51, spec_read_limits; GS4; `limit-cases.json`).
- `packages/graph-spec/test/guards.test.mjs` — a guard is read in the guard language, `requirements/guard-language.md`,
  and anything else is refused (editor spec §51, spec_guard_language; GS4; `guard-cases.json`).
- `packages/graph-spec/test/serving.test.mjs` — a secret is found by its shape in any value of a graph. The editor finds
  it the same way (editor spec §51, spec_secrets_and_fences; GS4; `secret-cases.json`).
- `packages/graph-spec/test/hashes.test.mjs` — every hash names its algorithm, as `requirements/hashes.md` says, and a
  bare one is refused. A judgement or a serving edited after its hash was made is reported (editor spec §51,
  spec_hashes_named; GS4; `hash-cases.json`).
- `packages/graph-spec/test/commas.test.mjs` — both readers read a missing comma the same way, and write it into the same corrected text.
- `packages/graph-spec/test/escapes.test.mjs` — both readers read quoted text's escapes as GQL does. They refuse one GQL
  does not name, with the fix that doubles the backslash, and quote a text alike (req:3.gql-escapes; one table,
  `escape-cases.json`).
- `packages/graph-spec/test/problem-codes.test.mjs` — every problem the JavaScript reader raises passes a stable code
  from `src/reader/problem-codes.json`, with that code's message and fix. The blocks of `problem-code-cases.json` are
  refused with their codes (editor spec §42, problem_codes).
## The graph format library: formats and versions

- `packages/graph-spec/test/format-version.test.mjs` — both readers read a block in their own format or none named.
  They refuse a newer major with GN106 (format_version_named; one table, `format-version-cases.json`).
- `packages/graph-spec/test/grammar.test.mjs` — the notation's grammar, `requirements/graph-spec-grammar.json`, covers the
  graph line, the containers and the value types. Cases made from it read to recorded answers, and text outside it is
  refused with its code (spec_grammar; one table, `grammar-cases.json`).
- `packages/graph-spec/test/canonical.test.mjs` — a graph written two ways gives one canonical form and one hash. A
  second hash made from the steps of `requirements/graph-spec-canonical.md` matches the library's
  (spec_canonical_form; one table, `canonical-cases.json`).
- `test/public-api.test.js` — each operation in `requirements/graph-spec-library-api.json` exists in the JavaScript
  library with its listed shape. No problem code in `graph-spec-problem-codes.json` changes meaning (spec_library_api).

## The graph format library: the written spec

- `test/graph-spec-formats.test.js` — every format the code reads or writes is in `requirements/graph-spec-formats.json`.
  Each says what it keeps and drops, and names a round-trip test that exists (spec_formats_listed).
- `test/graph-spec-ai-wire.test.js` — the change set header and the serving rule's pinned fields match
  `requirements/graph-spec-ai-wire.json` (spec_ai_wire).
- `python/graph_spec/tests/test_ai_wire.py` — the view server's serving record, fence marks and token budget match the
  same list (spec_ai_wire).
- `python/graph_spec/tests/test_process_versions.py` — a running instance keeps the process version it started on, and
  moves only by the mapping a new version gives (spec_process_versions).
- `python/graph_spec/tests/test_conserved.py` — a quantity a graph declares as conserved is added up in any domain.
  Each group that does not balance is reported (spec_conserved).
- `packages/graph-spec/test/times.test.mjs` — both readers hold a time written with its zone as the same UTC instant.
  They refuse a time with no offset alike (spec_zoned_time).
## The graph format library: the spec's own words

- `test/graph-spec-readable.test.js` — every decision in `requirements/graph-spec.gql` has a short title, a date and
  one line on why, held in `requirements/graph-spec-decisions.json` (spec_decisions_explained).
- `test/graph-spec-erratum.test.js` — no rule's words in `requirements/graph-spec.gql` are cut short or carry a stray
  mark, and `requirements/graph-spec-erratum.json` lists each repair (spec_text_restored).
- `test/graph-spec-glossary.test.js` — each term in `requirements/graph-spec-glossary.json` has one plain sentence and
  links to exactly the rules that use it. A rule statement over 25 words stays on a record that only shrinks
  (spec_glossary).
- `test/graph-spec-display-rules.test.js` — no rule in `requirements/graph-spec.gql` says how something looks, and
  a judgement that supersedes another is the current one while the old one is kept.
- `test/graph-spec-ai-rules.test.js` — one spec rule says what a change set may remove. Who proposed it is stated
  once, in the change-set header (spec_ai_rules_agree).
- `test/gentle-words.test.js` — no shown sentence calls a state overdue, paradox or excuse. Every likelihood word
  is said with its range. Altitude has a plain first sentence (spec_gentle_words).
- `test/graph-spec-conformance.test.js` — the engine catalogue names the spec's current version. Its known answers are
  the suite's. The reference engine is pinned to the version in the Python lock file (spec_engine_catalogue).
- `python/graph_spec/tests/test_library_api.py` — the same list and the same codes, checked against the Python library
  (spec_library_api).
- `packages/graph-spec/test/spec-version.test.mjs` — both readers read a block written to their own Graph Spec major, an
  older one, or none named. They refuse a newer major with GN107 and a fix that says to upgrade (spec_version_in_files;
  one table, `spec-version-cases.json`).
- `packages/graph-spec/test/mesh-parity.test.mjs` — every shared mesh case, joins included, gives the bytes whose hash
  `mesh-parity-cases.json` holds (mesh_engine_parity).
- `packages/graph-spec/test/join-every-author.test.mjs` — identical edits from any author join alike. A text merge that
  picks a value leaves the dispute for a person (same_join_every_author; `join-every-author-cases.json`).
- `packages/graph-spec/test/process-core.test.mjs` — the process core and its runs, across `src/process/core.js` and
  `runs.js`. It covers eight kinds, transitions, guards as data, the run log and nested machines (editor spec §34;
  `process-core-cases.json`).
- `packages/graph-spec/test/mesh-one-format.test.mjs` — a block of schema and inserts is read once. The lens
  rules answer about its things and its schema alike (mesh_one_format; `mesh-one-format-cases.json`).
- `packages/graph-spec/test/layout.test.mjs` — the layout source is byte-identical to the Python library's.
- `packages/graph-spec/test/lint-parity.test.mjs` — the JavaScript dialect linter matches the Python one.

## The graph format library: its types

- `packages/graph-spec/test/typed.test.mjs` — the library's JavaScript is type-checked in strict mode. A file not typed
  yet is held in `untyped.json`, a list that only shrinks (one_code_style; CODE-1).

## The Python library

- `python/graph_spec/tests/test_readers_agree.py` — both readers give the same answer to blocks made at random from one
  grammar, `requirements/graph-spec-grammar.json`. A pull request reads a few hundred; the nightly readers-agree workflow reads 20000
  (spec_grammar; ARCH-5).
- `python/graph_spec/tests/test_gql_or_notation_line.py` — a line is told as GQL or as the notation by the grammar's
  cases, in both readers. A GQL line in a notation block reads (gql_or_notation_line).
- `python/graph_spec/tests/test_changeset_header.py` — a change set's first line is read as the reader reads a
  block's, in the engine's copy and the rules'. Lines end at LF only, and whitespace is GQL's set.
- `python/graph_spec/tests/test_engine_gets_corrected.py` — every route to the engine gives Grafeo the reader's
  corrected text. So a link type without its colon is accepted by both parsers. The text keeps the block's own lines
  (req:3.engine-gets-corrected, req:3.engine-text-keeps-lines).
- `python/graph_spec/tests/test_engine_gets_commas.py` — every route to the engine gives Grafeo the reader's corrected
  text, with each missing comma written in. It goes at the end of the code on its line. So a block missing one loads as
  the profile parser reads it, and no line is added (req:3.engine-gets-commas, req:3.engine-text-keeps-lines).
- `python/graph_spec/tests/test_engine_text_comments.py` — every route to the engine gives Grafeo each whole-line
  comment as a `/* */` comment on its own line. A `*/` in its text is broken up, and a line ends at LF only
  (req:3.engine-keeps-comments, req:3.engine-text-keeps-lines).
- `python/graph_spec/tests/test_problem_codes.py` — every problem the Python reader raises passes the stable code
  `problem-codes.json` gives it, the same as the JavaScript reader's. The blocks of `problem-code-cases.json` are
  refused with the same codes (editor spec §42, problem_codes).
## The Python library: formats and versions

- `python/graph_spec/tests/test_format_version.py` — the Python reader reads the cases of `format-version-cases.json`
  as the JavaScript reader does, and refuses a newer major format with GN106 (format_version_named).
- `python/graph_spec/tests/test_grammar.py` — the Python reader gives the grammar's cases the JavaScript answers.
  It reads each value type and refuses text outside the grammar (spec_grammar).
- `python/graph_spec/tests/test_canonical.py` — the Python reader gives the canonical cases the recorded hashes
  and tells different graphs apart (spec_canonical_form).
- `python/graph_spec/tests/test_spec_version.py` — the Python reader reads `spec-version-cases.json` as the JavaScript
  reader does. It refuses a newer major Graph Spec with GN107 (spec_version_in_files).
- `python/graph_spec/tests/test_mesh_parity.py` — every shared mesh case gives the same bytes as the JavaScript
  library, by the hashes of `mesh-parity-cases.json` (mesh_engine_parity).
- `python/graph_spec/tests/test_join_every_author.py` — the Python library gives the answers of
  `join-every-author-cases.json`, whoever made the edits (same_join_every_author).
- `python/graph_spec/tests/test_process_core.py` — the Python library's `core` and `runs` give the answers of
  `process-core-cases.json` (editor spec §34).
- `python/graph_spec/tests/test_mesh_one_format.py` — the Python library reads the block of `mesh-one-format-cases.json`
  once and its lens rules give the same buckets (mesh_one_format).
- `python/graph_spec/tests/test_drawing_problem_codes.py` — each problem the Python drawing reader finds in a note or
  a style graph has a stable code. It comes from `packages/core/src/drawing-problem-codes.json` or the reader's own
  table. The notes of `drawing-problem-cases.json` give the same codes as the core gives them (editor spec §42, problem_codes).
- `python/graph_spec/tests/test_escapes.py` — the Python reader answers `escape-cases.json` as the JavaScript one does, and what the engine writes for Grafeo keeps a text's escapes (req:3.gql-escapes).
## The Python library: ids, limits and layout

- `python/graph_spec/tests/test_id_once_engine.py` — every route to the engine reads the block with the reader first.
  So no id reaches it twice in a graph (req:3.engine-reads-first, req:3.id-once).
- `python/graph_spec/tests/test_ids_engine.py` — every route to the engine refuses a SET of a node's id. It also
  refuses a node id that is not text, read by the reader first (req:3.set-keeps-id, req:3.id-is-text).
- `python/graph_spec/tests/test_guard_language.py` — every Python reader of a guard answers `guard-cases.json` as the
  JavaScript one does (editor spec §51, spec_guard_language).
- `python/graph_spec/tests/test_serving_fences.py` — the view server refuses a secret and a graph not granted. No graph
  text can close its fence (editor spec §51, spec_secrets_and_fences).
- `python/graph_spec/tests/test_limits.py` — the Python library stops at the limits of `limit-cases.json`, as the
  JavaScript one does (editor spec §51, spec_read_limits).
- `python/graph_spec/tests/test_hashes_named.py` — the Python library and Grafeo answer `hash-cases.json` as the
  JavaScript one does. Both refuse a change set made against a bare state (editor spec §51, spec_hashes_named).
- `python/graph_spec/tests/test_layout_source.py` — the Graphviz source is the one written before the move.
- `python/graph_spec/tests/test_licences.py` — every Python package carries an allowed licence.
- `python/graph_spec/tests/test_parity.py` — the Python library gives the JavaScript library's answers.
- `python/graph_spec/tests/test_public_names.py` — each entry point declares its public names. `js_parity.json`
  names the Python twin of each JavaScript export (spec §41, lib_public_api).
- `python/graph_spec/tests/test_wheel.py` — the library builds as a wheel that installs and reads a note. The release
  attaches it (lib_github_release).
- `python/graph_spec/tests/test_reader_agrees_with_grafeo.py` — the reader and its plain rules give Grafeo's answers, Grafeo being the reference engine and a test dependency only (req:17.engine-agreement).
- `python/graph_spec/tests/test_view_parity.py` — Grafeo, running each view of `view_cases.json` as written, returns the
  things the core returns (editor spec §7, views_agree_with_grafeo). It is given a fixed list of GQL's and Cypher's
  words. It refuses as a name and as a kind exactly the words the core keeps from them.
- `python/graph_spec/tests/test_settings.py` — what a host sets after importing the library.

## The libraries' examples

- `test/library-examples.test.js` — the libraries' runnable examples, `examples/js` and `examples/python`, read and
  check a block with every rule passing (API-12). CI's `examples` job runs each one from the release archive's layout.

## Colours and direction

- `test/forced-colours.test.js` — every view in forced colours and with more contrast asked for (editor spec §44,
  forced_colours).
  - Each sheet gives every colour token its system colour (`FORCED_TOKEN_COLOURS`). For more contrast, secondary text
    and lines take the full text colour (`MORE_CONTRAST_TOKENS`).
  - The drawing draws each box, line and word in the system's colours, in the plugin and as the page's image.
  - Nothing is shown by a shadow alone, and no focus ring is hidden without another way of showing focus. Only the
    rules listed keep their own colours.
- `test/storage-contract.test.js` — every note storage backend passes the one storage contract of
  `packages/core/src/storage-contract.ts` (editor spec §41, storage_contract). The backends are memory, a
  workspace of files and a GitHub repository. A new backend joins the list in this file. Encryption, sync and
  history plug in as layers (`layered` in `note-storage.ts`), and a backend with layers on passes too.
- `test/sample-plugin.test.js` — the sample plug-in outside the packages, `examples/sample-plugin`, runs as a host
  runs one it did not ship (API-10). It loads in a real thread with no network, and each thing it adds passes its
  point's contract over the port.

- `test/board-theme.test.js` — the board follows the tokens, both themes, forced colours and reading direction, as
  every other view does (editor spec §45, board_look_and_direction).
  - In the host's own colours each colour of the board's picture is a host token. A fixed theme uses its own colours.
  - In forced colours each item, connector and arrow takes the system's colours, the chosen item its highlight.
  - Right to left, an item's words start at its right edge, and its marks swap sides. Items keep their places.

## Languages, tokens and text size

- `test/theme-tokens.test.js` — the interface is styled through the design tokens alone (editor spec §44,
  ui_theme_tokens).
  - Every rule of `styles.css` and the browser page's `page.css` reads a `--gn-*` token (`THEME_TOKENS`) or an
    element's own measure, never a host's variable.
  - Each sheet maps its host's theme to every token in one block. Obsidian's does so by the core's table
    (`obsidianTokenValue`), and the page's from the theme it is built with.
  - Every animation takes its time and easing from a motion token.
  - No token takes a name the drawing's own colours use.

## The architecture's layers and areas

- `test/layers.test.js` — each layer imports only the layers below it, as `requirements/architecture.gql` says. It
  reads every import of the shipped code (editor spec §43, layers_checked; `node scripts/layers.mjs`).
- `test/code-structure.test.js` — each shipped file of a part with areas sits in one area of `requirements/architecture.gql`.
  No area is over its ceiling, and the Architecture page draws the areas (editor spec §43, structure_checked). The
  research app's modules take their area from the `area:` line of their claim files in `packages/research/numbers/`.

## Test tooling and the build status's parts

- `test/core-exports-used.test.js` — every export of the core is named somewhere else in the repository, so an export
  nothing reads is taken out, not kept in case.
- `test/prepare-pr.test.js` — FLOW-4: `npm run prepare-pr` writes every record a pull request carries. CI runs it in check
  mode and names every stale record at once. A change to words alone gets no Claude review.

## Running only a change's tests

- `test/import-graph.test.js` — the import graph, and the tests that reach a changed file through it. It covers imports
  by path and by package name, and a file or folder a test names to build or walk. It also covers how
  `npm run test:changed` picks them (editor spec §13, affected_tests_by_imports).
- `test/changed-tests.test.js` — the order `npm run test:changed` runs in. The test files a change edits run first. They
  are the likeliest to fail. The order never changes which tests run (editor spec §13, touched_tests_only).
- `test/cheap-checks.test.js` — the quiet test run, running only a change's tests and the search ignore file.
- `test/agents-guide.test.js` — the short AI guide, AGENTS.md, stays slim, and its handbook holds the detail.
- `test/build-status.test.js` — the build status's pure part. It covers the requirements a pull request moves, found
  from the tests it newly marks written. It also covers the stage an event gives, which value may replace which, and the
  comment and the annotations.
- `test/build-status-gh.test.js` — the build status's calls to GitHub, through in-memory stand-ins for `gh`. They cover
  a pull request, the requirements file at a ref and its size, CI's run and the releases. They also cover the pull
  requests merged in a span, the one comment, leaving it on a locked conversation, and the two tokens kept apart.
- `test/build-status-seed.test.js` — the first values the mirror gives an item that has none. They are Released,
  Merged, In PR or Not started, with the built-in Status to match. A draft release does not count. It checks the tally
  `--check` prints, and that a value already set is never overwritten (only Todo replaced).
- `test/build-status-gh-lock.test.js` — leaving the comment on a conversation that may be locked. A pull request is
  unlocked only when its own `locked` field is true; a refusal that says blocked unlocks nothing. The lock is taken up
  again with the repository's retry, or the pull request is said to be left unlocked.
- `test/build-status-gh-lists.test.js` — the open pull requests and those merged in a span, of this repository's own before any cap, past a crowd of fork pull requests.
- `test/build-status-board.test.js` — the build status's project board: each item's Build status and Status, and
  setting either. The issues are read with the workflow's token, and the project with the project token alone. Every
  trouble that is the board's own is tried.

## The build status: runs, claims and workflows

- `test/build-status-run.test.js` — the build status event by event.
  - The events are a pull request opened, CI's checks failing and passing, its merge and closing, and a release.
  - It covers the pull requests it leaves alone: a fork, a stale one, one merged elsewhere. It covers a very large one
    too.
  - A project token that is missing, expired (401) or refused warns and never fails.
- `test/build-status-env.test.js` — the build status run whole from a workflow's environment. It covers the event file,
  the two tokens each to its own runner, the exit code, and a requirements file too large to read.
- `test/build-status-started.test.js` — Started on: the day a pull request of this repository first took a requirement
  on, by its copy or its Requirements line.
  - It is set once. It is kept when the pull request merges, or while another pull request holds the item.
  - It is cleared when the pull request closes unmerged and nothing else holds it.
  - The mirror's seed sets the earliest such day where none is. It clears it only for an item Not started. It keeps it
    for one proved, `part` on main (1 of 3 tests written and merged), or In PR or later.
- `test/build-status-claims.test.js` — the built-in Status field (Todo, In Progress, Done), and an item two pull
  requests hold. It also covers the `Requirements:` line of a draft pull request, the only part of its untrusted
  description that is read.
- `test/build-status-comments.test.js` — the comments after a pull request is closed and locked. They are the Merged
  comment, and the Released comment a release leaves on each pull request it moves. It is left by unlocking, commenting
  and locking again, and every way that can fail is tried.
- `test/build-status-workflow.test.js` — the two build status workflows. They are woken only by the checks of a pull
  request, a push to main and a release. The project secret is given only to the script on main. No event text goes in
  a command line, and they hold least privilege.

## The Copilot Cowork skill

- `test/prompt-pack.test.js` — the prompt pack for assistants with no code access (ES§80, prompt_pack_current). It is
  made from the format guide and fits the smallest instruction limit. Every example reads through the core. It spans
  `scripts/prompt-pack.mjs`, `docs/prompt-pack` and the core.

## The outside hosts' gates

- `test/author-ban-one-check.test.js` — one core check refuses an author kind or a provenance link, however it is
  written (ES§77, author_ban_one_check). It spans the AI answer, text to graph and the Cowork script.
- `packages/core/test/proposer-set-by-core.test.js` — changes from the code side are proposed under the core's own
  proposer. A name the code sends is not used (ES§77, proposer_set_by_core). It spans exports and proposals.

- `test/outside-graph-limited.test.js` — a graph from outside is read with no source and no named place. It brings things
  and links only (ES§77, outside_graph_limited). It spans the core's sources and the repository extract.

## The library's release

- `test/lib-release.test.js` — each release publishes the library on GitHub, never on npm (spec §41, lib_github_release).
  `scripts/library-release.mjs` builds two packages, graph-spec and the core, and the test installs both with no
  registry and runs a program on them.
  - `scripts/changelog.mjs` writes the release notes: the pull requests merged since the last release, and a Library
    changes section. That section says what the interface added or broke, and the version rule (version_promise_told).
  - `--check` refuses notes without it. The release runs it before it drafts, and the release check tries it first.
- `test/lib-public-api.test.js` — the library's public interface (spec §41, lib_public_api). It is declared in
  `public-api.json`, which `node scripts/public-api.mjs --update` writes. A break since the last release fails
  unless the package takes a new major version. Before 1.0.0 that is the leftmost part that is not 0, such as 0.8.0.

## The graph spec

- `test/check-requirements-reworded.test.js` — FLOW-5: a proved requirement's rule is reworded only when a commit message
  or the pull request body names its id.

- `test/graph-spec-text.test.js` — the graph spec's text is in `requirements/graph-spec.gql` (spec §13,
  graph_spec_in_repo; ARCH-11). Every § either library cites is one of its sections; the editor's own say "editor spec".
- `test/graph-spec-version.test.js` — the graph spec is Graph Spec 1.0. A change to its rules needs a new
  version and a changelog line. The line holds its decision and the owner's approval (spec §51, spec_versioned; GS2).
- `test/release-notes.test.js` — release notes name the Graph Spec version and the conformance count. The library
  archive holds the spec, its version and its cases (spec §51, spec_version_released; GS2).
- `test/spec-to-notation.test.js` — the whole editor spec is written in the plain notation and read back, section by
  section, with nothing lost. The ES§77 proof page is up to date (notation_read_directly).
- `test/ai-card.test.js` — the notation card a model is given holds its JSON Schema exactly. It names each block's
  layer as the generator does. Its plain and JSON example answers read to the same lines (notation_ai_output).
- `test/notation-read-directly.test.js` — the JavaScript reader reads every shared notation case, and every example
  in the design, to its recorded reading. A line takes its layer from its block (notation_read_directly).
- `test/notation-taught-form.test.js` — one form is taught for each job, in words for a kind and properties. Every
  other form still reads to the same graph (notation_taught_form).
- `test/comment-after-space.test.js` — `//` starts a comment only at a line's start or after a space, in the GQL and
  notation readers and in drawing. Straight after code it is GN103, whose fix adds the space (comment_after_space).
- `test/notation-format-named.test.js` — the grammar, `tk`, the phrase list, the card, its schema and both readers
  carry one format. An older reader shows a newer block as one problem (notation_format_named).
- `test/block-names-table.test.js` — a graph line names its block by a taught name in any case, or an old word. Any
  other word is GN552, naming the nearest block (block_names_table).
- `test/test-record-follows-rule.test.js` — a reworded rule's written tests are marked planned in the same change.
  That move back is accepted (test_record_follows_rule).
## The graph spec: its sections and proofs

- `test/section-citations.test.js` — a section number names its spec, GS§ or ES§. A new bare one fails, and the old
  ones sit on a record that only shrinks. Section 2 is marked withdrawn, and a cited rule id names a rule
  (spec_sections_named; GS2).
- `test/graph-spec-index.test.js` — the graph spec file is true to itself (spec §51, spec_index_true; GS1): its counts,
  the paths it names, and no pending rule that a test proves.
- `test/graph-spec-proved.test.js` — every graph-spec rule a test here cites by its id counts as proved (spec §51,
  spec_rules_proved; GS1). A 'general' proof or a case kept outside the repository counts for nothing.
  `quality/graph-spec-unproved.json` lists the rest, and it only shrinks: `node scripts/graph-spec-proved.mjs --update`.
  A rule also counts as proved when its proof names a test in a conformance case kept here.
- `python/graph_spec/tests/test_conformance_suite.py` — the graph spec's conformance suite passes on the code here
  (spec §51, spec_conformance_in_repo; GS1). The suite is in `python/graph_spec/conformance/`.
- `test/notation-format-of.test.js` — formatOf gives a block its format the same in both readers (notation_format_named).
  The grammar says where each block is stored. Its value table and list form are in part of list_values_held.
- `python/graph_spec/tests/test_format_of.py` — the Python twin. format_of gives the same answers for the shared cases.
  The reader agrees with the grammar.

## The repository, its community files and device checks

- `test/check-parse.test.js` — the pre-commit hook refuses a staged JavaScript or TypeScript file that does not parse.
- `test/classification.test.js` — the content check refuses confidential or personal files.
- `test/conventions.test.js` — the conventions on this page.
- `test/history-blobs.test.js` — the history check reads only blobs, a bounded group at a time, so its memory stays
  bounded however long the history grows.
- `test/community-files.test.js` — the code of conduct says how to report a problem in private. `TRADEMARKS.md` keeps
  the name for the original. CONTRIBUTING.md and the pull request template ask for every commit to be signed off
  (editor spec §13, community_files). `SECURITY.md` names the supported versions, a private way to report and a
  reply time (security_policy).
## Community rules, Apple's terms and the working group

- `test/apple-terms.test.js` — the rules we keep for Apple's developer terms (spec §41, apple_terms;
  `docs/apple-terms.md`). Nothing people read claims that Apple vouches for ThoughtKnot. `TRADEMARKS.md` names Apple's
  marks as Apple's. The app id stays under thoughtknot.app, and no workflow holds an App Store key.
- `test/working-group.test.js` — `docs/agents/ROLES.md` gives Roger, Claude, Antigravity and Grok their work,
  labels and branches, and repeats the rules each keeps. `AGENTS.md` points to it.
- `test/ethos.test.js` — the project's ethos (`requirements/ethos.gql`). Every rule names the requirements that check
  it, or says a person checks it or nothing does yet, and only requirements that exist. Each fault is named. The wiki's
  Ethos page shows each principle and each rule's state (editor spec §41, ethos_checked).
- `test/fixed-sleeps.test.js` — no new fixed sleep in the tests. An awaited `wait(20)` or the like outside a polling
  loop is held, file by file, to the allowance in `test/fixed-sleeps.json`. That allowance only goes down
  (`node scripts/fixed-sleeps.mjs --tighten`).
- `test/long-functions.test.js` — no new function over 100 lines in the code that ships. Those already longer are held,
  each to its lines, by `test/long-functions.json`, which only goes down (`node scripts/long-functions.mjs --tighten`).
- `test/unnamed-modules.test.js` — no new core module over 100 lines without a test named after it. Those already
  without one are listed in `test/unnamed-modules.json`, which only shrinks (`node scripts/unnamed-modules.mjs --tighten`).

## The GitHub mirror of the requirements

- `test/github-project.test.js` — the GitHub mirror of the requirements as a person runs it. The real workstreams file
  puts every requirement of slices 3 and 4 in exactly one workstream. It may name ids a later copy brings. The command
  is a dry run by default, with no network call.
- `test/github-project-desired.test.js` — that mirror's desired state. It covers the first clause of a rule, and each
  issue's title, body, labels and open or closed. It also covers the marker, and the project's fields and options.
- `test/github-project-gh.test.js` — that mirror applied through an in-memory stand-in for `gh`. It covers a first
  apply, a second that changes nothing, and drift put right. A removed requirement is labelled and closed, and nothing
  is ever deleted.
- `test/github-project-gh-owner.test.js` — that mirror's project found, made and filled through GraphQL by the owner's
  login. The runner used is one for which every `gh project` verb fails with "unknown owner type". An owner or a list
  that is not there is an error naming the owner, never no projects.
- `test/no-gh-project-verb.test.js` — no script under `scripts/` builds a `gh project …` argument list or names
  `item-edit`. gh checks scopes `PROJECT_TOKEN` lacks, so item values are set and cleared by GraphQL.
- `test/github-project-gh-safety.test.js` — that mirror's care. Every call names its repository or owner, and gh must
  point at the origin's repository. Mutating calls are paced and retried once on a secondary rate limit. A list that hit
  its cap is refused.

## The GitHub mirror: retries, waves and fields

- `test/github-project-retry.test.js` — that mirror's patience.
  - A timeout, a reset connection, a 502, 503 or 504, or "something went wrong" is waited out 5, 15 and 45 seconds and
    tried again. A fourth failure stops the run.
  - A create that went through before the failure is never made twice. Only an issue the signed-in login wrote is
    taken up again.
  - The worst case is 65 seconds of waiting (5 + 15 + 45) for one call. The same again is spent on each look at GitHub
    before a retried create, before the run stops with gh's words.
- `test/github-project-waves.test.js` — that mirror's waves plan, `requirements/waves.json`, read and refused.
  - Each requirement's Wave and Order are derived from it, and a reordered plan moves Order.
  - It covers the iterations of the Wave field, and the tally `--check` prints. That tally warns of each requirement in
    no wave that is not proved.
  - The real plan holds every requirement of slices 3 to 10 not yet proved.
- `test/github-project-fields.test.js` — that mirror's fields that are not a single choice, each derived.
  - Closed on is set on close from the issue's closedAt, for one closed before the field existed too. It is cleared on
    reopen, unchanged when right and put right when not.
  - Wave is an iteration field with a wave's dates, and Order a number. Both are moved by a reordered plan and cleared
    for a requirement in no wave. An iteration is kept by its id when its dates change.
  - It covers the rule Started on follows.
- `test/github-project-adopt.test.js` — whose issues the mirror and the build status take for their own. They take the
  owner's and the workflows' bot's (`app/github-actions` as gh gives it), never a stranger's or another app's. The
  bot's first apply makes them, and its second changes nothing. An apply by any other login is refused.

## The mirror's workflow and other workflows

- `test/github-project-run.test.js` — that mirror run by its workflow.
  - The issues are written with the workflow's token and by its bot, and the project with `PROJECT_TOKEN` alone. A
    second run changes nothing.
  - A missing or refused project token is a warning, with the issues mirrored alone. A seed with warnings applies
    nothing.
  - `--accept-warnings` and `--allow-removals` are refused, and anything else is an error. No token is printed, and the
    command hands over in GitHub Actions.
  - It covers the time budget. Issues the creator list does not give back are still made once, and never again by a
    later push; the newest issues show them.
  - More than 20 creates on a board with its issues are refused, and GitHub's rate limits are a warning.
- `test/github-project-downgrade.test.js` — that mirror when a requirement's proof goes down, and when GitHub is slow.
  - Proof going down is proved to part or open. The issue is reopened and relabelled, and Status and Closed on are put
    right. The edits are done before any creating.
  - GitHub may be slow to list the bot's new issues. They are looked for again, and the newest issues read too. There
    is no duplicate and no needless stop.
- `test/github-project-workflow.test.js` — the workflow that runs that mirror. It is woken by a push to main alone, and
  `issues: write` is its one write permission. One run goes at a time and none is cancelled. Main is checked out with
  nothing installed, the one command runs, and the project secret is given only to it.
## The merge workflows

- `test/dependabot-merge-workflow.test.js` — the workflow that turns auto-merge on for a Dependabot pull request, so
  it merges once CI is green like every other.
- `test/stuck-prs-workflow.test.js` — the workflow that labels an auto-merge pull request stuck on a conflict with
  main, and comments once so its owner wakes.
- `test/main-guard-workflow.test.js` — the workflow that starts CI on main after a bot merge. While main fails, it
  holds auto-merge, and it turns auto-merge back on once main passes.
- `test/idea-to-board-workflow.test.js` — the workflow that puts an issue labelled idea on the requirements board in
  Backlog. A missing token or status is a warning, never a failure.
- `test/pre-push.test.js` — the laptop checks a push first, and pull requests build no macOS or Windows app on
  GitHub. It covers the pre-push hook and the app builds' systems, paths and concurrency. It also covers the narrower
  build status chain.
- `test/git-env.test.js` — git's hook variables, such as GIT_DIR, reach no command the pre-push hook or run-ceiling
  runs. A test's scratch repository stays its own, so it cannot write to the real .git/config.

## Claude's workflows

- `test/claude-review-workflow.test.js` — the workflow that leaves Claude's review on a pull request.
  - It is woken by a pull request, never `pull_request_target`. It is skipped for forks, drafts and Dependabot.
  - `pull-requests: write` is its one write permission. The token is given only to the step that checks it and to the
    action.
  - No checkout keeps credentials, and the review approves, pushes and edits nothing.
- `test/working-group-workflow.test.js` — the workflow that lets Sara keep up with the working group discussion.
  - It wakes Claude only when a comment names Sara, at most once a day. Claude writes a draft and has no GitHub tools.
  - Only the post job may write, and only to discussions. It checks out nothing and runs no code of the repository.
  - Only the owner, members and collaborators wake it. A separate job checks the draft from a fresh checkout of main.
- `test/code-scanning-fixes.test.js` — the code scanning alerts of #849, each fixed at its cause (risks SEC-11 to
  SEC-15). Each slow pattern is given text made to slow it, and each one-pass removal is fed nested pieces.
- `test/code-scan.test.js` — the code scan CI runs on every change (#849). It fails on any security problem, and its
  log names only the kind of each problem and how many.
- `test/claude-workflows.test.js` — every workflow that runs Claude (risk TRUST-5). A comment wakes Claude only when
  its author is the owner, a member or a collaborator. No step after Claude, in Claude's own job, runs repository code.
  A file outside the checkout that Claude must read sits in a folder named by `--add-dir`.
- `test/github-project-blocks.test.js` — that mirror's blocked-by links. Each open question's issue blocks the issues
  of the requirements it blocks, made once. A link the requirements dropped is removed, and a person's is kept. A
  refusal by GitHub is a warning, with the issues and project still mirrored.
- `test/github-project-milestones.test.js` — that mirror's milestones, read from the waves file. Each wave names one,
  and each requirement's issue is filed under its wave's. A milestone is due on its last wave's end, and closes once
  its issues are all closed. A person's milestone is kept, and a refusal by GitHub is a warning.
- `test/github-project-plan.test.js` — that mirror's plan: what differs between the desired state and what GitHub holds, for the issues, the labels and the project.

## Benchmarks, licences, network and policy

- `test/instruction-counts.test.js` — the benchmarks' work counted in CPU instructions. Cachegrind's output is read,
  and each case counted less its setup. The claims are checked. Nothing is counted, and it says so, where Valgrind is
  not installed. Every benchmark case still does its work.
- `test/ignore-entries.test.js` — an entry of `.ignore` that git ignores as build output may be missing in a fresh
  checkout. Any other entry that names a file must exist, so a misspelt path is caught.
- `test/licences.test.js` — licences through the whole build chain, and the one allowance for a GPL tool run in CI alone and never shipped.
- `test/offline.test.js` — no network request but the one exception, a send to an AI model the user set up. The
  layout engine makes none. The core's AI send makes none of its own, going only through the transport it is handed.
- `test/no-wasm.test.js` — no host's page policy allows WebAssembly, no host source compiles any, and no package
  depends on Graphviz.
- `test/policy.test.js` — the plugin-store files, supply-chain pins and least-privilege CI. It also covers the one
  module that may reach the network, reached only from the send dialog. Nothing in the AI's folder runs on a timer or
  an event.
## Failure reports and process docs

- `test/report-failure-workflow.test.js` — four workflows report a failed job through one reusable workflow. It writes
  an issue and nothing else. A daily token probe opens an issue on the third refusal in a row (OPS-6, OPS-7).
- `test/process-risks-ops.test.js` — Dependabot watches the Docker image, and the release writes an SBOM. The wiki
  survives a missing Chrome. The docs name every job that writes (OPS-9, OPS-11, OPS-12).

## Workflows

- `test/workflow-timeouts.test.js` — every job of every workflow sets a time limit. So a hung step never holds a
  runner for hours (editor spec §13, ci_jobs_time_limited).
- `test/os-check-workflow.test.js` — the tests on macOS and Windows read as on Linux. Every text file is checked out
  with LF line ends, and Python reads Node's output as UTF-8.
- `test/workflow-keys.test.js` — no workflow names a key twice in one map. GitHub can't read such a file, and shows a
  failed run on every push with no job run (#847).

## The desktop and phone apps

### The iPhone build and upload

- `test/releasing.test.js` — RELEASING.md lists the steps of a release in order and how to go back. It names every
  secret a workflow uses (editor spec §13, release_steps_written).
- `test/release-prepare.test.js` — one command bumps every file that carries the version, both lockfiles included
  (editor spec §13, release_steps_written).
- `test/release-from-main.test.js` — a stable release is built only from a tag on main. The release's first job checks
  the tag before anything is installed, and every other job waits for it (editor spec §13, release_from_main).
- `test/private-model-docs.test.js` — the docs page on reaching a private model from a phone. It covers LM Studio,
  Ollama, `tailscale serve` and the https rule. It names no real machine (ES§19, ai_reach_explained).

## Being public, and pull requests

- `test/settings-export.test.js` — the default branch's whole ruleset and the Pages settings are exported to
  `.github/settings/` and held whole against GitHub's (OPS-8).
- `test/public-readiness.test.js` — fit to be public and kept so. It covers a clean history, and a fresh clone set up
  from the README alone. It also covers GitHub settings that let only a collaborator contribute.
- `test/pr-checks.test.js` — what an AI agent's pull request must say: a `Requirements:` line, its label, no private
  session link, and a test seen failing first. It also covers the workflow that checks this, and the template.
- `test/repository-scans.test.js` — the source scans behind the one network exception. The AI send module is found
  however it is imported, and Obsidian's `request(` is taken for a request. Every timer and event is found.
- `test/repository-walk.test.js` — the repository walk the convention tests share. A build may rename a part file
  while the walk runs. An entry gone by the time it is reached is listed and does not fail the walk.

## What CI runs for a change

- `test/fresh-clone.test.js` — when a pull request runs the fresh clone. It runs only for a change that can alter what
  the README's steps do. That is the steps, the npm scripts, the hook or the git settings (spec §13, Delivery).
- `test/merge-queue.test.js` — the workflows behind the required checks also run in GitHub's merge queue.
- `test/ci-plan.test.js` — what CI runs for a change. A pull request, draft or ready, runs only the tests its change
  reaches, and so does a merge to main. The label `ci:full` runs everything from the next push. The nightly and a
  release run everything, and a failed plan runs everything too (spec §13, touched_tests_only).

## The quality ratchet and the test runner

- `test/record-spread.test.js` — the spread between runs is put in the metrics, so the baseline committed from them
  carries it (OPS-10).
- `test/quality-metrics.test.js` — the quality metrics are held to a committed baseline, and a worse one fails without a recorded reason.
- `test/quality-baseline.test.js` — the baseline cannot be loosened without a reason, is whole, and says which machine measured it.
- `test/quality-instructions.test.js` — the instruction counts in the ratchet.
- `test/quality-suite.test.js` — the coverage reports of a suite split over machines merge into one, a line hit by any share counting as hit.
  - There is one metric for each benchmark, with a small tolerance. It is held only against counts from the same
    machine.
  - It is not measured where Valgrind cannot run, which fails only on Linux. The counts are recorded and printed until
    the baseline holds them.
  - A claim that does not hold always fails. Test duration only warns.
- `test/risk-register.test.js` — the register of known risks is well formed. The release is stopped by an open fix-now
  risk, an overdue one or a stale one. RISKS.md is what the script writes from the register.
- `test/risk-panel-workflow.test.js` — the risk panel workflow runs by hand and spends a Claude session only when
  something moved. It keeps its token to one step, and its one writing job keeps an issue up to date with gh alone.
- `test/second-opinion.test.js` — the second opinion hands a pull request's diff, or the latest panel issue, to the
  owner's own Gemini and Grok tools. It skips one not installed and heads each comment with its model.
- `test/security-alerts.test.js` — the security alerts each release reads, through a fake GitHub and OSV. A stable
  release stops on any open alert, a nightly on high and critical ones, and a list not read is never taken as empty.
- `test/security-workflow.test.js` — the release, its dry run and the nightly read the security alerts in a job that
  installs nothing. The daily Security workflow writes its issue with gh alone, and fixes only on security branches.
- `test/quiet-reporter.test.js` — the quiet test run when a failure's details cannot be passed on, as when an assertion
  holds a function. Every failure is still reported, and the run failed, never crashed.
- `test/run-ceiling.test.js` — every run of the npm test commands, in CI too, is stopped with one line at a memory or
  time ceiling. That happens before a runaway test can exhaust the machine. A run within both passes through unchanged.

## The whole suite on a laptop

- `test/suite-run.test.js` — the whole suite in one run: the very files `node --test` runs, slowest first, as many at
  once as the memory budget allows. A failing test fails the run, and so does a file whose process dies without
  its report. CI's parts are split by measured time, and every file is in exactly one part.
- `test/machine-lock.test.js` — one whole suite at a time on this machine, from any worktree. A lock left behind by a
  run that was killed is taken over, as is one whose process number now belongs to another process. A run waits only
  so long, then stops and names the holder.
- `test/post-merge-tests.test.js` — the tests a merge runs: the whole suite under the ceilings, behind the same lock a
  push takes.
- `test/native-ios-app.test.js` — the research app's iPhone and iPad app. It holds the Xcode project to the files and
  the package it names. The Mac job must build it with nothing signed (research_app_ios_app).
- `test/native-mac-app.test.js` — the research app's Mac app. It holds how `scripts/native-mac-app.mjs` puts the app
  together, and that the Mac job builds it with no key (research_app_mac_app).
- `test/mac-appcast.test.js` — the update feed of the research app's Mac app. A feed is written only for a build
  signed for the key inside its own app. A build to try out names no feed (`research_app_mac_updates`).
- `test/mac-app-workflow.test.js` — the workflow that signs, notarises and publishes the Mac app. It holds that no key
  is beside code of the repository, and that the feed is uploaded last (`research_app_mac_updates`).
- `test/swift-run.test.js` — the Swift library's check. A missing Swift toolchain fails with a plain message and is never
  skipped. `npm run test:swift` runs it under the ceiling, and CI runs it on macOS.

## The requirements, slices and slice board

- `test/requirements.test.js` — the requirements graph, the one source: started requirements proved, tests where they say.
- `test/requirements-note.test.js` — the requirements kept as a graph note. The graph in the blocks of a Markdown note
  is read by every tool that reads the requirements. It passes the same audit as the graph file
  (requirements_as_graph_note).
- `test/requirements-files.test.js` — the requirements kept as one file per section, joined by one reader. The split
  script writes them again unchanged, and the one file they were kept in has not come back. Past what the graph reader
  reads in one block, the join goes on in another block of the same graph, and still passes the audit.
- `test/requirements-drift.test.js` — the requirements and the tests may not drift further apart: each list in
  `quality/requirements-drift.json` only shrinks (editor spec §12, requirements_drift_ratcheted).
- `test/check-requirements-flips.test.js` — the requirements graph is edited here, in pull requests (Roger, 16 Oct
  2026: no vault holds it any more).
  - Records, links and comments may be added, changed and removed.
  - A pull request never moves a test back in status. Only planned to partial, partial to written, and planned to
    written are allowed.
  - It never flips one forward without its file, and never removes a test that is partial or written.
- `test/slice-done.test.js` — a slice is done only when every one of its requirements is proved by a written test whose
  file is there.
  - The copy's banner must be as it should be, every slice a whole number, and every test kept where the check knows.
  - `check-requirements.mjs --done <slice>` says so or lists what is missing. The slice board's overview says the
    same. Each is tried on tampered copies of the requirements.
  - Every slice before the one under way is done (spec §12, done_means_proved).
- `test/readme-status.test.js` — the README's status line is made from the requirements graph, never by hand
  (readme_status_generated). It names how many slices there are, which are done and which is in progress.
  `node scripts/readme-status.mjs --write` puts it right after a slice is done.
- `test/slice-board-style.test.js` — the slice board's stylesheet. Its colour tokens agree in light and dark, and the
  altitude switch works by CSS alone. The layout holds at 400px. The source is written one rule and one declaration to
  a line.
- `test/slice-board.test.js` — the slice board: a CSS-only HTML page of how far the slice under way is proved. It is
  made from the requirements copy and, optionally, the open pull requests.

## The wiki and its pages

- `test/waves-on-time.test.js` — the plan stays true to the work. A wave behind for more than its own length fails,
  unless `requirements/waves.json` gives its reason.
- `test/wiki.test.js` — the project wiki. Every page is made from its file in the repository, ending with the file and
  commit it came from. The proved counts are as the slice board gives them. Every answered question is a decision and
  every other open. The roadmap's chart is free of the characters it reads as syntax. The releases come from GitHub or
  `versions.json`.
- `test/rename-to-thoughtknot.test.js` — the rename to ThoughtKnot (`scripts/rename-to-thoughtknot.mjs`): every form of the product name changes. The repository's address, its site, the GitHub Project's title and the kind of note keep theirs. A second run changes nothing.
- `test/wiki-developers.test.js` — the wiki's developer pages.
  - The architecture graph names only paths and requirements that exist, and every package. It is drawn with each
    thing's kind, and a planned part dashed.
  - Every extension point, contract check, design token, host member and problem code is listed from the code.
  - Each requirement is marked released, nightly only, being built or planned against the latest release.
  - The plug-in example installs and passes its contract.
- `test/wiki-review.test.js` — the review of the wiki pages people write or edit. Each is checked and never changed.
  There is a suggestion for each broken link or picture, old version and long sentence. A person's edit to a made page
  is reported, and an issue text pings no one.
- `test/plan-actuals.test.js` — the wiki's Plan versus actual page (`scripts/plan-actuals.mjs`).
  - A requirement is proved on the first day main held all its tests as written. Main's history is read merge by merge,
    through the move of the requirements file from `.gql` to `.md`.
  - Each wave shows its plan, its first and last proved days, the first stable release after and its slip.
  - The page lists what was proved each day, the seven-day rate, and a forecast for each wave left.
- `test/wiki-workflow.test.js` — the workflow that makes the wiki. It is woken by a push to main or a stable release.
  The pages are made with read access only, and the one job that writes runs no code of the repository.

## The wave nightly and the jobs that write

- `test/wave-nightly-workflow.test.js` — the build made when a wave ends. A pull request labelled `wave-done` runs the
  nightly when it merges. A gate first checks the board: every item of that wave must be Done and proved.
- `test/workflow-writers.test.js` — which workflow jobs may write to the repository, and what else each may touch.

## The release's supply chain

- `test/release-split.test.js` — the stable release is built with read access. A job that runs no code of the
  repository publishes and attests it (TRUST-3, security_fix_rule). No job that installs may write or sign.
- `test/reproducible-build.test.js` — two clean builds give the same store assets and archive (SEC-6,
  security_fix_rule). It reads `scripts/reproducible-build.mjs` and the release's workflows.
- `test/settings-check.test.js` — GitHub's settings are checked before each release and each week (SEC-2,
  security_policy). The job is the same in all three workflows.
- `test/secrets-recorded.test.js` — every secret a workflow reads has a row in RELEASING.md, with its owner and renewal
  (SEC-8, security_fix_rule).
- `test/python-audit.test.js` — CI audits the locked Python dependencies by hash (SEC-10, security_release_gate).
- `test/lint-minimatch.test.js` — no locked minimatch falls in the range a known flaw names (SEC-26,
  security_release_gate). It reads `package-lock.json`.

## The nightly build, the home page and test files

- `test/nightly-workflow.test.js` — the nightly pre-release, run each night and by hand. It is built only when main
  moved, and published only after the full suite passes. The one job that writes runs no code of the repository. The
  last seven are kept, with the version `scripts/nightly-version.mjs` gives it.
## The home page

- `test/site.test.js` — the project's home page, made from `site/index.html` and `site/words.json`.
  - Every word is used and none is missing.
  - It has the search and AI basics: title, description, canonical address, structured data, sitemap, robots and
    llms.txt.
  - It meets WCAG 2.2 AA in both schemes, and no side is said by left or right.
- `test/site-workflow.test.js` — the workflow that publishes the home page. It is woken by a push to main, each morning
  or by hand. The page is made with read access only. The one job that writes to GitHub Pages runs no code of the
  repository.
- `test/speed-index.test.js` — the one measure of a machine's speed, which the quality metrics record and scale their
  timings by. It is fixed plain work, the least of seven runs.
- `test/timed-assertions.test.js` — a test asserts the work done, never the time taken. No JavaScript test or its
  support asserts a span of elapsed time. A polling deadline, mock timers and a clock handed to the code tested are
  allowed.
- `test/security-response.test.js` — the security response page (editor spec §66): sources, ranks, owners, release gate.
- `test/trust-model.test.js` — the trust model (editor spec §54). The wiki page names every actor and boundary. Each gap
  is a risk in the register, and every file that opens a boundary is on the page.
- `test/test-status-partial.test.js` — the third test status, `partial`: a test whose file is there but does not yet
  prove every rule its record covers. It needs its file like a written one. It leaves its requirement unproved in
  `--done`, and the reason says partial. It may be flipped to only from planned, and to written; every backward move is
  refused. It counts on the slice board as part and in progress, never proved.

## The tests-first replay

- `test/tests-first.test.js` — every test is seen to fail before its code, replayed commit by commit: how a replay judges a new test.
- `test/tests-first-command.test.js` — that replay's command line, run as CI and a person run it: `--check`, `--excuse` and `--migrate`.
- `test/tests-first-complete.test.js` — that command line's `--complete`: a commit that changed a test and has no record fails, until `--update` records it.
- `test/tests-first-failing.test.js` — that replay when a new test fails at its own commit. It is kept in the record as
  not replayed. When it passes run again, that is a failure of the record.
- `test/tests-first-faults.test.js` — `--excuse --fault` keeps the reason a test failed at its own commit. It does so
  only for a test the records hold as a fault. `--tally` and `summary` count it as `faultsExcused`, not as not
  replayed, and `--check` does not warn of it.
- `test/tests-first-whole-file.test.js` — `--excuse --whole-file` keeps one reason for a whole test file not replayed in
  one commit. It is refused for a file that was replayed, and covers that commit only. `--tally` counts it as
  `notReplayedExcused`, and `--check` does not warn of it.
- `test/tests-first-checkout.test.js` — that replay's checkout of a commit. Its own workspace packages are linked under the scope its manifests give. So a commit from before a package scope was renamed still runs its own code.
- `test/tests-first-keeping.test.js` — that replay when something at the commit's own code cannot be trusted. That is a
  commit that cannot be replayed, or a record updated over what it holds.
- `test/tests-first-later.test.js` — that replay when the test and its code do not come together. It covers a test
  corrected later, one that comes before its code, and a new file whose code is not there yet. It also covers test
  support changed with it.

## The tests-first replay: more cases

- `test/tests-first-passed.test.js` — that replay when a new test passes against the code before it. It is reported,
  unless a reason is kept, and never excused by a name every object has.
- `test/tests-first-held.test.js` — the tests a file held before its commit, named in its record. A reason CI's replay
  asks for, where the Mac's did not, may name one; a reason for a file no recorded commit changed may not.
- `test/tests-first-python.test.js` — that replay over a Python test, and a failure inside a subTest read as a failure.
- `test/tests-first-records.test.js` — the records of that replay: a file for each commit, so two branches never conflict in them.
- `test/tests-first-records-history.test.js` — this repository's own records. The old single files' entries are all
  held, and each record is named after a commit in the history. Every test file has its entry.
- `test/tests-first-records-merged.test.js` — those records when branches meet: two branches merged with nothing to resolve, and the old single files moved over whole.
- `test/tests-first-records-reasons.test.js` — the reasons kept for a test that passed before its code: a file for each, named after its test file and its test.
- `test/tests-first-tally.test.js` — that replay's `--tally`: what the records prove as JSON, and writes nothing.
- `test/tests-first-unfinished.test.js` — that replay when a run of a test file does not finish: stopped at the time limit, it proves nothing.
- `test/tests-first-run.test.js` — one run of one test file in that replay: what its report shows, and why it did not finish.

## Speed and plain words

- `packages/core/test/slow-notes.test.js` — the slowest real notes are kept as fixtures. Each is laid out within a work
  limit, every thing drawn by our own engine (editor spec §68, layout_real_fixtures).
- `test/speed-budgets.test.js` — each host held, in CPU instructions, to a budget (editor spec §41, speed_budgets).
  - The budgets are for drawing 50 things and 500, and a cold start of each host. There is one too for a query over a
    10 000-thing mesh: 100 notes of 100 things, until slice 6 builds the mesh.
  - Every budget is set in `scripts/benchmarks/budgets.mjs`, with where its number comes from.
  - Each is a benchmark's claim in the quality ratchet, and each case does its work. A count over its budget breaks
    the claim.
- `test/plain-docs.test.js` — every document and code comment is plain language for a reader with ADHD (editor spec §41, plain_docs_auto). Sentences keep to 25 words and paragraphs to 80. A heading comes at least every 400 words, and no filler words are used. The reader pages read at grade 9 or lower. `quality/plain-docs.json` counts the misses each file had when the check came in, and a count may only fall.

## Pointer targets, reflow and whitespace

- `test/chrome.test.js` — the headless Chrome these checks share (`scripts/chrome.mjs`). It asks Chrome for its
  first page again while the list is empty, as Chrome answers before that page opens.
- `test/chrome-end.test.js` — no check leaves that Chrome open (`scripts/chrome-end.mjs`, capped_test_run). It makes
  a real one hang, die, time out and lose its process, then looks for anything left running.
## Drawings against their references

- `test/whitespace.test.js` — the three copies of the one whitespace set are the same, and the set is openGQL's.

## Massive graphs

- `test/massive-graphs-design.test.js` — the research note on massive graphs (editor spec §53, scale_design). It is
  in the wiki, compares the ways with measured numbers, and records Roger's pick.
- `test/data-tables-design.test.js` — the design note on data tables and cubes (editor spec §52, data_tables_design).
  It is in the wiki, compares the ways to link, keep and cache a data set, and keeps a place for Roger's pick.
- `test/massive-graphs-benchmark.test.js` — the scale benchmark (editor spec §53, scale_benchmark). It grows the
  V-10 graph up to 100 times and records each step's time and memory. It names a step over its budget.
- `test/board-speed-bench.test.js` — the board speed benchmark (editor spec §45, board_speed). It tests its sums and a
  small run, and that the design records the Mac figures and says the phone is not yet measured.
- `test/developer-site.test.js` — the developer site, with its nightly page kept out of search engines.
- `test/massive-graphs-limits.test.js` — the limits looked at again (editor spec §53, scale_limits_revisited). The
  design note gives each limit before and after. A hostile graph past a new limit is still refused, saying why.
- `test/massive-graphs-parts.test.js` — a huge note read in parts within budget (editor spec ES§53, scale_parts_budget).
  Ten times V-10 opens in parts within its time budget. A note past the in-parts limit is refused before it is read.

### The 2D, 2.5D and 3D button

### More checks in headless Chrome

- `test/colour-alone-rules.test.js` — no colour carries a meaning alone, across the whole style sheet (editor spec §44,
  colour_never_alone). It spans `styles.css` and the files that give each state its word or icon.

## Decisions

- `test/decision-remarks.test.js` — FLOW-11: every `(Roger, <date>)` remark in the requirements and docs has a Question
  answered that day. Older remarks are held to an allowance in `quality/decision-remarks.json` that only goes down.

## Rules and looks

- `python/graph_spec/tests/test_rule_looks.py` — a rule's look, run as a lens, finds what the JavaScript library finds.
  The shared cases are `packages/graph-spec/test/rule-look-cases.json` (editor spec §56, rule_look_when).
- `packages/core/test/rule-bands.test.js` — a bands rule shades a number in steps. It spans `rule-looks.ts`, which
  runs each step as a lens query, and `rule-words.ts`, which gives the colours in order (rule_look_bands).

## Exploring

- `packages/core/test/explore-glide.test.js` — a new box glides out of its parent. It spans `explore-session.ts` and
  `regroup.ts` (explore_stays_put).
- `packages/core/test/explore-fold.test.js` — a closed branch glides into its parent, and the zoom holds its view. It
  spans `regroup.ts` and `zoom.ts` (explore_stays_put).

## Release files

- `test/versions-json.test.js` — `versions.json` lists only released versions, and its newest equals `manifest.json`.
  It spans `versions.json`, `manifest.json` and the git tags (community_listing, OPS-14).

## Levels of detail

- `test/levels-at-scale.test.js` — a graph of 2,000 things gets nested levels from `detail-levels.ts` and a spot each
  from `layouts/level-seed.ts`. It gets clouds from `level-clouds.ts` and roads from `level-roads.ts` (level_scale).

## Rendering

- `test/rendering-spec.test.js` — the rendering spec (editor spec §73): its version, the eight layers, the rules, the
  scoreboard checks and a change log line for its version.
- `test/board-together.test.js` — boards worked on together (editor spec §45). The change log with its authors and undo of
  one's own changes, from `board-history.ts` and `board-edit.ts`.

## No hooks, no guessing

- `test/no-hooks.test.js` — no streaks, badges, endless feeds, nags or pings (editor spec ES§74, no_hooks). The copy
  check in `scripts/plain-english.mjs` fails on hook words, the catalogue in `source-words.ts` passes, and no shipped
  source sends a notification.
- `test/no-inference.test.js` — no guess of a medical or neurological condition (editor spec ES§74, no_condition_guess).
  Nothing in `source-words.ts`, `settings.ts` or a shipped source names one. The pull request template asks whether a
  change measures use.

## The phone app

- `test/notation-starter.test.js` — the notation starter guide in the wiki and its page on the website. Every example in
  the guide reads through the notation reader with no problem. The cheat sheet is the grammar's table of taught forms.
  The website page is what the script makes from the guide. It draws its diagram inline and loads nothing from the network
  (ES§41, landing_page, user_guide_wiki).
- `test/unread-line-stays.test.js` — a line a reader cannot read stays as typed and shows as a problem. The notation
  reader still reads the lines after it.
  (ES§77, unread_line_stays). The Python engine's side is `python/graph_spec/tests/test_unread_line_stays.py`.
- `python/graph_spec/tests/test_unread_line_stays.py` — the Python engine reads the lines of a block that read and gives
  the rest as problems. The engine is given only the lines read, and a block whose header is refused still raises
  (ES§77, unread_line_stays).

## Names: bends and lenses

- `test/bends-named-lens-saved.test.js` — the fisheye and its kin are called bends on screen and in the code. A lens
  means only a saved question. A Render line that still names a lens reads as its bend (ES§77, bends_named_lens_saved).
- `test/check-data-guard.test.js` — checks the pre-commit and pre-push privacy guard (`scripts/check-data-guard.mjs`) for
  sensitive paths, data files, secrets, AU IDs, and local blocklists.
