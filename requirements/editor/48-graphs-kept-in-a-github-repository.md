# Section 48: Graphs kept in a GitHub repository

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_48:Section {num: '48', title: 'Graphs kept in a GitHub repository'}),
(github_repo_store:Requirement {section: '48', slice: 10, level: 'must', rule: 'The user must be able to connect a GitHub repository as a place to keep graph notes, as one more backend of the storage interface (storage_contract), so the graphs sit as plain text files in the repository alongside its source code and other data (Roger, 18 Oct 2026).'}),
(github_repo_extract:Requirement {section: '48', slice: 10, level: 'should', rule: 'The editor should be able to pull graph information out of what a connected repository already holds, such as graph blocks in its notes, its folders and its docs, and show it as a proposal over the graph that is written only when accepted (proposal_shown_not_applied).'}),
(github_repo_writes_reviewed:Requirement {section: '48', slice: 10, level: 'must', rule: 'Each change to a graph kept in a repository must go in as a commit on a branch the user chooses, or as a pull request, never straight onto the main branch unless the user says so, so it can be reviewed in the changes view (github_review_items).'}),
(github_repo_access:Requirement {section: '48', slice: 10, level: 'must', rule: 'Access to a repository must use the host\'s GitHub sign-in, reach only the repositories the user picks, fetch or send nothing until asked, show what will be sent before it goes, keep no token in a note or the repository, and refuse to send a note above the classification the repository is allowed.'}),
(test_github_repo_store:Test {proves: 'the GitHub repository backend passes the one storage contract suite, and its graphs are plain text files beside the other files of the repository', file: 'test/storage-contract.test.js', where: 'repo', status: 'written'}),
(test_github_repo_extract:Test {proves: 'graph information found in a repository is shown as marked additions, and nothing is written until it is accepted', file: 'packages/core/test/github-repo-extract.test.js', where: 'repo', status: 'written'}),
(test_github_repo_writes_reviewed:Test {proves: 'a saved change becomes a commit on the chosen branch or a pull request, and never lands on the main branch unless the user chose that', file: 'packages/core/test/github-repo-store.test.js', where: 'repo', status: 'written'}),
(test_github_repo_access:Test {proves: 'nothing is fetched or sent until asked, only the picked repositories are reached, no token is written to a note or the repository, and a note above the allowed classification is refused with the reason', file: 'packages/core/test/github-repo-store.test.js', where: 'repo', status: 'written'}),
(github_repo_store)-[:PART_OF]->(section_48),
(github_repo_store)-[:PROVED_BY]->(test_github_repo_store),
(github_repo_extract)-[:PART_OF]->(section_48),
(github_repo_extract)-[:PROVED_BY]->(test_github_repo_extract),
(github_repo_writes_reviewed)-[:PART_OF]->(section_48),
(github_repo_writes_reviewed)-[:PROVED_BY]->(test_github_repo_writes_reviewed),
(github_repo_access)-[:PART_OF]->(section_48),
(github_repo_access)-[:PROVED_BY]->(test_github_repo_access),
```
