---
covers: "Tags on any record, typed as #word or set from the Tags action. Filters with and, or and not. The Tags view renames, merges and deletes with Undo."
---

# Tags

Pages and folders give one way to find things. Tags cut across them, so the same note can be found by topic, status or
project wherever it sits. Tags only find things. They never change a record's trust status.

## Standards that apply

- Unicode Standard Annex #15 (normalization form C) and Unicode case folding. A tag is stored in NFC and in lower
  case, so the same word always gives the same tag.
- W3C SKOS, `skos:broader`: a nested tag such as `standards/iso` is narrower than `standards`, and a filter on the
  broader tag also finds the narrower one.
- Obsidian tag syntax: `#word`, letters, digits, `_`, `-` and `/` for nesting. Exception: a word that is only a
  hexadecimal colour with a digit in it, such as `#1a2b3c`, is not a tag.
- WAI-ARIA 1.2 Menu pattern for the Tags action in the context menu, and a named button on each removable tag.

## Rules

1. **What can carry tags.** Items, notes and groups, pages and subpages, containers, comments, sources, .Plan rows,
   outputs and captures. Tags are stored in the record's `tags` list.
2. **The stored form.** Lower case, no leading `#`, spaces become `-`, `/` nests, at most 60 characters. Anything
   else is dropped. Two spellings that give the same stored form are one tag.
3. **Inline tags.** A `#word` written in a note, a comment or an item's note counts as a tag of that record. It is
   changed by editing the text.
4. **Nesting.** A record tagged `standards/iso` is also found by `standards`. In the Tags view a parent's count
   includes what is nested under it.
5. **Filters.** `#a #b` finds records with both. `or` starts another set, so `#a or #b` finds either. `-#a` or
   `not #a` leaves out. Other words in the box narrow the result the usual way. The same filter works in Search, in
   any scope. Ask Claude reads only the records the filter keeps. It also works in the navigator, in the side bar
   tree and in Focus on the board, which dims what does not match.
6. **Adding tags.** The Tags action (context menu, the element menu and the tool ring) opens the tags of what was
   pressed. With several boxes selected it changes all of them in one batch with Undo. The note dialog shows a note's
   tags and opens the same form.
7. **Claude suggests, a person adds.** Suggest tags asks Claude for up to six tags, preferring the workspace's own.
   They are shown as buttons, and nothing is saved until a person presses one and saves.
8. **Rename, merge and delete.** The Tags view lists every tag with its count. Rename and merge change the tag, the
   tags nested under it and inline `#words` on every record in the workspace. They run as one batch, with Undo and
   provenance.
   Delete takes the tag off every record; an inline `#word` keeps its word without the `#`.
## Filters, Obsidian and privacy

9. **Saved filters.** A tag filter can be saved by name from Search. Saved filters belong to the person, in their own
   settings, and show in Search and the Tags view.
10. **Obsidian.** A data source that reads an Obsidian vault brings each note's tags (front matter and inline) into
    the record's tags. Tags a person added in the app are kept when the note is read again.
11. **Privacy.** Tag lists, counts and filters read only the records the views already read, so they show nothing
    the person could not see.

## Obsidian sync and vocabularies

12. **Tags go out to Obsidian.** Obsidian sync writes an item's tags as the note's `tags` property and reads them
    back with the other fields, field by field (19). A change to tags alone never takes away an item's checked
    status.
13. **A tag becomes a term.** In the Tags view, Make a term adds a term to a vocabulary the person can edit. The
    term is named from the tag, keeps the tag among its other names and starts not checked, like every new concept.
    With one tick the workspace also starts using that vocabulary. From then on the Tags view names the term beside
    the tag (17).
14. **Shelf walls.** Make a term offers only vocabularies the workspace may read, nearest shelf first: local terms,
    then the workspace's client, then Global. Another client's vocabulary is never offered.

## A tag filter in every view

15. **One filter per page.** A page, the main canvas and Master data can each be filtered by tag, with the same filter
    words as Search. The filter stays while the person moves between that page's views, and covers its sub-pages where
    a view shows them. It lasts until the app is closed, and is never saved on the page.
16. **What a filter does.** Document, Outline, Slides, Graph, tables, lists, Kanban, Timeline, Project plan, Matrix,
    Decision table and Workflow show only what matches. A canvas and a spatial view keep every box in its place and dim
    the rest, so the layout does not move. Pictures carry no tags, so a filtered list leaves them out.
17. **Always visible.** While a filter is on, a line names it, says how many of how many things match, and has Show all.
    A view with nothing left says the filter is why. A screen reader hears the filter and the count when it changes.
18. **Ways in.** The Filter button beside the views on a computer, the F key, Tools, the phone menu and the command
    list. Tags on this page are buttons. One press shows a tag, a second leaves it out and a third lets it go. With two
    or more tags shown, choose All of these or Any of these. Saved filters are there too.
19. **Drawing only.** The filter works only while a view is drawn. Saving, export, sharing, search and Claude's tools
    always read everything.
20. **Views with their own filter.** Live lists take `#tag` in their query (36), and the search box in .Plan takes the
    same filter words.
