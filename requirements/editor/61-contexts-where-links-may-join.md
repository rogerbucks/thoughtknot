# Section 61: Contexts: where links may join

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_61:Section {num: '61', title: 'Contexts: where links may join'}),
(context_named:Requirement {section: '61', slice: 8, level: 'must', rule: 'A context must be a named boundary, a note, a folder, a vault or a client, written as graph data, and every graph must belong to exactly one, its vault when none is named, so the editor always knows which context a graph is read in (Roger, 24 Oct 2026).'}),
(context_guess_default:Requirement {section: '61', slice: 8, level: 'must', rule: 'Each context must say whether same-name guesses with graphs in other contexts are shown, off unless the context turns them on, while guesses inside one context stay as §27 has them; the setting is graph data, never a hidden switch (Roger, 24 Oct 2026).'}),
(context_guess_filter:Requirement {section: '61', slice: 8, level: 'must', rule: 'A filter or lens must be able to turn guesses across contexts on or off for one view, over the context default, changing only what is shown and never the text (Roger, 24 Oct 2026).'}),
(context_names_apart:Requirement {section: '61', slice: 8, level: 'must', rule: 'Things, types and fields with the same name in two contexts must stay apart and never be compared or joined, unless both name the same shared schema, such as decision@1, or a person writes a SAME_AS link (same_as_across_graphs) (Roger, 24 Oct 2026).'}),
(context_same_as_confirmed:Requirement {section: '61', slice: 8, level: 'must', rule: 'A SAME_AS link across two contexts must be written by a person, never by an AI or a join on its own, and must be listed in both contexts so either side can see and remove it (Roger, 24 Oct 2026).'}),
(context_no_leak:Requirement {section: '61', slice: 8, level: 'must', rule: 'A guess, a suggestion or a search result must never show names or values from a context the viewer cannot read (default_no_access), and an AI suggestion must use only the context it was asked in (Roger, 24 Oct 2026).'}),
(test_context_named:Test {proves: 'a graph with no context named belongs to its vault, one named by note, folder or client belongs to that one, and the context is read back from the graph data', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(test_context_guess_default:Test {proves: 'two contexts with a same-named field show no guess until one context turns guesses on, and guesses inside one context are unchanged', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(test_context_guess_filter:Test {proves: 'a view filter turns cross-context guesses on and off over the default, and the note text is byte for byte the same after', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(test_context_names_apart:Test {proves: 'two clients with a Rate field are never compared, unless both name decision@1 or a SAME_AS link joins them', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(test_context_same_as_confirmed:Test {proves: 'a SAME_AS across contexts proposed by an AI or a join waits for a person, and once written shows in both contexts', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(test_context_no_leak:Test {proves: 'a viewer without access to client B sees no name or value from B in guesses, suggestions or search, and an AI asked in A reads nothing from B', file: 'packages/graph-spec/test/contexts.test.mjs, python/graph_spec/tests/test_contexts.py', where: 'repo', status: 'written'}),
(context_named)-[:PART_OF]->(section_61),
(context_named)-[:PROVED_BY]->(test_context_named),
(context_guess_default)-[:PART_OF]->(section_61),
(context_guess_default)-[:PROVED_BY]->(test_context_guess_default),
(context_guess_filter)-[:PART_OF]->(section_61),
(context_guess_filter)-[:PROVED_BY]->(test_context_guess_filter),
(context_names_apart)-[:PART_OF]->(section_61),
(context_names_apart)-[:PROVED_BY]->(test_context_names_apart),
(context_same_as_confirmed)-[:PART_OF]->(section_61),
(context_same_as_confirmed)-[:PROVED_BY]->(test_context_same_as_confirmed),
(context_no_leak)-[:PART_OF]->(section_61),
(context_no_leak)-[:PROVED_BY]->(test_context_no_leak),
```
