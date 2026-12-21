# Section 29: Time and provenance

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_29:Section {num: '29', title: 'Time and provenance'}),
(history_before_join:Requirement {section: '29', slice: 6, level: 'must', rule: 'The graph mesh must keep versioned history and provenance, so the user can see the graph as it was before a join and ask when a claim became contested.'}),
(two_kinds_of_time:Requirement {section: '29', slice: 6, level: 'must', rule: 'Recorded time and real-world time must both be kept and indexed as query filters, and altitude and lenses must work as at any date on either axis.'}),
(changes_logged_with_provenance:Requirement {section: '29', slice: 6, level: 'must', rule: 'Every change, every AI query and every automatically applied bundle must be logged with its provenance.'}),
(test_history_before_join:Test {proves: 'after a join that introduced a contradiction, history returns the graph before the join and the time the claim became contested', file: 'packages/core/test/mesh-history.test.js', where: 'repo', status: 'written'}),
(test_two_kinds_of_time:Test {proves: 'a lens run as at a past date on recorded time and on real-world time each gives the answer true at that date', file: 'packages/graph-spec/test/as-at.test.mjs, python/graph_spec/tests/test_as_at.py, packages/graph-spec/test/two-times-cases.json', where: 'repo', status: 'written'}),
(test_changes_logged_with_provenance:Test {proves: 'each change, AI query and applied bundle leaves a log entry naming its source and time', file: 'packages/core/test/mesh-history-log.test.js', where: 'repo', status: 'written'}),
(history_before_join)-[:PART_OF]->(section_29),
(history_before_join)-[:PROVED_BY]->(test_history_before_join),
(two_kinds_of_time)-[:PART_OF]->(section_29),
(two_kinds_of_time)-[:PROVED_BY]->(test_two_kinds_of_time),
(changes_logged_with_provenance)-[:PART_OF]->(section_29),
(changes_logged_with_provenance)-[:PROVED_BY]->(test_changes_logged_with_provenance),
```
