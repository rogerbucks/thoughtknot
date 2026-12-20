# Lessons from the earlier ThoughtKnot

This app now carries the ThoughtKnot name. The earlier
[ThoughtKnot](https://github.com/rogerbucks/thoughtknot) was a text-first graph editor: an Obsidian
plugin, desktop and VS Code hosts, and a graph format library in JavaScript and Python. This page
lists what that project learned that this app should keep. Each lesson names where it lands here.
None of it is built yet unless it says so.

## Lessons that fit work already planned

| Lesson from ThoughtKnot | Why it matters | Lands in |
| --- | --- | --- |
| **Presets are named by need, never by diagnosis.** Every display choice saves on its own, and a named preset bundles them. WCAG 2.2 AA is the floor, and the device's own settings win | It is the right shape for user settings: small choices, saved one by one, with presets on top | Settings |
| **Never disorient the user.** Whatever the view, the person always knows where they are, what moved and how to go back | Matches the always-on tree and back and forward. Settings changes must not move the page | Navigation, Settings |
| **Every connected source cites back.** A connector turns one place into statements, each with where it came from. A join keeps disagreements visible instead of picking a winner | Data sources become the foundation of a workspace, so each item needs its origin | Data sources, stream O |
| **A board becomes data by proposal.** Select board items, then "make items": notes become things, connectors become links, frames become groups. It is shown as a proposal first | Fits the rule that only a person's Confirm makes anything official | Board |
| **Brainstorm keys.** Type to capture, Enter for the next idea, Tab for a child | Fast capture without the mouse | Board, inline editing |
| **A rule is a saved, checked query** that can give a number, a look or evidence for an intent. An AI never sits inside a rule | Formatting by rule and calculated values with no hidden AI | Rules |
| **A picture for readers.** Keep a plain picture beside each published view, so readers without the app still see it | Fits public snapshots kept apart from private data | Export, publishing |
| **Swaps are opt-in and never silent.** The old place is never deleted | Applies to storage moves and workspace merges | Storage, split and merge |

## AI lessons from its risk register

These were open risks in ThoughtKnot. This app should not repeat them.

- **Structured answers.** Ask Claude for tool calls or strict JSON, never free text parsed by slicing.
- **A cost ceiling.** Cap tokens and calls per action, and show usage.
- **An eval set.** Keep a small set of test questions, so a model change can be judged safe.
- **Guard what Claude reads,** not only what the screen shows: private parts stay out of prompts
  unless the person allows it.
- **One-shot backup.** A single export of everything, across workspaces.

## Ethos worth adopting

ThoughtKnot kept its principles as data and checked the ones it could. The ones that fit here:
plain words, the person decides, checked not promised, never disorient, change the setting not the
person, guard attention and never harvest it, work lands where it lives, honest not agreeable.

## Process lessons

- **Requirements and risks as data,** with the readable pages generated from them, so they cannot drift.
- **Measure before deciding.** Layout and scale choices were made on measured numbers, with the
  scripts kept so anyone can rerun them.
- **Layout: fast first, better in front of you.** Show a quick layout at once, then improve it in place.
