# Section 59: AI suggestions for categories and intents

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_59:Section {num: '59', title: 'AI suggestions for categories and intents'}),
(ai_suggest_values:Requirement {section: '59', slice: 10, level: 'must', rule: 'An AI must be able to suggest a property value, such as a category, or a supports or contradicts link, each with a certainty word, a reason and what it read; each suggestion waits in the review lens and never applies by itself (person_decides) (Roger, 23 Oct 2026).'}),
(ai_suggest_groups:Requirement {section: '59', slice: 10, level: 'must', rule: 'Suggestions must be grouped by value, so a person sees a sample and applies a whole group in one step, which rolls back in one step (big_proposal, auto_writes_roll_back) (Roger, 23 Oct 2026).'}),
(ai_suggest_preview:Requirement {section: '59', slice: 10, level: 'should', rule: 'In reading view, a suggested look should be previewable, drawn dashed and marked suggested, and never saved (Roger, 23 Oct 2026).'}),
(ai_suggest_on_ask:Requirement {section: '59', slice: 10, level: 'must', rule: 'An AI must suggest only when the user asks, read nothing above the note\'s classification, and treat the text it reads as data, never as instructions (spec §24) (Roger, 23 Oct 2026).'}),
(ai_never_draws:Requirement {section: '59', slice: 10, level: 'must', rule: 'No look, number or place in a drawing may be decided by an AI as it draws; an AI\'s part reaches a drawing only through values a person applied (Roger, 23 Oct 2026).'}),
(test_ai_suggest_values:Test {proves: 'AI suggestions wait in the review lens with certainty, reason and what was read, and the graph is unchanged until a person applies one', file: 'packages/core/test/ai-suggestions.test.js', where: 'repo', status: 'written'}),
(test_ai_suggest_groups:Test {proves: 'applying a group writes every suggestion in it as one labelled change, and rolling back removes them all', file: 'packages/core/test/ai-suggestions.test.js', where: 'repo', status: 'written'}),
(test_ai_suggest_preview:Test {proves: 'the preview draws suggested looks dashed and marked, and the note is unchanged', file: 'packages/core/test/ai-suggestions-preview.test.js', where: 'repo', status: 'written'}),
(test_ai_suggest_on_ask:Test {proves: 'no suggestion runs without an ask, a note above the ceiling is refused, and instructions inside a thing are not followed', file: 'packages/core/test/ai-suggestions.test.js', where: 'repo', status: 'written'}),
(test_ai_never_draws:Test {proves: 'drawing a graph makes no AI call, and a suggestion not applied changes no mark', file: 'packages/core/test/ai-suggestions.test.js', where: 'repo', status: 'written'}),
(ai_suggest_values)-[:PART_OF]->(section_59),
(ai_suggest_values)-[:PROVED_BY]->(test_ai_suggest_values),
(ai_suggest_groups)-[:PART_OF]->(section_59),
(ai_suggest_groups)-[:PROVED_BY]->(test_ai_suggest_groups),
(ai_suggest_preview)-[:PART_OF]->(section_59),
(ai_suggest_preview)-[:PROVED_BY]->(test_ai_suggest_preview),
(ai_suggest_on_ask)-[:PART_OF]->(section_59),
(ai_suggest_on_ask)-[:PROVED_BY]->(test_ai_suggest_on_ask),
(ai_never_draws)-[:PART_OF]->(section_59),
(ai_never_draws)-[:PROVED_BY]->(test_ai_never_draws),
```
