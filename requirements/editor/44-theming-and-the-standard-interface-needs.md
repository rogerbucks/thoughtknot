# Section 44: Theming and the standard interface needs

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_44:Section {num: '44', title: 'Theming and the standard interface needs'}),
(ui_theme_tokens:Requirement {section: '44', slice: 5, level: 'must', rule: 'The interface must be styled through one set of named design tokens for colour, type, spacing, corners and motion, mapped from each host\'s theme in one table, so it looks native in every host and a theme changes it without code.'}),
(plugin_theme_tokens:Requirement {section: '44', slice: 5, level: 'must', rule: 'A plug-in must inherit the design tokens and may add tokens of its own for the items it adds, each with a light and a dark value, and every one must meet the contrast of the locked style, checked in CI.'}),
(forced_colours:Requirement {section: '44', slice: 5, level: 'must', rule: 'Every view must work in forced colours, such as the high contrast themes of Windows, and when the system asks for more contrast, with nothing lost, checked in CI.'}),
(colour_never_alone:Requirement {section: '44', slice: 5, level: 'must', rule: 'No meaning anywhere in the interface or the drawing may be carried by colour alone.'}),
(first_run_help:Requirement {section: '44', slice: 5, level: 'should', rule: 'A first graph should be offered from an example, with a short tour that can be skipped and opened again.'}),
(shortcuts_listed:Requirement {section: '44', slice: 5, level: 'should', rule: 'Every keyboard command should be listed in one place in the help, and be assignable through the host\'s own hotkey settings.'}),
(test_ui_theme_tokens:Test {proves: 'the interface is styled through the tokens alone, mapped from each host\'s theme in one table', file: 'test/theme-tokens.test.js', where: 'repo', status: 'written'}),
(test_plugin_theme_tokens:Test {proves: 'a plug-in inherits the tokens, adds its own in light and dark, and meets the locked contrast; the hosts that run plug-ins put its tokens on the page while it runs', file: 'packages/core/test/plugins-theme.test.js', where: 'repo', status: 'written'}),
(test_forced_colours:Test {proves: 'every view works in forced colours and with more contrast asked for', file: 'test/forced-colours.test.js', where: 'repo', status: 'written'}),
(test_colour_never_alone_sheet:Test {proves: 'every state the style sheets colour carries a line, a weight, a sign or a word too, so a new one cannot be colour alone', file: 'test/colour-alone-rules.test.js', where: 'repo', status: 'written'}),
(test_first_run_help:Test {proves: 'a first graph starts from an example with a tour that can be skipped and reopened', file: 'packages/core/test/first-run.test.js', where: 'repo', status: 'written'}),
(test_shortcuts_listed:Test {proves: 'every keyboard command is listed in the help and assignable in the host', file: 'packages/core/test/shortcuts.test.js', where: 'repo', status: 'written'}),
(ui_theme_tokens)-[:PART_OF]->(section_44),
(ui_theme_tokens)-[:PROVED_BY]->(test_ui_theme_tokens),
(plugin_theme_tokens)-[:PART_OF]->(section_44),
(plugin_theme_tokens)-[:PROVED_BY]->(test_plugin_theme_tokens),
(forced_colours)-[:PART_OF]->(section_44),
(forced_colours)-[:PROVED_BY]->(test_forced_colours),
(colour_never_alone)-[:PART_OF]->(section_44),
(colour_never_alone)-[:PROVED_BY]->(test_colour_never_alone_sheet),
(first_run_help)-[:PART_OF]->(section_44),
(first_run_help)-[:PROVED_BY]->(test_first_run_help),
(shortcuts_listed)-[:PART_OF]->(section_44),
(shortcuts_listed)-[:PROVED_BY]->(test_shortcuts_listed),
```
