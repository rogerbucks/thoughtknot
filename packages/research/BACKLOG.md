# Research board app: backlog

the owner's to-do list. Done rows are removed. Last updated 23 December 2026, standard v2026-12-20.6. Workstreams: see the bottom of this file.

| Priority | Action | Why it matters | Status |
| --- | --- | --- | --- |
| High | Fix: New note adds a note at once in the centre of the view, and a click or a tap on empty canvas adds nothing (spec/40) | The owner asked on 23 December 2026 | Open (wave 1) |
| Medium | Fix: the highlighter shows what is behind it, also in highlights already drawn (spec/14) | It covers the words with solid colour today | Open (wave 1) |
| Medium | Fix: the eraser removes only the part of a line it touches. Pen, highlighter and eraser each have sizes (spec/14) | It removes the whole line today | Open (wave 1) |
| High | Fix: Undo, Redo and zoom must not cover the minimap (spec/40) | The buttons sit on top of the minimap | Open, with the other whiteboard fixes (wave 1) |
| High | Fix: Delete on a page takes the element off that page only. Deleting it for good happens from the Pages and elements panel. Pressing the tick there also takes it off the page, and its links are kept. "Hide for me" leaves the canvas while sharing is held (spec/41) | The owner could not remove an element from a page | Open, after the view picker (wave 1) |
| High | Fix: no "show N more" anywhere. A long list loads as you scroll, with the true total in its heading (spec/30) | A button that hides items makes the owner load data they do not know is there | Open, a rule for every list (wave 1) |
| High | Live test topic: fix the review findings (unconfirmed versions stated as fact, no sources, no as-of dates, empty scope) | First full adversarial review found them; the gate is failing | Open (test data only) |
| High | Seven additions to the element model, one pull request each, in this order: parts, table element, roll-ups, templates, checklists, where used, and CSV and Markdown tables. A table has header rows and header columns. Left out: merged cells, formulas and synced copies (spec/36) | An element can hold others, such as a table and its rows | Under way (stream PM): parts, table and roll-ups are built and land first |
| High | Cards hold any mix of fields and notes, such as priority, rationale, outcome and testing required, in every view where it fits | General notes are often many fields in one block | The owner agreed the basic card and chose linkable blocks: each block has a permanent address and becomes an element when it needs to (stream PM) |
| High | Click a line in Outline to edit it in place. Clicking out or Enter saves, Escape reverts, and a menu opens fuller properties | Quick editing without leaving the outline | The owner agreed the design on 23 December 2026 (wave 2, stream PM) |
| Medium | Editing an item in Outline offers to expand the card, with only its headings by default | More detail without leaving the outline | Open, after the basic card |
| High | One shared editor in every view: edit every visible item, and expand to the ones not shown, for a page, a section or an element | Editing should not depend on which view is open | Open, after the basic card (stream PM) |
| High | A simpler note editor. Words, tags and pages come first, and the rest sits behind More. Languages are chosen once in Settings, then translate automatically, and a person can override the language or edit the translated words. Derived becomes "Make a version of this", and .Plan becomes "Add a to-do" | The owner finds the editor far too complicated | The owner agreed the design on 23 December 2026. A mock-up comes first (wave 2) |
| High | Build a multimedia note editor in steps: 1. voice as words, 2. photos and files, 3. side details that help Claude, 4. kept sound with timelines, 5. PDF pages (spec/16) | The owner wants text, ink, voice and attachments in one note | The owner chose to build it in steps on 23 December 2026. Step 1 is under way, after the page model and the simpler note editor (wave 2) |
| High | Allow ink on any element (spec/14) | The owner asked on 23 December 2026 | In design (wave 2). Building waits for the owner's yes |
| Medium | Replace "Move to another canvas" with an "On pages" line, where a person adds or removes pages | A separate move button is no longer needed | The owner agreed the design on 23 December 2026, built with the note editor (wave 2) |
| Medium | Edit several notes at once in one panel: shared tags and properties, "Mixed" where they differ, one to-do for the set, one Undo | The owner asked on 23 December 2026 | The owner agreed the design on 23 December 2026, after the note editor (wave 2) |
| Medium | A Discussions view: every open comment thread in one list, filtered by page, person, tag or age. Closing a thread can make a decision or a to-do, linked back. Claude sums up a long thread on request, and Discuss conversations are saved there (spec/13) | Comments have no one place to review them | The owner agreed the design on 23 December 2026, after the note editor (wave 2) |
| High | The Kanban keeps a chosen order, set by dragging or by Claude, and shows why each card is there. Today a card's place in a column cannot be saved | The owner wants cards in the best order by quality, dependency and outcome | Open. The section can already hold an `order`; the Kanban does not read it |
| High | Canvas gives a free canvas on every page, and Kanban is a view of its own. Today the Canvas button on a page whose section is a Kanban opens the Kanban | The owner could not find the canvas on the Backlog page | Open, after the basic card (wave 2) |
| Medium | Suggest the best order on any Kanban, by dependency, outcome and quality, for a person to accept | Saves sorting by hand | Proposed, after the Kanban keeps an order |
| Medium | A private Inbox workspace for captures and scratch notes | One private place for thoughts that are not filed yet | Under way (stream Z) |
| Medium | Obsidian plugin: a phone layout and bigger text first, then drawings sized to the theme's own font | The owner picked this order on 22 December 2026 | Next (stream S) |
| Medium | Document is an ordered set of sections, groups and elements | The owner asked on 22 December 2026 | Design under review, then built |
| Medium | Slides split a page into screen-sized slides: the app splits to fit at once, and Claude suggests a split only when asked | The owner asked on 22 December 2026 | Design under review, then built after Document |
| Medium | A picture gallery with a question box, to choose a view. It replaces the view selector and copes with a growing number of views. The last four views get one-press buttons, and "All views" opens the gallery | The owner does not like the view selector as it is | Under way (wave 2) |
| Medium | Redesign Graph: it shows related ideas and ideas not connected yet, and is clear to use. Dots and lines stay the default, with Blocks as an option. Clusters start expanded and can collapse. Links are on by default and open on the map, with a count of suggested ones. Zoom runs from one idea to the whole workspace. A person links ideas by drag or by search. The link saves at once, and its details can be edited then or later. Groups open in place, and One idea shows every item | It is not obvious how to use it today | The owner approved the design on 22 December 2026. Under way in four steps (wave 2) |
| High | Ink gets its own way of working when it is clicked: strokes stay loose, one Convert button with no follow-up prompts, a drawn outer box becomes a container, and messy scribbles are handled | The owner asked on 22 December 2026 | Under design (wave 2) |
| Medium | Review how ink can come to every page and view, for notes, comments, images and drawing | The owner asked on 22 December 2026 | Open, after the ink design (wave 2) |
| Low | Pen styles, such as fine pen, marker, pencil and dashed (spec/14) | The owner asked on 23 December 2026 | Open, with a mock-up first (wave 2) |
| High | A click on or near an object selects it and shows a small tools bar. Properties open on request. With several objects selected, the bar offers a new canvas with them on it, copy, summarise, and magic convert for ink (spec/40) | The owner asked on 23 December 2026 | Design agreed. Open, after the New note fix (wave 2) |
| Medium | Drag a note from the toolbar to place it (spec/40) | The owner asked on 23 December 2026 | Open, after the click design (wave 2) |
| Medium | Regular shapes on the canvas, such as boxes, circles and arrows. They are real elements that hold text, links and tags (spec/40) | The owner asked on 23 December 2026 | Open, after dragging from the toolbar (wave 2) |
| Medium | A backlog card and the feedback it came from open each other everywhere: on the Kanban, when the card is done, and when several points share a card (spec/06) | The owner asked for feedback and the backlog to be connected | Works from .Plan and from open feedback rows. The rest is open, with the work on cards (wave 2) |
| Medium | Templates that know what they mean, so a 2x2 also works in Table, Graph and Document, and saving your own. Deep research first | The owner asked for new ideas on 23 December 2026 | Direction agreed. Open, after shapes and page templates (wave 4) |
| Medium | Ghost or copy between canvases and workspaces. Deep research compares the same note in two places, a linked copy that says when the original changes, and a separate copy | The owner asked on 23 December 2026. It reopens synced copies, left out on 22 December | Open (wave 4) |
| Medium | Type a short graph-style syntax to create notes, links and check items. A person uses the syntax they like, for example `a -> b` or `a prefers`. Deep research first, with new ideas (spec/11) | The owner asked on 23 December 2026 | A future item, not started (wave 4) |
| Medium | Links can point left, right, both ways or neither, and Claude is told what the direction means | A direction changes what a link says | Open, with the Graph work (wave 2) |
| Medium | Finish the page model: canvas positions as layouts, decorations and connectors, one store for notes and items, merging a note into an item, and other forms of one element (spec/36) | The rest of the model is built | Open (stream PM) |
| Medium | Export to other documents and integrations, including shared Apple Notes. Plan: see "Export and integrations (stream E)" below | Get research out to where people already work | Partly done: Markdown, HTML and CSV files, share sheet and copy. Next: local Apple Notes server, connectors (stream E) |
| Medium | Workspace data sources: connect Obsidian vaults, web pages and third-party apps as the foundation of a research workspace, with saved views, search filters and sub-folders choosing what comes in. Imported records keep a link to where they came from and start as not checked | A workspace should start from what the owner already has, not a blank page | Built (module `41-sources`). Next: a scheduled or on-demand refresh, and a live check (stream G) |
| Medium | Live check in Chrome of this release: groups in groups, spatial view, mentions, rule fix, side bar, live artifact embeds | Built and tested against a mock runtime; embeds only run inside Claude | Open (stream C) |
| Medium | Animate things as they move through stages. When an element changes step or state (a .Plan row from Proposed to Open to Done, an item from not checked to official, a capture from new to broken down, a step in a workflow or state machine), it glides to its new column, band or state, and the transition it took lights up. Replay plays one thing's path through its stages. Plan: stream W below | Movement shows what changed and where it went, instead of a silent jump. The ethos rule: glide, never jump, and respect reduced motion | Partly done: glide and words built (stream W steps 1 and 4). Next: transition pulse, Replay |
| Medium | Methods the research uses: live check in Chrome. Built: standards, frameworks, policies, processes, procedures and workflows used as steps to follow, criteria to check against or a lens, with steps, evidence, Confirm and Claude's method tools, for the whole workspace or for one page and its sub-pages (spec/24). Next: evidence by picker, board badges | The owner asked for these as items used as part of research, not only items researched | Built, live check open |
| Medium | Tags on everything, as another way to filter and search. Any element, note, document, page, subpage, container, comment, capture or source can carry tags (#tag, with nested tags such as #standards/iso). Filter by tags in Search, the side bar tree, every view and the board (dim or hide what does not match), combine tags with and, or and not, and save a filter. A tag list shows counts and lets a person rename, merge or delete a tag with Undo. Plan: stream T below | Pages and folders give one way to find things; tags cut across them, so the same note can be found by topic, status or project wherever it sits | Built, first release (stream T) |
| Medium | Derived notes: a recipe (a prompt Claude follows, or a template with no AI) makes a new note from a source note, such as the C-level summary of a long paragraph for a slide deck. Built: built-in and workspace recipes, the Derived part of the note dialog, out-of-date and edited states, Confirm to check, Rebuild all in the Outputs view, and several notes, items, sections or a whole page as sources (spec/29). Next: a page in Slides mode that shows each element's derived version; a chat tool so Claude can derive on request | One source of truth, many altitudes: the summary never drifts from the paragraph without the app saying so | Built (first release) |
| Medium | Scratch notes: a place for notes that are not filed yet. Each person gets a private Scratch area, outside any page, to jot notes before they know where they belong. A scratch note can hold many elements, like any note on a board: text, lists, tables, links, images, drawings, sources and comments. **File into…** moves one or several scratch notes, with everything in them, to a workspace, page or container. Built: the Scratch area, File into… with Undo, Claude's suggestion, Break down, Archive and the 7-day nudge (spec/35). The area is now the private Inbox workspace, holding captures too, with the Capture badge and File into on the element menu (spec/36 step 7). Next: drag onto a page in the side bar, Search, the filing glide | Thinking often comes before structure. A safe holding place keeps loose notes out of the research until a person chooses where they go, so nothing is lost and nothing lands in the wrong page | Built (first release) |

## Order of work

The owner asked on 22 December 2026 for the remaining features to be put in sequence and completed. A new to-do or fix goes into the wave where it fits best. Work carries on until the list is empty. Parked items wait until the owner asks.

| Wave | What it holds | Why here |
| --- | --- | --- |
| 1. Land what is built | Parts, Document view, table element, roll-ups, the panel of pages and elements, "Other: talk it over", coloured tools, the gap magnet and right button, the private Inbox, and the fixes for the highlighter, the eraser, New note, Delete on a page, "show N more" and the covered minimap | It is built, and later waves rest on it |
| 2. Cards and editing | Cards with linkable blocks, a free canvas on every page, one shared editor, Kanban order, editing in place in Outline, Outline expand, a simpler note editor, a multimedia note editor, the design of ink on any element, editing several notes at once, a Discussions view, templates, checklists, where used, CSV and Markdown tables, the Obsidian phone layout, the new view selector, Document as an ordered set, Slides that fit the screen, the Graph redesign, link direction, ink, pen styles, a click that shows what an object can do, notes dragged from the toolbar, shapes, and links between feedback and cards | The shared editor and Outline both need cards |
| 3. Finish and quality | The rule-fix test and scratch notes in Search. Built: "Ready to share?" in place of "Gate checks", reviews that read decisions and the backlog, accessibility checks, vocabulary health, bridges between workspaces, tag filters in every view, derived notes from several sources, methods per page | It barely touches cards, so it runs alongside wave 2 |
| 4. Connect | The rest of the page model, confirmed changes sent to GitHub, a suggested Kanban order, capture from Claude chat, Obsidian sync in place, templates that know what they mean, copies between workspaces, and a typed graph-style syntax | It needs the finished model |
| 5. Extras | Apple Notes, replay of a card's path, the view type review, more samples, search inside artifacts, orphan suggestions, picture and drawing tools, scanned pages, side bar drag, the live test topic | Useful, and nothing waits on it |

### Not until the owner says

These stay off the list above. Nobody starts them, or asks about them, until the owner says so.

| What | Why it would matter | Parked |
| --- | --- | --- |
| The Zotero link. It is built but switched off: see "Parked: the Zotero link" below | Sources could come from and go to a Zotero library | By the owner on 21 December 2026, confirmed 22 December |
| Named sharing: finish and live-test sharing a workspace, or parts of it, with named people and clients. Built and live: grants, roles, per-person copies, locked placeholders, changes checked by the owner's app, and the lock-down rules, declared in the live app. Left: a two-person live test. The owner shares with a second account as Contributor, signs it in to Chrome, and checks each role. Then fix what the test finds | Clients should see only what is shared with them by name, and nothing leaks between clients | By the owner on 22 December 2026 |
| Accessible PDF on the live app: upload the PDF font pack (`node packages/research/pdf-pack.mjs` writes `app/pdf/`, checked against `pdf-pack-sums.json`) beside the live page as `pdf/…` | Until then the live app saves the basic PDF: no screen-reader tags, and "?" for letters outside Western European scripts. The sync thread cannot publish binary files, and the page cannot fetch them from a CDN | By the owner on 21 December 2026 |

## Data model layers (stream O)

Agreed by the owner on 2026-12-20. Records, trust labels and views are solid. The gaps are in the middle layers.

| Layer | Today | Gap |
| --- | --- | --- |
| Identity | id and ref (D1, F2, T3) | No aliases or external ids as fields |
| Kinds and fields | Three fixed kinds, same fields for all | Kinds are code, not data; no per-kind required fields |
| Vocabulary | Term kind with name, code, note | No definition or synonyms, so duplicates under other names go unseen |
| Taxonomy | "contains" and "is part of" verbs | "Is a kind of" and "is part of" are mixed; no category tree |
| Ontology | Seven fixed verbs | No definitions, inverses, or limits on which kinds a verb joins; "maps to" has no strength |
| Provenance | Official, my link, not checked; Sources list | A source is not tied to the claim it backs; no record of who made it (person, Claude, sub-agent) |
| Time | asOf and a version string | No change history or valid dates |
| AI layer | get_standard tool | No data dictionary for Claude; no fixed test questions |

Decisions: kinds are editable per topic, starting with document, framework and term. "Maps to" takes one of the five SKOS strengths: exact, close, broader, narrower, related.

Outputs (a page, a summary, a report, an export) become records. Each knows who it is for, what it was built from, the feedback it got, and why it says what it says:

- Audiences: an audience profile per topic picks kinds, fields, detail, preferred names and tone, and says whether it can be published. Facts never fork; only the lens changes.
- Feedback: a reviewer panel per topic. Feedback is a record on a fact or output (agree, disagree, unclear, missing, wrong), tied to the version it was given against. Disagreement flags a fact as disputed. Feedback never makes anything official; only the owner's Confirm does.
- Rationale: a "why" field on relationships, status changes and audience choices, and decision records (question, options, arguments for and against, choice, effects) for larger choices. Claude gives a why for anything it adds.
- Update only what changed: every record has a version that goes up on each edit. Each output stores the facts and versions it was built from. A change marks only dependent outputs stale, and Rebuild runs only on those.

Build order:

1. Kinds and verbs as data (definitions, inverses, allowed kinds), with today's lists as defaults
2. Definition and synonyms on every item, used by search and duplicate checks
3. Mapping strength on "maps to", shown on the arrow
4. Claim-level sources and who made each claim
5. A get_model tool for Claude, plus 5 to 10 test questions per topic in the tests
6. Built-from tracking and stale badges
7. Rationale fields, then decision records
8. Audience profiles and audience-aware summaries
9. Reviewer panel and feedback (needs P's sharing)
10. Later: change history, valid dates, JSON-LD export with SKOS and PROV terms

Standard: section 4 gains the registry, definitions, mapping strength and claim sources, and a rule check flags a verb used between kinds it does not allow.

### Research items (stream O)

Both need deep research before they are built. A first-pass design is in place so the research can test it.

**Note types and how to set them up.** The app has most types already, but in separate places. Proposal: one shared set of types (like the W3C Web Annotation "motivation"), a lifecycle for each, and one-click promote from one type to the next.

| Type | Purpose | Lifetime | Today | Next |
| --- | --- | --- | --- | --- |
| Ephemeral note | Quick capture | Days: process or drop | Board notes | Nudge after 7 days: promote to item, question, term or action, or archive |
| Working comment | Ongoing thoughts on an element | Until resolved | Comments | Open and resolved state |
| Review comment | Finding against a version | Until addressed | Review findings | Tie to version and reviewer |
| Question | Research to do | Until answered | Research queue | Already a loop |
| Action item | Work with an owner | Until done | .Plan | Owner and due date |
| Decision | Why a choice was made | Permanent | None | Decision records |
| Core output | Published, per audience | Versioned | Pages, Copy report | Output records |

**Defined terms system.** A glossary of key terms for standards, frameworks and processes that every research run uses. Options: terms per workspace (today; they drift), one app-wide glossary (one meaning cannot fit every context), a core glossary with workspace overrides, or concept-based entries (ISO 704 and ISO 1087). Proposal: a core glossary built the concept way. Each concept has a preferred name, synonyms, and definitions credited to their source (owner, version, clause) with trust labels. A workspace inherits the core, adds its own terms, and overrides by choosing which definition it prefers, never by copying text. Claude reads the glossary before research, links terms in findings, and proposes new terms as not checked. The core glossary is private unless shared.

### Vocabulary library and mappings (decided)

**Decided by the owner on 20 Dec 2026: a vocabulary library joined by mappings.** This replaces the core glossary proposal above, because businesses use the same words in different ways. Not built until the owner says go.

- Library: named vocabularies (SKOS concept schemes), such as one per standard or per business. Each has an owner, a version and a source, and is private unless shared.
- A workspace has one home vocabulary plus read-only reference vocabularies. The home one wins when a word is in both.
- Crosswalks reuse "maps to" with the five strengths. Claude drafts them as not checked, and the owner confirms.
- One word with two meanings is two concepts with a qualifier, such as "Incident (ISO 27035)". Look-alikes get a "false friend" warning. A picker settles ambiguous words, home vocabulary first; Claude's picks are not checked.
- Definitions are a short quote plus the clause reference, never the full copyrighted text.
- Versions: no manual pinning. Each referenced vocabulary follows a policy: Follow latest, Upgrade on review (the default) or Fixed. Upgrade on review proposes the new version with an impact list for the owner to approve. The Library shows one "Upgrades waiting" list.
- An ontology rule break warns while drafting and blocks Confirm until it is fixed or explained.
- Stored as a graph. Trees are views through container pages, and a concept may have several parents.
- Roles per vocabulary: owners approve, allowed editors draft, viewers read and comment. Named editors need sharing by named person, which the app does not have yet (sharing is by role).
- Every term keeps its source, date and who or what imported it. Public sources can be shared freely. Anything from Obsidian is private and blocked from share and export until the owner releases it.
- Seed from public vocabularies (such as the NIST glossary) and Obsidian glossary notes, all not checked.
- Views: Library and Crosswalk. Still offered as separate layers: "is a kind of" with a Tree view, verb domain and range with sub-kinds, and SKOS export.

### Research kinds for standards and process (decided)

The owner asked on 20 Dec 2026 for these to be first-class kinds used in research: standard, framework, policy, control, guideline, process, procedure and workflow.

- Each kind gets its own typed fields, such as issuer, edition and status for a standard.
- Link rules say which verbs fit which kinds. For example, a procedure implements a process, and a control satisfies a requirement.
- Each kind has a concept in the vocabulary library, so its meaning can be mapped across vocabularies.
- Built with the ontology rules (module 75).

### Vocabulary health check (built)

The owner approved this on 20 Dec 2026, to build after the library and glossary stage. It gives one health score per vocabulary and lists the top gaps. Built in modules 75b and 75c (spec/25), except that a superseded source still shows only in Upgrades waiting.

| Signal | Suggestion |
| --- | --- |
| A word used in notes or findings is not in the glossary | Add term? |
| One word is used with several meanings | Split and qualify? |
| Near-duplicate items are not linked | Same as? |
| A category is overcrowded or empty | Split or retire? |
| The share of Other or uncategorised items is rising | New category? |
| "related" or "references" is overused | Use a specific link? |
| Crosswalk coverage of a reference standard is low | Map these terms? |
| A source is superseded by a new edition | Feeds Upgrades waiting |
| A search finds nothing | Missing synonym? |

Every fix is a Claude proposal marked not checked. Only the owner's Confirm applies it.

### Theses, assumptions and blind spots (built)

The owner asked for this on 20 Dec 2026. Spec 27 holds the design.

- Theses are proved or disproved; assumptions are held, confirmed or broken. Only the owner settles one.
- Each claim has a confidence and rests on others. Working confidence is the weakest link; broken ground shakes what sits on it.
- The Blind spots view: known knowns, known unknowns, unknown knowns, unknown unknowns and false knowns.
- Creative lenses (inversion, pre-mortem, another field and more) give proposals the owner accepts or turns down.
- Links that might open new research areas: separate clusters that share words, and shared neighbours with no link.

Bridges across the owner's workspaces, and confidence and shaken marks on board notes, are built (spec/27).

### Getting started with a sample workspace (built)

The owner agreed to this on 22 Dec 2026. Spec 39 holds the design: a welcome, a made-up sample workspace and first steps on Home.

Built since: two more samples, for comparing options and for studying a book. Next: starting a workspace from a template.

## Export and integrations (stream E)

What an artifact can and cannot do:

- Apple Notes has no web API, so nothing can write into a shared note directly from a web page.
- Route 1, no setup: the device's share sheet (iPhone, iPad, Mac). Notes is offered there, including "add to an existing note", which works for shared notes. Needs a spike: the app runs inside Claude's frame, which may block the share sheet.
- Route 2, always works: download a file (Markdown, HTML, Word, CSV) with the downloads capability, then open or drop it into Notes. "Copy for Apple Notes" is built: it copies the export with its formatting.
- Route 3, Claude desktop app only: a local Apple Notes MCP server on the Mac, which the app calls through the mcp capability (`host:` server). The owner would install one; the app shows the option only where it is found.
- Other integrations through the viewer's own connectors (mcp capability, each needs consent): Google Docs or Drive, Microsoft 365, Fastmail notes, and Slack. Claude Docs: link out, or export Markdown to import.

What gets exported: a page, a container, a selection, or the public snapshot (Copy report already leaves out .Plan, .Rules and Review). Exports follow stream P's sharing rules, so private items never leave by export.

Build order once planned: spike the share sheet and clipboard in the live frame, then downloads (Markdown, HTML), then the share sheet, then connectors. Files: a new `34-export` module, plus export buttons on pages and containers.

**Parked: the Zotero link (owner, 21 December 2026).** The `89a-zotero` code is built, but the live app does not declare a Zotero connector, so the link stays off. To turn it on, the owner first connects Zotero in Claude. Then the live app declares `Zotero` with `search_items` and `add_item`, and the link is checked in the live frame.

## View types from the earlier ThoughtKnot (review each)

The earlier ThoughtKnot defined about 30 ways to show a graph. The owner asked for each one to be reviewed for fit,
because many were weak. Each row is one to-do item: confirm the fit, then build, adapt or drop it. "Fit" is a first
call, not a decision. "Fields" are the metadata a view needs on each item, which feeds stream O (data model layers).
This app already has: board, table, list, indented list, graph, Kanban and spatial.

### Page views

Built: module `50-page-modes`, spec 07 "Page modes". Every page opens in **whiteboard** view. Two more views of the same page sit one click away:

- **Outline:** the page's contents and its sub-pages as an indented outline, built from the page, never kept apart.
- **Sub-pages on the whiteboard:** built (owner's to-do). Each sub-page shows on its parent's whiteboard as a card or in any page mode, editable in place. A sub-page links back to its parent. Adding a page here makes it a sub-page, with Undo.
- **Page canvas:** built (owner's bug report). Whiteboard mode is one board for the page: its notes plus a card for each other container and sub-page, moved and resized like notes. Next: link cards to notes, and move cards with the keyboard.
- **Slides:** the page, then each sub-page in order, one slide at a time, to review all content in sequence (owner's ask). Next: slides for a published set of pages (a shared selection), and one slide per container on very full pages.
- **Graph:** where the page links to, and what sits just outside its sphere of influence. It is drawn as a radial or
  ego view around the page (see Radial and Ego below).

Only one view shows at a time (stream J). The switch sits with the page, not in the navigator.

### Diagram types (laid out by a layout engine)

| View | What it is | First call on fit | Fields it needs |
| --- | --- | --- | --- |
| Network | Things and links laid out freely | Have (graph) | None |
| Tree | A hierarchy along one relationship; offered only when each thing has one parent | Strong: page tree, taxonomies | Parent relationship |
| Flow | Links run one way, left to right, as steps | Strong: processes, rationale chains | Link direction, step order |
| Radial | Rings around one chosen centre, by link distance | Medium: "what touches this standard" | A centre item |
| Lanes | Things in lanes by kind | Medium: overlaps Kanban | A lane field (kind or status) |
| Timeline | Things in order of a date, a number, writing order or links | Built (`53-timeline`): standard versions, review history | Date, or an order number |
| Table | The graph as rows, sortable and resizable | Have (table) | Columns chosen per view |

### View types (drawn straight as marks)

| View | What it is | First call on fit | Fields it needs |
| --- | --- | --- | --- |
| Project plan | A row per item: a bar from start to end, a diamond for a one-date milestone, links from bar end to next start | Built (`54-gantt`): research plans, the .Plan page | Start, end or duration, milestone flag, depends-on, status, owner, percent done |
| Grid | Cards in columns by a property (a Kanban) and rows by kind | Have (Kanban); add rows by kind | A column field with 2 to 12 values |
| Matrix | A row and a column per thing, a filled cell where a link runs | Built (`55-matrix`): standard-to-standard mappings | Relationship type, mapping strength (stream O) |
| Containment | A thing that holds others is a box with them inside | Strong: pages and containers | Part-of relationship |
| Treemap | Nested rectangles, sized by link count | Weak: size by links means little here | A size measure, a group |
| Chord | Things round a circle, links as curves across | Weak | A group field |
| Ego | One thing in the middle, rings at one and two links | Medium: same need as radial; keep one of the two | A centre item |
| Force | Linked things pulled together, the rest pushed apart | Have (graph) | None |
| Density | Shaded squares where a big graph is crowded | Weak until boards are large | None |
| Block | Blocks in columns, each one right of what links to it | Medium: overlaps flow | Link direction |
| Centroid | Each cluster as one circle, members round it | Weak until boards are large | A cluster or group |
| Arc | Things on one line, links as arcs above and below | Weak | A group, an order |
| Hive | Two to five axes by kind, further out for more links | Weak | Kind |
| Map | Things with a latitude and longitude placed on a plain map | Medium: jurisdictions, regulators | Latitude and longitude, or a region |
| Pole | Intents as fixed poles; a thing sits near what it supports | Medium: options against goals | Intents, supports and contradicts links |

### Process views (one process, several pictures)

A process core holds steps, loops, parallel steps and timing once; each view says what it cannot show.

| View | Cannot show | First call on fit | Fields it needs |
| --- | --- | --- | --- |
| Workflow | Nothing | Built (`57-workflow`): research and review flows | Step, actor, next step |
| State machine | Timing | Medium: item status (not checked, confirmed, official) | States, transitions with event and guard |
| Pipeline | Loops | Medium | Step order |
| Event flow | Timing | Weak | Events |
| Decision table | Loops, parallel steps, timing | Built (`56-decision-table`): rules and their conditions | Conditions, outcomes |
| Petri net | Timing | Weak | Places, transitions |
| Actor model | Loops, timing | Weak | Actors, messages |
| Schedule | Loops | Strong, with the project plan | Start, end, duration |

### Which views to keep (review, 23 December 2026)

A recommendation for the owner to accept or turn down. Nothing was removed, because pages may already use a view.

| Views | Recommendation | Why |
| --- | --- | --- |
| Canvas, Document, Outline, Slides, Graph | Keep | Each answers a different need: arrange, read, order, present, connect |
| Table, Kanban, Timeline, Project plan | Keep | They show dates and work that no other view shows |
| Workflow, Matrix, Decision table | Keep in the gallery, out of the quick views | Useful for a few pages. The gallery already fades one that does not fit |
| Radial, Ego | Do not build as views | Graph already draws rings around a centre, so one option there covers both |
| Network, Force, Block, Flow | Do not build as views | They are ways to lay out Graph |
| Lanes, Grid | Do not build as views | Rows by kind are an option for Kanban |
| Pipeline, Event flow, Petri net, Actor model, State machine | Do not build as views | Workflow shows steps, actors and order. The rest needs detail that research rarely has |
| Chord, Arc, Hive, Treemap, Density, Centroid | Drop | Hard to read, and they answer no question the others miss |
| Map, Pole | Wait for a real need | Map needs places. Pole needs goals with links for and against |

### Ways to pick what a view shows, and how it is drawn

- **Five query shapes:** a hand-picked set, everything near a thing (1 to 3 steps), how one thing reaches another
  (1 to 6 steps), only some kinds, a walked path. Strong fit for page views and filters.
- **2D, 2.5D and 3D, with an outline beside the drawing.** Its research found 3D hurts memory of where things are;
  keep 2D plus outline as the default.
- **Mermaid export map:** flowchart, mindmap, timeline, ER, requirement and pie map fully; gantt, kanban, state and
  quadrant partly. Worth reusing for export (stream E).

## Workstreams (can run in parallel)

| Stream | Scope | Files it owns | Runs with |
| --- | --- | --- | --- |
| P. Private storage | Built: private store per person, Share dialog, one-click move of old data, shared copy for named people. Findings: the app cannot create the copy itself (pages have no tool that makes artifacts), so Claude creates it from the request the Share dialog copies; the copy saves what it is sent only when its own owner sends it. Inside one app, sharing is by app role, not per named person | `02-state`, `04-derived` (save helpers), start-up data wiring in `90-shell`, a new `33-sharing` | B, C. Goes before A (both touch `90-shell`) and before the two-person test |
| A. Routing | Back and forward through views, pages, containers, selection | `90-shell`, `26-navigator` (open helpers) | B, C; after P |
| B. Navigation layout | Done: always-on tree, auto-minimise, orientation-aware side bar and dialogs. Next: follow-ups from the live check | `32-sidebar`, `03-dialogs`, `styles.css` | A, C |
| D. Box editing and sizing | Done: snap magnets, resizable boxes, fit to content, inline editing, container fit, the modifier keys with Undo toasts, table, list, Kanban and page-block editing. Rules as built: spec/05-board.md and spec/06-pages-and-containers.md. Follow-up: a size field for keyboard-only resizing (the one WCAG 2.5.7 exception left) | `20-board`, `22-minimap-tidy`, `23-groups`, `30-spatial`, view bodies in `21` and `25`, a new `37-box-edit` | P, A, B, C |
| H. Board view controls: toolbar, expand, collapse and hide | Expand and collapse content such as headings, tables, lists and containers. Filter or hide elements, with a clear "N hidden, show" control so nothing is lost. Remember the setting for each page, per person, in private storage. Hidden is a view setting only: it changes neither the data nor sharing or export. Reuse the navigator's Focus dimming where it fits. Also a basic board toolbar: select, pan (hand), zoom in and out, fit to screen and 100%, with only common-sense options. The person can minimise the bar to a small button for maximum space, and that choice is remembered as a user setting Edges: edit any link's label in place (double-click or Enter), and Split a link into two with a new note, element or subpage between them; both halves keep the label and strength, with Undo | `20-board`, `21-pages-containers`, `23-groups`, `37-box-edit`, page prefs saved through P's helpers | After D; with B, C |
| I. The app's own docs inside the app | Show ThoughtKnot's own spec (SPEC.md and spec/), to-do list (BACKLOG.md) and developer notes as read-only pages inside the app, next to How it works. Embed them at build time from the repo, the same way the standard is embedded, so the app and GitHub always agree. Plain links between them, and search through the navigator | `build.py` (embed), a new docs view module, navigator entries in `26-navigator` | After the move to the thoughtknot repo |
| J. One view at a time, one navigator | The main area shows a single view at a time: a whiteboard, a document, a table and so on. That one view can be a page that embeds other elements and subpages, shown inline as part of the page. Whiteboards and other elements can be embedded in a page. Every element has a built-in Focus action that expands it into the single view to edit (Back returns to the page), and inline editing in the page stays available, as stream D built it. The left navigator becomes the app's one overall navigation: workspaces, pages, containers, content and every view (Overview, Board, Research, Review, Settings and so on). It replaces the top tabs, which go or shrink to a one-line title bar. The minimap stays as a side panel, not a second view | `90-shell` (view routing), `21-pages-containers` (embeds), `20-board` (preview mode), `32-sidebar`, `26-navigator`, top tabs in `shell.html` | After the move; with A's routing and H |
| K. Images and SVG | Built: upload, link, drop or paste images and SVG onto any board; Focus view with crop, size fields, name and description; edit an SVG's text and colours; thumbnails under a board shown as another view. Rules as built: spec/05-board.md. Follow-ups: images in tidy, the minimap and snapping; images in exports; the live app must declare the `assets` capability for uploads | new `42-images`, one wrapper at the end of `21` and `25`, `styles.css` | Any |
| K2. What a picture holds | Built: Analyse picture reads likely sentiment, layout (with boxes) and relations, words, things and data through Claude, and counts the palette from the pixels; each finding is an image property marked not checked with provenance, and the owner confirms, edits or removes it. Rules: spec/22-image-analysis.md. Follow-ups: analyse every image on a board in one go; turn found data into items; suggest alt text from the words found | new `84-image-analysis`, `styles.css`, `tests/mock.js` | After K |
| Q. Freehand drawing to structured data | Built: draw on any board with pen, touch or mouse, erase, clear; Turn drawing into notes finds boxes, arrows and writing from the geometry, Claude reads the words from a picture, and a checked preview adds notes and board links in one step with one Undo and roll-back on failure. Rules as built: spec/14-freehand-drawing.md. Follow-ups: lasso to convert part of a drawing; shapes other than boxes (circles as a different kind); moving strokes with their notes | new `70-ink`, `styles.css` | After K |
| L. Comments anywhere | Comment on the board, a page, an element or a row. Show each comment as an icon, a title link or a full card, set per comment or for a page or workspace. Icon and link show the comment on hover or long press | `24-comments`, new `43-comment-views` | With H, J |
| M. Scoped search | Search the whole app, a workspace, a page, a page and its subpages, and optionally linked pages. Exact mode (words and phrases across text, comments and sources, highlighted) and AI mode (Claude answers from the content in scope, each claim linked to its item). Results respect private storage | new `44-search`, a navigator entry | After J |
| O. Data model layers | Plan in the stream O section: kinds and verbs as data, vocabulary, mapping strength, claim sources, model for Claude, built-from tracking, rationale, audiences, feedback. Work that does not touch saving can start now; the rest waits for P | `01-standard-data`, `12-view-data`, relationship form in `11-view-overview`, tools in `18-view-claude` and `20-board`, a new `36-model`; saving in `02-state` after P | B, C, D; after P for storage |
| E. Export and integrations | Share sheet, downloads, local Apple Notes server, connectors (plan above) | new `34-export`, buttons in `21-pages-containers` | All. Exports respect P's sharing rules, so the final step follows P |
| F. Split and merge workspaces | Built: move or combine workspace data with a preview and Undo | storage helpers from P, a new `35-workspaces` | After P |
| G. Workspace data sources | Source connectors (Obsidian vault folder or saved search, web page or feed, third-party apps through the viewer's connectors), filters and sub-folder choice, scheduled or on-demand refresh, import as not checked. Links: uses stream O's source and provenance model (each imported claim tied to its source record), and shares connector plumbing with stream E (one connector layer for import and export). Private by default under stream P | new `39-sources` (38 is settings), O's source records, E's connector layer | After O's source model |
| M. Scoped search | Built: Search view over the whole app, a workspace, a page, or a page and its subpages, with optional linked pages; Exact (deterministic) and Ask Claude (by meaning) modes; reads only what the viewer can see. Rules as built: spec/07-views-and-navigation.md, spec/04-ai.md. Search inside documents is built too, and inside linked Claude artifacts and Docs once a person adds their words. Follow-up: a Claude chat tool that runs the same search | new `44-search`, `44c-search-inside`, a button in `21-pages-containers`, label and focus guard in `90-shell` | Any |
| V. Capture thoughts | Built: speak or type a train of thought from anywhere (+ Thought, Alt+N). The words are kept as they were in a private Inbox record with a .Plan to-do. While the app is open, Claude breaks each one down in the background into pages, items, questions, to-dos and notes, all not checked, with Undo. Next: a capture tool in the ThoughtKnot connector so Claude chat and the Claude mobile app can add captures; anchor the to-do with stream N's `at` once N merges; declare `dictation` on the live artifact | new `47-capture`, a mock dictation in `tests/mock.js` | With N; the connector step with the ThoughtKnot move |
| R. Research tools | Release 1 built: the Evidence view. Find sources (only the words you approve leave the app; up to 8 results, kept as Claude's and not checked), Check citation (DOI, Crossref details, retraction flag, legal free copy) and Snapshot (Wayback copy, exact quote and clause). Release 2 built in `89-grade-gaps`: Evidence grade per claim (strong, moderate, weak, unknown, from source type, independence, recency, agreement and retraction; Claude proposes, the owner confirms) and Gap finder (open questions, claims with one source, kinds with no items, terms with no definition, and a counter-evidence search), its findings as .Plan to-dos. Release 3 built in `87-extract`, `88-standards` and `89a-zotero`: Extract and dedupe (people, organisations, standards and terms from a source, matched against items, aka and vocabularies), Standards lookup (official title, status, version and committee from ISO Open Data and NIST) and a Zotero link (two-way, CSL citations, through the connector layer) | new `86-evidence`, then `87`-`89`; a reply hook in `tests/mock.js` | Any; R2 after stream O decisions, R3 with the vocabulary library |
| W. Stage motion | Built: steps 1, 3 and 4 (spec/20-stage-motion.md, Kanban cards, spatial bands, Inbox cards, and `71h-stage-replay`). What moves: anything with a stage. Today that is .Plan status (list and Kanban), item trust status in the spatial view's bands, question state, capture state and stale outputs. Later it is the steps and states of the process views. How: (1) a change of stage glides the thing from its old spot to its new one (FLIP with the Web Animations API, about 420 ms, like core's layout glide). (2) In state machine, workflow and pipeline views, a dot runs once along the transition it took, and the new state pulses. (3) Replay steps through one thing's stage history from the change journal and provenance, with Play, Pause and a pace, like core's path play. (4) A short note says the change in words ("Moved to Done"), so motion is never the only sign. Rules: reduced motion (the device setting, or a Settings switch) shows the end at once. A move by the person stops a glide. Only changes since the person last looked animate, and past a limit the end shows at once. It is a view effect only: it never changes data. Reuse from core: `layout-glide` (alignment, the most things that glide), `path-play` (paces, timer), flow marks (`links_show_flow`, `motion_not_alone`, `view_motion_safe`) | new `71c-motion`, with hooks after drawing in `15-view-plan`, `20-board`, `30-spatial` and the process views; a switch in `39-settings`; `styles.css` | Steps 1 and 4 any time. Step 2 after the process views (state machine, workflow) |
| X. Navigator actions | Built: drag and drop pages and containers in the side bar tree, with the copy key to copy; Cut, Copy, Paste, Duplicate, Move to, Copy to, reorder and rename from the row menu and keys; Undo on every change. Next: drag elements from the tree onto a board, and multi-select rows | `71a-nav-actions`, row keys in `32-sidebar` | After J and the context menu |
| S. Obsidian sync | Built: write a workspace as notes (zip), read them back field by field, clashes a person settles, content from Obsidian kept inside until the owner clears it (spec/19). Next: the Obsidian plugin in `packages/obsidian` loads `80-vault-core.js` and syncs the ThoughtKnot folder in place, with no zip | `80-vault-core`, `81-vault-sync`, `82-vault-privacy` | All |
| Y. Orphans | Built: a view listing broken records, containers on no page and elements on no page, to place on a page or delete with Undo, with a suggested page for each and the reason | `71b-orphans`, a label in `32-sidebar` | After X |
| T. Tags | Built (first release): tags field and inline #words on every record, filters with and, or and not in Search, the navigator, the side bar tree and Focus, the Tags action (also on several selected boxes), Claude's suggestions as proposals, the Tags view with rename, merge and delete with Undo, saved filters, Obsidian tags in through data sources and both ways through Obsidian sync, Make a term from a tag, and a tag filter in every view (spec/32). Plan: Tags as a field on every record (elements, notes, documents, pages, subpages, containers, comments, captures, sources), stored lower case, with nested tags (a/b) matching their parent. Add and remove tags in the properties panel, inline with #, and on several selected things at once. Filters: a tag picker in Search (stream M) beside the scope, a filter in the side bar tree and in each view (board, outline, tables, Kanban, spatial), with and, or and not, and saved filters. A Tags view lists every tag with its count, and rename, merge and delete run with Undo and keep provenance. Claude may suggest tags only as proposals a person accepts. Obsidian tags come in with data sources and go back out through Obsidian sync. A tag can be promoted to a concept in a vocabulary, so tags and the vocabulary library stay one system. Tags only find things: they never change trust status | new `44a-tags`, a tag filter in `44-search` and `26-navigator`, a field in the properties panel, hooks in the view modules; data rules in spec/02 and filters in spec/07 | After M. Coordinate with S (Obsidian sync) and the vocabulary library |
| U. Derived notes | Built (first release): recipes (prompt or template) turn a note into a derived note beside it, which follows its sources, goes out of date when they or the recipe change, and is checked only by a person's Confirm. Next: Slides mode showing derived versions; a chat tool | new `84b-derived`, wraps `noteG`, `noteForm`, `validateRec`, `VIEWS.outputs` | after O (audiences) |
| Z. Scratch notes | Built (first release, `71d-scratch`, spec/35); the Inbox workspace holds captures and these notes (`71e-inbox`, spec/36 step 7); drag onto a side bar page, Search and the glide are next. A private Scratch area per person, at the top of the side bar tree with a count of unfiled notes, reachable from + Thought and Alt+N as well. It works like a board, so a scratch note takes any element the board takes (text, lists, tables, links, images and SVG, drawings, sources, comments). Not tied to a workspace, so a note can be jotted before its home is known. **File into…** (note menu, context menu, drag onto a page in the side bar, or several selected notes at once) picks a workspace, page or container with the same picker as Move to; the notes and their elements move in one batch with Undo and provenance, and stay not checked. Claude may suggest where a note belongs, only as a proposal the person accepts. **Break down** sends a scratch note to the Inbox breakdown instead; a capture can be kept as a scratch note instead of broken down. A nudge after 7 days offers file, break down or archive (the Ephemeral note lifecycle above). Scratch notes are private until filed, and filing into a shared workspace follows its sharing | new module after `47-capture` (number claimed when built), reusing `20-board`, `37-box-edit`, `71a-nav-actions` (picker, cross-workspace checks) and `runOps`; a Scratch entry in `26-navigator`; a spec page next to spec/11 capture | After V. Coordinate with T (tags on scratch notes) and W (filing glides the note to its new home) |
| C. Live check and test data | Chrome check of this release, rule-fix test, live test topic findings | `tests/`, app data only | A, B |
| PM. Page, element and view model | Built (spec/36): the term rename, placements and sections, Live lists with the property grid, recipes, a saved layout for each view, and Give it a kind, which turns a note into an item in place. Three layers: Content, Placement and Presentation. Next: the seven additions, then the rest of the page model, both in the list at the top of this file. Each data step is one journaled change per workspace after a backup | `21a-placements`, `21b-live-lists`, `21c-recipes`, `21e-board-placements`, `21f-layouts`, `21g-elements`; writes through the write gateway | One data step at a time |
