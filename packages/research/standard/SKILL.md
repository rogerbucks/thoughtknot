---
name: "research-whiteboard-standard"
description: "Use when starting or updating a research whiteboard: scope and conformance, page structure, navigation, master data, sub-agent research and cost routing, publishing, .Plan and .Rules pages, labelling standards, and visual checks."
---

# Research whiteboard standard

A format standard for research boards, taken from the NIST cybersecurity map build. Apply it to every new research whiteboard and to any update of an existing one. Reader preferences: plain English, short and scannable, executive level, diagrams over tables where relationships matter, who/what/when/where/why/how where they matter. Visual first: every page leads with a picture of the idea (section 12). Research runs as a loop driven by orange questions (section 13), fanned out to sub-agents where that is faster (section 17).

Version 2026-12-20.6, reviewed 20 December 2026. Change this line on every edit, so a board can tell whether it is in step.

## 0. Scope, conformance and tailoring

**Applies to** a research whiteboard: a board whose job is to hold findings about the outside world for a reader other than its author. It does not apply to a working board, a brainstorm, or a board that holds no external facts.

**Normative** are sections 1 to 10 and 12 to 19, and the rules in section 8. **Informative** are section 11 (pitfalls) and every example: they explain, they do not bind.

**Conformance.** A board conforms when every rule that has an observable test passes. Rules 9 and 13 have no observable test and are guidance, not conformance criteria. State conformance on .Plan, not as a claim on the root page.

**Tailoring.** A board may omit any template page in section 16 it has no content for, and may omit master data if it states no external facts. Record each omission on .Rules as `Tailored: no <page>, because <reason>`. An untailored omission is a defect; a recorded one is not. Tailor before building, not after a reviewer finds the gap.

Companion board that represents this standard: "Research whiteboard standard: skill map", generated from this file by `rebuild.py`.

**How a board and its skill stay in step.** This pattern applies to any board that represents a document, not just this one.

- The skill is the normative text. The board is a view of it.
- Every page except `.Plan` is a representation: rebuilt from the skill's text, never hand-edited. Hand-editing a representation is how a board drifts, and the drift is invisible because both sides look authored.
- `.Plan` is the exception. It is the board's own content and the priority queue the work runs from. A rebuild never touches it.
- The root page states the skill version it represents. If that line and the skill's version line disagree, the board is stale: rebuild before trusting it.
- A representation page carries no count, total or restated rule number that the skill does not state in the same words, because those are what go stale first.
- When the board surfaces something the skill should say, it goes to `.Plan`, then into the skill, then back out in the next rebuild. Never straight onto the board.

## 1. Start of a new board

1. Agree scope in one question (topic, depth, audience, what the board feeds into). Do not start building before scope is known when the build is expensive to redo.
2. Create the board from the Whiteboard artifact type. Read the type's own instructions first.
3. Build in this order: root map, then drill-down pages, then supporting pages, then .Plan and .Rules. Create the .Plan and .Rules pages on day one, even if short.
4. Gather the material before building layouts. Research first, then pages. Fan independent questions out to sub-agents (section 17).
5. Seed the board from the starter template (section 16): pages, root elements, .Plan and .Rules.

## 2. Page architecture (top-down)

- Root page: the overview map of the whole subject. It holds the legend, the as-of line, the drill-down cards and the top navigation.
- Level 2: one page per major area of the subject (for example the six functions of a framework). Each has: heading, one-paragraph intro, a table or diagram of the area, then a block on how other standards or sources relate.
- Supporting pages: Other frameworks or sources, Concepts and terms, Workflows, Implementation.
- Worked examples sit under Implementation, not as a separate top level.
- Admin pages hang off the root: .Plan (the work queue) and .Rules.
- Name pages by what the reader wants, not by the order they were written. Never keep names such as A, B, C from an old document.
- Keep the page tree in `board/pages` as `{pages: {<id>: {name, at, parent}}}`. Order is the `at` number, not a field called `order`; `parent` is null for the root. Mark removed pages `gone: true`; do not delete user-created pages.
- A page is a step in a thread of thought, not a storage place. What it shows lives in containers (section 19).

## 3. Navigation

- Link format that works: `[@Name](BOARD_URL#page-<id>)`. These navigate in place.
- Never use item links or element anchors. They open a new tab or reload.
- Every page carries the same minimap, top right: the page tree, every page a link, the current one marked and not a link. It replaces the old Pages and More bar, which said the same thing twice and took two lines to do it. One element per page, generated, so it cannot fall out of step with the page list.
- The minimap is a tree, not a graph. Boxes and arrows would need an element per page per page, and only a `text` or a 240x176 card can carry a page link, so a drawn graph costs about twenty elements a page for no more information. If a board ever needs a true graph, draw it once on the root and link to it.
- The root has one drill-down page card (a `link` element with `look: "page"`) for every other page.
- Adding a page means: add it to the pages doc, add it to every top bar, add a drill-down card, append its elements to the order list. On a generated board the rebuild does all of this, so add the page to the generator, not to the board.
- Readers already have tools the board should not duplicate: Cmd-F finds words across the board, the Pages menu top left nests and renames pages, and typing @ in a note, shape, text or cell mentions a page that opens on click. Do not build an index page, a search box or a contents list that these already cover. Navigation exists for structure the reader cannot search for: what sits under what, and what to read first.

## 4. Master data and ontology

- Keep one master list per kind of thing the board talks about: documents with versions, frameworks, regimes, terms, mappings. Each item has: id, name, code, owner, version, as-of date, status (official, my link, not checked).
- Master data lives on a visible page named Master data (child of root), one table per kind, with an id column. Other pages cite the id or repeat the short form. Never keep master data only in hidden database collections: the reader must be able to see it.
- One fact lives in one place. Other pages repeat the short form and point back.
- Explain relationships graphically. Use boxes and arrows for how things connect (contains, maps to, implements, supersedes, depends on). Use tables only for lists of attributes. A board that is all tables has no ontology.
- Name relationships on the arrow or beside it. Do not draw an arrow that implies order unless the source defines an order.
- Terms page: plain-English meaning for each term, with its code after the name.

## 5. Labelling standard (trust)

- Every mapping is labelled `official` (published by the owner) or `my link` (unofficial). Never present your own mapping as official.
- Anything unverified is marked `check` or `not checked`. Never state memory as confirmed.
- Verify against the owner's source before changing a fact. Prefer the standards body, regulator or vendor over secondary articles.
- Keep an As of date and the list of versions checked on the root page. Update it when anything is checked.
- The root page also shows a count line: `Checked X of Y items, Z not checked` (from Master data). Items written from memory, or returned by a sub-agent and not yet verified, start as `not checked` (section 15).
- Own suggestions (rollouts, owners, KPIs, ways to combine) say `my suggestion, not a standard`.
- Names first, codes in brackets after: `Asset management (ID.AM)`.
- Keep a Sources list and add each new source to it.
- Colour meanings (adjust per board, then record them in .Rules): blue for categories or the loop, green for priority signals, purple for governance or mandates, gray for other documents, orange for research still to do. A star marks key items for the main use case.

## 6. Element management (database)

- Elements live at `elements/<id>`. Order is in `board/meta.order`. Pages are in `board/pages`.
- Shapes: `shape` (color, kind rounded, w, h, text), `container` (h, w, text), `text` (size small, body, large, title; wrap; textAlign), `table` (cols with at and w; rows with at and cell values), `arrow` (from, fromSide, to, toSide), `link` (href, look page).
- Every write to an existing document needs `ifVersion`. Read versions first. A mismatch rejects the whole call.
- New elements use new ids and must be appended to `board/meta.order`. The order array is replaced whole, so send the full array.
- A call holds at most 50 ops and only one op per path. Two ops on one path fail the whole call: combine them.
- Table edits: merge `rows` and `cols`; deep merge keeps untouched cells. Remove a row with `{"__delete__": true}`. Reorder with the `at` field.
- For bulk edits, export the elements to a file, transform with a script, then send the ops. Verify every row you touch.
- Claim protocol: before editing, write `board/claim-<claimId>` with the claim id from the viewer context, as `{ids:[...]}` or a region. Clear it to `{}` with `ifVersion` at the end. A new claim id appears each turn. With no viewer context, as in a background or sub-agent session, there is no claim id: skip the claim and say so in the report, rather than inventing one.
- Do not pass `shared_live` unless a refusal says to.
- One element holds one idea (rule 23). This keeps writes small too: `ifVersion` is per element, so one idea changes without touching its neighbours, and a person editing one box does not collide with your edit to another.
- Measure, do not guess. Estimate text height before placing anything below it (about 1.4 x font size a line, and a line holds roughly width / (0.52 x font size) characters), and measure what renders: a markdown link shows its label, not its URL, so measuring the raw text overstates the height badly. Every helper that draws a heading or a blurb returns the y where the next thing may start.
- A generated page never truncates. If the text does not fit, split it on sentence ends into more boxes, or shorten it deliberately. An ellipsis in the middle of a rule means the rule has lost its point.
- Place board-owned elements from the generator too. Position is layout, not content: a rebuild sets their x and y so they sit clear of what it draws, and leaves everything else about them alone. Forgetting this is how a generated container lands on top of a hand-kept table.
- Size boxes for their text. After any wording change, assume heights need to grow. Leave spare space; tables grow with their content and spill out of containers.

## 7. The .Plan page

The board's work queue, named `.Plan` so it sits with `.Rules` as an admin page.

- A table: Priority, Action, Why it matters, Where on the board, When, Status.
- Status is Open or Proposed (needs a decision). Done items are removed, not kept.
- Order by priority: High first. High means it affects accuracy or legal use.
- Every follow-up recommended in chat is added here, including automation changes. If a scheduled task may stop at approval prompts, say so on the row and name the change that would stop it (for example pre-approving the tool, or changing the script so it does not need a prompt).
- Add the new rows in priority position by editing the `at` field.

## 8. The .Rules page

A table of standing decisions: number, Priority, Rule, Why, Applies to. High is accuracy and trust, Medium is consistency and structure, Low is housekeeping. Seed every new board with these rules and add board-specific ones:

1. Never present your own mapping as official.
2. Flag anything unverified.
3. Verify against the owner's source.
4. Keep the As of date and versions current.
5. Label own suggestions.
6. Names first, codes after.
7. Use the subject's own vocabulary.
8. No arrows or numbers implying order unless the source defines one.
9. Keep the top-down structure.
10. Add every new page to the navigation and drill-down cards of every page that may show it: an internal page appears only in internal navigation and on the root's list of internal pages.
11. Page links only.
12. Keep the colour meanings.
13. Plain English, scannable, executive level.
14. Log follow-ups on .Plan, remove when done.
15. Check every changed page visually.
16. Record each new source.
17. Every page opens with a picture of the idea, before tables or paragraphs.
18. Run an adversarial review before calling a board or major update done.
19. Run open orange questions as a loop: answer, replace the orange box, add new questions. Do not stack answers beside old questions.
20. Nothing is official until checked against the owner's source in this session.
21. Fan independent research out to sub-agents; never let two of them write to the board.
22. Cheap model for sweeps, strong model for verification, review and synthesis.
23. One idea per element. No long-form prose on a board.
24. Visibility is set per page, not per element. A page is publishable or internal. Anything shown on a publishable page is publishable, even if it is also shown on an internal page; only what appears on internal pages alone is internal.
When a rule changes, edit .Rules first. Read the High rules before any update and run the Low rules after.

## 9. Visual check

- Run a geometry check before opening a browser: for every pair of elements on a page, flag overlapping rectangles and anything sitting outside the container it belongs to. It costs nothing and catches most of what a screenshot would.
- The browser still comes after it. The geometry check cannot see what a page feels like to read, and its height estimates are estimates.
- After building or editing, open each changed page in the browser, take a screenshot and fix overflow or overlap.
- Use Claude in Chrome. On the board, press Shift+1 to fit everything on screen.
- Check the root page and every page whose labels got longer. Close the tab afterwards.
- Pages most likely to break: tables inside containers, narrow boxes with long labels, and the band at the bottom of the root.

## 10. Update routine

1. Read the High rules and the .Plan page.
2. Edit with a claim and `ifVersion`.
3. Update the As of line and sources if facts changed.
4. Update navigation and drill-down cards for any new page.
5. Check visually (section 9).
5a. Run the adversarial review for anything bigger than a wording fix (section 14).
6. Update .Plan (add new follow-ups, remove done ones).
7. Report in a few lines: what changed, what is still unverified.

## 11. Pitfalls found so far (informative)

- Old-document structure left behind makes a board confusing: rebuild top-down and keep the content.
- Longer labels overflow boxes; table heights are estimates.
- Cross-region mappings were wrong when written from memory (for example mapping a product-security law to supply chain outcomes). Verify each.
- Item links reload the page. Page links do not.
- A summary of a long session can lose which elements were touched; keep ids written down in .Plan or the rules notes when needed.
- Pages that were all tables and text were hard to read. Lead with a picture (section 12).
- Boards were never viewed rendered, so overflow went unnoticed. Run the visual check before saying done.
- Sub-agents writing to the board at the same time clash on `ifVersion`. Only the main agent writes.

## 12. Visual first

- Colour carries exactly one dimension at a time, and the board states which. Trying to show state (open, done, blocked) and importance (key, minor) in the same colour makes both unreadable. Pick the dimension the reader needs most, give it the colour, and show the other with position, a container, or a star.
- Every page opens with a picture of the idea, before any table or paragraph. The reader should get the point in 10 seconds.
- Page layout order: heading, one-line so-what, picture, then detail.
- Choose the picture by the question: relationships = boxes and arrows with named arrows; hierarchy = nested containers or a tree; comparison = colour-coded matrix; sequence = flow, only when the source defines an order; status = colour, star or badge.
- Tables carry attributes only. If a table's columns describe how things relate, redraw it as a diagram.
- One idea per picture, about 9 boxes at most. Split the page if it needs more.
- One idea per element, so every idea can be moved, recoloured, linked to or deleted on its own. A board is a set of movable items, not a document cut into boxes. Where to stop: a table is one element and its rows are the items inside it; a drawing is one element; a sentence is never split across two. Anything that only reads as continuous prose (an intro, a conclusion) is one short `text` element. If a box needs more than about 25 words, it is doing two jobs: split it, or move the detail to a child page.
- Colour only carries meaning (section 5). No decoration.
- Where who/what/when/where/why/how matter, show them as a small six-cell strip at the top of the page.
- Test: cover the text. Does the picture alone tell the reader what the page is about? If not, redraw it.

## 13. Research loop

Orange boxes are the research queue. Each pass:

1. Run every open orange question, fanned out to sub-agents where they are independent (section 17). Owner sources first.
2. Replace each orange box with the finding, in the right colour. Remove the orange.
3. Add the new orange questions the findings raised, each with why it matters. Cap the whole board at 12 open questions, not 3 to 5 per page: a pass answers about 5 and can raise far more, so a per-page cap lets the queue grow faster than it drains. Over the cap, the lowest-value questions are dropped, not carried.
4. Label every finding `official`, `my link` or `not checked`. Add each source to the Sources line.
5. Update As of, the count line and .Plan.
6. Report in a few lines: answered, new questions, still unverified.
When told to keep going, repeat until the queue is empty or a decision is needed. Offer to tailor results to the reader's own assets or context when it would change the answer.

## 14. Adversarial review

Before a board or major update is called done, run a hostile pass. Use a separate sub-agent that has not seen the work being produced, on the strong model.

**Ground every finding in a test.** Each finding carries a concrete, falsifiable check that proves it, run where it can be: quote the two lines that contradict each other, do the arithmetic on the element coordinates that overlap, name the elements that still say the old word. A finding with no test is marked OPINION and reported separately. This is what stops a hostile pass from inventing problems to fill a page, and a false finding costs more than a missed one, because someone acts on it.

**The floor below is the minimum, not the list.** The reviewer must clear these and then raise whatever else it sees; it is not confined to them.

- Implied order: arrows or numbers that suggest a sequence the source does not define.
- Versions: every document and revision is current. Drafts are still drafts.
- Mappings: each is labelled official or my link, and unofficial ones are not presented as official.
- Claims written from memory: verify against the owner's source or mark `not checked`.
- Consistency: the same fact reads the same on every page.
- Plain English and executive level.
Apply any `Review as if <who> will read it` rules from .Rules on top of that floor.

The reviewer reports; it does not edit the board. Fix each finding one by one, and drop the ones that do not hold, because a hostile pass produces some false positives and accepting all of them makes the board worse. Put anything unresolved on .Plan. Add the review date to the root As of line.

## 15. Verification gate

- Nothing is `official` until checked against the owner's source in this session.
- Items from memory, secondary articles, an earlier session or an unverified sub-agent report start as `not checked`.
- The root page shows the count line. .Plan lists the unchecked items, highest impact first.
- Do not publish or hand over a board for legal or compliance use while High items are unchecked.

## 16. Starter template

Use for every new board. Page ids are per board; keep these slots.

- `board/pages`: p1 Overview (root), p2 Master data, p3 Concepts and terms, p4 Other frameworks or sources, p5 Implementation, p8 .Plan, p9 .Rules. Add area pages as p10 onwards under p1, in reading order.
- Root page elements: title, As of line, count line, six-cell who/what/when/where/why/how strip, legend, the main diagram, drill-down cards for every other page, top bar (Pages and More lines), orange Research next row, Sources line.
- .Plan table columns: Priority, Action, Why it matters, Where on the board, When, Status. Start with one row: confirm scope and sources.
- .Rules table columns: Number, Priority, Rule, Why, Applies to. Seed with rules 1 to 24. Priorities: High for 1 to 5, 18, 20, 21 and 24. Medium for 6 to 13, 15, 17, 19, 22 and 23. Low for 14 and 16.
- .Rules also carries the board's named reviewers, written as `Review as if <who> will read it`. The test for adding one: would a reviewer raise this reader unprompted? If yes, it is already covered and writing it down only adds upkeep. Worth adding are readers tied to this board's subject that the reviewer has no way to know: a named regulator, the exec who will push back on this spend, a vendor whose product the board names, a specific threat actor.
- Put every new element id in `board/meta.order`. Use claim and `ifVersion` on every write (section 6).

## 17. Sub-agents: speed and cost

Research fans out; writing does not.

**Fan out when** questions are independent of each other, each needs several searches, or the board has 3 or more open orange questions. One sub-agent per question or per theme, all started in the same turn so they run in parallel.

**Keep in the main agent**: every board write, the page layout, the synthesis across findings, and the final wording. Two agents writing to one board clash on `ifVersion` and lose work.

**Cost vs quality routing.** Match the model to the cost of being wrong.

- Cheap or fast model: broad sweeps, finding candidate sources, link gathering, listing what exists, first-pass reading of long pages, checking whether a page still exists.
- Strong model: verifying a fact against the owner's source, deciding official versus my link, mapping between frameworks, the adversarial review (section 14), and anything that goes on the board as a fact.
- A cheap model's output never reaches the board as `official`. It arrives as `not checked` and the gate in section 15 applies.

**Brief each sub-agent** with: the question in one line, why it matters, which sources to prefer (owner, regulator or vendor over secondary articles), and the return format. Ask for a short report, not a transcript: finding, source URL, owner, version and date, confidence, and what it could not confirm. Cap the work (for example 6 to 10 searches) so one question cannot run away.

**What fan-out actually buys.** Wall-clock, not tokens. Each sub-agent pays for its own system prompt and tool schemas, and the main agent then pays to read reports it would not otherwise have read, so a fixed set of questions costs more in parallel than in series. It is worth it because the person is waiting. The money saving is the model routing above, which works just as well serially: route first, then parallelise.

**The cost nobody counts** is the review. A reviewer that has not seen the work must read the whole board and the whole standard before it starts: for a 170-element board that is roughly 25,000 strong-model input tokens per review, and section 10 triggers one on any edit beyond a wording fix. Budget it as the dominant recurring cost. Batch several changes into one review rather than reviewing each, and reserve the full re-read for a release or a hand-over; between those, review only the pages that changed.

**Budget.** Start with 3 to 5 sub-agents a pass. More than about 5 at once on a browser-backed task may get no window. If a pass costs more than it returns, drop to one agent and a tighter question.

**Report back** the aggregate: what was answered, what is still `not checked`, and which sub-agent found what, so a later session can retrace it.

## 18. Publishing and visibility

Visibility is a page-level decision. Every element on a page inherits it, so no one has to review a board item by item before sharing it.

- Default: a page is publishable. Mark the exceptions.
- A container shown on more than one page is as public as the most public of them. Warn before a container from an internal page is shown on a publishable one.
- A page name starting with `.` is internal: `.Plan`, `.Rules`, `.Working`. No dot means publishable.
- The root page lists which pages are internal, so a reader knows what a shared link does and does not cover.
- Before sharing: every publishable page passes the verification gate (section 15) with no High item still `not checked`, and the As of line is current.

**The limit to know.** A board shares as one artifact with one link. There is no per-page permission, so an internal page goes out with everything else. The dot prefix is a working discipline, not an access control. Anything that genuinely must not leave (client names, credentials, commercially sensitive figures, anything under NDA) does not go on the board at all: it belongs on a separate board that is never shared. Say this plainly when someone asks to make a page private.

## 19. Pages, containers and elements

Three levels, each with one job. Keep them apart and one fact can show in many places without being copied.

- **Element:** the smallest thing that moves on its own: a row, a header, a note, an item box, an arrow. One idea per element (rule 23).
- **Container:** groups elements and decides how they are shown: a table, a board, a list, a Kanban. A container can hold other containers.
- **Page:** a step in a thread of thought. Pages nest to form the hierarchy the reader follows. A page either is a container (its own board) or shows containers by reference.

**Two kinds of container.**

- **Owning:** holds its own elements, such as the notes on a board. Delete the container and they go with it.
- **View:** holds no data, only a filter over elements kept elsewhere, such as "every document not checked". Master data tables, a Kanban of .Plan and a relationship map are views.
- A fact lives in exactly one owning container or master list. Every other place it appears is a view. Never copy an element into a second owning container: that is how facts drift.

**Rules of thumb.**

- A container can appear on several pages; a page can show several containers. The containers view lists every container and the pages that show it.
- A container shown on more than one page is as public as the most public of them (rule 24). Warn before showing a container on a publishable page.
- Moving an element between owning containers changes where it lives, not what it is: its id, comments and relationships go with it.
- Positions belong to the element within its container. A rebuild of a generated view never moves an element a person placed.
