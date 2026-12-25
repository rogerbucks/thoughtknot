# Section 33: Lenses as graph data

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_33:Section {num: '33', title: 'Lenses as graph data'}),
(lens_is_saved_query:Requirement {section: '33', slice: 7, level: 'must', rule: 'A lens must be a named, saved query with an optional default altitude, stored as graph data that joins and can be contested like any claim, flagged when a schema it depends on changes, and never holding data of its own.'}),
(lens_library:Requirement {section: '33', slice: 7, level: 'must', rule: 'The editor must ship with ready-made lenses, and the user, or an AI through a proposal, must be able to write and save a new lens during a session.'}),
(lens_freshness:Requirement {section: '33', slice: 7, level: 'must', rule: 'Lenses must be findable by how often and how recently they were run and by the topics they touch, a lens unopened for months must show as dormant through a freshness property kept apart from certainty, and a recent-lenses view must show the five most used, worked out when asked.'}),
// ── Section 33, the owner's decisions of 8 Dec 2026: the Lenses screen, its first slice, wave LN1 ──
(lenses_index_metadata:Requirement {section: '33', slice: 10, level: 'must', rule: 'The Lenses screen must read each note\'s properties, tags, links, folder and change time from Obsidian\'s metadata cache. It keeps up as notes change, are renamed or are deleted, one note at a time, so a big vault and a phone stay quick. Items inside graph blocks are not read yet (Roger, 8 Dec 2026; docs/design/lenses.md).'}),
(lenses_now_home:Requirement {section: '33', slice: 10, level: 'must', rule: 'The screen must open on a built-in Now lens. It shows notes overdue or due within a week by a due date property, open questions (status open) and notes changed since the person last opened the screen, each saying why. It never calls an AI (never_in_background) (Roger, 8 Dec 2026; docs/design/lenses.md).'}),
(lenses_filter_chips:Requirement {section: '33', slice: 10, level: 'must', rule: 'Filters must be chips at the bottom of the screen, in reach of a thumb: a tag, a folder and one property\'s value. An applied filter shows as a chip that removes it. A chip opens its choices in a sheet from the bottom on a phone and a popover on a desktop (Roger, 8 Dec 2026; docs/design/lenses.md).'}),
(lenses_list_board:Requirement {section: '33', slice: 10, level: 'must', rule: 'The same notes must show as a list of cards or as a board grouped by a chosen property, such as status, and the person switches between the two (Roger, 8 Dec 2026; docs/design/lenses.md).'}),
(lenses_saved_note:Requirement {section: '33', slice: 10, level: 'must', rule: 'Save lens must write a small note whose properties hold the filters, the view and the sort, so it syncs and can be linked. Saved lenses are listed on the screen and open again as saved (Roger, 8 Dec 2026; docs/design/lenses.md).'}),
(test_lens_is_saved_query:Test {proves: 'a lens reopened after an edit answers fresh, joins and can be contested, holds no data, and is flagged when a schema it uses changes', file: 'packages/graph-spec/test/saved-lenses.test.mjs, python/graph_spec/tests/test_saved_lenses.py, packages/graph-spec/test/saved-lens-cases.json', where: 'repo', status: 'written'}),
(test_lens_library:Test {proves: 'the ready-made lenses are listed, and a lens written by the user or accepted from an AI proposal appears in the list', file: 'packages/core/test/lens-library.test.js', where: 'repo', status: 'written'}),
(test_lens_freshness:Test {proves: 'a lens unopened for months shows dormant with its certainty unchanged, and the recent view lists the top five by use at query time', file: 'packages/core/test/lens-freshness.test.js', where: 'repo', status: 'written'}),
// ── LN1 The Lenses screen ──
(test_lenses_index_metadata:Test {proves: 'facts come from the cache and are kept one note at a time; on screen a note created, renamed and deleted is followed with no note read', file: 'packages/core/test/note-index.test.js', where: 'repo', status: 'written'}),
(test_lenses_now_home:Test {proves: 'overdue, due soon, open and changed notes are listed most pressing first with why, a saved lens never among them, and nothing is requested', file: 'packages/core/test/now-lens.test.js', where: 'repo', status: 'written'}),
(test_lenses_filter_chips:Test {proves: 'a tag, a folder and a property value narrow the notes, applied chips remove them, and a chip opens a sheet on a phone and a popover on a desktop', file: 'packages/core/test/vault-lens.test.js', where: 'repo', status: 'written'}),
(test_lenses_list_board:Test {proves: 'the same notes switch between a sorted list and a board grouped by status or another property, none lost', file: 'packages/core/test/vault-lens.test.js', where: 'repo', status: 'written'}),
(test_lenses_saved_note:Test {proves: 'Save lens writes a note with the filters, view and sort, which is listed and opens again as saved', file: 'packages/core/test/lens-note.test.js', where: 'repo', status: 'written'}),
(lens_is_saved_query)-[:PART_OF]->(section_33),
(lens_is_saved_query)-[:PROVED_BY]->(test_lens_is_saved_query),
(lens_library)-[:PART_OF]->(section_33),
(lens_library)-[:PROVED_BY]->(test_lens_library),
(lens_freshness)-[:PART_OF]->(section_33),
(lens_freshness)-[:PROVED_BY]->(test_lens_freshness),
(lenses_index_metadata)-[:PART_OF]->(section_33),
(lenses_index_metadata)-[:PROVED_BY]->(test_lenses_index_metadata),
(lenses_now_home)-[:PART_OF]->(section_33),
(lenses_now_home)-[:PROVED_BY]->(test_lenses_now_home),
(lenses_filter_chips)-[:PART_OF]->(section_33),
(lenses_filter_chips)-[:PROVED_BY]->(test_lenses_filter_chips),
(lenses_list_board)-[:PART_OF]->(section_33),
(lenses_list_board)-[:PROVED_BY]->(test_lenses_list_board),
(lenses_saved_note)-[:PART_OF]->(section_33),
(lenses_saved_note)-[:PROVED_BY]->(test_lenses_saved_note),
```
