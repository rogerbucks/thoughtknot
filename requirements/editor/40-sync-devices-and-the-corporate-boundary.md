# Section 40: Sync, devices and the corporate boundary

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_40:Section {num: '40', title: 'Sync, devices and the corporate boundary'}),
(embedded_backends:Requirement {section: '40', slice: 9, level: 'should', rule: 'Derived stores should be embedded, in-process, single-file backends, SQLite for small graphs and an embedded graph database for deeper walks, or an organisation\'s existing SQL Server or Postgres through recursive queries or SQL/PGQ, never needing a server or a JVM (provisional — built as a replaceable part).'}),
(open_no_lock_in:Requirement {section: '40', slice: 9, level: 'must', rule: 'The library must be open source with no vendor lock-in, and usable on mobile, desktop and the web, at work and at home.'}),
(portable_no_servers:Requirement {section: '40', slice: 9, level: 'must', rule: 'The system must work offline, on iOS, macOS and the web, and in corporate settings without installing a server.'}),
(test_embedded_backends:Test {proves: 'a corporate install runs with no server process and no JVM', file: 'packages/core/test/mesh-index-embedded.test.js', where: 'repo', status: 'written'}),
(test_open_no_lock_in:Test {proves: 'the library\'s licence is open, it has no proprietary runtime dependency, and its builds run on each platform', file: 'test/open-no-lock-in.test.js', where: 'repo', status: 'written'}),
(test_portable_no_servers:Test {proves: 'the app works offline on each platform and a corporate install starts no server', file: 'test/portability.test.js', where: 'repo', status: 'written'}),
(embedded_backends)-[:PART_OF]->(section_40),
(embedded_backends)-[:PROVED_BY]->(test_embedded_backends),
(open_no_lock_in)-[:PART_OF]->(section_40),
(open_no_lock_in)-[:PROVED_BY]->(test_open_no_lock_in),
(portable_no_servers)-[:PART_OF]->(section_40),
(portable_no_servers)-[:PROVED_BY]->(test_portable_no_servers),
```
