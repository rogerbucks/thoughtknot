---
title: 'Screen standard: design, text size and accessibility'
status: in force from Ship 2, set by Roger on 31 December 2026
issue: '#3475, #3595'
scope: every screen, button, menu and message in the Antigravity app and the browser app
---

# Screen standard

Every new or changed screen follows this page, and every ship is checked against it from Ship 2. Notes have more rules of
their own in `docs/design/note-page.md`, and colours are being reviewed in #3380.

## Principles

Roger set the first two on 1 January 2027, accepted 3 to 8 the same day, and set the ninth on 2 January. **Ship reviews check
them from Ship 4.** An issue number means that the app does not do it yet.

| Principle                                      | What it asks of a screen                                                                                                                               | Who can check it                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| **1. Show what to do next**                    | An empty screen has one line and one action, for everyone. Never a pop-up, and never two (#3859)                                                       | A test, then a person                 |
| **2. Exploring is safe**                       | Everything can be undone, also after closing (#3863). Trying a look changes nothing that is saved (#3851). Only a step that can't be undone asks first | A test                                |
| **3. Trouble comes with a way out**            | Say what happened, what is safe, and the one thing to do (#3864)                                                                                       | A person                              |
| **4. See it before you choose it**             | Show the user's own notes in the choice, where it can be done                                                                                          | A person                              |
| **5. Know where you are, and how to get back** | The place is named, and Back returns to the same place                                                                                                 | A test                                |
| **6. Plain words only**                        | Words from section 2c, and no inner names (#3864)                                                                                                      | A test for known words, then a person |
| **7. Don't ask what the app can work out**     | Fill in the likely answer, and let the user change it                                                                                                  | A person                              |
| **8. Offer, never nag**                        | "Not now" is remembered. The app never guesses that someone needs help                                                                                 | A person                              |
| **9. What you are using stays where it is** | Nothing that appears by itself moves or covers it. See [Nothing moves under you](#nothing-moves-under-you) (#3990) | A test, then a person |

### Nothing moves under you

Roger's rule, 2 January 2027 (#3990). The app does not do all of this yet.

- **No new row above the content.** A bar or a line does not come and go over what the user is working on.
- **A state is a mark or a count** on something that is already there, and its details open when pressed. A filter that is on
  stays in sight as a count.
- **A message floats in one place at the foot,** and covers no button.
- **A bar never wraps by itself.** What does not fit goes under More. Words in a note still wrap.

What the user asks to open may move things, but what was pressed stays put. A warning that protects data, such as not saved,
offline or locked, uses the saving sign, which has a fixed place.

**For the code behind it:**

- **Four layers, one job each.** Screens ask, doors let in, rules decide, storage keeps. A new function adds to a layer and never
  goes around one (#3861).
- **Use a shared part, or extend it for everyone** (sections 2g and 3). A check refuses a home-made button, menu or window in
  a new screen file. A green check does not say that a part is pleasant to use, so a reviewer still looks.
- **The door and the rules both check, on purpose.** Never merge the two, and never take one away because the other is there.
- **Don't rename or move many files at once.** `scripts/review-gate.mjs` picks risky files by name, so a renamed one could miss
  its review.

### Efficiency

Roger's rule, 2 January 2027 (#4017). Spend tokens on judgment, never on plumbing.

- **Cheapest tool that does the job.** A deterministic script goes first (`dev-fast.mjs`, `tk-cli.mjs`), then a local model on the user's machine (`OmlxClient`), then a fast cloud helper, and the top model only for architecture, hard bugs, security and data safety.
- **Ask for the fields you need, never the whole store.** Tools and CLI reads paginate by default, project named fields (`--fields`), scope by workspace (`--in`), and return compact summaries before full records (`detail: 'summary'`).
- **Keep the main session thin.** A session that reads more than three files or writes more than 150 lines sends a fast read-only helper to search and an execution helper to edit and run targeted tests (`npm run test:one`, `npm run check:fast`), keeping the main thread for decisions. Edit lines in place rather than rewriting whole files. See [HANDBOOK.md](../agents/HANDBOOK.md).
- **Protect the prompt cache.** Never switch models mid-session once context grows past 50K tokens, because switching busts the cached prefix; open or delegate to a fresh session instead. Compact or hand off before leaving a large session idle past ten minutes.
- **Share one verified diff packet across reviewers.** Build `node scripts/dev-fast.mjs ship-packet` once per ship or pull request so reviewers read one compact digest instead of re-reading the repository ten times.
- **Poll in scripts, wake models only on trouble.** Background checks watch pull requests and jobs with zero model tokens, and wake an AI session only when a check fails or a person is needed.

## 1. What is always on, and what is a setting

Roger's rule: WCAG is an option, not the default, where possible. So what nobody sees is always on. What changes the look
is a setting, **Settings › Appearance › Accessibility view**, which is off for a new user.

| Always on, for everyone                                           | Only in Accessibility view                       |
| ----------------------------------------------------------------- | ------------------------------------------------ |
| Every control has a name that a screen reader can say             | Stronger colours: 7:1 for words, 4.5:1 for edges |
| Everything works from the keyboard, with the focus in plain sight | A thicker focus ring                             |
| Every drag has a button that does the same                        | Buttons at least 44 px each way                  |
| Less movement when the device asks for it                         | Words beside icons                               |
| Text size, and the size set on the device                         |                                                  |
| Colour is never the only sign of a meaning                        |                                                  |
| Every theme has 4.5:1 for words and 3:1 for lines that are drawn  |                                                  |
| Nothing flashes more than three times a second                    |                                                  |

- Never take away accessibility that the app already has in order to make it part of the setting.
- When the device asks for more contrast, the app offers Accessibility view once. It never turns it on by itself.
- With the setting on, aim for WCAG 2.2 AA. Do not claim that it is met until it has been tested with a real screen reader.

## 2. Text size

- The base look is 90% (#3595). The user picks 80% to 200% in Settings. It changes words only. UI Zoom changes everything.
- Write sizes in a style sheet as plain `px`, at 100%. The app multiplies them by the chosen size when it sends the styles.
- Nothing gets smaller than 11 px, or than its own size if that is less. On a phone or tablet, a 16 px field stays 16 px.
- Accessibility view starts at 100%.
- A size set from a script needs it by hand: `calc(12px * var(--tk-text-scale, 1))`.
- A box with words in it has no fixed height. Use `min-height`, and let words wrap. Never cut them off.
- A bar does not take a second row, and never goes sideways. What does not fit goes under More, so every button can be reached
  ([Nothing moves under you](#nothing-moves-under-you)).
- A message floats at the foot, above any bar there, so it never covers a button ([Nothing moves under you](#nothing-moves-under-you)).
- Try each screen at 200%, at 390 px and 1440 px wide.
- Words on a map, or drawn in a chart, keep their size. Give them a zoom, or the same facts in a table.

## 2a. Less on screen

**Settings › Appearance › Less on screen** (#3499) is off for a new user. It shows one next step, and one part of a screen
at a time. The app offers it to everyone in the same words, and never because of what someone did.

- It only hides, in `web/less-on-screen.css`. **Show everything** is always in sight and brings all of it back.
- Never hide what someone would be harmed by missing: a warning, a filter that is on, sign-in, a lock, a change to confirm.
- A screen made of cards with headings is split into parts by itself. A new bar or badge needs a line in the style sheet when
  it is not part of the next step.

## 2b. Help

A new feature that someone can miss gets a topic in `web/help-topics.js` in the same pull request: a title in the words
people use, two or three short steps, and other words they may type. Help opens from every screen and needs no connection.

## 2c. Glossary: one word for each thing

This is the one place for what the app's words mean. A new word is added here first, in the same pull request as the screen that
uses it. Its translations go in [key-words.md](key-words.md). The glossary inside the app is another thing: it holds the user's
own words (#3847).

**Places**

Agreed with Roger on 31 December 2026.

| Word              | Means                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------ |
| **Workspace**     | A walled-off group with its own files, key and backup, such as one for each client         |
| **Topic**         | What notes and containers are about, inside a workspace. The code already calls it `topic` |
| **Private vault** | The locked part of a workspace, for private notes. An assistant never reads it             |

**What is in them, and how it is shown**

Agreed with Roger on 1 January 2027 (#3860). Labels, help and the other languages say them. New code does too, and an older name
in the code changes only when its file is changed anyway. The names of the tools for assistants don't change. Calm view, Full view
and Accessibility view are names of their own.

| Word           | Means                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------ |
| **Note**       | The main thing. It holds anything, other notes too                                         |
| **Record**     | Something with a kind of its own that is no note, such as a plan, a risk or a bill (#3931) |
| **Objective**  | An intention without a mission yet, waiting quietly on prior dependencies (#4000)          |
| **Property**   | A named value, such as Cost. The same on a note and in a table (#3847)                     |
| **Layout**     | The shape: Table, Board, Calendar, Canvas, Document                                        |
| **View**       | A layout with its data and filter, saved under a name (#3851). Never a screen in the menu  |
| **Tab**        | How a view looks on the screen. The saved thing is still a View                            |
| **Side bar**   | The bar that says where to go: topics, groups and notes. Never a filter or a link          |
| **Pinned**     | A note or a view that the user keeps at the top of the side bar. A pin only goes there     |
| **Saved here** | What the user saved at a level above its own. It goes to the thing, and is never a copy    |
| **Screen**     | A place in the menu, such as Review                                                        |
| **Panel**      | A small box beside what you pressed                                                        |
| **Window**     | A box in front of everything, for a job in steps                                           |

Some screens still say Area for a topic (#3553). Change the label when you work on such a screen.
A new screen says Topic, never Area.

**Side bar or tab?** (Agreed with Roger on 1 January 2027, #3851.) What takes you to something else is in the side bar. What
shows the same thing another way is a tab. Back goes the way the user came. Up goes to where a note is kept, and never follows
a link.

## 2d. Corners

- The base look is slightly rounded, for a calm, professional screen. The user picks Square, Slightly rounded or Round in Settings.
- Write a corner in a style sheet as plain `px`, at Round. The app changes it to the user's choice when it sends the styles.
- Buttons are a little rounder than cards and windows (Roger, 1 Jan 2027). `mission-theme.css` does this for every button, so
  write the same `px` for both.
- `999px` is a pill, for a small label. It is a pill only when the user picks Round. For a true circle, such as a floating
  button, write `50%`.
- A corner set from a script needs it by hand: `calc(10px * var(--tk-corner, 1))`. A test refuses a fixed one.

## 2e. Lettering and icons

- The base look uses Arbux (Roger, 31 Dec 2026). The user can pick the lettering of the device in Settings. Never name a font
  in a style: use `var(--font)` or `var(--mono)`.
- The browser loads Arbux from the app itself (`web/fonts.css`), and its security rule allows no other place.
- The menus start with emoji, so that they are easy to tell apart (Roger, 1 Jan 2027). Mark a menu with `data-tk-menu`. Each
  item in it has its own emoji before its words, and a screen has the same one on every page. A test looks for that.
- Outside the menus, the base look has plain icons, which are lines in the colour of the words. In Settings, the user picks
  emoji in menus, plain icons or emoji everywhere. A new part outside the menus uses `icon()` from `web/note-screen-menus.js`.
- An emoji at the start of an older button, heading or label is drawn as a plain icon by `web/plain-signs.js`. A new one
  needs a line there, and a test looks for it.
- An emoji that a user typed in a note is never changed.

## 2f. What holds what, in a list

An area, a group and a note have to be told apart at a glance (#3835). What is at the top is a heading with a mark before it
and a line under it. What it holds is a tinted panel, and a note is a card. The names of values are quiet, and the values
are bold. Colour is never the only sign.

## 2g. New functions are put together from shared parts

Roger's rule, 1 January 2027: a new function is made from the parts that the app already has. When a part can't do it, **extend
that part in a general way, so that every function gains.** Don't build a screen for one function only.

The parts are kinds of note, fields, links, layouts, saved views, data tables, Review and History, and the controls in section 3.

**Answer three questions in the issue of each new feature, before any code:**

1. **Can the parts we have do it in an easy, friction-less, innovative way?** Name the parts. Working but clumsy counts as no.
2. If not, what is missing or clumsy?
3. How is that part improved for everyone, and what else gains from it?

An exception needs Roger's yes, with the reason in the issue. The first example is the RAID log, #3838.

## 2h. Pressing, letting go and moving

Roger's rules from trying Ship 2, 1 January 2027. They are the same with a mouse, a finger and a pen.

| The user                        | What happens                                                     | Issue        |
| ------------------------------- | ---------------------------------------------------------------- | ------------ |
| Presses once                    | The item is selected and can be edited in place. It doesn't open | #3835        |
| Presses twice, or presses Enter | It opens, front and centre                                       | #3835, #3675 |
| Presses outside                 | It lets go, and what was typed is saved                          | #3848        |
| Wants to move it                | The screen shows that it can be moved, and how                   | #3848, #3849 |

- **Nothing that appears by itself covers a button.** It says why it shows, and has a way to close it (#3848).
- **A link to a note and an attached file have signs of their own.** The paperclip is for files only (#3853).
- The pen and + buttons are in every view, in the same place. The + button says where the new note goes (#3853).

An issue that is still open is agreed and not in the app yet.

### The mouse, on every canvas and note

Decided by Roger, 2 January 2027 (#3936).

| To             | Do this                                                            |
| -------------- | ------------------------------------------------------------------ |
| Select several | Drag a box on empty space. Shift or ⌘ adds to it                   |
| Move the view  | Two fingers, right-drag, middle-drag, or Space and drag            |
| Zoom           | Pinch, or ⌘/Ctrl and scroll. What is under the pointer stays there |

A drag on a background never selects words. On a note, one finger moves the view.

### Swipes, with one finger

They are shortcuts (#3851). Each has a button that does the same, and Settings, Appearance turns all of them off.

| Swipe                                        | Does the same as                    |
| -------------------------------------------- | ----------------------------------- |
| Sideways over a note                         | The tab of the view beside this one |
| Up on the bar at the foot of a phone         | Navigate                            |
| Down on the top of an open panel, on a phone | The button that closes it           |

There is none on a canvas, a board or a timeline, over something that scrolls sideways, at the edge of the screen, and
while the user types, draws, presents or has words selected. Add a new one in `web/note-swipes.js`.

Not there yet: the selection box on Ideate and in the full drawing view, moving the full drawing view with two fingers
or the right button, moving Ideate with a finger, and the mission map.

## 2k. Keys and editing

Agreed with Roger on 2 January 2027 (#3989). The same on every screen.

| The user                  | Always means                                                                     |
| ------------------------- | -------------------------------------------------------------------------------- |
| Presses once              | Selects. Nothing opens (2h)                                                      |
| Presses again, same place | Edits the words there                                                            |
| Presses twice             | Opens it                                                                         |
| Enter                     | Goes in: opens a card, edits a cell. ⌘ or Ctrl with Enter always opens           |
| F2                        | Edits                                                                            |
| Escape                    | Steps out one level. **What was typed is kept**                                  |
| Delete                    | Removes it, with Undo. A note or a record goes to the Bin (2j)                   |
| ⌘Z, ⇧⌘Z and Ctrl+Y        | Undo and Redo, of what is on the screen. In a box, of the words in it            |
| Drags it                  | Moves it. A finger holds first. Escape cancels, and a button does the same       |
| Shift or ⌘ and a press    | Adds to the selection                                                            |
| Right-click               | Never the only way to do anything                                                |

In a window or a menu with a button of its own, such as Save or Add, Escape closes it without doing the job. Escape also
leaves out a half-typed search for something to link, because that is no value yet.

Not there yet: the two kinds of table don't answer a press alike, and a data table selects several with Shift only (#3994). Some
older `/app` screens open on one press and drag in the browser's own way (#3995).

## 2i. Where the display choices are kept

- They are kept in the browser. A window that may keep nothing, such as the app in Antigravity, keeps them in the research
  vault (`web/kept-look.js`). They are no note: assistants can't read them, and an export leaves them out.
- When neither works, Settings says that the choices go back when the window closes.

## 2j. Removing things

Roger's two rules for the whole app, 1 January 2027 (#3868, #3870). The app does not do all of this yet.

**1. "Always to the bin. Empty the bin to purge."**

- What is removed goes to the Bin first. Nothing skips it.
- Emptying the Bin, all of it or things picked in it, is the only way to purge.

**2. Every prompt that removes or changes several things at once answers "What and why?", and lets the user check.**

| The prompt                                          | So that                          |
| --------------------------------------------------- | -------------------------------- |
| Names what is affected. A count alone is not enough | The user knows what it is        |
| Gives the reason as a plain fact, never "probably"  | The user can check it            |
| Can show the exact place                            | The user sees it in context      |
| Lets the user go straight on                        | Checking is a choice, not a step |

The worked example is removing a row that notes show (#3870). Erasing copies, history and dated versions (#3874) is only an
idea, and is not agreed.

## 3. One set of parts

Use these before you make a new one. Older screens move over when they are next changed.

| Part      | Use                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Colours   | Only the `--tk-…` names in `web/mission-theme.css`. A new meaning gets a new name there                                  |
| Text      | 12 px small, 14 px normal, 18 px heading. The base look shows 90% of that. A field is 16 px on a phone                   |
| Space     | 4, 8, 12, 16 or 24 px                                                                                                    |
| Corners   | 6 px small, 10 px for buttons and cards, 14 px for windows. The base look shows 60% of that                              |
| Buttons   | **Main**, one for each view. **Quiet**, for the rest. **Icon**, with a tooltip and a name                                |
| Menus     | A real menu. Never a `<select>` that runs a command                                                                      |
| Undo list | What, where and when of each change, the next one first (`web/undo-list.js`). Picking a line takes the ones above it too |
| Messages  | Say what happened and what to do next. Offer Undo. Ask first only if it can't be undone                                  |
| Opening   | A note, or any record, opens front and centre, never in a side panel. Back returns to the same place                     |

**Where each part is.** A new screen file is put together from these (#3854). Each is there once.

| Part                       | Take it from                           | Use it for                                                                                                                                                                                               |
| -------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Window                     | `web/window-parts.js`                  | `createWindow`: a box in front of everything, for a job                                                                                                                                                  |
| Button in a window         | `web/window-parts.js`                  | `windowButton`, and `buttonRow` for the buttons under a step                                                                                                                                             |
| Window with steps          | `web/step-window.js`                   | `createStepWindow`: a choice, a list, the work, and how it ended                                                                                                                                         |
| Question, and yes or no    | `web/mm-chrome.js`                     | `__TK_PROMPT__` and `__TK_CONFIRM__`                                                                                                                                                                     |
| Button in a bar            | `web/note-screen-menus.js`             | `barButton`, and `panelButton` for one that opens a panel                                                                                                                                                |
| Panel or menu              | `web/note-screen-menus.js`             | `createPanels`, with `menuRow` and `menuHeading`. A sheet on a phone                                                                                                                                     |
| Icon                       | `web/note-screen-menus.js`             | `icon`                                                                                                                                                                                                   |
| A row that can be pressed  | `web/mm-chrome.js`                     | `__TK_A11Y__.makeActivatable`                                                                                                                                                                            |
| Words of the screen        | `web/words.js`                         | `wordsFor`, in every language                                                                                                                                                                            |
| Dates, numbers and money   | `web/region.js`                        | `region()`                                                                                                                                                                                               |
| Side bar                   | `web/side-bar.js`                      | Where to go (#3851). What it lists is read in `web/side-bar-tree.js`, and Back and Up in `web/side-bar-way.js`                                                                                           |
| A choice that is on or off | `web/settings-switch.js`               | A card in Settings and its action in the palette, for one display choice (#3851)                                                                                                                         |
| A saved view in a note     | `web/note-embed-view.js`               | A place in the words shows a saved view of another note (#3851). Which one is kept beside the note, never in its words                                                                                   |
| Data from                  | `web/data-from.js`                     | A view shows the items of another note, or the rows of a data table (#3841). Only the view keeps which one, and the first tab always shows the note itself                                               |
| Live search                | `web/live-search.js`                   | A view lists the records of some kinds by itself, of one topic or of all (#3930). Chosen under Data from. No money until Finance moves                                                                   |
| Facts of a record          | `web/record-facts.js`                  | The status, owner and more of a goal or a risk show as fields, and a change is made in the record (#3930)                                                                                                |
| Screen of the app          | `web/app-screens.js`                   | A screen made of views of a note, such as Strategy (#3930). Written in code, stored nowhere. The user's copy is in `web/app-screen-copy.js`                                                              |
| Start page                 | `web/start-page.js`                    | What the app opens with: a pin with a mark on it, and Strategy until the user chooses (#3930). It stays in its own vault                                                                                 |
| Score of a record          | `web/record-scores.js`                 | How far a goal, an outcome or a target is, worked out and never typed (#3930). Show me why is in `web/note-score-panel.js`                                                                               |
| Work back                  | `web/work-back.js`                     | What to do first for the open goals, and the day to start by, from the planner that assistants use (#3930). The panel is `web/note-work-back.js`                                                         |
| Chart styles               | `web/note-chart-style.js`              | Bars, a line over time, or a flow between two groups (#3840). Any note with the Chart layout has them. Add a style here, not a chart of its own. The parts are `web/note-line.js` and `web/note-flow.js` |
| Draft from a record        | `addFrom` in `web/note-draft-goals.js` | A new record with a link to what it came from, never one without the other. Assistants are kept from it by that link (#3930)                                                                             |
| Save this                  | `web/save-this.js`                     | A name, and the level to keep it at, in any menu (#3851). What is saved at a level is read in `web/saved-here.js`, and a dated copy opens with `web/kept-copy.js`                                        |
| Zoom between levels        | `web/note-overview-zoom.js`            | Zooming out of Overview opens the level above, and zooming in goes back. That level shows so only for now                                                                                                |
| Bar on a phone             | `web/note-phone.js`                    | Navigate, Tools and Search, always these three. What is around a note is in `web/note-navigate.js`                                                                                                       |
| Box for another name       | `web/name-box.js`                      | `nameBox`, where the name stands. Enter, Escape and leaving it save |
| Tabs of views              | `web/note-tabs.js`                     | The views of one thing (#3851). What each holds is read in `web/note-views.js`                                                                                                                           |
| Saving sign                | `web/save-sign.js`                     | What is saved, and what is not                                                                                                                                                                           |
| Form with a Save button    | `web/kept-form.js`                     | `forms.open`, which keeps what is typed                                                                                                                                                                  |

`test/shared-parts.test.mjs` checks each **new** file in `web/`. It may not make a button, menu or window of its own, and not be
longer than 385 lines. Files from before are not checked, so a fix there always passes. When a part falls short, extend it.
A part that is really new gets a line in this table, and one under "shared parts" in `scripts/review-gate.mjs`. An exception
needs Roger's yes, and goes in the test with the number of its issue.

**What each colour means.** It is the same on every screen, and never the only sign.

| Name    | Means                                                     |
| ------- | --------------------------------------------------------- |
| `brand` | What can be pressed or is chosen, and the bars of a chart |
| `sys`   | What the app or an assistant says or does                 |
| `ok`    | Done, or checked                                          |
| `warn`  | Look at this. It is waiting, late or not certain          |
| `risk`  | Wrong, blocked, or can't be undone                        |

- In every theme, words in these colours have 4.5:1 on the page, a card and a well, and on a panel tinted with the same colour: up to
  16% over a card, or 10% over a well. A test checks each theme, so a new theme has to pass it too.
- On something that may lie on a well, such as a badge, the tint is at most 9%.

- Words in a note take their size and colour from the note's theme, not from this table.
- Use start and end in styles, not left and right.
- Every change reaches the Antigravity app and the browser app in the same pull request.

### Saving

Every screen that can be typed in shows the same sign, beside its title (`web/save-sign.js`, #3497).

| Sign          | Means                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| Saved         | Nothing is waiting                                                           |
| Saving        | Typed, not stored yet                                                        |
| Offline       | ThoughtKnot does not answer. Typing is kept, and is saved when it answers    |
| Not saved yet | A form has typing in it. It is kept, and is saved when the user presses Save |
| Not saved     | ThoughtKnot refused it. The words stay on screen with the reason             |

- Kept typing is locked with a key that stays in the vault (`web/kept-typing.js`), so no note is readable in the browser.
- A new form with a Save button uses `forms.open` (`web/kept-form.js`), which keeps, puts back and sends again.
- A window with no storage, such as the app in Antigravity, keeps typing in the research vault (`src/kept-drafts.mjs`). No
  assistant can read it there. If the connection drops first, the sign says to keep the window open.
- Two windows never share kept typing (`web/own-typing.js`). What a closed window left goes to one other window.
- A number or a date that was still being typed when the app closed comes back, and waits for Enter. Half of it is another
  value.
- If the note changed elsewhere, both versions are kept and the user picks.
- A screen reader hears of trouble and of its end, not of every save.

## 4. Check before a pull request is ready

- [ ] Pictures at 390 px and 1440 px, light and dark.
- [ ] The same with Accessibility view on, and with text at 200%. No words cut off, no sideways scroll.
- [ ] The same with Less on screen. The next step and Show everything are in sight.
- [ ] The main task done with the keyboard only.
- [ ] Each new icon button has a name.
- [ ] No new colour outside `web/mission-theme.css`. A test counts them, and the count may only go down.

## 5. In a ship review

Accessibility view is judged with the setting **on**. With it off, a reviewer checks only the "Always on" column. These are
serious faults: words lost at 200%, a task that needs a mouse, a control with no name, or movement that ignores the device.
They are fixed first in the next ship. They hold PROD only when they are also in [What holds PROD](../agents/SHIPPING.md#what-holds-prod).
Older screens that miss section 3 are listed, and do not hold up a ship.

From Ship 4, Solution, Software, UX, Design and First-time user also check new and changed screens against the
[principles](#principles), and name the one that a fault breaks. What holds PROD stays as it is.
