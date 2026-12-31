---
title: 'Notes: one page, any object. Design rules'
status: direction agreed by Roger on 31 December 2026, mock-up in progress (not built)
issue: '#3337, #3380, #3402'
scope: how a note shows its objects as a canvas or a document, kinds of text, themes with overrides, and movement
---

# One page, any object

How a note becomes one page of objects, seen as a canvas or as a document, with text that wraps or scales, themes, and
moving styles. The note screen's own spec is #3337. Themes across the whole app are #3380. The timeline is #3345 and
[ink-effects.md](ink-effects.md).

**Status, 31 Dec 2026.** Roger agreed the direction. The details marked _Proposed_ are Claude's, and are settled on a
mock-up before any app code changes. Nothing here changes a stored note.

## Decisions

| Decision                                                                                          | By                              |
| ------------------------------------------------------------------------------------------------- | ------------------------------- |
| A drawing is part of a note, one more kind of media, and not a layer of its own                   | Roger                           |
| A note is one page of objects, and any media can be put on it                                     | Roger, on Claude's proposal     |
| The same objects show as **Canvas** or **Document**. Changing the view changes nothing stored      | Roger, on Claude's proposal     |
| Text is treated as copy in some views, with its own size and wrapping, and as a graphic in others | Roger                           |
| Two kinds of text, **Writing** and **Lettering**, with one button to swap them                    | Roger, on Claude's proposal     |
| Themes set the look of each role, pens and sizes included, and any property can be overridden     | Roger                           |
| Lines, arrows, pens, formats and shapes can move, and link with animations                        | Roger                           |
| Movement comes in two kinds: a **moving style** and an **animation**                              | Claude, told to Roger. Proposed |
| A mock-up comes first. The app changes after Roger has judged it                                  | Roger                           |

## Objects

- Text, drawings, boxes, photos, videos, sounds, web pages, PDFs, other files, tables and other notes are all objects.
- They share one toolbar: style, format painter, align, order, duplicate and delete. Each has the same handles, keys,
  magnets and Undo.
- Paste or drop makes the right kind of object, on the device.
- Ink that starts in empty space becomes a drawing, which is an object. Ink on an object is a mark. It belongs to that
  object and goes with it in every view. A mark on words stays on those words when they wrap.
- Existing drawings are not converted. **Make it a drawing** and **Make it a mark** switch one, when pressed.

## Canvas and Document

|                 | Canvas                           | Document                                    |
| --------------- | -------------------------------- | ------------------------------------------- |
| Place           | Anywhere on the page             | One after another, in reading order         |
| Moving          | Drag, with magnets               | Earlier and Later                           |
| Getting closer  | Zoom, which magnifies everything | Reading size, which changes only Writing    |
| Starts on _(Proposed)_ | Computer                  | Phone                                       |

- Every object has a place in the **reading order**. Until the user sets it, it is worked out from the canvas: top to
  bottom, then left to right. Changing it never moves anything on the canvas. Screen readers and Document use it.
- Every layout keeps the reading order, and treats every kind of object alike.

## Writing and Lettering

|                      | Writing (copy)                    | Lettering (graphic)                                   |
| -------------------- | --------------------------------- | ----------------------------------------------------- |
| Dragging its corner  | Makes the box wider. Words wrap   | Makes the words bigger                                |
| Line breaks          | Fit the space                     | Stay where the user put them                          |
| In Document          | The reading size, full width      | Its own look. It shrinks if it would not fit          |
| Size comes from      | Its role: Heading, Body, Caption  | Its own size                                          |
| Turning              | No                                | Yes                                                   |

1. The words are stored apart from their look. Each view lays out the same words.
2. Lettering is real text: it can be searched, copied, edited and read aloud. It is never stored as a picture.
3. New text starts as Writing. Text added on a photo or drawing starts as Lettering. It is a **label** that belongs to the
   picture, and moves and changes size with it.
4. A swap keeps every word. Writing that becomes Lettering keeps the line breaks it had on screen.

## Themes and overrides

One theme system for the whole app, not one for screens and one for notes. A look is worked out in this order, and the
last one that says something wins:

1. **The app's theme**, light or dark (`web/mission-theme.css`).
2. **The note's theme**, if it has one. It covers the page, not the app's bars and menus.
3. **The role in this note**: Heading, Body, Caption, Lettering, Pen, Marker, Highlighter, Flow pen or Box.
4. **The object**, for only the properties changed on it by hand.

- An object stores only what was changed by hand. Everything else follows when the theme changes.
- Each changed property shows that it is changed, and has a way back to the theme. **Reset all** does it for the object.
- A named colour (Pink, Blue) follows the theme. A colour the user mixed stays the same everywhere, as locked in
  [ink-effects.md](ink-effects.md).
- Changing a role changes every object with that role in the note, except where it was changed by hand.
- The format painter copies the changes made by hand, so the target keeps following its theme for the rest.
- A theme can set colours, sizes, pen widths, line texture, fills, corners, the page behind and movement.
- Every theme meets 4.5:1 for words and 3:1 for lines, in light and dark. Colour is never the only sign of a meaning.
- Chalkboard (#3190) becomes one of these themes.

## Movement

|               | Moving style                                     | Animation                                            |
| ------------- | ------------------------------------------------ | ---------------------------------------------------- |
| What it is    | Part of the look, like colour or width           | An event with a start and an end                     |
| When it runs  | All the time, in a loop                          | At its moment on the timeline                        |
| Set in        | The style panel, a pen or a theme                | The timeline                                         |
| Rules         | This page                                        | [ink-effects.md](ink-effects.md), #3402              |

- **Lines:** _Flow_ runs the dashes along the line, _Arrows_ sends arrowheads along it, _Wobble_ looks redrawn by hand,
  and _Pulse_ fades in and out.
- **Boxes, photos and other objects:** the border runs round, the fill drifts, or the object pulses.
- Each has a speed, and a direction where that makes sense.
- The **Flow pen** draws lines that already move. A theme or a role can set movement too, and an object can override it.
- **The link:** a timeline can start, stop, or change the speed of a moving style. It comes with Animate (#3402).
- One button pauses all movement in the note. It starts paused when the device is set to reduce motion. Nothing flashes
  more than three times a second. Prints and pictures of the note are still.
- A moving style never changes the points of a line, or their order.

## Still to settle

- Where the note's theme, role changes, reading order and hand-made changes are stored. Only one open pull request at a
  time may add a database update.
- What an older version of the app shows for a drawing that has a place in the note.
- Which themes ship first, and which part of #3380 has to come before them.
