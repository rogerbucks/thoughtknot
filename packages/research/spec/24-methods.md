---
covers: "Standards, frameworks, policies, processes, procedures and workflows that the research follows or checks against: roles, where they apply, steps, evidence, Confirm and Claude's tools."
---

# Methods the research uses

Standards, frameworks, policies, guidelines, controls, processes, procedures and workflows are often what research is about: items in Master data with a trust label. They are also often how the research is done. A security review follows a vendor review procedure, checks findings against ISO/IEC 27001, and files what it finds under the NIST CSF functions. This file covers that second use.

Current build: the Methods view, with the data on the workspace record (`topics.methods`, see [02](02-data-model.md)).

## Standards that apply

- **ISO 9000:2015** clause 3.4.1 defines a process: activities that use inputs to deliver an intended result. Clause 3.4.5 defines a procedure: a specified way to carry out an activity or a process. Exception: ISO 9000 does not define workflow. Here it means a sequence of tasks passed between people or systems, often run in a tool.
- **W3C PROV-O** for who recorded each step (`by`) and who confirmed it (`checkedBy`, `checkedAt`).
- The trust rules in [01](01-purpose-and-invariants.md) and integrity rule 5 in [12](12-integrity-and-security.md): only a person's Confirm makes something confirmed. Exception: none.

## What counts as a method

An item can be used as a method when its kind is one of: standard, framework, document, policy, guideline, control, process, procedure, workflow or method. Where the vocabulary link rules are built, a sub-kind counts as its parent. Using an item as a method does not change the item or its trust label. The item stays in Master data, and the research about it carries on as before.

The workspace may not yet have the research kinds (standard, policy, process, procedure, workflow and so on). Then the Methods view offers **Add research kinds**, where the vocabulary link rules are built.

## Roles

| Role | Shown as | Meant for | Steps are |
| --- | --- | --- | --- |
| follow | Steps to follow | process, procedure, workflow, method | Steps, in order |
| check | Criteria to check against | standard, document, policy, control | Criteria |
| lens | Framework that organises findings | framework, guideline | Parts: headings for what is found. Each part shows how many other items link to it (computed, never stored). |

The role suggested is the one for the item's kind. A person can change it at any time.

## Where a method applies

1. A method applies to the whole workspace, or to one page and every page under it. The whole workspace is the default.
2. **Must:** the same method can be in use in several places. Each use has its own steps, states, evidence and confirmations. It can be in use only once in the same place.
3. In the Methods view, **Applies to** moves a method to another place. Its steps, evidence and confirmations go with it, and Undo moves it back.
4. Once a method applies to a page, **Show methods for** narrows the Methods view to what applies on one page. That includes methods from the pages above it and from the whole workspace.
5. Right-click (or long-press) a page: **Methods for this page**. The command list has it too. It lists what applies there, where each method comes from and its progress. **Use a method here** starts one for that page.
6. **Must:** deleting a page keeps its methods. They show **Deleted page** and apply nowhere until the page is restored or a person picks another place.

## Steps

1. **Must:** when a method is first used, its steps come from its parts, in code or ref order (natural sort). Its parts are items linked to it with "is part of", or that it "contains". If it has none, they come from a numbered (`1.`, `1)`) or bulleted (`-`, `*`, `•`) list in its note. If it has neither, it starts with no steps.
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
| `get_methods` | Each method's name, kind, role, where it applies, progress and steps (number, text, state, evidence, confirmed). With a page, only what applies there. | No page has that name. |
| `use_method` | Starts using an existing item as a method; marked added by Claude. With a page, only for that page and its sub-pages. | The item does not exist, is not a method kind, or is already in use there. |
| `draft_steps` | Drafts steps for a method in use that has none, as Claude's. It sees a change saved just before, even before the page redraws. | The method already has steps (the person edits them). |
| `record_step` | Sets a step to done, open or not applicable, with evidence, as Claude's and not checked. | Done without evidence; the step was confirmed by a person. |

When a method is in use in several places, `draft_steps` and `record_step` need the page. The nearest use wins: that page, then the pages above it, then the whole workspace.

**Must:** Claude cannot confirm a step. The save check refuses any write by someone other than the person that confirms a step not already confirmed. It says "Only a person can confirm a step.", whatever route the write takes.

## Planned

- Link a step's evidence to items and sources by picker, not only text.
- A board badge on a method's parts showing done and confirmed.
