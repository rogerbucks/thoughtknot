# Section 80: A prompt pack for assistants that cannot run code

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_80:Section {num: '80', title: 'A prompt pack for assistants that cannot run code'}),
(prompt_pack_current:Requirement {section: '80', slice: 10, level: 'must', rule: 'A prompt pack for assistants with no code access, instructions and a knowledge file, must be made by one script from the format guide, and regenerating it must give no difference, each file opening with a do-not-edit banner that names the guide and the script.'}),
(prompt_pack_instructions_cap:Requirement {section: '80', slice: 10, level: 'must', rule: 'The pack\'s instructions must fit the smallest published instruction limit among Microsoft 365 Copilot agents, Gemini Gems and custom GPTs, and must say what a graph block is, how to read one aloud, how to write one, the common mistakes, that every change is a proposal the person accepts, and that the assistant cannot check its output.'}),
(prompt_pack_examples_read:Requirement {section: '80', slice: 10, level: 'must', rule: 'Every graph block in the pack\'s knowledge file must read through the library with no problem, and the pack must hold nothing private.'}),
(test_prompt_pack_current:Test {proves: 'the committed pack is what the script makes from the guide, each file with its do-not-edit banner', file: 'test/prompt-pack.test.js', where: 'repo', status: 'written'}),
(test_prompt_pack_instructions_cap:Test {proves: 'the instructions are within 8,000 characters and cover reading, writing, mistakes and proposals', file: 'test/prompt-pack.test.js', where: 'repo', status: 'written'}),
(test_prompt_pack_examples_read:Test {proves: 'every graph block in the knowledge file reads with no problem and nothing private is in the pack', file: 'test/prompt-pack.test.js', where: 'repo', status: 'written'}),
(prompt_pack_current)-[:PART_OF]->(section_80),
(prompt_pack_current)-[:PROVED_BY]->(test_prompt_pack_current),
(prompt_pack_instructions_cap)-[:PART_OF]->(section_80),
(prompt_pack_instructions_cap)-[:PROVED_BY]->(test_prompt_pack_instructions_cap),
(prompt_pack_examples_read)-[:PART_OF]->(section_80),
(prompt_pack_examples_read)-[:PROVED_BY]->(test_prompt_pack_examples_read),
```
