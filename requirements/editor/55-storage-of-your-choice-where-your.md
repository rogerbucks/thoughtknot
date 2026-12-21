# Section 55: Storage of your choice: where your graphs are kept

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_55:Section {num: '55', title: 'Storage of your choice: where your graphs are kept'}),
(storage_user_choice:Requirement {section: '55', slice: 10, level: 'must', rule: 'The user must choose in settings where their graphs are kept, from the backends of the storage interface (storage_contract), and be able to change it later; a move copies every note and its history and checks the copy before the old place is let go, and nothing is kept anywhere the user did not choose (Roger, 20 Oct 2026).'}),
(storage_defaults:Requirement {section: '55', slice: 10, level: 'must', rule: 'With no choice made, graphs must be kept where the host already keeps notes, the Obsidian vault in the plug-in, the folder or workspace elsewhere, so they open and change offline with no setup; every other place is opt in and nothing is written to it until the user chooses it (Roger, D2, 30 Oct 2026).'}),
(storage_history_layer:Requirement {section: '55', slice: 10, level: 'should', rule: 'The history of every change should be its own layer under the local store, chosen apart from where the current copy is kept, such as a Git repository (github_repo_store), a folder or a database; each passes one history contract suite and keeps who made each change (changes_logged_with_provenance).'}),
(test_storage_user_choice:Test {proves: 'the setting lists every backend that passes the contract suite, a move copies every note and its history and checks the copy before the old place is let go, and nothing is written to a backend not chosen', file: 'packages/core/test/storage-choice.test.js', where: 'repo', status: 'written'}),
(test_storage_defaults:Test {proves: 'with no choice made, graphs are kept where the host keeps notes, such as the vault, and open and change with no network; a place not chosen is never opened', file: 'packages/core/test/storage-choice.test.js', where: 'repo', status: 'written'}),
(test_storage_history_layer:Test {proves: 'each history backend passes one history contract suite, records who made each change, and is swapped without changing the current copy', file: 'packages/core/test/history-contract.test.js', where: 'repo', status: 'written'}),
(storage_user_choice)-[:PART_OF]->(section_55),
(storage_user_choice)-[:PROVED_BY]->(test_storage_user_choice),
(storage_defaults)-[:PART_OF]->(section_55),
(storage_defaults)-[:PROVED_BY]->(test_storage_defaults),
(storage_history_layer)-[:PART_OF]->(section_55),
(storage_history_layer)-[:PROVED_BY]->(test_storage_history_layer),
```
