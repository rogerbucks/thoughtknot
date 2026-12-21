# Section 21: Settings — strictness and the other options

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_21:Section {num: '21', title: 'Settings — strictness and the other options'}),
(settings_page:Requirement {section: '21', slice: 2, level: 'must', rule: 'The plugin must have one settings page, in the plugin settings of Obsidian, holding every option the editor offers, each with a sentence saying what it does.'}),
(strictness_levels:Requirement {section: '21', slice: 2, level: 'must', rule: 'Strictness must be a setting with three levels: Standard, where every departure from standard GQL is an error; Forgiving, the default, where a slip is read, reported and fixed; and Simplified, where the departures chosen on the page are allowed as written.'}),
(simplified_back_to_standard:Requirement {section: '21', slice: 2, level: 'must', rule: 'In Simplified, one action must convert a note back to standard GQL, checked by the standard checker before it is written.'}),
(engines_get_standard:Requirement {section: '21', slice: 2, level: 'must', rule: 'Whatever the setting, an engine or an export must receive standard GQL.'}),
(settings_ai_models:Requirement {section: '21', slice: 2, level: 'must', rule: 'The AI models of §19, each with its purpose and its ceiling, must be set up on this page.'}),
(settings_formatting:Requirement {section: '21', slice: 2, level: 'must', rule: 'How the editor formats the text it writes, and its drawing defaults, must be set on this page, choosing only among what the locked style allows.'}),
(settings_db_connections:Requirement {section: '21', slice: 5, level: 'must', rule: 'Import must need no setup and keep no secret: it offers the SQLite files in the vault, and no connection, password or key is kept anywhere (Roger, 20 Oct 2026).'}),
(test_settings:Test {proves: 'the settings page holds every option with its sentence; each strictness level reads as stated; Simplified converts back to standard, checked; engines and exports get standard GQL; secrets never reach the vault', file: 'packages/obsidian/test/settings.test.js', where: 'repo', status: 'written'}),
(settings_page)-[:PART_OF]->(section_21),
(settings_page)-[:PROVED_BY]->(test_settings),
(strictness_levels)-[:PART_OF]->(section_21),
(strictness_levels)-[:PROVED_BY]->(test_settings),
(simplified_back_to_standard)-[:PART_OF]->(section_21),
(simplified_back_to_standard)-[:PROVED_BY]->(test_settings),
(engines_get_standard)-[:PART_OF]->(section_21),
(engines_get_standard)-[:PROVED_BY]->(test_settings),
(settings_ai_models)-[:PART_OF]->(section_21),
(settings_ai_models)-[:PROVED_BY]->(test_settings),
(settings_formatting)-[:PART_OF]->(section_21),
(settings_formatting)-[:PROVED_BY]->(test_settings),
(settings_db_connections)-[:PART_OF]->(section_21),
(settings_db_connections)-[:PROVED_BY]->(test_database),
```
