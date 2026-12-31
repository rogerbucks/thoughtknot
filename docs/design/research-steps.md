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
| **Thesis** | [An idea put forth for discussion or proof](https://www.merriam-webster.com/dictionary/thesis) | New kind of note. It rests on findings or hypotheses |

A decision comes after the thesis and rests on it. Assumption, limitation and method are labels or lines on these notes, not
kinds of their own. Literature review, replication and peer review are for later.

## What a new user sees _(Proposed)_

A new hypothesis shows its statement and two buttons: **Add evidence for** and **Add evidence against**. The rest appears when it
is needed: likelihood once there is evidence, and "Settle this" once testing has started.

## Lines and states _(Proposed)_

| | Lines | States |
|---|---|---|
| Hypothesis | Statement, what would refute it, likelihood, confidence, rationale | Untested, Testing, then Supported, Refuted or Inconclusive |
| Finding | What was seen, its evidence, its limitations | Not checked, Checked, Withdrawn |
| Thesis | Statement, what it rests on, likelihood, confidence, rationale | Draft, Held, Withdrawn |

| From | To | By | What is kept |
|---|---|---|---|
| Untested | Testing | The user, or the app when the first evidence is added | "What would refute it", dated |
| Testing | Supported, Refuted or Inconclusive | The user, with a reason | The evidence on both sides |
| Any settled state | Testing | The user | The earlier result and its reason |
| Not checked or Checked | Withdrawn | The user, with a reason | The finding and its evidence |
| Draft | Held | The user | A baseline |
| Held | Withdrawn | The user, with a reason | The last baseline and the evidence against it |

- **Revising** makes a new Draft linked to the older version. The older one stays Held until the new one is, and is then Withdrawn.
- A thesis rests on findings or hypotheses. A finding can rest on a hypothesis.
- The app never says "proved" or "disproved", because
  [science neither proves nor disproves](https://undsci.berkeley.edu/understanding-science-101/the-core-of-science-relating-evidence-and-ideas/).
- A later change to "What would refute it" is shown. This is the idea behind [preregistration](https://cos.io/initiatives/prereg).

### Two marks beside the state

| Mark | Means | Clears when |
|---|---|---|
| **Challenged** | It has an open challenge | The user answers the last one |
| **Recheck** | Something that it rests on was refuted, inconclusive, revised, withdrawn or challenged | The user keeps, revises or withdraws it, or the cause clears |

- Recheck goes all the way up, theses and decisions included. So a held thesis can't rest quietly on a refuted hypothesis.
- A decision is never edited by this.
- **Loops:** the user can't make a note rest on itself, and is told why. An assistant is checked against research links only, so a
  refusal never gives away a private note. A loop that arrives another way, such as a restore, is shown to the user, and every
  calculation stops at it.

## Likelihood, confidence and rationale _(Proposed)_

| | It answers | Set by |
|---|---|---|
| **Likelihood** | How likely is it that this statement is true? | The user. An assistant may suggest one |
| **Confidence** | How good is the evidence behind that? | The app: low, medium or high, as in #3457 |
| **Rationale** | Why, and what would move it? | The user, or an assistant's draft that the user accepts |

| Very unlikely | Unlikely | About even | Likely | Very likely |
|---|---|---|---|---|
| Under 20% | 20% to under 45% | 45% to 55% | Over 55% to 80% | Over 80% |

- The ranges follow [ICD 203](https://archive.dni.gov/files/documents/ICD/ICD-203.pdf), with the two narrowest bands at each end
  joined. It says not to combine the two ideas in one sentence, so they show as two labels.
- A likelihood needs a rationale. "Not judged yet" is always allowed. Once a hypothesis is settled, the last one is in History only.
- New evidence never moves a likelihood by itself. Each change keeps the older one, its date and its reason. Tidying the history
  never merges these changes, or changes to "What would refute it".
- Confidence follows the weakest part that matters.
- Risks already have a likelihood of low, medium or high. The two are not mixed in one list or filter.

## Fact checking _(Proposed)_

1. Split the note into single statements, in its exact words.
2. Look for evidence for and against each one. Looking only for support is not a check.
3. Tag each one Confirmed, Estimate, Unknown or Blocked, as in #3457. Confirmed needs the exact words in a saved source. A source that
   an assistant saved counts only after the user has checked it.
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

### A challenge is its own record

- It holds the words that contradict, their source, the statement that they challenge, the answer, the reason, and when to look
  again. **It outlives its link and its note.** Deleting either, or changing the link, never closes it.
- Only the user closes, parks or answers one. The Bin says "This is evidence against ..." before it is emptied.
- An answered or parked challenge opens again when its evidence changes, when the challenged statement changes, or when a new
  decision rests on the note.
- New evidence *for* a refuted hypothesis is raised in the same way.

### Copying, exporting and publishing

Links and older versions stay behind when a note is copied to another workspace. Before a copy, an export or a publish, the app tells
the user which evidence against it is left out, on the user's own screen. A copied thesis starts as a Draft.

### What the code does today (31 December 2026)

`web/mm-review-scoring.js` takes 25 points off the note under review when it contradicts a trusted note. The trusted note gets no
mark until the other one is trusted too. So a disagreement counts against the note that disagrees. **Fix in Ship 5:** mark
both notes, and lower neither until the disagreement is checked. The screens have no button that makes a `contradicts` link.

## Assistants

| An assistant may | It may not |
|---|---|
| Suggest a hypothesis, finding, link, state, likelihood or rationale | Set any of them, or change "What would refute it" |
| Raise a challenge | Clear, park, answer or delete one |
| Say what evidence is missing | Work out or set confidence |

- **Protected parts:** state, likelihood, accepted rationale and "What would refute it". The one save rule of #3457 refuses a change or
  a removal by anyone but the user, on every route. A suggestion is stored apart from them.
- **Until the user has looked,** an assistant's challenge reads "Challenge to check". It shows on that note and in Review only. It moves
  no confidence and causes no Recheck.
- Each connection has a limit on open challenges, so that one bad source can't mark a whole workspace.

## Private notes

A private note can challenge a research note. Only the signed-in browser shows it. The Antigravity pane counts as an assistant here,
as in [workspaces.md](workspaces.md).

- **Everything about it is saved in the private vault:** the challenge, its answer, its reminder, and any change of state,
  likelihood or rationale that the user makes for a private reason. The app asks "Is the reason private?" when a private challenge is
  open. The browser lays these over the research note.
- **The research note doesn't change at all:** not its row, version number, date, history or baselines. So an assistant, an export, a
  log or a site has nothing to filter, and nothing that hints at a gap.
- Marks and confidence are worked out twice: with private notes for the user's screen, and from research notes alone for everything
  else.
- A link can't cross the two databases. It is stored as the one-way `external_ref` that exists today, inside the private vault. It
  needs more parts: supports or contradicts, and the reason.
- If the research note is gone, the private side says "The note this was about is gone", to the user only.
- After a restore, and at each unlock, the app compares the two sides and shows the user what no longer matches. It drops nothing.
- While private notes are locked, the browser always says "Private notes are locked and not counted", whether or not any apply.

## The switch for each workspace _(Proposed)_

"Research steps" is one setting of a [workspace](workspaces.md#workflow-for-each-workspace-proposed), beside the one for when changes
are used. They are separate: one is about approval, the other about the stages of thinking.

- It is off to start. With it on, Add offers the words, and one view shows the steps from question to thesis.
- The steps guide and never block. Any note can be written without them, and joined to them later.
- Turning it off hides the kinds, the states, likelihood and the view. It deletes and changes nothing.
- **Challenged and Recheck always show, on or off.** They belong to Review, and hiding a warning would be a fault.
- Only the signed-in browser can change it.

## Open points

- Whether the kinds and their lines fit as kinds of note with fields (#3346). Prefer that. A challenge needs a record of its own, so
  a database update is likely.
- How levels of trust for assistants change what each may do, once they are agreed.

## The review of this page

A separate reviewer read the page, its sibling designs and the code on 31 December 2026, for privacy, data safety, states, first use
and conflicts. It failed on all five at first, with five serious faults and seven smaller ones. This version answers all twelve. It
is read again before the build starts, once Review (#3457) is built. "Done when" is in #3573.
