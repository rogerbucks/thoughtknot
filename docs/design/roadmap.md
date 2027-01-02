---
title: 'Roadmap: what each ship holds'
status: agreed with Roger on 31 December 2026. Dates and ship numbers updated on 1 January 2027. Dates are estimates
issue: '#3337, #3345, #3346, #3457'
scope: which ship each agreed piece of work is in. How each piece works is in its own issue or page
---

# Roadmap

This is the one place for the order of work. Other pages and issues say how a thing works, and link here for when. If a
date or a ship elsewhere differs, this page wins.

- Every ship reaches 🟠 TEST first, with made-up notes. The dates below are for TEST, by 6 PM Brisbane time.
- 🟢 PROD comes later, and only when Roger says so. See [SHIPPING.md](../agents/SHIPPING.md).
- **Ships 1 to 4 are in 🟢 PROD,** Ship 4 since Sat 2 Jan. **Ship 5 is in 🟠 TEST.** What has merged when a ship is cut is in it. The
  rest goes into the next ship.
- **From Ship 3, only three kinds of fault hold PROD.** See [what holds PROD](../agents/SHIPPING.md#what-holds-prod).
- **Claude built Ships 4 and 5.** No full handover yet: Claude finishes the current work, and Finance goes to Sara once Ship 5 is done. See [ROLES.md](../agents/ROLES.md).
- **Coding does not wait for Roger to approve a mock-up.** Roger reviews each ship in TEST, and what needs to change goes into
  the next one. A mock-up is an optional preview. Roger's OK is still needed before PROD, and before anything that can't be undone.

```text
Thu 31 Dec   1  Tables and maps                       in PROD, with 3
Fri 1 Jan    2  Notes, storage, basic AI and Review   in PROD, with 3
Fri 1 Jan    3  Movement, languages, data             in PROD
Sat 2 Jan    4  Workspaces and research steps         in PROD
Sat 2 Jan    5  Side bar, saved views, fast canvas    in TEST
Later           Website and demo                      moved later by Roger
```

## Old and new ship numbers

Work went faster than planned, so on 1 January 2027 twelve ships became five. **Issues and notes written before then use the
old numbers.**

| New | Old | TEST |
|---|---|---|
| 1 | 1 | Since Thu 31 Dec |
| 2 | 2, 3, 4, 5, and the parts of 6 and 8 that were finished | Since Fri 1 Jan |
| 3 | The rest of 6, then 7 and 9. What is left of 8 is paused | Since Fri 1 Jan, and in PROD |
| 4 | 10 and 11 | Since Fri 1 Jan, and in PROD |
| 5 | New: what was finished after Ship 4 (#3851, #3841, #3962), and Strategy with the other main screens (#3930) | Sat 2 Jan |
| No number | 12, the website | No date. Roger moved the website later on 1 January |

## What each ship holds

**Ship 1.** Fields and tables (#3346), search, editing in place, map and zoom.

**Ship 2.** It reached PROD as part of Ship 3.

| Part | Holds |
|---|---|
| Notes | Typing (#3451), to-dos (#3452), comments (#3453), right to left, Canvas and Document (#3337), links to an exact spot (#3506), footnotes and tables with merged cells (#3456), a new table in one step (#3541), notes and tables shown in the text (#3459), every note opens front and centre (#3675) |
| Layouts and presenting | The first 12 layouts (#3488) and the other 20, presenting, slides and export (#3337), the timeline with sound, dates and recording (#3345) |
| Drawing | Pens and chalk (#3495), Tidy (#3400), fills and front to back (#3401), split, join, align and magnets (#3337), size, turn and flip (#3455), the first steps of Animate (#3402) |
| Finding and looks | The ⌘K palette (#3425), search in a note, note themes and the format painter, Accessibility view and text size (#3475), the calmer base look (#3595) |
| Storage | Photos, sound, video and files (#3503), loading a folder (#3589), backups that reach back a year and [a copy of everything](export-everything.md) (#3590), a practice restore (#3537), private notes that open with only the recovery key (#3568) |
| Basic AI | Several assistants on one note with nothing lost (#3521), baselines, Follows and Frozen (#3457), a record of who changed what |
| Review and History | One change at a time, "How we got here", what has changed since a place was frozen (#3457), History (#3509), a disagreement that marks both notes (#3573) |
| Help and safety | First use and help (#3496), less on screen (#3499), offline and saving (#3497), reminders and quiet time (#3498), language settings and typing dates the local way (#3467, #3468, #3469), a problem log (#3533), "Check my app" (#3534), a health check after an install (#3536), security alerts that mention passwords (#3350) |

**Ships 3 to 5.** "Merged" means that it is on `main` and goes along with the ship. "To do" goes into the next ship if it is not merged in time. **Ship 3 is cut,** so what it still has to do
goes into Ship 4 or later. Faults found in it are in #3877 (from its reviews) and #3884 (from Roger in PROD). None holds it.

| Ship | Merged | To do |
|---|---|---|
| 3, movement and drawing | Move, change shape, frames, joints, groups with a timeline of their own, and moving styles (#3402). A timeline that starts and stops what moves (#3402). Merge shapes (#3495). A background for a note (#3401) | Video and sound clips (#3402). Pictures as textures (#3495) |
| 3, from Roger's try-out of Ship 2 | One press selects, a double press or Enter opens, the top of the page stays still, and areas, groups and notes look different in a list (#3835). A press outside lets go, a Move button, and the look inside a closed group stays out of the way (#3848). The pyramid, the pen and + buttons in every layout in Notes, and a clear sign for linked notes (#3853). A note's border takes in its words and drawings | Done after the cut: the pen and + buttons on the other screens (#3884), and the + button picks a lane on a Board (#3853) |
| 3, languages | Right-to-left menus (#3471). Every text in Arabic, German, Japanese and Simplified Chinese, as drafts (#3472) | A fluent person checks each language, which is a draft until then. Roger put this at the end of the order (#3472). Top-to-bottom writing (#3454). The rest of theming (#3380) |
| 3, review and files | Review of looks, movement and rules. The sources behind each reason, and how sure it is (#3457). Replacing a file while the earlier one is kept, and the history of settings (#3509). Faster search and zoom in large notes | |
| Reliability, paused for Sara to pick up | | Checks on a Mac and in Safari's engine (#3535). Keep it fast: a version that makes the app clearly slower is stopped (#3538) |
| 3, data (#3542, [design](data-tables.md)) | Data tables: make, show, change, import and export them, link their rows, and give a row a note. Show one as a board, calendar, schedule, pivot or chart, and freeze a place on a dated copy. Every table, column and row that is added or removed is in History Dragging a row to another lane or day and a bar for each group are merged (#3922). Still to do: the assistants' tool after its privacy review, and changing a note table into a data table |
| 4, data (#3840) | Group a data table, and sort it by several columns | |
| 4, Workspaces (#3553, [design](workspaces.md)) | Separate, walled-off groups for different purposes, each with its own workflow. Built and switched on. Screens call today's Area, or Workspace, a **Topic**. See [the words](ui-standard.md#2c-glossary-one-word-for-each-thing) | |
| 4, AI trust levels (#3584, [design](ai-levels.md)) | The user sets how far each AI is trusted, for each kind of work. Built, and switched on together with Workspaces The Finance mark on a topic and who was allowed what in History are merged. The local AI that reads private notes is later, without a date |
| 4, research steps (#3573, [design](research-steps.md)) | Links that support or contradict a note, with a reason. Hypothesis, finding and thesis, likelihood and confidence. Evidence against a note stays until the user answers it. Off by default All seven parts are merged. Off until the user turns them on in Settings |
| 5, views and speed (#3851, #3841, #3962) | A side bar, saved views with tabs, Overview, "Save this" at any level, "Data from", data tables with views, shared parts and one word for each thing, and a much faster canvas | The fixes from Roger's try-out (#3998) |
| Later, website (#3561, [design](website.md)) | | A read-only public website from chosen notes, first thoughtknot.app, and a demo with made-up data. Nothing goes online without Roger's yes |

There is no version number to wait for. The first aim is working storage and basic AI: assistants can find, read and add
research notes, the user sees who changed what and can undo it, and no assistant overwrites another.

## When real notes can go in

Estimates. Each step needs its ship in 🟢 PROD on Roger's OK, and a practice restore that passed (#3537). PROD can come later
than TEST, because serious faults are fixed first, and then these dates move too.

| Notes | From about | After |
|---|---|---|
| Research notes and files | As soon as Ship 3 is in PROD | Ship 3 |
| Private notes. No cloud AI ever reads them | As soon as Ship 3 is in PROD | Ship 3 |
| Client and finance notes | Wed 6 Jan, if Ship 4 keeps its date | Ship 4 |

## The order after Ship 3

Everything still to do, in one list, with no dates. Features keep shipping after Ship 5. Roger asked for this list on 1 January 2027.
**Agreed** means that Roger agreed the place. **Proposed** means that the place is Claude's suggestion, and Roger can move it. An
agreed place keeps its order against other agreed places in the same run of work. It is not a promise about everything around it.

| No. | What | Place |
|---|---|---|
| 1 | **Merged.** **Roger's first day with Ship 3 in PROD:** the Publisher page, buttons on every view, one way to search, and Private setup in Settings (#3884) | Agreed |
| 2 | **In PROD.** **Ship 4:** Workspaces (#3553), AI trust levels (#3584) and research steps (#3573) | Agreed |
| 3 | **Merged.** **Finish Ship 3:** the rest of theming (#3380), and the data pieces: drag a row to another lane or day, and a bar for each group (#3542) | Agreed |
| 4 | Faults and smaller pieces from Ship 3 (#3877), the assistants' tool for data tables after its privacy review, and changing a note table into a data table (#3542) | Proposed |
| 5 | **Antigravity and `/app` open on Strategy,** and Notes fills the window instead of a pop-up. Dashboard, Strategy, Plan & Execute, Finance, Governance, Research, References, Watchers and Publish stay listed by name, in the latest design (#3911). The first ship after Ship 4. A quick step that moves no screen over | Agreed |
| 6 | **Shared parts and words merged. Clues still to do.** **Shared parts** for every new screen (#3854), one word for each thing (#3860), and clues on empty screens (#3859). Before saved views | Agreed |
| 7 | **Merged, in TEST.** **Saved views** (#3851), then **Data from** (#3841), with the rest of #3870 | Agreed, #3870 proposed |
| 8 | **In a draft pull request.** **The older `/app` screens move, ship 1:** every area but Finance, with the views and functions that are missing, and the user picks the start page. Strategy is built first (#3930, #3349). After saved views, by Roger's choice. See [the order](#the-app-functions-in-order) | Agreed |
| 9 | **For Sara, once Ship 5 is done.** **Ship 2: Finance** moves, once its numbers match the old cards to the cent and each AI has its own finance setting (#3930) | Agreed |
| 10 | **Discussion paper,** after research steps and the Ship 3 leftovers (#3855) | Agreed |
| 11 | **Reliability:** checks on a Mac and in Safari's engine (#3535), and stopping a version that makes the app slower (#3538) | Proposed |
| 12 | **From trying the app:** connect notes by drawing a line (#3832), a clear way to start a note on `/app` (#3833), which note a drawing belongs to (#3834), and moving research areas (#3849). Into Ship 4 if there is room | Proposed |
| 13 | **Charts by group merged.** **Data, first gains:** charts by group (#3840), then a summary and checks for each column (#3845). See [the data order](#data-for-analysis-in-order) | Agreed |
| 14 | **One row, or picked rows, in another note** (part of #3870) | Proposed |
| 15 | **Comments, notes and evidence beside the page** (#3857). Roger agreed to it for the moment, and the details are open | Proposed |
| 16 | **Properties** (#3847), **calculations** (#3844), **full pivots, charts and colour rules** (#3840, #3579), then **ask your data** (#3846) | Agreed |
| 17 | **Boards and KPIs** that fill themselves (#3885, no design yet), with **linked data sources** (#3580) and **Automations** (#3576). Each measure is set up once, and typing figures in each period is not enough. A privacy and security review before it reads any file or feed | Agreed that they move up together, place proposed |
| 18 | **Website and demo** (#3561): a read-only public website, and a demo with made-up data, marked as a demo, that has all of the user interface. Moved later by Roger, after the current functionality | Move agreed, place proposed |
| 19 | **Split view,** then tabs and up to four panes. Full docking is an idea to decide on after those (#3674) | Proposed |
| 20 | **Tell us:** send a request or a bug to GitHub, with nothing private in it. Privacy review first. Before anyone but Roger uses the app (#3858) | Proposed |
| 21 | **Diary view,** what was done each day. After the data work (#3852) | Proposed |
| 22 | **Smoother use:** Undo that lasts (#3863), messages that say what to do next (#3864), who can see a note, after a privacy review (#3862), a check on the layers (#3861), and which person an AI worked for (#3888) | Proposed |
| 23 | The **transformation engine** (#3842). After the data work and 17 | Agreed |
| 24 | **Privacy layers:** Restricted, Private and Research. Private data may go to an accepted cloud tool, with a yes each time. The user can override, undo and purge, and each override is logged. Private data stays closed until this is built and reviewed (#3868) | Proposed |
| 25 | **A locked and an unlocked view** (#3581), and a **local AI** that reads private notes while unlocked (#3584). Each needs a security review | Proposed |
| 26 | **Where a workspace is kept, shared and published** (#3875), settled together with the website | Proposed |
| 27 | **Several people,** each with their own sign-in (#3521) | Proposed |
| 28 | **Handwriting into notes** (#2097) | Proposed |
| 29 | **Housekeeping:** one set of saving rules (#3585), splitting the largest screen files (#3539), and a smaller history (#3500) | Proposed |
| 30 | **Can wait:** video and sound clips in animation (#3402), pictures as textures (#3495), top-to-bottom writing (#3454), more for drawings such as My shapes and searchable handwriting (#3501), your own data and workflow engines (#3843), and "Try a version" (#3457) | Agreed |
| 31 | **The four languages:** Arabic, German, Japanese and Simplified Chinese, each checked by a fluent person. They are drafts until then (#3472) | Agreed |

Not in the order: erasing something for good, with its copies and history, is an idea that is **not agreed** (#3874).

### The `/app` functions, in order

Roger, 1 January 2027: move all the older `/app` screens to the main site, with the views and functions that are missing, in
**two ships**. Ship 1 is every area but Finance, and the user then picks the start page. Strategy is built first in it. Ship 2 is
Finance. **Saved views come before both** (#3930). This replaces one area per ship, and the table's numbers say what needs what,
not which goes first.

They follow Ship 4, as numbers 8 and 9 above, except that saved views are number 7. Section 9 of #3349 says which shared parts carry each one, and what is missing. New functions are put together by the
rule in the [screen standard](ui-standard.md#2g-new-functions-are-put-together-from-shared-parts).

| Order | What | Needs first |
|---|---|---|
| 1 | **Saved views** first: the left bar as a tree with groups, where the user explores freely and saves a view, or anything else, when it is worth it (#3851). Then **Data from:** every view says which data it shows and lets the user choose it, with its own filter, sort and group. Every layout links to default properties, and the user can change them. An import can leave out rows and columns (#3841) | Ship 4, #3854 and #3860 |
| 2 | **Live search:** a note that fills itself from a saved search | 1 |
| 3 | **Calculations:** a note filled with worked-out numbers, "Show me why", and what-ifs that the user sets | |
| 4 | **Better shared layouts:** line, stacked, waterfall and flow charts, planned against actual, full pivot tables, rows on a board (#3840) | 1 |
| 5 | **Governance:** decisions, risks, issues, glossary, people, and the RAID log of risks, assumptions, issues and dependencies (#3838) | 2. Gates and tolerances need 3 |
| 6 | **Finance:** cash flow, balance, contracts, budget and spend. Each AI has its own setting for finances, and only the user changes it | 3 and 4 |
| 7 | **Plan & Execute:** board, tasks, program timeline, 14-day focus, priorities, dependencies, workload, pulse, and the work-back planner as a tool | 2 to 4 |
| 8 | **Strategy:** portfolio map, hill, outcome scores, situations, connection map, and the what-if sandbox | 2 to 4 |
| 9 | **Dashboard** | 5 to 8, because it gathers from them |
| 10 | **References:** the source library, with capture and cite | 2 |
| 11 | **Watchers:** results as notes, settings and schedules in Settings | 2 |
| 12 | **Publish:** its presets, next to presenting and export | |

### Data for analysis, in order

Saved views and Data from (4 below) moved up on 1 January 2027, ahead of Strategy. So they may come before 2 and 3.

Agreed by Roger on 1 January 2027: the quickest gains first. It moves no ship. Claude has built 1, which goes with Ship 4. Sara
builds the rest, after Ship 4. What is there today is in the
[data design](data-tables.md#for-analysis-what-is-there-and-what-is-not).

| Order | What | Why there |
|---|---|---|
| 1, merged | **Group by, and sort by several columns,** on the screen of a data table (part of #3840) | Small. The server can do it already |
| 2 | **Charts by group,** such as spend for each supplier (part of #3840) | A quick gain that needs nothing else |
| 3 | **Understand a table:** a summary of each column, and a check for missing, doubled and odd values (#3845) | It uses the totals and filters that both kinds of table share |
| 3b, place proposed, not agreed yet | **Show one row, or picked rows, in another note,** and decide what those notes keep when the row is removed (part of #3870) | Roger asked for it. It needs no saved views, but a privacy review before any code |
| 4 | **Saved views** (#3851), then **Data from** and one filter for a page (#3841) | What comes later reads its data this way |
| With 4, place proposed, not agreed yet | **Show a saved view, or rows by a rule, in another note** (rest of #3870) | It needs the settings of 4, and the same privacy review |
| 5 | **One set of properties** for notes, containers, pages and rows, each defined once in the glossary of the workspace ([design](data-tables.md#properties-and-the-glossary), #3847). With it, the base of boards and KPIs: Goal, Measure with a target, unit and period, Owner, and Driver link (#3885) | Needs workspaces, and a privacy review before any code. Then formulas and colours are built once |
| 6 | **Calculate in tables:** formula columns, values from linked tables, this period against last (#3844) | Without it, most questions need a spreadsheet |
| 7 | **Full pivots and more chart styles** (rest of #3840), and colour rules in data tables (#3579) | Shows the answers of 6 |
| 8 | **Ask your data** in plain words (#3846) | Needs most of the above, trust levels for AI, and a privacy review. Private data only with an AI on this device |

Linked sources (#3580) and Automations (#3576) come after these, with boards and KPIs (#3885). The transformation engine (#3842) and the
user's own engines (#3843) come later.

## Waiting for Roger

Not decided. Build what does not depend on the answer, and keep the choice easy to change.

- The website's host, before anything goes online (#3561).
- When #3349 starts: what to drop from `/app`, because it is doubled or unused. The list is in its section 9. Nothing goes before then.
