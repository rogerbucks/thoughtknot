# Section 49: Claude presents a graph and takes decisions

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_49:Section {num: '49', title: 'Claude presents a graph and takes decisions'}),
(presentation_kept:Requirement {section: '49', slice: 10, level: 'should', rule: 'A presentation should be able to be kept in the note as a graph block of its steps, written only when the person accepts it (answers_are_proposals), so it can be played again with no AI.'}),
(decision_recorded:Requirement {section: '49', slice: 10, level: 'must', rule: 'The person\'s pick must be written to the note as a decision typed by the standard schema decision@1 (standard_schemas): the question, the options, the one picked, who decided, when and the reason, reusing a judgement-graph block the note has (rejecting_recorded), and passing the change-set check (proposals_checked).'}),
(test_presentation_kept:Test {proves: 'a kept presentation is written only once accepted and plays again from the note with no AI', file: 'packages/core/test/presentation.test.js', where: 'repo', status: 'written'}),
(test_decision_recorded:Test {proves: 'a pick is written as a decision@1 decision with its question, options, choice, decider, time and reason, in the note\'s judgement-graph block, and passes the change-set check', file: 'packages/core/test/decision-recorded.test.js', where: 'repo', status: 'written'}),
(presentation_kept)-[:PART_OF]->(section_49),
(presentation_kept)-[:PROVED_BY]->(test_presentation_kept),
(decision_recorded)-[:PART_OF]->(section_49),
(decision_recorded)-[:PROVED_BY]->(test_decision_recorded),
```
