# Section 38: Export, gaps and secrets

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_38:Section {num: '38', title: 'Export, gaps and secrets'}),
(export_only_way_out:Requirement {section: '38', slice: 8, level: 'must', rule: 'The graph must drive real applications only through an export step in which an AI generates code, and the graph itself must never cause a real side effect, such as sending an email.'}),
(engine_never_sends:Requirement {section: '38', slice: 8, level: 'should', rule: 'The engine should have no outbound capability, and guard functions should be pure (provisional — built as a replaceable part).'}),
(export_gap_summary:Requirement {section: '38', slice: 8, level: 'must', rule: 'An export must always be allowed once the user confirms a gap summary, the gap list must be stored with the export and its source snapshot, and each export must be an immutable snapshot, named by a version or snapshot node, that traces back into the live graph.'}),
(export_one_way:Requirement {section: '38', slice: 8, level: 'must', rule: 'Export must be one-way, results returning only as imported run logs or as proposals of low certainty reviewed like any join, generated code must be checked against the source snapshot with mismatches added to the gap list without blocking, drift must be findable, flagged and resolvable by a join in either direction, and a lens over export records must show what has been exported.'}),
(secrets_named_only:Requirement {section: '38', slice: 8, level: 'must', rule: 'The graph must hold secrets only as named references, their values coming from the environment or a secret store, an exception may be allowed for a single item in restricted documentation, and a password must never be written, which deterministic patterns detect and refuse, the one deliberate exception to flag, don\'t block.'}),
(boundary_rules_on_export:Requirement {section: '38', slice: 8, level: 'must', rule: 'A corporate setting\'s boundary rules, its redactions and its AI-assisted label, must apply automatically to exports, with removed content listed in the gap summary and nothing blocked.'}),
(test_export_only_way_out:Test {proves: 'no process run sends an email or makes an external call', file: 'packages/core/test/export-only-way-out.test.js', where: 'repo', status: 'written'}),
(test_engine_never_sends:Test {proves: 'the engine build has no network-send path and guard functions have no side effects', file: 'packages/core/test/engine-never-sends.test.js', where: 'repo', status: 'written'}),
(test_export_gap_summary:Test {proves: 'an export with gaps shows the summary, proceeds on confirmation, and stores the gap list with its traceable snapshot', file: 'packages/core/test/export-gap-summary.test.js', where: 'repo', status: 'written'}),
(test_export_one_way:Test {proves: 'changes from the code side return as proposals for review, mismatches join the gap list, and the export lens lists what was exported', file: 'packages/core/test/export-one-way.test.js', where: 'repo', status: 'written'}),
(test_secrets_named_only:Test {proves: 'a write holding a password is refused by pattern, and a named reference resolves from the secret store at run time', file: 'packages/core/test/secrets-named.test.js', where: 'repo', status: 'written'}),
(test_boundary_rules_on_export:Test {proves: 'a corporate export lists redacted items in the gap summary and labels AI-assisted content', file: 'packages/core/test/export-boundary.test.js', where: 'repo', status: 'written'}),
(export_only_way_out)-[:PART_OF]->(section_38),
(export_only_way_out)-[:PROVED_BY]->(test_export_only_way_out),
(engine_never_sends)-[:PART_OF]->(section_38),
(engine_never_sends)-[:PROVED_BY]->(test_engine_never_sends),
(export_gap_summary)-[:PART_OF]->(section_38),
(export_gap_summary)-[:PROVED_BY]->(test_export_gap_summary),
(export_one_way)-[:PART_OF]->(section_38),
(export_one_way)-[:PROVED_BY]->(test_export_one_way),
(secrets_named_only)-[:PART_OF]->(section_38),
(secrets_named_only)-[:PROVED_BY]->(test_secrets_named_only),
(boundary_rules_on_export)-[:PART_OF]->(section_38),
(boundary_rules_on_export)-[:PROVED_BY]->(test_boundary_rules_on_export),
```
