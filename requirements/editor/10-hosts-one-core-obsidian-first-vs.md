# Section 10: Hosts — one core, Obsidian first, VS Code later

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_10:Section {num: '10', title: 'Hosts — one core, Obsidian first, VS Code later'}),
(host_free_core:Requirement {section: '10', slice: 1, level: 'must', rule: 'The core must not import obsidian or vscode.'}),
(format_as_library:Requirement {section: '10', slice: 1, level: 'must', rule: 'The reader, the rules, completeness and the layout source must live in their own package, which the plugin uses, and the vault must carry only a generated, read-only copy of each release.'}),
(lsp_shapes:Requirement {section: '10', slice: 1, level: 'must', rule: 'Problems, fixes and suggestions must use the shapes of the Language Server Protocol'}),
(one_colour_map:Requirement {section: '10', slice: 1, level: 'should', rule: 'Theme colours should reach each host through one mapping table.'}),
(test_vendored_copy:Test {proves: 'the vault copy of each library equals its tagged release, and a hand-edited copy is refused', where: 'outside the repo', status: 'written'}),
(test_core_imports:Test {proves: 'the core imports no host', file: 'packages/core/test/imports.test.js', where: 'repo', status: 'written'}),
(host_free_core)-[:PART_OF]->(section_10),
(host_free_core)-[:PROVED_BY]->(test_core_imports),
(format_as_library)-[:PART_OF]->(section_10),
(format_as_library)-[:PROVED_BY]->(test_vendored_copy),
(format_as_library)-[:PROVED_BY]->(test_core_imports),
(lsp_shapes)-[:PART_OF]->(section_10),
(lsp_shapes)-[:PROVED_BY]->(test_help_shapes),
(one_colour_map)-[:PART_OF]->(section_10),
(one_colour_map)-[:PROVED_BY]->(test_accessibility),
(one_colour_map)-[:PROVED_BY]->(test_theme),
(format_as_library)-[:PROVED_BY]->(test_layout_bin),
```
