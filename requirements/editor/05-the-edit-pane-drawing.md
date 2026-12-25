# Section 5: The edit pane — drawing

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_5:Section {num: '5', title: 'The edit pane — drawing'}),
(add_thing:Requirement {section: '5', slice: 2, level: 'must', rule: 'Adding a thing must ask for its text first and suggest its name from it'}),
(drag_to_link:Requirement {section: '5', slice: 2, level: 'must', rule: 'Dragging from the handle of a box to another box must create a link, chosen by its reading.'}),
(remove_lists_links:Requirement {section: '5', slice: 2, level: 'must', rule: 'Removing a thing must first list the links that go with it, and undo must restore all of them.'}),
(park_for_later:Requirement {section: '5', slice: 2, level: 'must', rule: 'Marking a thing for later must write a Deferred saying what is needed and why it waits.'}),
(deferred_drawn:Requirement {section: '5', slice: 2, level: 'must', rule: 'Deferred things must be drawn dashed with a later mark.'}),
(test_deferred:Test {proves: 'parking writes a Deferred, drawn dashed, counted apart from problems', file: 'packages/core/test/deferred.test.js', where: 'repo', status: 'written'}),
(add_thing)-[:PART_OF]->(section_5),
(add_thing)-[:PROVED_BY]->(test_round_trip),
(add_thing)-[:PROVED_BY]->(test_name_suggest),
(drag_to_link)-[:PART_OF]->(section_5),
(drag_to_link)-[:PROVED_BY]->(test_round_trip),
(remove_lists_links)-[:PART_OF]->(section_5),
(remove_lists_links)-[:PROVED_BY]->(test_round_trip),
(park_for_later)-[:PART_OF]->(section_5),
(park_for_later)-[:PROVED_BY]->(test_deferred),
(deferred_drawn)-[:PART_OF]->(section_5),
(deferred_drawn)-[:PROVED_BY]->(test_deferred),
(deferred_drawn)-[:PROVED_BY]->(test_device),
```
