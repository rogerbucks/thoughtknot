# Section 76: The whiteboard first: build a graph from nothing

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_76:Section {num: '76', title: 'The whiteboard first: build a graph from nothing'}),
(board_first_new_note:Requirement {section: '76', slice: 10, level: 'must', rule: 'A new note, or one with no graph and no board, must open on an empty whiteboard in every host (board_view, board_main_screen), and nothing must be written to the note until the person makes something on it (Roger, 22 Nov 2026).'}),
(board_first_ways_in:Requirement {section: '76', slice: 10, level: 'must', rule: 'An empty whiteboard must show the ways to begin on it: type a note (board_quick_capture), give text to an AI to turn into a graph, or import; they are folded small, cover nothing, and give way once the first item is made (Roger, 22 Nov 2026).'}),
(board_first_ai:Requirement {section: '76', slice: 10, level: 'must', rule: 'Text typed, pasted or selected on a whiteboard must be sendable to an AI to become a graph (text_to_graph), under the rules of ES§19 (text_to_graph_in_editor): the answer is drawn on the board as a proposal of cards and connectors linked to their things (board_graph_linked), written to the board and the graph block only when accepted, and an answer that fails changes nothing and says why (text_to_graph_checked) (Roger, 22 Nov 2026).'}),
(board_first_import:Requirement {section: '76', slice: 10, level: 'must', rule: 'A person must be able to start a graph on a whiteboard by importing: a JSON Canvas, Excalidraw drawing or deck (board_exchange), another note\'s graph as live cards (graph_on_board), or plain text through text to graph; each import lands in a frame of its own on clear space and is one undo (Roger, 22 Nov 2026).'}),
(board_first_default:Requirement {section: '76', slice: 10, level: 'should', rule: 'The whiteboard should be the default view in settings, and a person should be able to make the graph their default instead; a note\'s own choice, put the graph first again (board_main_screen), wins over the setting (Roger, 22 Nov 2026).'}),
(test_board_first_new_note:Test {proves: 'a new note and a note with no graph and no board open on an empty board in each host, and the note is unchanged until an item is made', file: 'packages/core/test/board-first-open.test.js', where: 'repo', status: 'written'}),
(test_board_first_ways_in:Test {proves: 'an empty board offers typing, text to graph and import, covers no part of the board, and the offer goes once the first item is made', file: 'packages/core/test/board-first-offers.test.js', where: 'repo', status: 'written'}),
(test_board_first_ai:Test {proves: 'board text sent to an AI comes back as proposed cards and connectors linked to their things, written only when accepted, while AI off, content above the ceiling and a failed answer each change nothing and say why, and every send is recorded', file: 'packages/core/test/board-first-ai.test.js', where: 'repo', status: 'written'}),
(test_board_first_import:Test {proves: 'each kind of import lands in its own frame where nothing is, the graph of another note comes as live cards, and one undo takes the whole import away', file: 'packages/core/test/board-first-import.test.js', where: 'repo', status: 'written'}),
(test_board_first_default:Test {proves: 'the setting starts on the whiteboard, the graph can be made the default, and a note that put the graph first opens on the graph whatever the setting', file: 'packages/core/test/board-first-default.test.js', where: 'repo', status: 'written'}),
(board_first_new_note)-[:PART_OF]->(section_76),
(board_first_new_note)-[:PROVED_BY]->(test_board_first_new_note),
(board_first_ways_in)-[:PART_OF]->(section_76),
(board_first_ways_in)-[:PROVED_BY]->(test_board_first_ways_in),
(board_first_ai)-[:PART_OF]->(section_76),
(board_first_ai)-[:PROVED_BY]->(test_board_first_ai),
(board_first_import)-[:PART_OF]->(section_76),
(board_first_import)-[:PROVED_BY]->(test_board_first_import),
(board_first_default)-[:PART_OF]->(section_76),
(board_first_default)-[:PROVED_BY]->(test_board_first_default),
```
