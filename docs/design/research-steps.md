---
title: 'Research steps: from question to thesis'
status: agreed with Roger on 31 December 2026 as Ship 11, now Ship 4. The parts marked Proposed are open. Being built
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
| All of it is Ship 4, which was Ship 11 before 1 January 2027 | Roger |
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

**Planned right after these steps: the discussion paper (#3855).** Roger asked for it on 1 January 2027. A thesis argues one position. A
discussion paper weighs several options before a decision, and keeps the ones that were turned down with their reasons. It can also
be used outside research, so it has to work with the steps switched off. Each one has an adversarial review (Roger). Its points are
challenges as on this page, shown as comments, so that there is only one kind of challenge.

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

- **Revising** makes a new Draft linked to the older version. It starts with the words, and with the user's own evidence for and
  against and their own reasons. What an assistant added stays with the older one. The older one stays Held until the new one is, and is then Withdrawn.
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
- A likelihood needs a rationale. "Not judged yet" is always allowed. Once it is settled, the last one is under Earlier and in History.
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

A disagreement marks both notes in the Review list and lowers neither (step 1, Ship 2). A note that the user trusts is listed there with
what disagrees with it, and its check and score stay. The screens have no button that makes a `contradicts` link.

## Assistants

| An assistant may | It may not |
|---|---|
| Suggest a hypothesis, finding, link, state, likelihood or rationale | Set any of them, or change "What would refute it" |
| Raise a challenge | Clear, park, answer or delete one |
| Say what evidence is missing | Work out or set confidence |

- **Protected parts:** state, likelihood, accepted rationale and "What would refute it". A change or a removal by anyone but the user is
  refused, on every route. A suggestion is stored apart from them.
- **Until the user has looked,** an assistant's challenge reads "Challenge to check". It shows on that note and in Review only. It moves
  no confidence and causes no Recheck.
- Each connection has a limit on open challenges, so that one bad source can't mark a whole workspace.

## Private notes

A private note can challenge a research note. Only the signed-in browser shows it. The Antigravity pane counts as an assistant here,
as in [workspaces.md](workspaces.md).

- **Everything about it is saved in the private vault:** the challenge, its answer, its reminder, and any change of state,
  likelihood or rationale that the user makes for a private reason. The app asks "Is the reason private?" when a private challenge is
  open. The browser lays these over the research note.
- Hold, Mark as checked, Revise and Open it again save in Research without that question. The app says there that
  assistants can read the research note.
- **The research note doesn't change at all:** not its row, version number, date, history or baselines. So an assistant, an export, a
  log or a site has nothing to filter, and nothing that hints at a gap.
- Marks and confidence are worked out twice: with private notes for the user's screen, and from research notes alone for everything
  else.
- A link can't cross the two databases. It is stored as the one-way `external_ref` that exists today, inside the private vault. It
  needs more parts: supports or contradicts, and the reason.
- If the research note is gone, the private side says "The note this was about is gone", to the user only.
- After a restore, and at each unlock, the app compares the two sides and shows the user what no longer matches. It drops nothing.
- While private notes are locked, the browser always says "Private notes are locked and not counted", whether or not any apply.
- In the app beside an assistant it says "Private notes are not counted here", always.
- What rests on a research note that a private one speaks against is to be looked at again too. That is answered in Private, apart from
  what research notes say, and waits in the review of Private.
- Nothing private is ever in a copy to another workspace. Before one, the app says how many notes that speak against it stay behind,
  counted from research notes alone.

## The switch for each workspace _(Proposed)_

"Research steps" is one setting of a [workspace](workspaces.md#workflow-for-each-workspace-proposed), beside the one for when changes
are used. They are separate: one is about approval, the other about the stages of thinking.

- It is off to start. With it on, Add offers the words, and one view shows the steps. It opens from the Search window as
  "Research steps": theses, then findings, then hypotheses, and what rests on something that failed. A press opens the note.
- The steps guide and never block. Any note can be written without them, and joined to them later.
- Turning it off hides the kinds, the states and likelihood, and the view then only says that the steps are off. It deletes
  and changes nothing.
- **Challenged and Recheck always show, on or off.** They belong to Review, and hiding a warning would be a fault.
- Only the signed-in browser can change it.

## How it is built _(Proposed, 1 January 2027)_

Review and History are built now, so this says what each part rests on. **No database update is needed.** An older version of the
app can still open the notes.

| Part | Where it is kept | Why there |
|---|---|---|
| The step of a note, its lines, likelihood, rationale and result | `research` in the content of the note, as `reasons` is | It has the same history, baseline, privacy, copy and Undo as its note. A note becomes a hypothesis without changing its kind, and is still a note with the switch off |
| The statement | The title of the note | One place to edit it, and every list shows it |
| Supports, contradicts, rests on | A link (`edges`), from the evidence to the statement, or from what rests to what it rests on, with `why` | Links have trust, history and the Bin already |
| A challenge, and each answer to it | Entries in the change log under `challenges`, as decisions in Review are | It outlives its link and its note, and nothing can edit it afterwards. The newest entry says how it stands |
| The switch | `vault_meta`, beside the workflow, with its changes in History | Every program that opens the workspace follows it |
| Untested and Testing, Challenged, Recheck, confidence | Nowhere. Worked out when they are shown | They can't go out of date, and an assistant can't set them |

### Who counts as the user

Only the signed-in browser. The window beside an assistant counts as an assistant here, because the app can't tell which of the two
did it. So this is stricter than the rule for baselines, and it is used for the protected parts, the answers to a challenge and the
switch. It goes by who is writing (`whoWrites()`), never by what the saved row says of its writer.

### Rules that keep it safe

- **The protected part is put back, then checked.** When an assistant saves a whole note without `research`, the save routes put it back
  before the change is logged. A trigger on the table of notes is the last check, for new notes too: a save by anyone else that would
  add, change or remove the part is refused.
- **The statement is stored with each result.** The title is open to assistants. When it no longer says what the user judged, the note
  says "The statement changed since", asks for a Recheck, and does not show the older result as today's.
- **A likelihood is one value with its rationale and date,** and so are a result and "What would refute it". So Undo takes all of it back or none.
- **Links have the same guard.** Only the user changes or removes a supports, contradicts or rests-on link that they made or accepted. One
  by an assistant counts for nothing until the user has looked. Anyone may still delete a note, and its links go with it. A note that is deleted does not clear the Recheck that it caused.
- **A challenge is opened by the link itself,** in the same step, by a trigger on the table of links. So no route can forget it. Links from
  before get theirs when the user turns the steps on. Until then there are none.
- **Only an entry by the user says how a challenge stands.** One by an assistant can open a new challenge and do nothing else.
- **The user who takes the link itself away has looked at the challenge,** so that closes it. Deleting a note never does.
- **Settling or withdrawing a note with a reason** answers what was open on it, because both sides were on the screen. The answer goes with the
  result: once Undo takes that back, the challenge is open again. A reason taken over from an assistant's suggestion answers
  nothing: the user didn't write it, and a challenge may be newer than it.
- **"Keep it" is an entry too,** with the note, the cause and the version of the cause. Recheck shows while a cause has none.
- **Assistants never read the entries.** They are left out of every list of changes, search and the log. The screen gets them from routes for the
  user only. An assistant can see that a note is challenged only through research links that it may read.
- **A copy starts again.** In another workspace a thesis is a Draft and a hypothesis is Untested, without likelihood or result, also inside dated
  copies.
- **`research` is no evidence.** Like `reasons`, it is left out of the words of a source and of search, and a text in it that names a hidden note
  goes as a whole.
- **Suggestions have their own place,** `research_suggested` in the content. Accepting one writes `research`, as the user. It holds a step,
  what would refute it, a result, a likelihood or what evidence is missing, and the user takes or drops each part. A new
  one needs the steps on, and a part that does not fit the step is refused when taken. At most 50
  notes can hold one at a time. That limit is for the workspace, not yet for each connection.
- **An older version has no guard.** So the app looks in the log for who wrote the part. When that was not the user, it is shown as a suggestion.
- **Tidying the log** never merges an entry that changes `research`. Emptying the Bin leaves challenges, until the challenged note itself is emptied out of it.
- **Parked until an event** waits for one of two things that the app can see: the note is used in a new decision, or the evidence changes.
- **Private:** the same entries and the same part, in the private vault, on a stand-in for the research note. They are laid over it in the
  signed-in browser only.

### The order

Each part is a pull request of its own. The switch reached Settings with part 7, once the steps worked as a whole.

| Part | Holds |
|---|---|
| 1 | The switch, the `research` part, its guard, and its states, without a screen |
| 2 | The guard on links. Supports, contradicts and rests on: made from a note with a reason, and shown on both notes |
| 3 | The steps on a note: what it is, its lines, and "Settle this" |
| 4 | Likelihood, confidence and rationale, with each older one in History |
| 5 | Challenges: Challenged and Recheck, the four tests, and the screen with both sides |
| 6 | Private challenges, and what is left out of a copy, an export or a site |
| 7 | What an assistant may suggest, the view of the steps, and the switch in Settings |

## Open points

- How levels of trust for assistants change what each may do, once they are agreed.

## The review of this page

A separate reviewer read the page, its sibling designs and the code on 31 December 2026, for privacy, data safety, states, first use
and conflicts. It failed on all five at first, with five serious faults and seven smaller ones. This version answers all twelve. It
was read again on 1 January 2027, against the code with Review in it. That gave twelve more points, all about the build, and "Rules that
keep it safe" answers them. "Done when" is in #3573.
