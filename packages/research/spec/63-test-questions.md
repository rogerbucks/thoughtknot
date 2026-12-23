---
covers: "A few fixed questions for each workspace that check Claude's answers against its facts. They run only on request, and the page marks them by their words."
---

# Test questions

A workspace can keep a few questions with known answers. They show whether Claude answers from the workspace's own facts. They sit under the chat, in Ask Claude.

## The questions

- A workspace has at most 10, in `topic.tests`. Each has an id, the question `q`, and what a right answer must say.
- **Written by the person.** `must` holds one line for each thing the answer must say. `|` stands between two ways to say the same thing, such as `2024 | February 2024`.
- **From official facts.** One press adds up to five questions about the version, owner or code of official items, key items first. This asks Claude nothing. Such a question holds `ref` {item, field} and no answer of its own, so a new version is a new right answer.
- A question from a fact can only be marked while that item is official, true today and not held back from Obsidian. Otherwise it says so, and Run leaves it out.

## Running them

- They run only when the person presses Run, for all or for one. Opening the workspace or the view never runs them. The button says how many questions it will ask.
- Claude gets the chat's own instructions and only the tools that read, so a run changes nothing in the workspace. It makes no web search. It uses the default tier, because that costs less than the chat's.
- Two are asked at a time. Leaving the workspace ends the run, and the answers that came are kept.
- A question that got no answer keeps its earlier mark, and the message says why.
- Held names are masked in the question (spec/19).

## Marking

- The page marks the answer, not Claude. So marking costs nothing, and the same answer always gets the same mark.
- An answer passes when it says every line. Case, accents and bold marks are ignored. Only whole words count: "2.0" is not in "12.0" or "2.0.1". A version matches with or without its "v".
- `last` keeps the time, the mark, the answer and what was missing. The list shows Passed, Missed, Not run or Cannot be marked, with Claude's answer to open.
- The mark reads words, not meaning. An answer that says the right words in a wrong sentence still passes, so the answer is there to read.

## Integrity

- Only a person adds, changes or deletes a question. A write to `tests` by a tool or a sync is refused in the save check (spec/12), so Claude cannot set its own exam.
- Deleting one, or adding some from facts, has Undo. Changing a question clears its mark.

## Standards that apply

- No external standard covers these questions. Trust labels follow spec/03.
