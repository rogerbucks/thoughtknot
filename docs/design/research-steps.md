---
title: 'Research steps: from question to thesis'
status: agreed with Roger on 31 December 2026 as Ship 11. The parts marked Proposed are open. Not built
issue: '#3573, #3457, #3509, #3553'
scope: the research words, their states, likelihood, confidence and rationale, evidence that contradicts, assistants, privacy, and the switch for each workspace
---

# Research steps: from question to thesis

A position can be traced back to its evidence, and evidence against it is never lost or quietly ignored. For when it ships,
see the [roadmap](roadmap.md).

## Decisions

| Decision | By |
|---|---|
| Use the standard research words | Roger |
| Include confidence, how likely a statement is to be supported or refuted, and the rationale | Roger |
| All of it is Ship 11 | Roger |
| Everything marked _Proposed_ below | Claude. Roger tries it in 🟠 TEST |

## The words

| Word | Meaning | In ThoughtKnot |
|---|---|---|
| **Question** | [What guides the research](https://openbook.ums.edu.my/researchmethodology/back-matter/glossary/) | Exists (`questions`). Its answer is the conclusion |
| **Hypothesis** | [Proposed so that it can be tested](https://www.merriam-webster.com/dictionary/hypothesis) | New kind of note |
| **Evidence** | What supports or contradicts a statement | A link, `supports` or `contradicts`, with a reason |
| **Finding** | What the evidence showed | New kind of note |
| **Thesis** | [An idea put forth for discussion or proof](https://www.merriam-webster.com/dictionary/thesis) | New kind of note. It rests on findings |

A decision comes after the thesis and rests on it. Assumption, limitation and method are labels or lines on these notes, not
kinds of their own. Literature review, replication and peer review are for later.

## Lines and states _(Proposed)_

| | Lines | States |
|---|---|---|
| Hypothesis | Statement, what would refute it, likelihood, confidence, rationale | Untested, Testing, then Supported, Refuted or Inconclusive |
| Finding | What was seen, its evidence, its limitations | Not checked, Checked |
| Thesis | Statement, the findings it rests on, likelihood, confidence, rationale | Draft, Held, Revised, Withdrawn |

- **Challenged** is a mark beside the state, not a state. It is worked out from the open challenges, so it can't be left behind.
- The app never says "proved" or "disproved", because
  [science neither proves nor disproves](https://undsci.berkeley.edu/understanding-science-101/the-core-of-science-relating-evidence-and-ideas/).
- What would refute a hypothesis is dated when testing starts. A later change to it is shown. This is the idea behind
  [preregistration](https://cos.io/initiatives/prereg).
- A note can't rest on itself, directly or through other notes. The app refuses the link and says why.

## Likelihood, confidence and rationale _(Proposed)_

| | It answers | Set by |
|---|---|---|
| **Likelihood** | How likely is it to be supported or refuted? | The user. An assistant may suggest one |
| **Confidence** | How good is the evidence behind that? | The app: low, medium or high, as in #3457 |
| **Rationale** | Why, and what would move it? | The user, or an assistant's draft that the user accepts |

| Very unlikely | Unlikely | About even | Likely | Very likely |
|---|---|---|---|---|
| Under 20% | 20 to 45% | 45 to 55% | 55 to 80% | Over 80% |

- The ranges follow [ICD 203](https://archive.dni.gov/files/documents/ICD/ICD-203.pdf), with the two narrowest bands at each end
  joined. It says not to combine the two ideas in one sentence, so they show as two labels.
- A likelihood needs a rationale. "Not judged yet" is always allowed.
- New evidence never moves a likelihood by itself. Each change keeps the older one, its date and its reason in History.
- Confidence follows the weakest finding that matters.

## Fact checking _(Proposed)_

1. Split the note into single statements, in its exact words.
2. Look for evidence for and against each one. Looking only for support is not a check.
3. Tag each one Confirmed, Estimate, Unknown or Blocked, as in #3457. Confirmed needs the exact words in a saved source.
4. The app works out confidence. The user settles the hypothesis.

## Evidence that contradicts _(Proposed)_

```text
a note contradicts --> marked Challenged --> could it change a decision?
                                               | yes              | no
                                          the user decides     parked, with a time
                                               |               or event to look again
                         keep it, and say why  |  revise it  |  refute or withdraw it
```

- "Could it change a decision?" uses four tests: it flips the decision, it changes the rough size, it is hard to undo, or other
  things depend on it. Any one is enough.
- Both sides show on one screen. The strongest evidence against comes first.
- The mark shows wherever the challenged note is used. A decision that rests on it says "Recheck", and is never edited.
- A refuted or withdrawn note is not deleted. It keeps its last baseline, the evidence against it, and the reason.
- An answered challenge comes back only if its evidence changes.

### What the code does today (31 December 2026)

`web/mm-review-scoring.js` takes 25 points off the note under review when it contradicts a trusted note. The trusted note gets no
mark until the other one is trusted too. So a disagreement counts against the note that disagrees. **Fix in Ship 5:** mark
both notes, and lower neither until the disagreement is checked. The screens have no button that makes a `contradicts` link.

## Assistants and privacy

| An assistant may | It may not |
|---|---|
| Suggest a hypothesis, finding, link, likelihood or rationale | Set a likelihood, or settle a hypothesis |
| Raise a challenge. It reads "Challenge to check" until its words are found in a saved source | Clear, park or answer a challenge |
| Say what evidence is missing | Work out or set confidence |

- **Private notes:** when a private note contradicts a research note, only the user sees it. The mark, the count, the confidence
  and any "Recheck" that come from it are left out of every assistant tool, export, log and published site. An assistant isn't
  told that anything is missing.
- So confidence and marks are worked out twice, once for the user and once from research notes alone. The second is the only one
  that leaves the app.
- A link from a private note is stored in the private vault, never beside the research note.
- A state, likelihood or rationale that the user changes because of a private note could give it away. The app asks whether the
  reason is private. If so, assistants keep seeing the earlier version, or nothing if the user prefers.

## The switch for each workspace _(Proposed)_

"Research steps" is one setting of a [workspace](workspaces.md#workflow-for-each-workspace-proposed), beside the one for when changes
are used. They are separate: one is about approval, the other about the stages of thinking.

- It is off to start. With it on, Add offers the words, and one view shows the steps from question to thesis.
- The steps guide and never block. Any note can be written without them, and joined to them later.
- Turning it off hides the steps. It deletes and changes nothing.

## Open points

- Whether the kinds need new storage or fit as kinds of note with fields (#3346). Prefer fields, so no database update is needed.
- Whether a challenge is kept on the link or as its own record. It must hold the answer, the reason and when to look again.
- How levels of trust for assistants change the table above, once they are agreed.

## Checks before it is built

An adversarial review of this page: data safety, privacy and security, state machine, UX, and first-time user. "Done when" is
in #3573.
