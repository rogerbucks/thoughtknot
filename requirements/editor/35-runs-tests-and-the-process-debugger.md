# Section 35: Runs, tests and the process debugger

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_35:Section {num: '35', title: 'Runs, tests and the process debugger'}),
(test_runs_flagged:Requirement {section: '35', slice: 8, level: 'must', rule: 'A test run must be its own run node, flagged as a test, with its own log, and lenses must be able to show or hide test runs.'}),
(test_run_source:Requirement {section: '35', slice: 8, level: 'must', rule: 'A test run must read from the live graph by default, and a snapshot or an editable copy must be selectable for each run when it starts.'}),
(test_runs_leave_certainty:Requirement {section: '35', slice: 8, level: 'must', rule: 'A test run must not change any claim\'s certainty by default, and a run may opt in to doing so but must then record that it did.'}),
(intent_checks:Requirement {section: '35', slice: 8, level: 'must', rule: 'Intent checks must be conditions held in the core that run automatically whenever the process changes and report each break, so the user fixes the change or updates the intent.'}),
(saved_scenarios:Requirement {section: '35', slice: 8, level: 'must', rule: 'Saved scenarios must be optional records the user manages, never rerun automatically, never faded and never enforced, and ad hoc debug runs must be thrown away.'}),
(side_effects_stubbed:Requirement {section: '35', slice: 8, level: 'must', rule: 'The side effects of promoted transitions must be stubbed automatically in test mode.'}),
(test_test_runs_flagged:Test {proves: 'a test run is absent from real history unless the lens includes tests', file: 'packages/core/test/test-runs.test.js', where: 'repo', status: 'written'}),
(test_test_run_source:Test {proves: 'a run started with no choice reads live, and one started on a snapshot reads the pinned snapshot', file: 'packages/core/test/test-run-source.test.js', where: 'repo', status: 'written'}),
(test_test_runs_leave_certainty:Test {proves: 'a default test run leaves every certainty unchanged, and an opted-in run records the opt-in', file: 'packages/core/test/test-run-certainty.test.js', where: 'repo', status: 'written'}),
(test_intent_checks:Test {proves: 'a change that breaks an intent check is reported at once, with no step by the user', file: 'packages/core/test/intent-checks.test.js', where: 'repo', status: 'written'}),
(test_saved_scenarios:Test {proves: 'a saved scenario is not rerun when the process changes and never fades, and an ad hoc run is discarded', file: 'packages/core/test/saved-scenarios.test.js', where: 'repo', status: 'written'}),
(test_side_effects_stubbed:Test {proves: 'a transition with a side effect runs a stub in test mode and nothing external happens', file: 'packages/core/test/side-effects-stubbed.test.js', where: 'repo', status: 'written'}),
(test_runs_flagged)-[:PART_OF]->(section_35),
(test_runs_flagged)-[:PROVED_BY]->(test_test_runs_flagged),
(test_run_source)-[:PART_OF]->(section_35),
(test_run_source)-[:PROVED_BY]->(test_test_run_source),
(test_runs_leave_certainty)-[:PART_OF]->(section_35),
(test_runs_leave_certainty)-[:PROVED_BY]->(test_test_runs_leave_certainty),
(intent_checks)-[:PART_OF]->(section_35),
(intent_checks)-[:PROVED_BY]->(test_intent_checks),
(saved_scenarios)-[:PART_OF]->(section_35),
(saved_scenarios)-[:PROVED_BY]->(test_saved_scenarios),
(side_effects_stubbed)-[:PART_OF]->(section_35),
(side_effects_stubbed)-[:PROVED_BY]->(test_side_effects_stubbed),
```
