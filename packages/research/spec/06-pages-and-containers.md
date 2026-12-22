---
covers: "How pages show containers, view kinds, Kanban and the spatial view."
---

# Pages, containers and views

**Planned:** pages, containers and groups move to the page, element and view model in [36](36-page-model.md). Board containers and groups become sections, and view containers become Live lists.

- A container can show on several pages; a page can show several containers.
- View kinds per container: board, table, list, indented list, graph, kanban, spatial (only those that fit the container kind).
- A container shown on a publishable page is publishable, even if also shown on an internal page. Showing an internal page's container on a publishable page asks for confirmation.
- **Kanban** shows .Plan rows by stage. Drag a card to another column (or use its arrow buttons) to change its stage; the toast has Undo. Columns fit their cards. A card cannot leave the board.
- **Kanban order.** Cards show in the order stored on the container (`order`), as table rows do. Drag a card up or
  down, or use its up and down buttons, to change its place. Dropping it in another column also places it there. Each
  move is one change with Undo and never makes anything official.
- **Kanban view and canvas.** Kanban is a page view of its own. A page whose first section is a Kanban opens as
  Kanban until a view is chosen. On Canvas, a Kanban section shows its cards as boxes you can drag, or move with the
  arrow keys. A box's place is a layout of that page, so a move never changes the card's stage, order or trust
  status. Each move has Undo.
- **Kanban cards and the tag filter.** On Canvas, the tag filter dims the cards that do not match, as it dims notes.
- **Kanban reasons.** A card shows its place and its reason. A row whose
  timing reads "Stage n: reason" shows that reason, and a move renumbers those rows to match the new order.
- **Table and list views** always show their column headers, taken from the fields shown (Name, Kind, Status), even with no rows ("No rows yet"). Add row creates a Master data item with the view's filter filled in (kind, and status when it is not checked or my link), so it also shows in every other view that matches. A view filtered to official adds the item as not checked and says so: only the owner's Confirm makes an item official. Rows reorder by dragging the handle or with the up and down buttons; the order is stored on the container (`order`). A row cannot be dragged out: it is a view of a Master data record. A plain drag out only explains the keys. Hide keeps the row on the container's `hidden` list, reversible with Undo or Show hidden. With Option or Alt, a row dragged out becomes a card on the Board pointing to the same record and is hidden from the view; with Option+Shift it becomes a copy (see 05). A table view can be resized by its corner; the size is stored on the container (`tsize`) and sets the rows shown and the scroll, never the data. Reordering and hiding need a container of its own (not the built-in Main board).
- **Pages**: blocks (containers) reorder with up and down buttons. Remove from page takes a block off the page for everyone, with Undo; the container still exists and stays listed under Containers. Each block also has a caret to collapse or expand it and Hide for me, which hides it from your own view only; "N hidden from your view: Show" brings hidden blocks back. Collapse and hide are saved per person and per page in user settings (`pageView`); they never change the page.
- **Spatial**: each item placed by two chosen fields, across and up. Fields: nothing, kind, trust status, key or not (categorical bands); number of relationships, as-of date, date added (scaled). Controls: swap axes (swaps the two chosen fields, so the Across and Up choices always name what is drawn), flip across, flip up, zoom 50 to 250%. Overlapping boxes are nudged apart. Items with no value for an axis are listed as not placed. Dragging pins a box (stored per container); clicking a pinned box offers Release pin; Release all pins clears them. The plot grows to cover every pinned box. Dragging snaps to other boxes (Ctrl or Cmd to place exactly).

- A board container shown as a table, list, outline or graph lists its images below the view as thumbnails; each opens in Focus (see 05).

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- No external standard. The page, container and element model comes from the research whiteboard standard, section 19.
