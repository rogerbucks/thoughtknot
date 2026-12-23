---
covers: "Each tab, the Navigator, side bar and responsive layout."
---

# Views and navigation

| View | Behaviour |
| --- | --- |
| Overview | Title, readiness badge, count line (`Checked X of Y items, Z not checked`), research loop picture, who/what/when/where/why/how strip, as-of block, relationship map. |
| Navigator | Filter box. Sections: For you (unresolved comments that mention me), Workspaces, Pages (indented tree), Publishable pages, Containers, Elements, and, when filtering, Other workspaces (matches in every other workspace; clicking switches workspace and opens it). |
| Board | Interactive canvas (section 6). |
| Pages | Page tree, page form, each page's containers with a per-page "Show as" view choice. |
| Containers | Every container, its kind, what it holds, the pages that show it, and its visibility. |
| Master data | One table per item kind; edit, verify, confirm. Each row shows the definition and other names. The Data model panel lists kinds, verbs and match strengths; a workspace adds its own kinds (plural name, unique reference letter, meaning) and verbs (reverse, meaning, same-kind rule; order words refused), and removes its own when nothing uses them. A custom verb's reverse is listed too, marked as its reverse. Defaults cannot be removed. Singular and plural names of a kind count as the same kind. |
| Research | Question queue (orange, cap 12), run one or all (4 at a time), sources, linked artifacts. |
| Ask Claude | Chat with tools (section 10), plus autopilot. |
| Review | Ready to share? checks, adversarial review with tests. |
| Outputs | Audiences for this workspace (add your own or from executive, practitioner and auditor presets) and the writing made for each. Writing uses only Master data in the audience's scope and keeps trust labels. An output is out of date when an item or link in its scope changed, was added or removed since it was written, or its audience changed (name, detail, tone, scope or publishable); it shows why. Publishable is a label on the audience and its outputs; Copy works for every output. Rebuild rewrites only out-of-date outputs. |
| Decisions | Open and decided decisions (IBIS: question, options, pros and cons, choice and why). Decide needs a why; Supersede links the new decision. |
| Data sources | Sources that feed the workspace: an Obsidian vault folder (chosen with a folder picker, filtered by folders, excluded folders, tags and words), web pages, or a connector tool. Run brings in records as not checked; Refresh brings in what is new or changed since; the source's own refresh rules are below. Wikilinks become references links. |
| Search | One box, two modes, four scopes. **Scope:** Whole app (every workspace the viewer can see), This workspace, A page, or A page and its subpages; for the two page scopes an **Include linked pages** tick adds pages one hop away: a page that shows a container also on the scope's pages, a page that shows an item related to an item on them, or a page an in-app address in one of their notes points to (`-p<id>`). A page's records are the page, its containers, the notes, groups and items they show, and comments on those. **Exact** is deterministic: every word must appear, a "quoted phrase" matches as written, case and accents are ignored, results rank by where the words fall (whole label, label start, label, text) then alphabetically, with the words highlighted. **Ask Claude** answers by meaning (section 04). Each result names its kind and trust status, and in the whole-app scope its workspace; opening one switches workspace if needed. A page's **Search this page** button opens Search on that page and its subpages. Mode, scope and the linked tick are remembered per browser. |
| Evidence | The workspace's sources with citation details, retractions, snapshots and quotes, and Find sources (spec/26). |
| .Plan | The work queue; table and Kanban. Each action can be attached to a place (workspace, page or subpage with or without its subpages, element, table or list row, range of pages, saved page filter; data model `plans.at`). The Where cell names the place and opens it. Filters: where (kind of place, or not attached), status (open and proposed by default, open, proposed, or done on the Kanban), owner, priority and words; a line counts open actions by kind of place. Filters except the place are remembered on the device. Editing an action keeps its Kanban stage. |
| Inbox | Captured thoughts for this workspace, newest first, with state (waiting, breaking down, broken down, failed, undone, reviewed), what each breakdown made and skipped, the original words, and actions: Mark reviewed, Undo breakdown, Break down again, Delete. A switch turns background breakdown on or off (a user setting). The tab badge counts thoughts waiting. **+ Thought** in the header and Alt+N open the capture dialog from any view. |
| .Rules | Standard rules plus workspace rules, reading order, contradiction check, one-click fix. |
| How it works | The full standard, searchable. |
| App docs | The app's own spec, to-do list and developer notes, embedded when the app is built so they match this version. Read-only. Requirements lists the app's own requirements with the tests that prove each one and their status, and links to where a change can be proposed. A search box narrows the list of docs and, inside the open doc, the table rows that match. The to-do list shows its first table as cards, in the columns Open, Under way, Waits for a choice and Built. They are read from the list in this build, so they always match it, and nothing is saved. A card links to the workspace's own .Plan action when the titles are the same. Relative `.md` links open the linked doc in place. |

**Refreshing a data source.** Refresh is a button on each source, and "Refresh all" does them together. Automatic refresh is a choice on each source: Off, every 15 minutes, every hour or every day. It is off until the person turns it on, it is a setting of that person only, and it works while the app is open.

- Everything that comes in is not checked, whoever or whatever started the refresh.
- An automatic refresh adds what is new. It changes a record only when nobody has changed or confirmed it since it came in. For a web page or an app it only adds, because Claude words the same page a little differently each time. It never brings back what a person deleted or undid.
- Refresh by hand also takes new words for a changed record, which is then not checked again. It can bring back a deleted one.
- With no news, nothing is written.
- Two open windows do not refresh the same source at once.
- An Obsidian vault can refresh by itself only in the desktop app with access to that vault. Elsewhere Refresh asks for the folder.

Table containers add a column for each typed field and property their rows use (fields first, at most 8).

A side bar (Navigator) shows on wide screens and as a drawer on narrow ones: filter, Focus (dims non-matching boxes on the board), workspaces, a board minimap (click to jump), page tree, containers. The tree is never fully hidden. There are three screen modes, split at 1100 pixels wide. Wide landscape docks the tree on the left. Narrow landscape minimises it to a slim rail showing where you are, opening as a drawer. Portrait minimises it to a bottom bar showing where you are, opening as a sheet. Each mode remembers open or minimised in this browser. When opening everything would pass 40 rows, only the branch you are on stays open. Browser Back and Forward move through views, workspaces, pages and the selected element: the address fragment records them as `view-t<topic>-p<page>-s<selected>` (letters, digits and hyphens only, the form Claude artifacts pass on). A move you make adds a history entry; a default the app fills in (the workspace or page picked when none was named) replaces the current entry. Back closes an open dialog. Old links such as `#map` still work.

**One navigation.** The side bar is the app's only navigation. Under the current workspace it lists Board, Pages (with each page's containers), Containers and a Views group (Overview, Inbox, Navigator, Search, Master data, Data sources, Research, Ask Claude, Review, Outputs, Decisions when present, .Plan with its open count, .Rules). A view a module adds that no list names joins the Views group. So every view stays reachable with the top tabs hidden. An App group lists App docs, How it works and Settings. The top tabs are hidden; the user setting "Show the top tabs too" (`topTabs`, default off) brings them back. The main area shows one view at a time.

**Focus.** Every container on a page has a Focus button. Focus shows that container alone in the main area with a Back to page button, its Show as choice, Export, Comments and Edit. The address records it (`-f<container>`), so browser Back leaves Focus and Forward returns. Clicking a container in the side bar tree opens it focused. Inline editing on the page keeps working without Focus.

**Context menu.** A menu of actions that fit what was pressed opens on right-click. On a canvas the right button is held for it ([40](40-canvas-feel.md)). On touch, a long-press of about half a second opens it. Lifting the finger then opens nothing else, however long it was held. On the keyboard, the Menu key or Shift+F10 opens it for the focused element.

A box offers edit, connect, pick, comments and copy text. A note can also be taken off its page. A group, a board link and empty board have their own actions. A link can have its label edited, be split or be deleted. On empty board you can add a note there, pick everything, fit or show hidden boxes.

A block on a page offers Focus, collapse, hide for me, export and comments. A side bar or docs link offers open and copy link. Text fields, and anything with no actions, keep the browser's own menu. A comment's long-press popup comes first. Other modules add actions with `ctxAction({id, label, group, when, run})`. The menu follows the WAI-ARIA Authoring Practices Menu pattern: arrow keys, Home, End and Escape, and focus returns to where it was.

**Orphans.** The Orphans view, in the side bar's Views group with a count to review, lists three groups for the open workspace. Broken records are links, relationships, positions and comments whose other end was deleted. Containers on no page come with their note count. Elements on no page are those placed on no page's board; ones with no relationships and no comments come first.

Each row opens its record or can be picked. Picked elements can be placed on a page's board, and picked containers shown on a page. Delete takes along the links, positions and comments that hang off a record, so nothing new is left broken. Place and Delete each run as one journaled change ([spec/12](12-integrity-and-security.md)) with Undo. Only a workspace's owner can delete from it.

**Inside documents and links.** Under the exact results, Search lists the parts of documents that hold every word. This covers the scopes Whole app and This workspace. Each result opens the reader at that part, with the word marked.

The app cannot open a Claude link by itself, so a linked artifact, Doc or web page starts with only its title and address. Add its words, on the Research view, takes a file or pasted text. It shows the date of the words it holds. Refresh replaces them, with Undo. The words stay in the person's own store and nothing is sent.

**A page for each orphan.** Suggest pages, at the top of the Orphans view, gives each loose element and section a place, with the reason. An element whose links lead to one canvas more than any other gets that canvas, and Claude is not asked about it.

Claude is asked about the rest, 40 records at a time, with the names of the pages and canvases. An element held back from Obsidian is never sent. An answer that names no real place is dropped.

A suggestion saves nothing. Accept places that record. Accept all places every suggested one as one change with one Undo. Turn down removes the suggestion. Each answer can carry a reason, and Discuss talks it over ([42](42-talk-it-over.md)). Without Claude, only the suggestions from links show.

**Theses and Blind spots.** The Theses view lists open theses, assumptions held and settled claims, with a Weak ground list on top. The Blind spots view shows the five kinds of knowing, proposals to review and links that might open new research areas. Both are in the side bar's Views group ([27](27-theses-and-blind-spots.md)).

**Navigator actions.** Pages and the containers on them are first-class objects in the side bar tree. Drag a page onto a page to put it inside. Drop it near a row's top or bottom edge to put it before or after. Hold the copy key while dropping to copy instead: Option on a Mac, Ctrl elsewhere, as file managers do. A container dropped on a page moves to that page.

A page dropped on another workspace, or moved there, takes its subpages, containers, notes and comments along. A preview names what moves first, and elements shown on those boards leave this workspace too. Copies stay in the open workspace. A copied page gets its own containers, notes, links and positions; elements in Master data are shared, not copied.

The same actions sit in the row's context menu: Open, Rename, New subpage, Cut, Copy, Paste inside, Duplicate, Move to, Copy to, Move up and Move down. A container row also offers Remove from page. Move to and Copy to pick a place from a list, so touch, keyboard and screen reader users need no dragging.

Keys work on a focused row: Ctrl or Cmd with C, X, V, D and Z, F2 to rename, and Alt with an arrow to reorder. Every change saves as one write, or as one journaled change ([spec/12](12-integrity-and-security.md)). Each shows a toast with Undo, and Ctrl+Z undoes the last one. The row in use keeps the focus when the list is drawn again. A page cannot go inside itself. Only a workspace's owner can rearrange it.

**Pinning.** The navigator can be pinned open with the Pin button in its header (Unpin to release). Pinned, it stays docked and open in every screen mode: on wide screens beside the page as before; in narrow landscape as a docked panel that pushes the page instead of a drawer; in portrait as a bottom panel up to 40% of the screen height, with the page padded so nothing hides behind it. A pinned navigator ignores click-away and Escape; Minimise unpins it first. Pinning is a user setting (it follows the person to every device). A new person starts pinned unless the app owner turned that off (see [Settings](10-settings.md)). Unpinning leaves it open until the next click away. In the new interface the rail and the menu take its place (see [Interface](30-interface.md)).

The layout is responsive with no horizontal page scroll at phone (390 px), tablet and desktop widths.

**Search marks.** Opening a search result outlines the record it found, wherever the view shows it, and brings it
into sight. Every match of the search words is marked too, in text and on boards. Case and accents never hide a
match. A bar at the top says what is marked and how many marks this page holds. The marks stay across views until Clear,
Escape or a new search.

**Long lists.** A list or table with more than 200 rows draws the first 200. It adds the rest by itself as its
end comes near the screen. No button is needed, and the heading or a line above has the full count. A redraw keeps the
rows that were drawn. Printing, the browser's own find on a computer and search marks draw every row first. A screen
reader is told each row's place and the full count.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Navigation tree: WAI-ARIA Authoring Practices, Tree View pattern. The side bar and the Pages and notes panel follow its keys.
- Tree keys: Up and Down go from row to row, and Home and End to the first and the last. Right opens a row or goes into it. Left folds it or goes to the row it is in. Down from the search field goes into the list, and Up from the first row goes back.
- Type-ahead: typing a name goes to the next row that starts with it, while the keyboard is in use. After a click, the letter keys belong to the canvas.
- Tree exception: both are nested lists and not `role="tree"`, because a row holds buttons of its own. Tab still stops at each.
- View tabs: links with `aria-current="page"`, not the ARIA Tabs pattern, because each view has its own URL.
- Back and forward: HTML Living Standard session history (URL fragment navigation, `hashchange`, `history.replaceState`). Exceptions: containers are reached through their page, so they have no entry of their own; selecting a link between boxes is not recorded; inside Claude the artifact frame's history is joined with the host page's, so Back may also leave the app at the first entry.
- Responsive layout: CSS media queries at 700 px and 1100 px. Exceptions: none.

## .Plan badges at places

- Every place that has open .Plan actions shows a badge with the count (☐ n): pages in the Pages tree and the Navigator, the open page's header (always, with 0), table and list rows, elements in the Navigator and boxes on the board, and the current workspace in the Navigator. Other workspaces show their open count, read-only.
- A page's count includes actions on that page, on an ancestor with "include subpages", on a range that holds it and on a saved filter that matches it. An element's count includes actions on any row that shows it, and a row's count includes actions on its element.
- A place whose cards are all done shows a green badge (☑ n) instead, so the way back to them stays. Cards that an element shares with others count too (spec/06).
- Clicking a badge lists the actions that cover the place, each with Open card, Edit and Done, plus **Add action here** (attached to that place) and **Open in .Plan** (the .Plan view filtered to that place). Rows have **+ action**. Item, note, group and container dialogs show a ".Plan here" block under comments.
- With a Navigator filter typed, the Pages section offers **Add action for these n pages**, which saves the filter on the action.
- Claude's `add_plan` tool takes an optional page (name, with subpages), item (name or code) or workspace flag, and refuses an unknown page or item.
- Badges are buttons with an accessible name that says the count and place (WAI-ARIA button pattern); on the board they are drawn in the box and the box dialog carries the actions.

## Page modes: whiteboard, outline, slides and graph

**Planned:** these modes become views over one page model ([36](36-page-model.md)). Whiteboard becomes Canvas, and the Board tab becomes the Map.

- Every page opens in **Whiteboard** mode, described below. Buttons beside the page title switch to
  **Document** ([41](41-finding-things.md)), **Outline**, **Slides** or **Graph**. One mode shows at a time.
- **Outline** lists the page, each container on it with its kind and what it holds, then each sub-page the same way.
  It is built from the page every time and never saved apart from it.
- **Slides** shows the page and each sub-page in tree order (depth first, six levels) as slides that fit the screen
  ([53](53-slides.md)). Document shows everything in full on one page; Slides is for showing it a screen at a time.
- The slide reached is kept for each page until the app is reloaded.
- **Graph** shows the page's elements, how they link and which are not connected yet ([44](44-graph-view.md)). Its card
  lists the page's sub-pages and its **links out of this page**, with the pages each outside item sits on.
- The mode is a view choice for one person and one page, kept in this browser (`rb.pmode`). It changes no data.
- Focus on a container is unchanged.

Standards that apply:

- The mode buttons are toggle buttons with `aria-pressed` (WAI-ARIA Authoring Practices, Button pattern). Exceptions:
  none.
- Each slide is a group with `aria-roledescription="slide"` and a name that gives its place, as in the WAI-ARIA
  Authoring Practices Carousel pattern. Exceptions: no auto-rotation, so no rotation control.
- Graph's own standards are in [44](44-graph-view.md).

### The page whiteboard

- In Whiteboard mode the page's first board fills the page as one canvas. Its notes, links, pictures and drawings
  work as on any board.
- The page's other containers and its sub-pages sit on the same canvas as cards. A container card shows the container
  in its chosen view, so a table can be edited on its card. More on a card offers Export, Comments, Edit, Hide for me
  and Remove from page.
- Drag a card's title bar to move it. Drag an edge to resize it. Double-click the title, or press Enter on the card,
  to open it: a container opens in Focus and a sub-page opens as its own page.
- Each card's place and size are kept for that page and shared like other board content. A card nobody has moved
  takes a place in rows below the board's notes.
- Cards cannot be copied or linked yet. Notes inside a card link as usual.
- A page with no board keeps its parts one after another. **Make a whiteboard**, beside the page title, adds a board
  as the page's first container, with Undo.
- The canvas is a group with an accessible name. Each card is a focusable group named for what it holds
  (WAI-ARIA 1.2 group role). Exceptions: moving and resizing cards need a pointer for now.

### Sub-pages on the whiteboard

- In Whiteboard mode, each sub-page is a card on the page's canvas, or a list under its containers when the page has
  no board. By default the card shows its name and counts. Open, or its name, opens it. A sub-page shows "Part of"
  with a link back to its parent.
- Each sub-page can be shown in place as its own whiteboard, outline, slides or graph. In place, its containers work
  as on the sub-page itself, so it can be edited there. Rename works there too. The choice is kept per person, in
  this browser, for each parent and sub-page.
- New sub-page, or Add an existing page here, makes a page a sub-page of the one on screen. A page cannot be added
  under its own sub-pages. Move up on a card puts that page one level higher. Each move has Undo.
