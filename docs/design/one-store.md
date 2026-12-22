# One store for notes and items: stage 2 design

Page model step 3 (spec/36, migration step 6). Roger approved the plan on 2026-12-22. The move stays switched off
until he has tried it on a copy of his workspace.

## What changes

Today a note is a `boardels` record with `type: 'note'`, and an item is an `items` record with a `kind`. After the
move, a note is an `items` record with `type: 'note'` and no `kind`. The record is otherwise the same: same id, words,
place, size, colour, body, parts and history. Links, comments, layouts, placements and Obsidian files point at the id,
so they need no change.

## Reading: the views see what they see today

About 130 modules read `S.els`, `EL`, `S.items` or `I`. None of them changes in stage 2.

- `mergeStores` (33) builds `S.items` and `S.els` from the stores. A wrap after it moves every `items` record with
  `type: 'note'` and no kind out of `S.items` and into `S.els`.
- So `I` still holds only elements with a kind, and `EL` still holds every note, wherever the store keeps it.
- `wsLists` (21z, stage 1) then makes the workspace lists from those, as today.
- `homeOf`, `recNow('boardels', id)` and `cvRec` keep working, because they read `S.els`.

## Saving: one place decides where a note's record lives

Every app write ends in `SH.raw.doc(path)`. Two callers build paths for app records: `dref` (single saves) and
`runOpsNow` (changes of many records, and every Undo). A third, the journal's recovery (48), replays a cut-off change.

- A path `…/boardels/<id>` goes to `…/items/<id>` when the record with that id lives in `items` now.
- A new note goes to `items` once its workspace has moved, so the two lists do not grow apart again.
- `runOpsNow` plans the whole change before it writes. It tracks what each op does to where records live, so a
  change that deletes and re-adds a record in one go is planned right. It never waits for the store to answer.
- Validation, guards, provenance and the recycle bin keep seeing `boardels`, because they work on the logical
  collection before the path is decided.

## The move

One journaled change per workspace, after the full backup (spec/18), and only once every collection has loaded.

1. Count notes, items, links, comments, layouts and placements.
2. For each note: write it to `items`, then delete it from `boardels`. The record does not change.
3. Mark the workspace `oneStore: true`.
4. Count again. Any difference undoes the change at once.

Running it again finds no notes left in `boardels` and changes nothing.

## The way back

A reverse step writes each `items` record with `type: 'note'` and no kind back to `boardels`, deletes it from `items`
and clears `oneStore`. It runs as one journaled change with the same counts. The backup taken before the move stays
for 30 days.

## Hard cases

| Case                             | What happens                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| Give it a kind after the move    | Its ops delete the note and add the item with the same id. Planned in order, the item stays. |
| Merge into an element            | The note is deleted from wherever it lives; its links and comments move as today.            |
| Shared workspace                 | Shared copies move with their workspace. The projection works on every store.                |
| Obsidian sync                    | Files are named by id and read from `EL`, so nothing changes for the plugin.                 |
| Undo of the move from the canvas | The move is marked as not a canvas step, so only the reverse step can undo it.               |

## Known differences

- A list that follows the store's order can show notes after other board records. Views that need an order keep
  their own (reading order, Kanban order), so this shows only in a few lists.
- A scenario that fails a save by its path names `boardels`; after the move that note's path is `items`.

## Open to pages

Roger is weighing whether a note can grow into a page. Nothing here rules that out. Every link, layout, placement
and comment points at an id, so an element can later also own a page record under the same id.

## Tests

- `ONE_STORE=1` runs any app scenario with its notes seeded straight into `items`. `__store` still shows them under
  `boardels`. On 2026-12-22, 165 of 174 matched: the rest are the known differences above and three local-only ones.
- A migration scenario: the sample workspace and one of 20,000 records. Move, check the counts, Undo, move again.
- The instruction counts may not grow by more than their slack.
