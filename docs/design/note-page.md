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
| **Canvas** and **Document** are two layouts of the same note. Changing the layout changes nothing stored | Roger, on Claude's proposal |
| The word for the shape is **Layout**. A **View** is a layout with its data and filter, saved under a name. This page still says view for a layout in places, until #3860 | Roger, 1 January 2027 |
| Text is treated as copy in some views, with its own size and wrapping, and as a graphic in others    | Roger                       |
| Two kinds of text, **Writing** and **Lettering**, with one button to swap them                       | Roger, on Claude's proposal |
| Themes set the look of each role, pens and sizes included, and any property can be overridden        | Roger                       |
| Lines, arrows, pens, formats and shapes can move, and link with animations                           | Roger                       |
| Movement comes in two kinds: a **moving style** and an **animation**                                 | Roger, on Claude's proposal |
| A blank note is ready to type in, at page width. The same words also show on an endless canvas       | Roger                       |
| To-dos and comments go inside a note, to mark what to think through or fix                           | Roger                       |
| A note opens in the view that was used last                                                          | Roger, on Claude's proposal |
| Every layout links to default properties, and the user can change which ones                         | Roger                       |
| A view doesn't save itself while the user explores, and no work is lost. Not built yet (#3851)       | Roger                       |
| The border of a note takes in everything in it, drawings too. Not built yet (#3849)                  | Roger                       |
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

- A note opens in the view that was used last, on every device: the one that is picked is kept with the note at once, and
  Undo goes back (Roger, 31 December 2026). A new note opens as a Document.
  **This is how it works today, and it changes with saved views (#3851).** Roger decided on 1 January 2027 that a view doesn't save
  itself while the user explores. A change of the look is then a draft that is kept by itself, so nothing is lost, and the saved
  view stays as it was. Words, values and drawings are still saved at once.
- Its name is its first heading, or its first words when it has none. Moving other things on the canvas never renames it.
- A nested note shown in full inside another shows the notes in it as one line each, so nothing nests without end.

## Objects

- Text, drawings, boxes, photos, videos, sounds, web pages, PDFs, other files, tables and other notes are all objects.
- They share one toolbar: style, format painter, align, order, duplicate and delete. Each has the same handles, keys,
  magnets and Undo.
- Paste or drop makes the right kind of object, on the device.
- Ink that starts in empty space becomes a drawing, which is an object. Ink on an object is a mark. It belongs to that
  object and goes with it in every view. A mark on words stays on those words when they wrap.
- A note is as high as its drawings need, in every view that shows it as a card (Roger, #3849). Only what is on the
  screen is higher, and nothing is stored. A height set by hand stays, and so does a card of the standard size on the
  canvas, and a note under a drawing that changes shape with it. A drawing over two notes belongs to the open note and crosses their borders.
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
- **Every layout links to default properties, and the user can change which property or properties it links to.** Lanes of a board
  are Status until the user picks Owner. A layout that needs none, such as Document, says nothing about it. #3841 lists what
  each layout links to, and which ones can't be changed yet.

- **Lines** go between linked items, dashed until the link is checked. They go round items with square corners, and the
  user can lead one another way by dragging it or from its panel. Linked items that are not on the canvas are offered, and
  never added by themselves (#3609). An item inside a group or note on the canvas has no line of its own there.
- The canvas has no edges. It grows on every side, and **See all of it** brings everything into view.

**All research, the list of everything** (Roger, #3902: "Both please but load on demand")

- It starts as the fold-out list: topics that are closed, each with how many items it holds. A topic opens to titles, and a
  title to its words. What is closed is not drawn. What no topic lists is in one row, **Everything else**.
- **Show all the text** shows every note in full, and the browser lays out a note when it comes near the screen. That
  choice stays until the app is opened again.
- What is new or was looked for opens the topics around it, and a filter opens what holds a match (`web/all-notes.js`).

## Typing

- **A new note opens ready to type.** No title comes first, and no kind of item has to be picked.
- **One press selects an item, and a double press or Enter opens it.** A second, slower press on its words or its name
  types there, and so does F2. It is the same with a finger. What is empty needs one press.
- A press on an empty place lets go of what is selected, and keeps what was being typed (Roger, #3848).
- A selected item shows that it can be moved: the pointer is a hand on it, and its bar has **Move**. That button is
  dragged like the item itself, by finger without holding first, and a press on it lists the other ways. A look inside
  something closed stands beside it, says why it shows, and never covers the round buttons.
- The round buttons are the same in every layout: a pen with a ring in the colours of the pens, **+** and search. **+**
  makes a note where the user is, and its tooltip says where: in the group or note that is selected or around what is
  selected, or else in the open note. In All research that is General (Roger, #3853).
- Two joined dots and "1 linked note" stand for links between notes. A paperclip is for files only, and a chain only for
  copying a web address (Roger, #3853).
- An item with nothing in it says **Add words…**, and one press there starts them (#3698).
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
- **Cells of a table can be joined** across and down. It stays a Markdown table in the words, so highlights, history, Undo
  and links work as for any other words. The joined cell keeps its words in its first place. In the other places it takes,
  `{<}` belongs to the cell before it and `{^}` to the one above. An older version shows these signs and keeps them.
- A press on a table opens it in a window, where its cells are typed in and joined. A copy as Markdown is a simple table,
  with empty places instead of the signs. Items with fields are another kind of table, whose rows are notes.

## Placing things between paragraphs

Roger asked to put a view, a table and the like inside the text. The details are _Proposed_.

- **Type `/`** to place a note, table, board, calendar, chart, map, saved filter, drawing or file. Typing on narrows the
  list, and Enter picks. Add does the same. The list starts with what a line can be: a to-do, a heading or a list. With
  nothing chosen, the `/` stays in the words.
- **`/table` makes a new one** in one step (#3541), and so does Add. It starts with three columns and one row, or with what
  was pasted from a spreadsheet. A table with a name like it is offered first. An assistant's table is new for the user to
  check, one Undo takes back all of it, and the assistant never hears of a table that it can't read.
- **It shows the original, in a view of its own.** One table can be a chart in one note and a board in the next. The view
  belongs to the place, and the values to the original. The views are card, table, board, calendar, schedule, hierarchy,
  pivot, map and chart. Those that need dates, links or numbers are offered where there are some. A photo, sound, video
  or file shows as itself, and typing one of those words finds it. A note with a filter shows what its filter leaves. A drawing shows as its lines alone, and
  opens in the note that it is in.
- **Follows** to start with: it shows the newest baseline of the original, and a change made in it changes the original.
  A place can also be **Frozen, with a date**, and then stays at that version until the user presses Update. What a
  decision or a quote uses starts as Frozen. An assistant's words that the user has not kept never show in another note.
  The full rule is in #3457 (Roger agreed it on 31 Dec 2026).
  Its menu has **Freeze**, and then **Update** and **Follow**. The line of a frozen place also names the dated copy:
  `[Shown here: table](tk:note/ID?as=table&kept=COPY)`. A place that shows an older version can't be changed there.
- **Stored as one short line** in the Markdown, a paragraph of its own: `[Shown here: table](tk:note/ID?as=table)`. Its
  words are always the same for a view. Where it is not supported, that line stays as readable text.
- **Exported** as a plain table, a picture or a link.
- **No loops.** A note that would show itself shows one line that opens it.
- If the original is deleted, its place says so and offers to bring it back.

### Private things stay private

This is a rule, not a proposal.

- Private (Tier 1) content never reaches an assistant or a cloud tool through an embed. It sees only that something is
  hidden, without a title, a kind or a count.
- A copy kept that way is as private as its original, and stays so if the original is deleted or made less private.
- To an assistant that can't read the original, the line is `[Something is hidden here](tk:hidden)`. The same goes for
  every such copy, and for an original that was deleted. An assistant can't save text with that line in it.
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

- **Still to do** is a view over every note. It stores nothing of its own. It lists the to-dos in the words and the
  comments to act on, and says that the items of a Checklist are not in it.
- _Now_, _Issues_ and _Plans_ stay as they are, for planned work with a due date or priority. **Plan this** makes a Now
  record from a to-do and links the two. From then on the record holds whether it is done, and the box in the note shows
  that. So one thing is never open in one place and done in another.

### To-dos and comments in a note with a baseline

The **baseline** of a note is the version that the user stands behind (#3457). For to-dos and comments:

- A comment, reply or resolve never counts as a change to the note. One by an assistant is marked as theirs.
- The user's own tick counts as kept, like all that they type.
- An assistant's tick, also by finishing the linked record, is new since the baseline until the user keeps it.
- Adding, rewording or removing a to-do counts as any change of words.

## Which way it reads

- Each paragraph takes its direction from its own words, so Arabic, Hebrew, Persian and Urdu read right to left without a
  setting, also beside English.
- A note takes its direction from its first words. Its list, boxes, pins and reading order then go from the right. Items
  on a map stay where they were put.
- The user can set it by hand, under **Reads** in the menu of a note or a text: By its words, From the left or From the
  right. By hand is for all of its words. It is kept beside the note, so it takes no check off and adds no hidden signs to
  the words.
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
- A drawing turns with its own lines and shows the same in every view, because it belongs on what it was drawn over. See
  [pen-styles.md](pen-styles.md), "Turn and flip".
- **Reset** brings back the size and angle from before the first change, and Undo covers each step.
- Sizes and angles can also be typed, and changed with the keyboard.

Built so far (#3455):

- On a canvas, notes, photos and videos turn: with the handle under the selected item, from More with 15 and 90 degrees to
  each side or a number, and with the comma and the full stop, which turn by one degree with Shift. **Upright** puts them
  straight.
- Photos flip in every layout. A flipped photo leans the other way after that, as in a mirror.
- The angle and the flip are kept with the place, in `properties_json.look`, so the same item can stand another way in
  another note. An app that does not know them shows the item upright and keeps them.
- The place of a turned item is that of the box round it. Magnets, lining up and making way go by that box. When it
  turns, its middle stays where it is. When its corner is dragged, the corner across from that one stays.
- A drawing that is on an item turns with it. Moved or changed while the item is turned, the drawing goes over the item
  and stays upright, and a new one starts like that. It still moves along.
- Things inside a note that is turned can be read, opened and written in. Moving them on its canvas and dragging their
  corner need that note open or upright.

- The Size menu of a note, photo or video on a canvas has **Scale it all**, from 50% to 200%, and says what dragging the
  corner does: **Rearranges** or **Scales it all**. A photo or video starts with the second, a note with the first. The
  arrow keys on the corner do the same as a drag.
- How large it shows is kept beside the angle, and 100% brings back the size from before. A drawing on the item grows
  with it. Anything from a quarter to eight times as large is possible. In other layouts it shows as always.

Not built yet: Lettering, flipping videos (their buttons would be mirrored too), turning
several with one handle, and one Reset for the size and the angle together.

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

**Built so far (#3402): lines.** Movement in the Style panel of a drawing and of a pen has Still, Flow, Arrows, Wobble and
Pulse, with a speed, and a direction for Flow and Arrows. The Flow pen is one of the pens that the app starts with.

- It is part of the pen: `move`, `pace` and `course` (`web/ink-motion.js`). So it is copied, split, joined and undone like
  the texture, and needs no row of its own.
- Flow gives a solid line dashes, and a round tip, because the other tips are shapes that can't run along it.
- Lines move only in the note that is open. In a list, in the full view, in print and in pictures they stand still, with the
  arrows spread along the line.
- **Pause what moves** is at the top of a note, only while something in it moves. It holds for every note until the app closes.
- Speeds are limited, so that no dash, arrow or pulse comes by more than three times in a second.

**Items** have Movement and a speed in their style, beside the edge: the border runs round, a fill with a pattern drifts, or
the item pulses. It is `box.move` and `box.pace`, so a theme, the Boxes of a note, and one item can set it, in that order.
What runs or pulses is drawn over the edge of the item. Its words stay as they are, and so do the effects of a timeline.

**On a timeline**, something that moves has Start moving, Stop moving and Change its speed (`web/note-motion-time.js`). It is an
effect of the kind `motion` with `does`: `start`, `stop`, `slow`, `medium` or `fast`.

- It can be on a drawing, some of its lines, an item with the lines on it, or a group.
- Before a Start that comes first, it stands still. After that, each change holds until the next one.
- It goes on from where it was, so nothing jumps. The speed is never more than three times in a second.
- It happens at once, so the length of its bar changes nothing.
- While the timeline is closed, all moves as its style says.

Not built yet: a theme that comes with movement.

## Build order

Each part is its own issue, reaches TEST first, and lands in the Antigravity app and the browser app together.

When each part comes is in [roadmap.md](roadmap.md), the one place for that. How pens, text styles and the format painter
work is in [pen-styles.md](pen-styles.md).

## Still to settle

- Where the reading order is stored. Only one open pull request at a
  time may add a database update.
- What an older version of the app shows for a drawing that has a place in the note.
