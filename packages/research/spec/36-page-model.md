---
covers: "The page, element and view model: Content, Placement and Presentation layers, the terms, links across workspaces, the property grid and the migration from boards and containers."
---

# Page, element and view model

**Planned.** This file describes the model the app moves to. Until each part is built, spec/02, spec/05, spec/06 and
spec/07 describe the app as built. Each part below says **Planned** until it ships.

A view never changes content. Every view reads three layers, and each layer has one owner and one change rule.

| Layer | Holds | Kept per | A change shows in |
| --- | --- | --- | --- |
| Content | Elements, their representations, relations and links | Workspace | Every view of every page |
| Placement | Which elements a page includes, its sections, reading order and Live lists | Page | Every view of that page |
| Presentation | Recipes, layouts, decorations and connectors | Page and view | That view of that page only |

## Terms

| Term | Meaning |
| --- | --- |
| Workspace | One research subject. The only word the interface uses for it. |
| Map | The Graph view at its Whole workspace step: each page as a group, with its elements and the links between pages (spec/44). |
| Element | Any thing with content: a note, a source, an image, ink or a page. An element may have a kind. The interface always says note, or a note with a kind. |
| Inbox | A built-in private workspace per person for captures and notes not filed yet. |
| Representation | Another form of an element, such as the words in an image, alt text, recognised ink text or layout boxes. |
| Relation | A research claim between two elements, with source, trust status and meaning. |
| Link | A relation whose target may be in another workspace. |
| Page | An element that places other elements in sections and in one reading order. |
| Placement | One element on one page, with its section and its place in the reading order. |
| Section | A named part of a page, at most two levels deep. |
| Live list | A saved query placed on a page. Shown as a table, it is the property grid. |
| View | A way to show a page: Canvas, Document, Outline, Slides, Graph, Table, Kanban, Timeline and others that fit the data. |
| Canvas | The free-form view, where things sit by position. |
| Recipe | A page's instructions for one view. |
| Layout | Where each placement sits in one view. |
| Decoration | A graphic that belongs to one view only. |
| Connector | An arrow between two notes. It shows wherever both notes show. |

The words topic, board (for the subject), whiteboard mode, board container, group and view container are retired from
the interface. Stored field names may keep their old spelling behind the new words.

## Content

- **Elements.** Notes and items are one thing: an element. Every element has text, an optional kind, typed fields,
  free properties, tags and one provenance log (spec/15).
- **Kind brings research checks.** An element with a kind (standard, claim, person and so on) joins the research
  checks, trust labels and Master data. An element with no kind is a plain note.

### Parts, tables, templates and more

- **Parts.** An element can hold other elements as its parts, in order, such as a table and its rows. A part stays
  in its parent's workspace and can go as many levels deep as you like. Deleting or moving a parent takes its parts. Each part
  keeps its own trust label, so confirming a parent never confirms its parts.
- **Tables.** A table is an element whose parts are its rows. Its columns use the field types, and each row keeps one
  value per column. The header row names the columns; an optional header column names each row. Both are real
  table headers. Merged cells and formulas are left out on purpose. A column can also link to the rows of another table,
  and lists and summaries follow those links (spec/55).
- **Roll-ups.** A parent shows how many parts it has, how many are ticked and how many are not yet official. A
  table adds a totals row as its footer: number columns add up and percent columns average.
- **Templates.** An element with its parts, or a page with its sub-pages and contents, can be saved as a template.
  Using one makes fresh copies with new ids, as one change with Undo. Every copied item starts not checked.
- **Workspace templates.** A whole workspace can be saved as a template, from its menu in the side bar or from the
  command list. It keeps the pages, sections, notes, elements, relationships and lists, with the workspace's own
  rules and kinds. To-dos, decisions, questions, sources and comments stay behind.
- **Start from.** New workspace offers nothing, a ready-made start, or a saved workspace or page template. The ready-made
  starts are Compare options and decide, Research a question, and Plan a project. The new workspace arrives as one
  change with Undo. Every element in it starts not checked, and relationships start as my link. A template from
  client work makes a workspace for the same client. A template made in a workspace someone else shared is not offered.
- **Checklists.** A checklist is an element whose parts can be ticked. Ticking marks a step done and never makes it
  official. The parent shows how many steps are done.
- **Where used.** An element lists the pages it sits on, so reuse is visible. A part counts its parent's pages.

### A note inside many notes

- **Contains links.** In a workspace switched to contains links, "inside" is a link, so one note can sit inside many
  notes. A contains link is a placement that names its container note instead of a page. It holds the note's place
  in that container, so each container keeps its own order. Until the switch, parts keep one parent field.
- **Rules.** Taking a note out of one container leaves it in the others. Deleting a container bins only the parts
  held nowhere else, in one change with one Undo. Loops and another workspace are refused; depth has no limit. A
  table row lives in one table. A tick belongs to the note, so it shows everywhere. Owner's decisions, 23 Dec 2026.
- **Change-over.** Switching a workspace turns each parent field into a contains link with the same place. A backup
  comes first, and a count after: if any part lacks its link, the switch undoes itself. The old parent fields stay for
  30 days. Going back keeps each note only in its home, the first note it was put in.
- **Trying it first.** Until the owner has tried it, a workspace's menu offers the switch only on a private copy. The
  copy is made like a workspace template, so it leaves out to-dos, decisions, questions, sources and comments.

### Frames, sections and resizing

- **Frames hold notes.** In a switched workspace a frame is a note that holds what it surrounds. Its members are read
  as its contents, so every view draws it as before. When everything it surrounds already
  sits in one note, the frame is part of that note and makes no note of its own. Drawing a frame asks for no name;
  until it has one it shows as Untitled with its first note's words. Owner's decision, 23 Dec 2026.
- **Sections hold notes.** In a switched workspace a section of a page is a note too. It holds what is on it and not
  inside one of its frames. It stays a heading in Document and a slide in Slides.
- **Resizing a note.** In a switched workspace a note holds what its edges surround. Making it larger takes in the
  notes and items whose middle it now covers. Making it smaller lets go of those it held inside its old edges and no
  longer covers. They stay on the page and in their other notes. The size and the links are one Undo, and what will
  join or leave is outlined while dragging. Owner's request, 23 Dec 2026.
- **Frames, safely.** Deleting a frame bins none of its notes. A hand-drawn ink ring stays ink. Search finds a frame
  as a note and says how many it holds.

### Cards, editing in place and tables as text

- **Card body.** A card holds fields, headings and free text in any order, all in its own record. A field block
  shows a value kept in the card's fields, so every view reads it the same way. Long text is a field type.
- **Backlog card.** The field set Backlog card adds Priority, Rationale, Outcome and Testing required to a kind.
  Its cards then hold them beside free notes.
- **Block addresses.** Each block has a permanent address, the card id, "#" and the block id. Moving or editing
  blocks never changes it. A heading or text block can become an element of its own: a part, at the same address.
- **Edit in place.** Every view edits what it shows. Click a line, or press Enter on it, to edit it there. Enter or
  clicking away saves, and Escape puts the words back. The ⋯ beside it opens the details for everything else.
- **Outline editing.** Page, section, group, item and note lines edit in place. A click puts the caret where it was
  made, and a click on the empty end of a line opens it too. A part shows under its parent. An item with a card body has
  a ▸ that shows its headings. Show everything lists every block, and heading and text blocks edit in place too.
- **Kanban editing.** A Kanban card's words edit in place, in the Kanban view and on the canvas. A drag that starts
  on the words still moves the card.
- **Tables as text.** A table copies out as Markdown or CSV. Rows paste in from either, or from a spreadsheet. The
  first pasted line names the columns: a name that matches a column fills it, and a new name adds a column. A paste
  is one change with Undo. A CSV cell never starts a spreadsheet formula.

### Trust, dates and other rules

- **Only Confirm makes an element official.** Giving a kind, editing a field or moving a card never does.
- **Dates.** Every element may carry a start and a due date (ISO 8601). Views that need dates read these first, then
  a typed field with that role, then a property.
- **One record, many places.** An element lives once, in its home workspace. Another page or workspace places it or
  links to it, and never copies it.
- **Representations.** Each one records its form, its value and its status: not checked, my link or official. It
  also records who made it, when, and a fingerprint of the original it was read from.
- **Out of date.** When the original changes, a representation read from the old one says so, and a person can read
  it again. Only a person's Confirm makes a representation official.
- **Each view picks a form.** Canvas and Slides show the picture. Document shows the picture with its caption. Search
  reads the words. A screen reader reads the alt text.
- **Relations** hold meaning only. They stay in the workspace, with source and trust, and show in Graph and the Map.

### Links across workspaces

- Any element, page or workspace can link to any other, in this workspace or another. The target lists its backlinks.
- A link is typed with a verb from the workspace's model, and keeps provenance like any relation.
- **No leaks.** A reader who cannot see the target sees a locked placeholder, "Private item", with no name, text or
  properties. Sharing content never shares the private targets it links to.
- **The Obsidian hold applies.** Content from Obsidian is not shown through a link to anyone but its owner until the
  owner clears it (spec/19).
- **Deleted targets.** A link to a deleted element shows as broken. Restoring the element from the recycle bin
  mends the link (spec/31).

## Placement

- **A page is an element** of kind page. It has properties and typed fields, can link to other pages, and is a node
  on the Map. A page's properties may hold its colour palette, which the Canvas and Slides views use.
- **Placements.** Placing an element on a page adds a placement and leaves the element unchanged. The same element on
  two pages has two placements and one record.
- **Remove and delete.** Remove from this page takes away the placement and keeps the element. Deleting it for good is
  in the Pages and notes panel ([41](41-finding-things.md)). It removes the element, every placement, and its
  layouts, decorations and connectors, as one journaled change with Undo (spec/12).
- **Home page.** A note written on a page has that page as its home. Moving or deleting the page takes its homed notes
  with it, so nothing is left on no page.
- **Reading order.** Each page has one reading order of its sections and placements. Document, Outline, Slides, the
  Obsidian note and assistive technology use it.
- **Sections** are named parts of a page, at most two levels deep. Deeper structure becomes sub-pages. Canvas draws a
  section as a frame, Document as a heading and Slides as a slide.
- **Live lists.** A Live list saves a scope, filters, a sort and columns. The scope is this page, this page and its
  sub-pages, the workspace, or every workspace the reader can see. Its rows are worked out each time, not placed. Pin a row to make
  it a placement.

### The property grid and search

- A Live list shown as Table is the property grid. Each cell edits the element's own field or property, so each edit
  is a content change with provenance.
- Columns show typed fields first, then properties, then tags. A change to many rows runs as one journaled change with
  Undo.
- Search adds property filters to word search, such as kind is standard, status is not checked, tag is cloud, or due
  before a date. It uses the same four scopes as today (spec/07).
- Save as Live list turns a search into a Live list that can be placed on any page.
- Pages are elements, so a Live list of pages shows every page with its properties.
- Current build: the Live lists view, in the side bar's Views group, holds the workspace's Live lists with the grid.
  The query words are `key:value`, `key=value`, `key<value`, `key>value`, `#tag` and plain words; a leading `-`
  turns a part around. The scopes so far are this workspace and every workspace. A trust status cell offers only
  not checked and my link. Placing a Live list on a page, and the filters in Search, come next.

## Presentation

- **Recipes.** A recipe holds a page's instructions for one view, stored as settings. Examples: one slide per section,
  titled from the section name; Kanban columns from the status field; Timeline from the start and end fields.
  - Current build: recipes are records in the workspace, one per page and view, so everyone sees the same set-up.
    Settings for a whole workspace or the to-do list stay with each person. Page settings kept in the browser move
    into recipes once, after a backup.
- **A recipe can hold a hint for Claude** in plain words. Claude's arrangement writes layout only, marked as Claude's,
  and never changes content.
- **Which views are offered.** A recipe names the fields its view needs. Every view is offered. When the page's
  elements don't have the fields yet, the view opens and takes them there (spec/38).
- **Layouts.** A layout keeps where each placement sits in one view: position and size on Canvas, slide and region in
  Slides, collapsed or open in Document. A placement with no layout yet is placed from the recipe and the reading
  order, so new content never breaks a view.
  - Current build: layouts are records in the workspace, one per page, view and element. They hold how a sub-page
    shows on its parent page. Formats kept in the browser move into layouts once, after a backup.
- **Decorations** are graphics for one view: slide titles, backgrounds, frames, shapes, callouts and highlighter
  strokes across the canvas. They have no trust status and need no sign-off, and research search skips them.
- **Make this a note** turns a decoration into an element when it starts to carry meaning.
- **Connectors** are arrows between two notes. Wherever it was drawn, an arrow shows on every board and page
  that shows both notes, and in their exports. Owner's decision, 23 Dec 2026. **Make a relation** turns a labelled
  one between two elements into a relation. Like every link a person draws, it is "my link". Its own form takes a source.
- **Light history.** Changes to recipes, layouts and decorations keep a short history with Undo. They do not join the
  sign-off list.

### Which edits change what

| Action | Changes | Seen in |
| --- | --- | --- |
| Edit text, a field or a property | The element | Every view of every page |
| Highlight text inside a note | The element's text markup | Every view |
| Reorder in Document or Outline | The page's reading order | Document, Outline, Slides, the Obsidian note |
| Drag on Canvas, or move to another slide | That view's layout | That view only |
| Add a slide title, frame or shape | A decoration | That view only |
| Move a card to another Kanban column | The element's field the column comes from, with Undo | Every view |

A drag on Canvas never changes the reading order. **Set reading order from canvas** is an explicit action with Undo.
No move in any view marks anything official.

### Document and Outline

Document and Outline are two views of the same reading order. Document shows each element in full, as prose with its
pictures. Outline shows section headings and element names as a tree that opens and closes. Opening and closing a
branch is a view choice for one person and changes no data.

Current build: Document is built ([41](41-finding-things.md)) and a page's order can be changed there. Document,
Outline and Slides read the same order. It is each placement's `at`, a number, so a move writes one record when there
is room. What sits in no group is read first, then each group. Slides keeps a layout for each cut, slide title and thing
left off ([53](53-slides.md)).

#### Outline opens and closes

Every branch has an arrow that hides or shows what is inside it. Four buttons set how deep
the whole list opens: Sections, Groups, Notes, and Inside notes, which shows everything and is the start. A closed branch
says how many things it holds, so nothing is hidden in silence.

In a workspace where notes sit inside many notes, a group is one more note that holds notes. So there the buttons go by
depth: 1 level, 2 levels, 3 levels, and All levels. Each sub-page counts its own levels from one.

What a person closes is kept in their own settings for that
page, and changes no data. While a search marks its words, every branch is open, so a match is never out of sight.

#### Outline moves lines

Each move is one change with Undo, and never makes anything official.

- **Three ways.** Drag a line by its grip, press its buttons, or press Alt with an arrow key. Up and Down move it one
  place. Right puts it inside the line above, and Left takes it out one level. On a phone a tap on a line shows its grip and buttons under it.
- **Where a line can go.** A note, item or picture goes before or after another, into a group, or to another canvas on this
  page or a sub-page. A note or item also goes inside another one. A group moves among the groups or to another canvas. A
  section moves on its page or to a sub-page. A sub-page moves among its neighbours or into another page. The rows of a
  table or list keep an order of their own.
- **What the drop does is shown first.** A line shows a place between two others. A box round a line means inside it. Escape
  cancels the drag. A drop into a closed branch opens it.
- **The canvas keeps its places.** A line that goes to another canvas takes a free place there. What is inside it and the
  links drawn from it go along.
- **A note held by several notes.** A move takes it out of the one note it was dragged from. It stays in the others.

## The Inbox workspace

- **One per person, built in and private.** Captured thoughts and notes not filed yet live there. It is never shared,
  and Share is refused there.
- **A workspace like any other.** Search, tags, links, the recycle bin and provenance work there unchanged.
- **File into** moves elements to a workspace, page or section, in one journaled change with Undo. Breaking down a
  capture files what it makes the same way (spec/11).
- It is listed at the top of the side bar, apart from the research workspaces, with its count of unfiled elements.

## Migration from boards and containers

**Planned.** Each step runs once per workspace as one journaled change, after a backup (spec/18). Running a step again
changes nothing.

1. **Words.** The interface uses the terms above. No data moves.
   - Current build: labels, messages and Claude's prompts say workspace, canvas and section. Stored names, file
     names and the standard's own text keep their old words. Groups keep their name until sections replace them.
2. **Placements and sections.** Each board container becomes a section of each page that shows it. Its notes, images
   and ink become placements there, with the first page as their home. Groups become sections; groups nested deeper
   than two levels become frame decorations.
   - Current build: the set-up exists and keeps the board containers beside the new records. A group inside a
     group stays in its outer section. Views do not read placements yet.
   - Board writes: each board write now adds, moves or drops placements in the same change. A private workspace
     sets itself up when it first opens. For now an item reaches a page only through a board. So Remove takes it
     off that board, and off every page that shows the board.
3. **Live lists.** Table, list, Kanban and spatial containers become Live lists. Their filter, row order, hidden rows
   and size carry over.

### Later steps

4. **Per-view presentation.** Today's board positions become each page's Canvas layout. Board links with no label
   become connectors. Board links with a label stay connectors and offer Make a relation, never turned into
   relations on their own.
   - Current build: a page's Canvas is its first board. A move or resize there writes a layout for that page,
     view and note, and the size stays the note's. A note nobody moved on that page sits where the board keeps it,
     so nothing moved when this started. The same board on another page, or on the Main canvas, keeps its own
     places. Reading the board's places again is the way back, with no change to the data.
   - Current build: a labelled line between two elements offers Make a relation, on its bar and its menu. The
     relation takes the line's place, label, direction and comments, in one change with one Undo. A line to a note,
     with no label, or with an order word does not offer it. Nor does one whose two ends already have a relation with that label.
### Representations, merging and the Inbox

5. **Representations.** Image findings become representations, keeping their status, source and fingerprint.
   Recognised ink text joins them.
   - Current build: one list shows every other form of a note, read from where each is kept, so nothing moves. It
     holds a picture's alt text and findings, a drawing's name and translations. Each says its status, who made it,
     and whether its original changed. Search reads a picture's name, alt text and words.
6. **Notes and items merge.** Each note becomes an element with no kind, and each item an element with its kind,
   keeping its id, trust status, fields and provenance. A note that pointed to an item merges into it only when the
   person chooses; otherwise both stay and a relation joins them.
   - Current build: notes and items read as one element. Give it a kind turns a note into an item in place, with
     Undo. It keeps the id, spot, links, comments and placements, and starts not checked. Notes are still stored
     apart from items.
   - One store, stage 1: one function makes the open workspace's lists, whichever way it was opened. Stage 2 will
     store notes with the items there, behind a switch, and keep the lists the views read as they are.
   - Merge into an element: a note's menu offers it. The note's words join the element's notes. Its links,
     relations, comments and parts move to the element, and the note goes. It is one change with one Undo.
7. **The Inbox.** Captures and the Scratch area move into each person's Inbox workspace, keeping their state, words
   and history.
   - Current build: the Scratch area becomes the Inbox, and each private capture moves into it after a backup, in
     one journaled change. A capture keeps the workspace it was for in `fromTopic` and is broken down there. Its
     to-do stays in that workspace. In the Inbox, Break down into… picks or changes that workspace.

After each step the Orphans view (spec/07) also lists placements with no element and layouts with no placement. Each
step has tests that check no orphans, a second run that changes nothing, and Undo. A step runs only once every
collection has loaded, so it never acts on a partial load.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Canvas layout and connectors: JSON Canvas 1.0, the open format Obsidian uses. Exceptions: decorations other than
  groups and labelled edges have no JSON Canvas node type, so they travel as text nodes marked as decorations.
- Links and relations: W3C SKOS mapping properties and W3C PROV-O attribution, as spec/02 sets out. Exceptions: none.
- Reading order: WCAG 2.2 SC 1.3.2 Meaningful Sequence and SC 2.4.3 Focus Order. Exceptions: none.
- Image representations: WCAG 2.2 SC 1.1.1 Non-text Content for alt text. Exceptions: words read from an image are
  not checked until a person confirms them.
