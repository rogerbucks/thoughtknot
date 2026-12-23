---
covers: "How pages show containers, view kinds, Kanban and the spatial view."
---

# Pages, containers and views

**Planned:** pages, containers and groups move to the page, element and view model in [36](36-page-model.md). Board containers and groups become sections, and view containers become Live lists.

- A container can show on several pages; a page can show several containers.
- View kinds per container: board, table, list, indented list, graph, kanban, spatial (only those that fit the container kind).
- A container shown on a publishable page is publishable, even if also shown on an internal page. Showing an internal page's container on a publishable page asks for confirmation.
- **Kanban** shows .Plan rows by stage. Drag a card to another column (or use its arrow buttons) to change its stage; the toast has Undo. Columns fit their cards. A card cannot leave the board.
- **Kanban rows and other columns.** See spec/62.
- **Kanban order.** Cards show in the order stored on the container (`order`), as table rows do. Drag a card up or
  down, or use its up and down buttons, to change its place. Dropping it in another column also places it there. Each
  move is one change with Undo and never makes anything official.
- **Kanban view and canvas.** Kanban is a page view of its own. A page whose first section is a Kanban opens as
  Kanban until a view is chosen. On Canvas, a Kanban section shows its cards as boxes you can drag, or move with the
  arrow keys. A box's place is a layout of that page, so a move never changes the card's stage, order or trust
  status. Each move has Undo.
- **A card and what it is about.** A card attached to an element, such as a point of feedback, links to it by name.
  This works in every column, Done included, and on Canvas. A tap opens the element on the page whose table or list
  shows it, or else on its canvas, and marks it.
  - The element links back. Its row, its board box and its panel show its cards, and **Open card** goes to the card on
    its Kanban. A done card shows as a green badge when nothing else is open there.
  - Several elements can share one card. They share it when they are of one kind and each "is part of" the element the
    card is attached to. The card then says how many, and lists them all.
  - These links are read from the card's place and from the relationships. Nothing extra is stored.
- **Kanban cards and the tag filter.** On Canvas, the tag filter dims the cards that do not match, as it dims notes.
- **Kanban reasons.** A card shows its place and its reason. A row whose
  timing reads "Stage n: reason" shows that reason, and a move renumbers those rows to match the new order.
- **Suggest an order.** A button above a Kanban's columns asks for the best order by dependency, outcome and quality. Nothing moves until the person accepts.
  - Claude judges what each open card does for quality and for the outcome, and which cards it needs first. The app works out the order from that. A card never sits above one it needs in the same column. What unblocks a valuable card comes first, and equal cards keep their place.
  - Needs already on record always count: a card's own "after", and "depends on" between the items the cards are about.
  - The suggestion lists every card with its new place and its reason. Accept and Turn down take an optional reason, and Discuss talks it over ([42](42-talk-it-over.md)). The answers go along the next time.
  - Accept is one change with Undo. It changes the order only, never a stage or a trust status. A card with no timing and no reason gets its place and Claude's reason. A reason the person wrote stays, and its number follows.
  - Done cards stay out. Cards that came after the suggestion go last. The words of a card about an item held back from Obsidian are not sent.
  - Without Claude, or when its answer cannot be read, the order comes from the needs and priorities on the cards, and the suggestion says so.
- **Table and list views** always show their column headers, taken from the fields shown (Name, Kind, Status), even with no rows ("No rows yet"). Add row creates a Master data item with the view's filter filled in (kind, and status when it is not checked or my link), so it also shows in every other view that matches. A view filtered to official adds the item as not checked and says so: only the owner's Confirm makes an item official. Rows reorder by dragging the handle or with the up and down buttons; the order is stored on the container (`order`). A row cannot be dragged out: it is a view of a Master data record. A plain drag out only explains the keys. Remove keeps the row on the container's `hidden` list, reversible with Undo or Put back. With Option or Alt, a row dragged out becomes a card on the Board pointing to the same record and is taken off the view; with Option+Shift it becomes a copy (see 05). A table view can be resized by its corner; the size is stored on the container (`tsize`) and sets the rows shown and the scroll, never the data. Reordering and removing need a container of its own (not the built-in Main board).
- **Pages**: blocks (containers) reorder with up and down buttons. Remove from page takes a block off the page for everyone, with Undo; the container still exists and stays listed under Containers. Each block also has a caret to collapse or expand it and Hide for me, which hides it from your own view only; "N hidden from your view: Show" brings hidden blocks back. Collapse and hide are saved per person and per page in user settings (`pageView`); they never change the page.
- **Spatial**: each item placed by two chosen fields, across and up. Fields: nothing, kind, trust status, key or not (categorical bands); number of relationships, as-of date, date added (scaled). Controls: swap axes (swaps the two chosen fields, so the Across and Up choices always name what is drawn), flip across, flip up, zoom 50 to 250%. Overlapping boxes are nudged apart. Items with no value for an axis are listed as not placed. Dragging pins a box (stored per container); clicking a pinned box offers Release pin; Release all pins clears them. The plot grows to cover every pinned box. Dragging snaps to other boxes (Ctrl or Cmd to place exactly).

- A board container shown as a table, list, outline or graph lists its images below the view as thumbnails; each opens in Focus (see 05).

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- No external standard. The page, container and element model comes from the research whiteboard standard, section 19.
