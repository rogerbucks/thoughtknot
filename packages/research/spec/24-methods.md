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
3. Each step is open, done or not applicable. Its evidence is words, things picked from the workspace, or both. Progress shows done of total (not-applicable steps left out), how many are confirmed, and how many are not applicable.
4. **Must:** a done step shows **Not checked** (or **Claude: not checked** when Claude recorded it) and a **Confirm** button. Confirm records who and when. Moving a step away from done clears its confirmation.
5. A workspace uses at most 20 methods, each with at most 60 steps.
6. **Stop using** asks first, removes the method and its steps from this workspace, keeps the item, and offers Undo.
7. Right-click (or long-press) an item that is a method and not yet in use: **Use as a method in this research**.

## Evidence

1. **Pick evidence** on a step opens a search over the workspace's items, sources, notes and answered questions.
2. Likely matches come first, and say which words they share with the step. Everything else follows. A step's own part is not offered.
3. A press adds a thing at once, and a second press takes it off. The list stays open, as a step often has several. A step has at most 20.
4. Each picked thing shows on the step. A press opens it. Taking one off has Undo.
5. A renamed thing shows its new name. A deleted one stays, and says it was deleted.
6. They are kept on the step as `refs`: `item:`, `source:`, `note:` or `question:` and the id.

## On the canvas

1. An item that is a method's part carries a mark once its step is done: **Done, not confirmed**, or **Confirmed** after a person's Confirm.
2. An open step has no mark. A part of two methods is marked only when both say it is done.
3. The method's own box says how many of its steps are done.
4. On a page, only the methods that apply there count. Elsewhere, only those for the whole workspace count.
5. Resting on a mark says which method it is. Right-click (or long-press) a part: **See its step in Methods**.
6. The mark is worked out as the box is drawn, and never saved.

## Claude

Claude reads the methods with `get_methods` before research and is told to follow their steps and check findings against their criteria.

| Tool | What it does | Refused when |
| --- | --- | --- |
| `get_methods` | Each method's name, kind, role, where it applies, progress and steps (number, text, state, evidence, confirmed). With a page, only what applies there. | No page has that name. |
| `use_method` | Starts using an existing item as a method; marked added by Claude. With a page, only for that page and its sub-pages. | The item does not exist, is not a method kind, or is already in use there. |
| `draft_steps` | Drafts steps for a method in use that has none, as Claude's. It sees a change saved just before, even before the page redraws. | The method already has steps (the person edits them). |
| `record_step` | Sets a step to done, open or not applicable, with evidence in words or named items, sources and notes, as Claude's and not checked. | Done without evidence; evidence that is not here, or a name that fits two things; the step was confirmed by a person. |

When a method is in use in several places, `draft_steps` and `record_step` need the page. The nearest use wins: that page, then the pages above it, then the whole workspace.

**Must:** Claude cannot confirm a step. The save check refuses any write by someone other than the person that confirms a step not already confirmed. It says "Only a person can confirm a step.", whatever route the write takes.
