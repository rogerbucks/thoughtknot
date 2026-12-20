---
covers: "Missing terms, one word with two meanings, hidden synonyms and growing Other buckets; a score per vocabulary; fixes proposed, applied only by Confirm."
---

# Vocabulary health check

The owner asked on 20 Dec 2026 how vocabularies limit an organisation, and approved a health check that finds the gaps. It looks at the vocabularies a workspace reads (spec/17) and at how the workspace uses them.

## What it finds

| Signal | Finding | Suggested fix |
| --- | --- | --- |
| Missing terms | A term item in the workspace that no vocabulary it reads has (by name or other name, ignoring case), and not linked to a concept with Means. | Add the term to the home vocabulary. |
| Missing terms | An acronym (2 to 6 capitals) used in two or more of the workspace's items, questions or board notes that no vocabulary defines, and that is not part of a document's or framework's name or code. | Add the term. |
| Missing terms | A concept with no definition. | Define it. |
| Missing terms | A workspace that reads no vocabulary at all. | Pick a home vocabulary. |
| One word, two meanings | Two or more concepts in one vocabulary that share a word, unless each has its own qualifier. | Qualify each, or merge them. |
| One word, two meanings | Two concepts in different vocabularies the workspace reads that share a word, with no crosswalk link yet (spec/17 "not reviewed"). | Check the Crosswalk. |
| Hidden synonyms | Two concepts in one vocabulary whose names differ only in case, hyphens or a plural ending. | Merge them. |
| Hidden synonyms | Two concepts in one vocabulary, sharing no word, whose definitions share at least 60% of their content words (each has at least four). | Merge them, or add another name. |
| Hidden synonyms | Two or more workspace items that mean the same concept (Means) under different names. | Use one name. |
| Growing "Other" buckets | A catch-all value (Other, Misc, General, Unknown, Unclassified, None, TBD, Various and the like) that holds at least 3 items and at least a quarter of the values of a choice field or a text property, per kind. It is marked growing when its share among items made in the last 30 days is higher than among older ones. | Move some of its items to a new choice. |

## Scores

- Each finding costs points:
  - a missing term 3, a missing definition 2;
  - one word with two meanings in one vocabulary 8, an unreviewed shared word 4 to each side;
  - a hidden synonym 5, an Other bucket 10.
- A vocabulary's score is 100 less the cost of its findings, never below 0. Missing terms and Other buckets count against the home vocabulary.
- The workspace's score is 100 less the cost of every finding.
- 90 and over is healthy, 70 to 89 is watch, under 70 needs work.
- A dismissed finding is hidden and does not count. Show dismissed brings them all back.

## Fixes are proposals

- A fix is a proposal saved on the workspace (`topic.vhealth.fixes`), marked not checked, with who proposed it (`claude`, `check` or `you`) and why.
- Nothing changes until a person presses Confirm (spec/01 principle 2). Reject removes a proposal and changes nothing.
- Fix types:
  - `add_concept` adds a term to the home vocabulary, with an optional qualifier and definition.
  - `add_aka`, `define` and `qualify` change one concept.
  - `merge` joins two concepts in one vocabulary.
  - `split_other` gives named items a new choice. The choice is added to the field, which holds at most 12.
- A proposal is checked when it is made. Its concepts and items must exist, and a merge stays inside one vocabulary. A new choice cannot itself be a catch-all. A repeat of a waiting proposal is skipped.
- Confirm checks again, then writes through `runOps` with one Undo (spec/12 integrity rule 2), so a cut-off change is rolled back at start-up.
- A merge moves the dropped concept's names into the kept concept's other names. It moves its links and the items that mean it, then deletes it. A link that would repeat one already there is removed.
- A new definition on an official concept drops it back to not checked. Someone else's definition is still a quote of at most 400 characters (spec/17).
- A concept Claude proposed is saved with `by: claude` and not checked, so its owner still confirms the concept itself.
- Vocabulary roles hold (spec/17): a viewer's Confirm is refused with who to ask.
- Applied fixes are listed on the panel with who proposed them and the date (`topic.vhealth.applied`, the last 100).

## Claude

- `get_vocabulary_health` returns the scores, the findings and the proposals waiting.
- `propose_vocabulary_fix` saves up to 20 proposals; those it cannot check are refused with the reason.
- Ask Claude for fixes, on the panel, sends the check to Claude and saves its answer the same way. It uses no web search, so no outside service (spec/12 security 10).
- A Claude write to `topic.vhealth` may only add its own not-checked proposals. Confirming, rejecting, dismissing or editing the record of applied fixes is refused in the save check (`guardWrite`).

## Where to see it

- Vocabulary health, on Master data next to Vocabularies, with the workspace's score, and in the Library.
- The panel shows the scores per vocabulary and the proposals with Confirm and Reject. It lists each signal's findings, at most 40 each, with Suggest fix, Crosswalk or Dismiss, and the applied fixes.

## Not built yet

The backlog's other signals: overcrowded or empty categories, overused "related" links, low crosswalk coverage of a reference standard, and searches that find nothing.

## Standards that apply

- W3C SKOS: prefLabel and altLabel (merge and other names), definition, and the integrity rule that a concept has at most one preferred label per language.
- ISO 704 and ISO 1087: one concept, many designations; a homonym is two concepts, told apart by a qualifier.
- ISO 25964-1 (thesauri): equivalence relationships replace hidden synonyms.
