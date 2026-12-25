# Section 8: Help that finds and fixes problems

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_8:Section {num: '8', title: 'Help that finds and fixes problems'}),
(plain_english_problems:Requirement {section: '8', slice: 1, level: 'must', rule: 'Every problem must be stated in plain language, with its place and at least one fix where one exists.'}),
(locked_pickers:Requirement {section: '8', slice: 1, level: 'must', rule: 'In a locked graph, pickers must offer only the kinds and relationships of its schema.'}),
(draft_near_duplicates:Requirement {section: '8', slice: 1, level: 'must', rule: 'In a draft, a new kind or relationship within one or two letters of an existing one must be warned of before it is written.'}),
(offer_lock:Requirement {section: '8', slice: 1, level: 'must', rule: 'A draft graph must offer Lock the graph, which writes its schema.'}),
(parked_not_broken:Requirement {section: '8', slice: 2, level: 'must', rule: 'The problems badge must count deferred things apart from problems, and show those past their revisit date as overdue.'}),
(completeness_behind_badge:Requirement {section: '8', slice: 1, level: 'must', rule: 'The completeness report of §25 of the graph spec must be shown behind the problems badge: covered, deferred and missing, with a fix for each gap.'}),
(many_problems:Requirement {section: '8', slice: 1, level: 'should', rule: 'When there are more problems than fit a screen, they should be grouped by kind, the worst first.'}),
(test_completeness_view:Test {proves: 'the completeness report is shown behind the badge in three states', file: 'packages/core/test/completeness.test.js', where: 'repo', status: 'written'}),
(plain_english_problems)-[:PART_OF]->(section_8),
(plain_english_problems)-[:PROVED_BY]->(test_problems),
(locked_pickers)-[:PART_OF]->(section_8),
(locked_pickers)-[:PROVED_BY]->(test_problems),
(draft_near_duplicates)-[:PART_OF]->(section_8),
(draft_near_duplicates)-[:PROVED_BY]->(test_problems),
(offer_lock)-[:PART_OF]->(section_8),
(offer_lock)-[:PROVED_BY]->(test_round_trip),
(parked_not_broken)-[:PART_OF]->(section_8),
(parked_not_broken)-[:PROVED_BY]->(test_deferred),
(completeness_behind_badge)-[:PART_OF]->(section_8),
(completeness_behind_badge)-[:PROVED_BY]->(test_completeness_view),
(many_problems)-[:PART_OF]->(section_8),
(many_problems)-[:PROVED_BY]->(test_problems),
```
