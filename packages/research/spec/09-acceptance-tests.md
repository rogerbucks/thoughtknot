# Acceptance tests

Automated (`tests/`, run by `test/app.test.js`; outputs compared with `tests/expected/`):

| Test | Proves |
| --- | --- |
| layout | Board notes become items through the board-follower; drag persists; no horizontal overflow at phone, tablet, desktop; no page errors. |
| board-tools | Presence label; group create and drag; tidy as hierarchy; comments and badge; Navigator filter; rule reordering; page, container and per-page views. |
| features | Nested groups and drag into a group; side bar filter and Focus; For you and Other workspaces in the Navigator; spatial placement, swap and pin; resolving a comment thread; linking a Claude artifact; phone layout and drawer. |
| box-edit | Snap to a neighbour's edge and Ctrl to place freely; edge resize keeps the other side automatic; double-click an edge fits; inline edit grows the box and restores the set size; Option+Shift copy with link back; item size survives a move; table headers with no rows, Add row, reorder, Hide and Undo, Option-drag a row out to the Board; Kanban drag between columns. |
| navlayout | Always-on tree and orientation-aware layout (stream B). |
| routing | Back and Forward through views, pages, the selected element and workspace changes; a deep link opens the named page. |
| sharing | Old data moves to private storage; sharing one element makes a stub and moves it; unsharing removes both; sharing and unsharing a whole workspace; a shared copy saves a sync from its owner, acknowledges it and drops what the source removed. |
| workspaces | Split a page (with its container, note, placed item and comment) into a new workspace, with a crossing relationship brought along and one dropped; merge another workspace in, flagging a look-alike item and adding a .Plan row; Undo restores every record exactly after each. |
| export | Workspace export to Markdown, HTML and CSV leaves out .Plan and internal pages, escapes Markdown pipes and HTML, quotes CSV per RFC 4180, shows versions once; page export; copy box. |
| rulefix | Rule check finding, Fix adds the workspace rule after the first rule involved and a Proposed `.Plan` row, and shows Fixed. |
| settings | New person starts with the navigator pinned (wide and narrow), click-away keeps it, Unpin then click-away closes it, the choice saves; Settings shows user, display, workspace and app sections; a workspace question cap of 5 shows in the Research queue; the export format setting picks the Export dialog's first button; a display preset sets several choices without moving the page. |
| model | get_model lists kinds, verbs and the five match strengths; a same-kind-only verb across kinds and maps to with no strength save with a model warning; an item added with aka and a definition is found by its aka and code; strength, why, source and made-by are saved and shown on the map and in Master data; the Data model panel adds a workspace kind and verb, refuses an order word, and the new kind gets its own Add button. |
| capture | Speak fills the box from dictation and Save keeps the words with a Break down to-do; background off waits, on breaks it down into a page with its board, not-checked items (an existing one is placed, not duplicated), a question, a to-do and a note on the page's board; Undo keeps the item you changed and removes the rest; a capture written by another route is picked up; a failure keeps the words; without dictation the box is for typing. |
| outputs | Audience presets; writing per audience records what it was built from; changing one item makes only the output that includes it out of date, with the reason; Rebuild rewrites only that one. |

Manual, in the real runtime (at each release): AI calls (search, verify, review, rule check, @Claude), live embeds, presence with a second person, private storage and the shared copy (checked once on 20 December 2026 with test pages: private write and read work, listing other people's storage is refused, an embedded copy saves what it is sent and acknowledges it), Back and Forward inside the Claude frame.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Planned: an automated accessibility check (axe-core rules for WCAG 2.2 AA) in the browser tests.
