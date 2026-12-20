# Methods the research uses

Standards, frameworks, policies, guidelines, controls, processes, procedures and workflows are often what research is about: items in Master data with a trust label. They are also often how the research is done. A security review follows a vendor review procedure, checks findings against ISO/IEC 27001, and files what it finds under the NIST CSF functions. This file covers that second use.

Current build: the Methods view, with the data on the workspace record (`topics.methods`, see [02](02-data-model.md)).

## Standards that apply

- **ISO 9000:2015** clauses 3.4.1 (process: activities that use inputs to deliver an intended result) and 3.4.5 (procedure: a specified way to carry out an activity or a process) for those two words. Exception: ISO 9000 does not define workflow; here it means a sequence of tasks passed between people or systems, often run in a tool.
- **W3C PROV-O** for who recorded each step (`by`) and who confirmed it (`checkedBy`, `checkedAt`).
- The trust rules in [01](01-purpose-and-invariants.md) and integrity rule 5 in [12](12-integrity-and-security.md): only a person's Confirm makes something confirmed. Exception: none.

## What counts as a method

An item can be used as a method when its kind, or a kind above it (sub-kinds count as their parent, where the vocabulary link rules are built), is one of: standard, framework, document, policy, guideline, control, process, procedure, workflow or method. Using an item as a method does not change the item or its trust label. The item stays in Master data, and the research about it carries on as before.

When the workspace does not yet have the research kinds (standard, policy, process, procedure, workflow and so on), the Methods view offers **Add research kinds**, which adds the research kinds pack from the vocabulary link rules, where they are built.

## Roles

| Role | Shown as | Meant for | Steps are |
| --- | --- | --- | --- |
| follow | Steps to follow | process, procedure, workflow, method | Steps, in order |
| check | Criteria to check against | standard, document, policy, control | Criteria |
| lens | Framework that organises findings | framework, guideline | Parts: headings for what is found. Each part shows how many other items link to it (computed, never stored). |

The role suggested is the one for the item's kind. A person can change it at any time.

## Steps

1. **Must:** when a method is first used, its steps come from its parts: items linked to it with "is part of", or that it "contains", in code or ref order (natural sort). If it has none, they come from a numbered (`1.`, `1)`) or bulleted (`-`, `*`, `•`) list in its note. If it has neither, it starts with no steps.
2. **Must:** a person can edit the steps (one per line). A step whose words stay the same keeps its state, evidence and confirmation. **Steps from parts** reads the parts again and keeps the state of any step whose part is unchanged.
3. Each step is open, done or not applicable, with free-text evidence (an item, source or finding). Progress shows done of total (not-applicable steps left out), how many are confirmed, and how many are not applicable.
4. **Must:** a done step shows **Not checked** (or **Claude: not checked** when Claude recorded it) and a **Confirm** button. Confirm records who and when. Moving a step away from done clears its confirmation.
5. A workspace uses at most 20 methods, each with at most 60 steps.
6. **Stop using** asks first, removes the method and its steps from this workspace, keeps the item, and offers Undo.
7. Right-click (or long-press) an item that is a method and not yet in use: **Use as a method in this research**.

## Claude

Claude reads the methods with `get_methods` before research and is told to follow their steps and check findings against their criteria.

| Tool | What it does | Refused when |
| --- | --- | --- |
| `get_methods` | Each method's name, kind, role, progress and steps (number, text, state, evidence, confirmed). | |
| `use_method` | Starts using an existing item as a method; marked added by Claude. | The item does not exist, is not a method kind, or is already in use. |
| `draft_steps` | Drafts steps for a method in use that has none, as Claude's. | The method already has steps (the person edits them). |
| `record_step` | Sets a step to done, open or not applicable, with evidence, as Claude's and not checked. | Done without evidence; the step was confirmed by a person. |

**Must:** Claude cannot confirm a step. The save check refuses any write not made by the person that turns on `checked` for a step that was not already confirmed ("Only a person can confirm a step."), whatever route the write takes.

## Planned

- Methods for one page and its sub-pages, not only the whole workspace.
- Link a step's evidence to items and sources by picker, not only text.
- A board badge on a method's parts showing done and confirmed.
