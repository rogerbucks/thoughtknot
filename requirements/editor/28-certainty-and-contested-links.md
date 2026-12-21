# Section 28: Certainty and contested links

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_28:Section {num: '28', title: 'Certainty and contested links'}),
(conflicts_flagged_kept:Requirement {section: '28', slice: 6, level: 'must', rule: 'A conflict found when graphs are joined must be flagged and made findable, with both sides kept, and it must never block the join or overwrite either side silently.'}),
(certainty_in_words:Requirement {section: '28', slice: 6, level: 'must', rule: 'Every claim must carry its certainty as a likelihood word with its range and a confidence counted from its evidence, as in §20 of the graph spec, never as a typed number, and two claims that disagree must become contested, with neither asserted, until the dispute is settled.'}),
(certainty_query_dimension:Requirement {section: '28', slice: 6, level: 'must', rule: 'Queries must be able to filter and rank on certainty and deliberately find the shaky claims, and any number used for ranking must be a sort key derived from the likelihood word and the counted confidence, never stored or typed.'}),
(doubt_stays_local:Requirement {section: '28', slice: 6, level: 'must', rule: 'A dispute must lower the standing of the disputed claim only, and must not spread across its cluster unless a view or a parent cluster asks for it.'}),
(contested_link_marker:Requirement {section: '28', slice: 6, level: 'must', rule: 'A link between a well-supported thing and a contested one must carry a contested-link marker, and the well-supported thing\'s certainty must not change because of it.'}),
(hand_clusters_contestable:Requirement {section: '28', slice: 6, level: 'must', rule: 'A cluster the user made by hand must start as asserted but must still become contested when a join disagrees with it, like any other claim.'}),
(test_conflicts_flagged_kept:Test {proves: 'a join with conflicting claims keeps both, lists the conflict for a query, and completes without overwriting either', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_certainty_in_words:Test {proves: 'disagreeing claims both become contested and neither is asserted until settled, and a typed numeric certainty is flagged', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_certainty_query_dimension:Test {proves: 'a query filters and ranks by certainty, a query for shaky claims finds the contested and unlikely ones, and the sort key is derived, never read from the text', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_doubt_stays_local:Test {proves: 'contesting one claim in a cluster leaves its neighbours\' certainty unchanged', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_contested_link_marker:Test {proves: 'the link between a well-supported and a contested thing carries the marker in queries and drawings, and the well-supported thing is unchanged', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_hand_clusters_contestable:Test {proves: 'a join that disagrees with a hand-made cluster makes it contested like any claim', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(conflicts_flagged_kept)-[:PART_OF]->(section_28),
(conflicts_flagged_kept)-[:PROVED_BY]->(test_conflicts_flagged_kept),
(certainty_in_words)-[:PART_OF]->(section_28),
(certainty_in_words)-[:PROVED_BY]->(test_certainty_in_words),
(certainty_query_dimension)-[:PART_OF]->(section_28),
(certainty_query_dimension)-[:PROVED_BY]->(test_certainty_query_dimension),
(doubt_stays_local)-[:PART_OF]->(section_28),
(doubt_stays_local)-[:PROVED_BY]->(test_doubt_stays_local),
(contested_link_marker)-[:PART_OF]->(section_28),
(contested_link_marker)-[:PROVED_BY]->(test_contested_link_marker),
(hand_clusters_contestable)-[:PART_OF]->(section_28),
(hand_clusters_contestable)-[:PROVED_BY]->(test_hand_clusters_contestable),
```
