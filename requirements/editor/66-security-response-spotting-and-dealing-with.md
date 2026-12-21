# Section 66: Security response: spotting and dealing with problems

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_66:Section {num: '66', title: 'Security response: spotting and dealing with problems'}),
(soc_detection_sources:Requirement {section: '66', slice: 5, level: 'must', rule: 'Every source of security problems (the daily scan, Dependabot, dependency review, engine advisories, the release gate and private reports) must be named, with the file that runs it, on one wiki page.'}),
(soc_severity_targets:Requirement {section: '66', slice: 5, level: 'must', rule: 'Each security problem must be ranked Critical, High, Medium or Low, and each rank must carry a time to look at it and a time to release a fix.'}),
(soc_response_steps:Requirement {section: '66', slice: 5, level: 'must', rule: 'The response must have the steps spot, log, rank, contain, fix, release, tell and learn, each with one owner, and every fix must name the rule that keeps its kind of problem out.'}),
(soc_report_routes:Requirement {section: '66', slice: 5, level: 'must', rule: 'A problem posted in public must be hidden and moved to the private report form, and SECURITY.md must point to the response page.'}),
(soc_practice_run:Requirement {section: '66', slice: 5, level: 'should', rule: 'The response page should keep a log of practice runs, and one run should happen before the Obsidian community release.'}),
(test_soc_detection_sources:Test {proves: 'every source on the response page names a workflow or config file that exists, and the private report form is linked', file: 'test/security-response.test.js', where: 'repo', status: 'written'}),
(test_soc_severity_targets:Test {proves: 'the page has the four ranks, each with a look-within and a fix-within time', file: 'test/security-response.test.js', where: 'repo', status: 'written'}),
(test_soc_response_steps:Test {proves: 'each of the eight steps has an owner, and a fix names its rule in the risk register', file: 'test/security-response.test.js', where: 'repo', status: 'written'}),
(test_soc_report_routes:Test {proves: 'the page says to move a public post to the private form, and SECURITY.md links to the page', file: 'test/security-response.test.js', where: 'repo', status: 'written'}),
(test_soc_practice_run:Test {proves: 'the page keeps a table of practice runs', file: 'test/security-response.test.js', where: 'repo', status: 'written'}),
(soc_detection_sources)-[:PART_OF]->(section_66),
(soc_detection_sources)-[:PROVED_BY]->(test_soc_detection_sources),
(soc_severity_targets)-[:PART_OF]->(section_66),
(soc_severity_targets)-[:PROVED_BY]->(test_soc_severity_targets),
(soc_response_steps)-[:PART_OF]->(section_66),
(soc_response_steps)-[:PROVED_BY]->(test_soc_response_steps),
(soc_report_routes)-[:PART_OF]->(section_66),
(soc_report_routes)-[:PROVED_BY]->(test_soc_report_routes),
(soc_practice_run)-[:PART_OF]->(section_66),
(soc_practice_run)-[:PROVED_BY]->(test_soc_practice_run),
```
