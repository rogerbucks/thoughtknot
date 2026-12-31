---
title: 'Notes: any content, shown in many ways. Design rules'
status: approved by Roger on 31 December 2026, with the parts marked Proposed still open (not built)
issue: '#3337, #3380, #3402'
scope: what a note is, the ways to show one, kinds of text, themes with overrides, and movement
---

# Notes: any content, shown in many ways

What a note is, and the ways to show one, with text that wraps or scales, themes, and moving styles. The note screen's own spec is #3337. Themes across the whole app are #3380. The timeline is #3345 and
[ink-effects.md](ink-effects.md).

**Status, 31 Dec 2026.** Roger approved this, and Claude's recommendations with it. What is still marked _Proposed_ was not
put to him in full, or came later. Nothing here changes a stored note.

## Decisions

| Decision                                                                                             | By                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------- |
| A drawing is part of a note, one more kind of media, and not a layer of its own                      | Roger                       |
| A note can hold anything, from one line to a whole plan, and any media can go in it                  | Roger, on Claude's proposal |
| The **note** is the main idea, not a page. A page is only one way to show it                         | Roger                       |
| **Canvas** and **Document** are two views of the same note. Changing the view changes nothing stored | Roger, on Claude's proposal |
| Text is treated as copy in some views, with its own size and wrapping, and as a graphic in others    | Roger                       |
| Two kinds of text, **Writing** and **Lettering**, with one button to swap them                       | Roger, on Claude's proposal |
| Themes set the look of each role, pens and sizes included, and any property can be overridden        | Roger                       |
| Lines, arrows, pens, formats and shapes can move, and link with animations                           | Roger                       |
| Movement comes in two kinds: a **moving style** and an **animation**                                 | Roger, on Claude's proposal |
| A blank note is ready to type in, at page width. The same words also show on an endless canvas       | Roger                       |
| To-dos and comments go inside a note, to mark what to think through or fix                           | Roger                       |
| A note opens in the view that was used last                                                          | Roger, on Claude's proposal |
| Right-to-left and top-to-bottom writing are both in the plan. Top-to-bottom English is for later     | Roger                       |
| Anything in a note can be sized and turned, notes inside it too                                      | Roger                       |

## What a note is

A note is what is in it, and its links. It is not a page, a screen or a file.

- **It can be one line.** Its first words are its name. Nothing else is needed, and no layout is chosen for it.
- **It can grow.** Add a line, a photo or a drawing, and it is still the same note.
- **It can hold other notes.** The same note can be shown in several places. It is one note, not copies, so a change shows
  everywhere.

| Where a note shows  | How it looks                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| In a list of notes  | One line                                                                                              |
| Inside another note | One line, a card with its first lines, or all of it. Opening it goes into the note itself             |
| Opened              | List, Document or Canvas, beside the note's other layouts (Board, Calendar, Table and so on in #3337) |

- A note opens in the view that was used last. A new note opens as a Document.
- Its name is its first heading, or its first words when it has none. Moving other things on the canvas never renames it.
- A nested note shown in full inside another shows the notes in it as one line each, so nothing nests without end.

## Objects

- Text, drawings, boxes, photos, videos, sounds, web pages, PDFs, other files, tables and other notes are all objects.
- They share one toolbar: style, format painter, align, order, duplicate and delete. Each has the same handles, keys,
  magnets and Undo.
- Paste or drop makes the right kind of object, on the device.
- Ink that starts in empty space becomes a drawing, which is an object. Ink on an object is a mark. It belongs to that
  object and goes with it in every view. A mark on words stays on those words when they wrap.
- Existing drawings are not converted. **Make it a drawing** and **Make it a mark** switch one, when pressed.

## Canvas and Document

|                | Canvas                           | Document                                 |
| -------------- | -------------------------------- | ---------------------------------------- |
| Place          | Anywhere on the canvas           | One after another, in reading order      |
| Moving         | Drag, with magnets               | Earlier and Later                        |
| Getting closer | Zoom, which magnifies everything | Reading size, which changes only Writing |

- **List** shows each object as one line, in the same order.
- Every object has a place in the **reading order**. Until the user sets it, it is worked out from the canvas: top to
  bottom, then left to right. Changing it never moves anything on the canvas. Screen readers and Document use it.
- Every layout keeps the reading order, and treats every kind of object alike.

- The canvas has no edges. It grows on every side, and **See all of it** brings everything into view.

## Typing

- **A new note opens ready to type.** No title comes first, and no kind of item has to be picked.
- Enter starts the next paragraph, and Shift+Enter a new line in the same one. Backspace at the start joins it to the one
  before. The arrow keys go from one paragraph to the next.
- In Document, a press below the last line carries on from there. On the canvas, a double press on empty space starts
  words at that spot.
- Paragraphs are as wide as the page. On the canvas they keep that width in one column, and what is below makes room.

### Text is Markdown underneath

- The user sees formatted words, not Markdown signs. What they type (`# `, `- `, `[] `) formats as they type.
- Markdown is what is stored, as it is today, so a note stays readable anywhere.
- New features are added one at a time, each with its own sign in the text. Footnotes are `[^1]`.
- **Nothing is lost.** What a version of the app does not know stays in the note as readable text, unchanged when saved.
- A table with merged cells does not fit in Markdown. It is an object of its own, with a simpler Markdown copy for export.
  This is agreed with the tables work (#3346) before it is built.

## Placing things between paragraphs

Roger asked to put a view, a table and the like inside the text. The details are _Proposed_.

- **Type `/`** to place a note, table, board, calendar, chart, map, saved filter, drawing or file. Typing on narrows the
  list, and Enter picks. Add does the same.
- **It shows the original, in a view of its own.** One table can be a chart in one note and a board in the next. The view
  belongs to the place, and the values to the original.
- **Live** to start with. A change made in it changes the original, and every other place that shows it. **Snapshot**
  keeps it as it is, with its date. **Live** brings it back up to date. _Frozen_ is another thing: a lock that the user
  puts on a note or an item.
- **Stored as one short line** in the Markdown, a paragraph of its own: `[Shown here: table](tk:note/ID?as=table)`. Its
  words are always the same for a view. Where it is not supported, that line stays as readable text.
- **Exported** as a plain table, a picture or a link.
- **No loops.** A note that would show itself shows one line that opens it.
- If the original is deleted, its place says so and offers to bring it back.

### Private things stay private

This is a rule, not a proposal.

- Private (Tier 1) content never reaches an assistant or a cloud tool through an embed. It sees only that something is
  hidden, without a title, a kind or a count.
- A snapshot is as private as its original, and stays so if the original is deleted or made less private.
- To an assistant that can't read the original, the line is `[Something is hidden here](tk:hidden)`. The same goes for
  every snapshot, and for an original that was deleted. An assistant can't save text with that line in it.
- An answer to an assistant never holds what an embed shows, also when it may read the original. It asks for that note
  itself.
- A saved filter shows an assistant only what that assistant may already see.
- The stored line has an id and a view in it, and never a title or a value.
- A test for each of these passes before embeds ship.

## To-dos and comments

|                  | To-do                                                  | Comment                               |
| ---------------- | ------------------------------------------------------ | ------------------------------------- |
| What it is       | A line of the note that can be ticked                  | A remark about words or an object     |
| How to add one   | `[] ` or `/todo` at the start of a line, or the button | Pick words or an object, then Comment |
| Where it is kept | In the words, as `- [ ]`                               | Beside the note, never in its words   |
| Where it shows   | In its place, and in one **Still to do** list          | As a pin, and in the side panel       |
| How it ends      | Ticked                                                 | Resolved. It can be opened again      |

- A comment can also be a to-do. That is how to mark "think this through" on words without changing them.
- The app already draws `- [ ]` as a box that cannot be ticked, and already has a comments type. Both are built on, not
  replaced.
- A comment keeps to its words when they move. If they are deleted, it stays with the object and shows the old words.

### One list of things to do _(Proposed)_

- **Still to do** is a view over every note. It stores nothing of its own.
- _Now_, _Issues_ and _Plans_ stay as they are, for planned work with a due date or priority. **Plan this** makes a Now
  record from a to-do and links the two. From then on the record holds whether it is done, and the box in the note shows
  that. So one thing is never open in one place and done in another.

### Changes to a Baseline or Frozen note _(Proposed)_

Roger's words: a **Baseline** is a dated version to check against, and an assistant's later changes show as a difference in
review. **Frozen** is locked by the user, and an assistant asks before it changes anything. The full rules are in #3457.

| Change                                                   | On a Baseline note                    | On a Frozen note |
| -------------------------------------------------------- | ------------------------------------- | ---------------- |
| Comment, reply or resolve, by anyone                     | Allowed, and never counts as a change | The same         |
| An assistant ticks a to-do, or finishes its linked record | Goes in, and shows in the review     | Asks first       |
| An assistant adds, rewords or removes a to-do            | As for any words                      | Asks first       |

- A comment by an assistant is marked as theirs.
- Where a note is shown inside another, or exported, it shows its baseline until the user has reviewed the change, and
  says that a newer version is waiting.

## Which way it reads

- Each paragraph takes its direction from its own words, so Arabic, Hebrew, Persian and Urdu read right to left without a
  setting, also beside English. The user can set it by hand.
- A note takes its direction from its first words. Its list, boxes, pins and reading order then go from the right.
- **Top to bottom** is a setting for a text, for Chinese, Japanese and Korean (columns from the right) and Mongolian
  (columns from the left).
- English from top to bottom is for later. No common language is written from the bottom up today, so there is no rule for
  it.
- New styles use start and end, never left and right. A test stops new left and right rules in the note's styles.
- The app's own menus stay as they are until the app has those languages.

## Size, turn and flip

| Change        | One object                                                                    | A note inside a note                                       |
| ------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Drag a corner | Pictures and Lettering scale. Writing wraps                                   | **Rearranges it**: the box changes and what is in it wraps |
|               |                                                                               | **Scales it all**: everything in it grows together         |
| Turn          | Any angle, with a small pull at 0, 90, 180 and 270. Shift goes in steps of 15 | As one. What is in it keeps its own angles                 |
| Flip          | Drawings, photos and videos. Labels move but their words are never mirrored   | No                                                         |

- Several things turn as one, around the middle of them all.
- Writing stays upright. It is swapped to Lettering to turn it.
- Marks, labels and comments go with the object.
- Turning shows on Canvas only. Document keeps everything upright. Flipping shows in both.
- **Reset** brings back the size and angle from before the first change, and Undo covers each step.
- Sizes and angles can also be typed, and changed with the keyboard.

## Writing and Lettering

|                     | Writing (copy)                   | Lettering (graphic)                                   |
| ------------------- | -------------------------------- | ----------------------------------------------------- |
| Dragging its corner | Makes the box wider. Words wrap  | Makes the words bigger                                |
| Line breaks         | Fit the space                    | Stay where the user put them                          |
| In Document         | The reading size, full width     | Its own look, upright. It shrinks if it would not fit |
| Size comes from     | Its role: Heading, Body, Caption | Its own size                                          |
| Turning             | No                               | Yes, on Canvas                                        |

1. The words are stored apart from their look. Each view lays out the same words.
2. Lettering is real text: it can be searched, copied, edited and read aloud. It is never stored as a picture.
3. New text starts as Writing. Text added on a photo or drawing starts as Lettering. It is a **label** that belongs to the
   picture, and moves and changes size with it.
4. A swap keeps every word. Writing that becomes Lettering keeps the line breaks it had on screen.

## Themes and overrides

One theme system for the whole app, not one for screens and one for notes. A look is worked out in this order, and the
last one that says something wins:

1. **The app's theme**, light or dark (`web/mission-theme.css`).
2. **The note's theme**, if it has one. It covers the note, not the app's bars and menus.
3. **The role in this note**: Heading, Body, Caption, Lettering, Pen, Marker, Highlighter, Flow pen or Box.
4. **The object**, for only the properties changed on it by hand.

- An object stores only what was changed by hand. Everything else follows when the theme changes.
- Each changed property shows that it is changed, and has a way back to the theme. **Reset all** does it for the object.
- A named colour (Pink, Blue) follows the theme. A colour the user mixed stays the same everywhere, as locked in
  [ink-effects.md](ink-effects.md).
- Changing a role changes every object with that role in the note, except where it was changed by hand.
- The format painter copies the changes made by hand, so the target keeps following its theme for the rest.
- A theme can set colours, sizes, pen widths, line texture, fills, corners, the background and movement.
- Every theme meets 4.5:1 for words and 3:1 for lines, in light and dark. Colour is never the only sign of a meaning.
- Chalkboard (#3190) becomes one of these themes.

**Where it is kept.** A note's theme and role changes are with its other options (`theme` and `roles`). The style of an
item is with its place in the note (`properties_json.style`), beside its size, so the same item can look different in
another note. None of it is in the note itself, so it doesn't count as a change to the note. No database update is needed.

**First version.** Plain, Chalkboard, Notebook, Blueprint and Lively. They set headings, words and boxes. The roles for
pens, captions and Lettering come with those parts.

## Movement

|              | Moving style                           | Animation                               |
| ------------ | -------------------------------------- | --------------------------------------- |
| What it is   | Part of the look, like colour or width | An event with a start and an end        |
| When it runs | All the time, in a loop                | At its moment on the timeline           |
| Set in       | The style panel, a pen or a theme      | The timeline                            |
| Rules        | This page                              | [ink-effects.md](ink-effects.md), #3402 |

- **Lines:** _Flow_ runs the dashes along the line, _Arrows_ sends arrowheads along it, _Wobble_ looks redrawn by hand,
  and _Pulse_ fades in and out.
- **Boxes, photos and other objects:** the border runs round, the fill drifts, or the object pulses.
- Each has a speed, and a direction where that makes sense.
- The **Flow pen** draws lines that already move. A theme or a role can set movement too, and an object can override it.
- **The link:** a timeline can start, stop, or change the speed of a moving style. It comes with Animate (#3402).
- One button pauses all movement in the note. It starts paused when the device is set to reduce motion. Nothing flashes
  more than three times a second. Prints and pictures of the note are still.
- A moving style never changes the points of a line, or their order.

## Build order

Each part is its own issue, reaches TEST first, and lands in the Antigravity app and the browser app together.

| Ship | Parts                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 2    | Search in a note (#3437)                                                                                                             |
| 3    | Typing (#3451), to-dos (#3452), comments (#3453), right to left (#3454), Canvas and Document, pens, roles and themes (#3380, part 5) |
| 4    | Placing things between paragraphs (#3459), footnotes and merged cells (#3456), size, turn and flip (#3455)                           |
| 5    | Moving styles, and their link to the timeline (#3402)                                                                                |
| 6    | Top to bottom (#3454)                                                                                                                |

## Still to settle

- Where the reading order is stored. Only one open pull request at a
  time may add a database update.
- What an older version of the app shows for a drawing that has a place in the note.
