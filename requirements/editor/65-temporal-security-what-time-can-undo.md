# Section 65: Temporal security: what time can undo

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_65:Section {num: '65', title: 'Temporal security: what time can undo'}),
(temporal_erased_stays_erased:Requirement {section: '65', slice: 9, level: 'must', rule: 'Erasing or redacting something must reach every place time lets it be seen again: the as-at view, the change log, caches, the CRDT history, exports and pictures, so no earlier moment shows what was erased (Roger, 24 Oct 2026).'}),
(temporal_clock_not_trusted:Requirement {section: '65', slice: 9, level: 'must', rule: 'Sync and peer-to-peer merging must order edits by what each device had seen (logical or hybrid clocks), never by a device\'s own wall clock alone, so a device with a wrong clock cannot make its edits win, hide or look older than they are (Roger, 24 Oct 2026).'}),
(temporal_replay_refused:Requirement {section: '65', slice: 9, level: 'must', rule: 'An old edit, message or signed request sent again must be recognised and ignored, and a key or permission taken away must stop working for everything after the change, on every device once it hears of it (Roger, 24 Oct 2026).'}),
(temporal_checked_at_use:Requirement {section: '65', slice: 9, level: 'must', rule: 'A shared link, token, cache or permission must carry an expiry that is checked at the moment it is used, not only when it was made, and a permission must be checked again when the write happens, not only when it was asked for (Roger, 24 Oct 2026).'}),
(test_temporal_erased_stays_erased:Test {proves: 'an erased or redacted thing, link or property is missing from the as-at view, the change log, the CRDT history, a cache and an export taken at any earlier moment', file: 'packages/core/test/temporal-security.test.js', where: 'repo', status: 'written'}),
(test_temporal_clock_not_trusted:Test {proves: 'a device with its clock a year ahead or behind joins the same edits in any order and gets the same graph, and its edits neither win nor vanish because of the date', file: 'packages/core/test/temporal-security.test.js', where: 'repo', status: 'written'}),
(test_temporal_replay_refused:Test {proves: 'a replayed edit changes nothing, and an edit made with a revoked key or permission is refused once the revoking change has arrived', file: 'packages/core/test/temporal-security.test.js', where: 'repo', status: 'written'}),
(test_temporal_checked_at_use:Test {proves: 'an expired link or token is refused, a permission taken away between the check and the write stops the write, and a stale cache is refused', file: 'packages/core/test/temporal-security.test.js', where: 'repo', status: 'written'}),
(temporal_erased_stays_erased)-[:PART_OF]->(section_65),
(temporal_erased_stays_erased)-[:PROVED_BY]->(test_temporal_erased_stays_erased),
(temporal_clock_not_trusted)-[:PART_OF]->(section_65),
(temporal_clock_not_trusted)-[:PROVED_BY]->(test_temporal_clock_not_trusted),
(temporal_replay_refused)-[:PART_OF]->(section_65),
(temporal_replay_refused)-[:PROVED_BY]->(test_temporal_replay_refused),
(temporal_checked_at_use)-[:PART_OF]->(section_65),
(temporal_checked_at_use)-[:PROVED_BY]->(test_temporal_checked_at_use),
```
