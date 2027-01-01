---
title: 'Pens, text styles and the format painter. Design rules'
status: approved by Roger on 31 December 2026, from the mock-up (being built)
issue: '#3495'
scope: how a line, a text and a background look, how to pick and copy a look, and how pens behave
---

# Pens, text styles and the format painter

How a line or a text looks, and how to change it. Drawings as items, split, join, merge, align and magnets are in #3337,
section 7. Roles and themes are in [note-page.md](note-page.md). Tidy, Paint and Animate are in
[ink-effects.md](ink-effects.md). When each part comes is in [roadmap.md](roadmap.md).

## Decisions

| Decision                                                                                                        | By                                                                |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Fuller styling for pens: width, colour and more                                                                 | Roger                                                             |
| A chalk pen and a chalkboard                                                                                    | Roger                                                             |
| The same styles work on text                                                                                    | Roger                                                             |
| Patterns and textures, also from the user's own pictures                                                        | Roger                                                             |
| A format painter                                                                                                | Roger                                                             |
| Standard icons and shortcut keys                                                                                | Roger                                                             |
| Double-click opens the full view, with the style panel open. One click shows the style bar                      | Roger. The one click is Claude's proposal                         |
| The newest drawing is selected by itself                                                                        | Roger                                                             |
| The pencil is put away when the view changes                                                                    | Roger                                                             |
| No scissors icon for Split, because it means Cut and paste                                                      | Roger                                                             |
| **As I draw**: a pen can smooth or shape a line as it is drawn. It starts on Free, so nothing changes by itself | Roger, on Claude's proposal                                       |
| **Pencil draws, finger scrolls**, and **Lock a finished drawing**                                               | Claude's proposals. Roger answered "Go with all" to a longer list |

## What is built

| Built                                                                                            | Not yet                                                                                  |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Width, colour, strength, line, tip, texture and ends                                             | Under the words, and a brush that gets thicker when pressed harder                       |
| As I draw, for new lines on the note                                                             | As I draw for a line that is added in the full view                                      |
| Split with a loop or a press, picking several drawings, Join, Line up and magnets, Turn and flip, Merge shapes | Merging some lines of one drawing                                                                    |
| Saved pens, kept on each device                                                                  | Pens shared by devices, or chosen by a theme                                             |
| Style for a selected drawing, or for one line in the full view                                   | Double-click opens the panel too. For now it opens the full view, and Style is one press |
| The newest drawing is selected when the user presses Stop                                        | Selected when the pen lifts, joining near lines, Keep apart, and locking                 |
| Styles for items and roles, and the format painter for those                                     | Styles by word, the painter from ink to text, and fills with patterns or pictures        |

Keys 1 to 9 choose a pen while drawing.

## A line

| Setting         | Choices                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| Width           | Half a pixel to 60                                                      |
| Colour          | Named colours, each a dark and light pair, or any colour the user mixes |
| Strength        | 10% to 100%                                                             |
| Line            | Solid, dashed or dotted                                                 |
| Tip             | Round, flat (highlighting, calligraphy) or brush                        |
| Texture         | None, chalk, pencil or crayon                                           |
| Ends            | Plain, an arrow at the end, or at both ends                             |
| Under the words | On or off, as a highlighter needs                                       |
| As I draw       | Free, Smooth, Shapes or Straight. Starts on Free                        |

- **A named colour follows the theme. A mixed colour stays the same in dark and light.** A warning shows when it would be
  hard to see on the note as it shows now.
- **Restyling changes only the setting that was touched.** It never changes a line's points, id or order.

## Saved pens

- It starts with Everyday pen, Highlighter, Chalk, Arrow, Dashed line and Paint brush. The user can save more.
- Changing the pen in use does not change the saved one until **Save**.
- **Make it like one of my pens** gives a picked line the look of a saved pen.

## Text

- Words use the same colours, strength and textures as ink. They also have size, thickness, italic, underline (solid,
  dashed, dotted or wavy), a fill, a border, corners and alignment.
- The first press picks the whole drawing or text block, and the next one a line or a word.

## Fills and backgrounds

| Kind                   | Choices                                                |
| ---------------------- | ------------------------------------------------------ |
| Boards                 | Chalkboard, blackboard, whiteboard, brown paper        |
| Patterns               | Lined, squared, dotted, stripes, hatch, zigzag, bricks |
| Textures               | Wood, stone, linen, paper, water, grass                |
| The user's own picture | Repeated or stretched. It is made small on the device  |

- A board also sets its note to dark or light, so that the words stay readable.
- Only a closed shape can be filled. An open one says so.
- Chalkboard as a theme for the whole app is #3190.

## Format painter

- **One press copies a look once. A double press stays on** until Esc or Done.
- It works from ink to ink, from text to text and between the two, for the settings that both have.
- It copies what was changed by hand, so the target keeps following its theme for the rest.

## Drawing and picking

- When the pen lifts, the newest drawing is selected, with its style bar beside it.
- A line drawn near the newest drawing joins it, however long the user waits. The lines stay separate.
- The pen, the highlighter and the eraser are put away when the note, its layout or the screen changes. The line that is
  being drawn is saved first.
- **Keep apart** undoes that for one line, and **Esc** finishes the drawing.
- **Esc** in the middle of a line leaves out that line and keeps the pen. The next Esc puts the pen away.
- Pencil draws, finger scrolls: a palm or finger leaves no mark while a pencil is used.
- A locked drawing can't be moved or changed until it is unlocked.

## Split and join

| Action                | How                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Split off a part      | Press **Split** and draw a loop round it. Then drag it, style it, tidy it, or press **Split off** |
| Cut a line in two     | Press **Split**, then press the line where the cut goes                                           |
| Split off whole lines | Pick a line in the full view and press **Split off**                                              |
| Pick several drawings | Shift and a press, or **Pick more** and then presses, a loop, or **+** for the nearest one        |
| Join them             | **Join**, or ⌘G                                                                                   |

- **A loop saves nothing on its own.** Esc makes the lines whole again.
- A loop cuts the lines that cross it. When more are picked with a loop, a drawing counts when most of it is inside.
- A split and what is done with the part are one step in Undo.
- Lines keep their id, order, pen and first version when they change drawing. An effect on a line goes with the line, and
  one on the whole drawing goes to both parts.
- Joining keeps the lines separate. The drawing that was made first takes the others in.
  A link to one of the others finds nothing after that, until Undo.
- A drawing that has an effect on the whole of it, or that is in more than one note, can't be joined to another. The app
  says why.
- While several are picked, they move, change style and are deleted together. Tidy, Split, Erase and Full view wait for one.

## Merge shapes

Pick two or more closed shapes, press **Merge**, then one of these. A drawing with two closed lines has the button too.

| Choice            | What is left                                                               | It looks like     |
| ----------------- | -------------------------------------------------------------------------- | ----------------- |
| Union             | One shape from all of them                                                 | The one at the back |
| Fragment          | The pieces that they cut each other into, each a drawing of its own        | The front one there |
| Overlap only      | Where all of them overlap                                                  | The one in front  |
| Cut out           | The one at the back, without what is under the ones in front of it         | The one at the back |
| Leave out overlap | All of them, without where two overlap                                     | The one at the back |

- It is only ever done by a press. Undo brings back the first lines with their ids, as one step.
- Lines that are open stay as they are. A drawing with frames can't be merged.
- The panel says so first when the timeline uses one of the drawings. Effects on a part go on with what is made from it.
- Pieces under 12 square pixels, or thinner than about one, are left out. So is a hole under 6.
- **A shape with holes is one line**, so it moves, turns and is saved as any other (`web/ink-rings.js`). Its pen has
  `inside: 'holes'`, and its points go from the outline straight to each hole and back. An app that does not know this
  shows that way as a line. The eraser and Tidy treat each ring by itself. Split takes it as a whole.
- The sums are in `web/ink-merge.js`, without a library. The server takes the first lines off and puts the new ones in, all
  or nothing (`src/core-repo-ink-merge.mjs`).

## Line up and magnets

- **Line up** has Left, Centre, Right, Top, Middle and Bottom, and the same room Across or Down. The room needs three or
  more: the first and the last stay.
- Several drawings line up with the outer edges of them all, and one alone with the page. In the full view, the lines of
  a drawing line up with each other.
- Items on a map have the same choices in their menu. What a drawing holds together goes as one. Nothing is put on top of
  something else, so an item that would be makes way: down, or to the right when they are in a row.
- **Magnets** pull a dragged drawing into line with other drawings and with the middle of the page, and a line in the full
  view with the other lines. A thin line shows what it lined up with. The pull is 6 pixels on the screen at any zoom.
- Ctrl or ⌘ does without them for one drag. **Magnets** in the menu of the note turns them off for that note.

## Turn and flip

- A drawing that is selected has a **handle** on a short line under or above its box. Dragging it turns the drawing, with a
  pull of 4 degrees to each quarter turn. Shift goes in steps of 15, and Ctrl or ⌘ does without the pull.
- **Line up and turn** has 15 and 90 degrees to each side, the angle as a number, **Upright**, and Flip left to right or top
  to bottom. The comma and the full stop turn by 15 degrees, and with Shift by one.
- Several drawings turn and flip as one. **Upright** puts each of them upright round its own middle.
- The lines themselves turn, round the middle of the smallest circle that holds them, so turning back brings them back to
  where they were. How far a drawing is turned is stored with it, and goes along to a part that is split off.
- **A drawing shows turned in every view**, also in Document, because it belongs on what it was drawn over. A line that is
  picked in the full view turns too, and has no angle of its own.
- Each is one step of Undo.

## Keys and icons

| Key     | Does             | Key | Does       |
| ------- | ---------------- | --- | ---------- |
| D       | Draw             | B   | Background |
| V       | Select           | T   | Tidy       |
| E       | Erase            | ⌘G  | Join       |
| [ and ] | Thinner, thicker | ⇧⌘G | Split      |
| , and . | Turn left, right |     |            |

- Keys go through the app's one list of shortcuts (#3425), which settles any clash.
- Icons come from one openly licensed set, Lucide (ISC licence). Each has a name for screen readers.

## Rules

- What a pen has beyond colour and width is stored with the drawing, so a style can be changed or taken off at any time.
- Everything runs on the device. No picture or drawing is sent anywhere to be styled.
- Styles never affect the rules for ink in #3337: every line keeps its id, order and direction.
- Each part reaches the Antigravity app and the browser app together, and follows the [screen standard](ui-standard.md).
