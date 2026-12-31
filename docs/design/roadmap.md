---
title: 'Roadmap: what each ship holds'
status: agreed with Roger on 31 December 2026. Dates are estimates
issue: '#3337, #3345, #3346, #3457'
scope: which ship each agreed piece of work is in. How each piece works is in its own issue or page
---

# Roadmap

This is the one place for the order of work. Other pages and issues say how a thing works, and link here for when. If a
date or a ship elsewhere differs, this page wins.

- Every ship reaches 🟠 TEST first, with made-up notes. The dates below are for TEST, 6 PM Brisbane time.
- 🟢 PROD comes later, and only when Roger says so. See [SHIPPING.md](../agents/SHIPPING.md).
- A ship leaves on time. What is late or unfinished goes into the next one.
- **Coding does not wait for Roger to approve a mock-up.** Roger reviews each ship in TEST, and what needs to change goes into
  the next one. A mock-up is an optional preview. Roger's OK is still needed before PROD, and before anything that can't be undone.

```text
Thu 31 Dec   1  Tables and maps            in TEST
Fri 1 Jan    2  Layouts and presenting
Sat 2 Jan    3  Writing, pens and media
Sun 3 Jan    4  Working storage and basic AI
Mon 4 Jan    5  Review and History
Tue 5 Jan    6  Movement, help, offline, reminders
Wed 6 Jan    7  Languages and finishing touches
Thu 7 Jan    8  Reliability
Fri 8 Jan    9  Data
Sat 9 Jan   10  Workspaces
Sun 10 Jan  11  Research steps
Mon 11 Jan  12  Website
```

| Ship | Holds |
|---|---|
| 1 | Fields and tables (#3346), search, editing in place, map and zoom |
| 2 | The first 12 layouts (#3488), and a layout that is picked saves at once (#3337), presenting, slides and export (#3337), the timeline (#3345), the ⌘K palette (#3425), search in a note, note themes (#3380, part 5), the format painter, Accessibility view and text size (#3475), drawings that stay with their items, a problem log (#3533) |
| 3 | Typing (#3451), to-dos (#3452), comments (#3453), right to left (#3454), Canvas and Document (#3337), pens and chalk (#3495), storing photos, sound, video and files (#3503), language settings and what AI is told (#3467, #3469), "Check my app" (#3534), a calmer base look, with text size, corners, lettering and icons to choose (#3595), every note opens front and centre (#3675) |
| 4 | Working storage and basic AI. Several assistants on one note at the same time, with nothing lost (#3521). Baselines, Follows, Frozen, and a record of who changed what, and from which version (#3457). Loading a folder of notes and files, with a preview and one Undo (#3589). A practice restore on a copy (#3537). Backups that reach back a year (#3590). A health check after an install, which goes back a version if it fails (#3536). Built already, so they come along: typing dates and numbers the local way (#3468), footnotes (#3456), public security alerts that mention passwords (#3350), links to an exact spot in a note (#3506), and a new table in one step, for the user and for an assistant, also by pasting one from a spreadsheet (#3541) |
| 5 | Review and History (#3457): the review, a disagreement that marks both notes (#3573), one change at a time, the companion note, "What's changed since this was frozen", and links to a change or a baseline. **History** on every note, element, drawing and view: what changed, who, when and why, at any time (#3509). When two assistants change the same words, the user picks (#3521). Private notes open with only the recovery key, when the key file is lost (#3568) |
| 6 | The rest of placing things in the text (#3459), split, join, align and magnets for drawings, and tidy maps (#3337), size, turn and flip (#3455), Tidy (#3400). Animate and moving styles (#3402), Paint (#3401), the other 20 layouts, sound, dates and recording on the timeline (#3345). Tables with merged cells (#3456). First use and help (#3496), offline and saving (#3497), reminders and quiet time (#3498), less on screen (#3499) |
| 7 | Right-to-left menus (#3471), the first languages: Arabic, German, Japanese and Chinese, each checked by a fluent person (#3472), the rest of theming (#3380), merge shapes and pictures as textures (#3495), top-to-bottom writing (#3454) |
| 8 | Reliability: checks on a Mac and in Safari's engine (#3535), [saving a copy of everything](export-everything.md) as ordinary files (#3590), speed limits (#3538) |
| 9 | Data (#3542, [design](data-tables.md)): a container or a note holds tables and the links between them. Other notes use the set as a data source, or show it in their text. Every table, column and row that is added or removed is in History |
| 10 | Workspaces (#3553, [design](workspaces.md)): separate, walled-off groups for different purposes, each with research notes, private notes or both, and its own workflow. Screens call today's Area, or Workspace, a **Topic**. See [the words](ui-standard.md#2c-words-for-places). The user sets how far each AI is trusted, for each kind of work (#3584) |
| 11 | Research steps (#3573, [design](research-steps.md)): question, hypothesis, evidence, finding and thesis, with likelihood, confidence and rationale. Evidence that contradicts a note marks it Challenged and comes back to the user. A switch for each workspace |
| 12 | A read-only public website from chosen notes, first thoughtknot.app (#3561, [design](website.md)). Nothing goes online without Roger's yes |

There is no version number to wait for. The first aim is working storage and basic AI: assistants can find, read and add
research notes, the user sees who changed what and can undo it, and no assistant overwrites another.

## When real notes can go in

Estimates. Each step needs its ship in 🟢 PROD on Roger's OK, and a practice restore that passed (#3537).

| Notes | From about | After |
|---|---|---|
| Research notes and files | Wed 6 Jan | Ship 4 |
| Private notes. No cloud AI ever reads them | Fri 8 Jan | Ship 5 |
| Client and finance notes | Thu 14 Jan | Ship 10 |

## Later

No dates yet. Features keep shipping after Ship 12, at the same pace.

- Split view: two notes side by side, only when the user asks. Then tabs and up to four panes. Full docking is an idea to
  decide on after those (#3674)
- Automations: when this happens, do that, for example when a new email arrives. Simple rules first, then rules where a local AI
  suggests and the user checks (#3576)
- Conditional formatting: more ways to colour and mark items by what they hold (#3579)
- Linked data sources: a table that reads from a spreadsheet, a file or a web feed (#3580)
- A locked and an unlocked view: private notes stay locked, and research notes can still link to them. The link is kept only
  with the private notes, and shows once they are unlocked. It needs a security review before any code (#3581)
- A local AI that reads private notes, only while they are unlocked and once the user turns it on. It is tried on Roger's Mac
  first (#3584)
- One set of saving rules: the older save route moves into the rule layer, after Ship 7 (#3585)
- Splitting the largest screen files, once the main features are shipped and working (#3539)
- Governance and Finance as notes, built on Data. Each AI has its own setting for finances, and only the user changes
  it. The other `/app` screens follow, so that the browser has one front door, the main page (#3349)
- A smaller history (#3500)
- "Try a version" (#3457)
- Several people, each with their own sign-in, on the same base as several assistants (#3521)
- More for drawings: My shapes, linking from an arrow, searchable handwriting (#3501)
- English written from top to bottom (#3454)

## Waiting for Roger

Not decided. Build what does not depend on the answer, and keep the choice easy to change.

- The website's host, before anything goes online (#3561).
