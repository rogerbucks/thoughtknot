# Section 30: Joining the mesh

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_30:Section {num: '30', title: 'Joining the mesh'}),
(mesh_join_reports_gaps:Requirement {section: '30', slice: 6, level: 'must', rule: 'Several graphs must be able to join, overlap and interact, and the join must keep both sets and report the contradictions and gaps it finds.'}),
(same_join_every_author:Requirement {section: '30', slice: 6, level: 'must', rule: 'The same join rules must apply whether the author edits on a desktop, on a phone or is an AI writing graph statements, so identical edits give identical results apart from who made them, and a merge at the level of the text must never stand in for a decision about meaning.'}),
(state_names_start_doubtful:Requirement {section: '30', slice: 6, level: 'must', rule: 'When two joined process machines have states with the same name, the match must start as a guess, never an assertion, until the user confirms the two are in the same domain.'}),
(test_mesh_join_reports_gaps:Test {proves: 'joining two overlapping, contradicting graphs keeps both sets and lists the contradictions and gaps', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(test_same_join_every_author:Test {proves: 'identical edits from a desktop, a phone and an AI give the same result apart from their provenance, and a text merge that picks a value is followed by the meaning-level join', file: 'packages/graph-spec/test/join-every-author.test.mjs, python/graph_spec/tests/test_join_every_author.py', where: 'repo', status: 'written'}),
(test_state_names_start_doubtful:Test {proves: 'two machines with an Approved state join with the match held as a guess until confirmed', file: 'packages/graph-spec/test/mesh-join.test.mjs, python/graph_spec/tests/test_mesh_join.py, packages/graph-spec/test/mesh-join-cases.json', where: 'repo', status: 'written'}),
(mesh_join_reports_gaps)-[:PART_OF]->(section_30),
(mesh_join_reports_gaps)-[:PROVED_BY]->(test_mesh_join_reports_gaps),
(same_join_every_author)-[:PART_OF]->(section_30),
(same_join_every_author)-[:PROVED_BY]->(test_same_join_every_author),
(state_names_start_doubtful)-[:PART_OF]->(section_30),
(state_names_start_doubtful)-[:PROVED_BY]->(test_state_names_start_doubtful),
```
