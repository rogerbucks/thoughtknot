# Section 1: Purpose and scope

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_1:Section {num: '1', title: 'Purpose and scope'}),
(works_offline_everywhere:Requirement {section: '1', slice: 1, level: 'must', rule: 'The editor must work in Obsidian on desktop and on mobile, offline.'}),
(test_device:Test {proves: 'the scripted check run in Obsidian on the Mac and the iPhone', file: 'packages/obsidian/test/device-checklist.md', where: 'repo', status: 'written'}),
(works_offline_everywhere)-[:PART_OF]->(section_1),
(works_offline_everywhere)-[:PROVED_BY]->(test_device),
```
