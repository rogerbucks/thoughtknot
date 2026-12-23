---
covers: "How the canvas feels to use: boxes stay where they are dropped, picked boxes act as one, and the view moves and zooms freely."
---

# 40. Canvas feel

The canvas answers at once and does what a person who knows other whiteboards expects. This area adds to Board
behaviour ([05](05-board.md)) and to the gestures in Interface ([30](30-interface.md)). It changes only
what the right button does, and what a held main button does.

## Standards that apply

- WCAG 2.2, 2.1.1 Keyboard: every box and line can be reached, picked, moved, linked and opened with keys.
- WCAG 2.2, 2.5.7 Dragging Movements: Size and place ([05](05-board.md)) moves and resizes with no drag.
- WCAG 2.2, 2.5.8 Target Size (Minimum): the sign's buttons are at least 44 by 44 pixels.
- Platform shortcuts (Apple Human Interface Guidelines, Windows): Select all, Delete, Escape, Undo and Redo. Exceptions:
  none.
- A right click that opens a menu at once is a platform convention too (Windows, macOS). Exception: on a canvas the owner
  chose a long click, so that the drag is free for the other tool.
- Zoom at the pointer, Space and a drag, Shift+1 and Shift+2 follow common design-tool practice too.
- Ctrl+D or ⌘D for a copy follows common design-tool practice, not a formal standard.

## Nothing jumps back

- **A dropped box stays.** It shows at its new place at once, and the save follows. It never returns to its old place
  while the save is on its way. Moves by Tidy up, groups and arrow keys follow the same rule.
- **A quick second move waits its turn.** It is saved after the first one lands, so it never counts as a clash with
  someone else.
- **A save that fails says so.** The box goes back to its saved place.

## Links follow

Links stay joined to a box, and to a group, while it is dragged or resized.

- **A link is a smooth curve.** It leaves from the middle of a side and arrives at the middle of a side. The two sides
  are the ones that face each other across the wider gap, so a parent's links leave from below towards its children.
- A label sits on the middle of its line. Boxes that touch or overlap keep a short straight line.

## The middle of a gap

- **A dragged box snaps to the middle of the gap between two neighbours.** A parent then sits centred above two children.
  It works for two boxes side by side, and for two boxes in a column.
- A dashed line shows the middle, and a bar shows the gap.
- **The middle wins.** It pulls from about 10 screen pixels, and other magnets from 7. When both are in reach, the box
  goes to the middle. The edges of the gap keep their own magnets a little further out.
- A box that stands in the gap splits it, and each part has its own middle.
- Ctrl or ⌘ places a box exactly, as with the other magnets ([05](05-board.md)).

## Several boxes as one

Shift-click, a drag over empty space on a computer, Lasso, or Ctrl+A (⌘A) picks boxes. Then:

| Action                | Result                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Drag any picked box   | All of them move and keep their arrangement                                                       |
| Arrow keys            | They move 8, or 1 with Shift. Presses that follow each other are one save                         |
| Ctrl+D or ⌘D, or Copy | Copies of the notes and pictures, with the links between them. The copies are now the picked ones |
| Delete                | Notes and items leave the page and are kept. Pictures and group frames are deleted                |
| Colour                | One highlight colour for every picked note, or none                                               |
| Escape, or Clear      | Nothing is picked                                                                                 |

- Each action is one change with one Undo.
- Colour uses the same selector as a single note ([30](30-interface.md)). Opening it changes nothing. Items keep the
  colour that shows their status.
- Moving several boxes changes no group. Dropping a single box in or out of a group still does.
- Picked notes and items stay in the workspace ([41](41-finding-things.md)). On the Main
  canvas every item stays, and the message says so.
- Each copy is marked "copy, not checked" and keeps the id of its original. Copies of several boxes have no "copy of"
  links drawn, so the canvas stays readable. Items are not copied this way.
- Dragging a box that is not picked moves only that box.

**The sign.** With several boxes picked, a sign says how many. It offers Group, Copy, Remove and Clear, on a phone and
on a computer. With only pictures or frames picked, Remove reads Delete.

## A bar for several

- **Two or more picked objects have one bar.** It is beside them, never on top of them, and follows the canvas. It says
  how many are picked. It steps aside during a drag, and Escape clears it with the picks.
- **On the bar:** New page with these, Copy, Summarise, Group, Colour, Tags and Delete. More adds Link in order, Tidy,
  Details and Ask Claude, and Show flow when links join what is picked. On a phone the same list is under Tools in the sign.
- **Each acts at once.** None asks first. Undo takes it back. Tags opens its own window, because it needs words.
- **New page with these** opens a page with the same notes and items, in the same layout and with their links. They are
  not copies, and they stay on the first page too. A picture lives on one canvas, so it is copied. Drawings are left
  out, and the message says so. Undo goes back to the first page.
- **Summarise** makes one note beside them. It is by Claude, linked to each source, and not checked. The rules for
  derived notes and for held content apply (spec 29).
- **Group** makes the group first and opens its name for typing.

## By keyboard

- **Tab goes to one box,** the one the keyboard was on last, or else the first. A canvas with many boxes is one stop.
  Lines and the cards of sections and sub-pages are stops of their own.
- **The arrow keys go to the closest box in that direction.** Page Down and Page Up go to the next and the one before, in
  reading order, and Home and End to the first and the last. The canvas scrolls to keep the box in view.
- **Space picks the box,** and Shift+Space adds it to what is picked. The arrow keys then move what is picked. Escape
  lets it go. Space held after a click still moves the canvas.
- **Enter opens or edits,** as a double-click does.
- **Tab from a picked box goes to its actions.** The arrow keys go from one to the next, and Escape goes back to the box.
- **Linking:** press L, then Enter on each of the two, or use Link in the actions. The arrow keys go to the second one.
- After a redraw, a form or a menu, the keyboard is back on the box it was on.

## Links to sections and sub-pages

- **A card can be linked** to a note, an item, a picture or another card, in every way a note can. The line follows the
  card.
- **The link keeps the section or the page itself,** not its card. It shows on every canvas where both ends show.
- Deleting the section or the page takes its links along, and Undo brings them back. A copy of a page links to the
  copies of its sections and sub-pages. Moving to another workspace takes a link along only when both ends go.

## Getting around

The canvas has no edge. A box can sit left of or above the first corner, and there is room to move on every side.

| Action                                             | Result                                                 |
| -------------------------------------------------- | ------------------------------------------------------ |
| Pinch on a trackpad, or Ctrl or ⌘ and the wheel    | Zoom from 10% to 400%. What is under the pointer stays |
| Wheel, or two fingers on a trackpad                | The canvas moves, also from Fit                        |
| Space and a drag, or a drag with the middle button | The canvas moves, also when the drag starts on a note  |
| + and −                                            | One zoom step. The middle of the view stays            |
| 0                                                  | Actual size, 100%                                      |
| Shift+1                                            | Fit: every box shows                                   |
| Shift+2                                            | What is picked fills the view, at most 150%            |

- **The view stays put.** A redraw, or a change by someone else, never moves what is on the screen. Each canvas opens
  where it was left. A new one opens at its first box.
- **The dots belong to the canvas.** They move and zoom with it.
- **The controls never cover each other.** The dock and the zoom share a line while both fit. With less room the zoom goes
  one line up, and the minimap stays above it. The minimap steps aside when the sign for picked boxes needs its place.
  A phone has no minimap.
- **The minimap** shows every box, and a frame for the view. It sits above the zoom control on a computer. A press or
  a drag on it goes there.
- The browser's own zoom keys, Ctrl or ⌘ with +, − and 0, still zoom the page.
- While a note is open for typing, the canvas can move but not zoom, and these keys type.

## Picking by a click

- **A click on or near something picks the closest one.** Near is 10 screen pixels, or 22 for a finger, at any zoom. It
  works for thin links and ink as well as for boxes.
- With a mouse, an outline shows what a click would pick.
- A note, picture or link comes before the group frame around it.
- **A click on the same place again goes to what lies beneath,** and then round to the top one.
  After Escape it starts from the top.
- **A bar opens beside what was picked.** It holds the actions for that kind of object, and never lies on top of it.
  Escape, a drag or a click elsewhere puts it away. Details are one press away, and never open by themselves.

**The bar of a link** has its label, its arrow, Show flow and Delete. The arrow is at neither end, on the left, on the right, or at
both ends. For a link that stands, that is top and bottom. The choice is saved as the link's direction
([02](02-data-model.md)). A new link keeps the arrow at its end. Each choice is one change with one Undo.

**Flow** is a way to show a link: dots travel along the line to its arrow. It is off until the person asks.

- **Show flow** is on a link's bar and in its menu. For several, it is under More, and covers the links between what is
  picked. Stop flow takes it off.
- The dots go to the arrow. With an arrow at both ends they leave the middle for each end. A link with no arrow has no
  flow, because nobody said which way it goes. Its flow comes back with its arrow.
- With less motion, on the device or in Settings, the dots stay and stand still.
- The dots move with every frame of the screen. With more than 150 lines of them in view they move 30 times a second,
  so a large canvas stays quick.
- It is only a look. The label, the direction and the status of the link do not change ([02](02-data-model.md)).

## The right button

| Action                             | Result                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------- |
| Hold it still for half a second    | The menu for what is under the pointer opens                               |
| Drag, with Select or Lasso on      | The canvas moves                                                           |
| Drag, with Pan on                  | Boxes are picked in a rectangle. With Shift they join what is picked       |
| A quick right click                | Nothing                                                                    |
| Ctrl and a click on a Mac trackpad | The menu opens at once. Ctrl and a right click does the same on a computer |

- A right drag may start on a note, and never moves that note. The chosen tool stays on.
- **A slow start still drags.** When the menu has already opened and the pointer then moves on with the button down, the
  menu closes and the drag goes ahead.
- The Menu key and Shift+F10 open the menu of the selected box, or of the canvas when nothing is selected.
- Beside a note being typed in, a right press saves the note and does nothing else. In the text, the browser's own menu
  opens.
- Outside a canvas, a right click opens the menu at once, as before.

## The main button held still

- Held still for half a second, the main button opens the same menu, as a long press with a finger does. On a note it is
  that note's menu, and on empty space it is the tools.
- The menu stays when the button comes up. No note is added and nothing is selected by that release.
- A drag after the menu has opened closes it, and moves the note or does what the chosen tool does.
- A held press does nothing extra while a drawing tool, Lasso or a link is on, or while a note is open for typing.
- A redraw during a press, such as a change by someone else, does not end the drag that follows.

## Adding ideas fast

- **Note adds one in the middle.** The Note button, or N, puts a new note in the free place nearest the middle of the
  view. When every place in view is taken, it goes a little beside the middle, on top.
- **A note can be dragged from the button.** It opens where it is dropped. Escape, or a drop outside the canvas, adds
  nothing.
- **A click on empty canvas adds nothing.** It only clears what is selected. A tap on a phone does the
  same. There, Note comes first in Tools, and is in the ring a long press opens.
- **A new note opens for typing and drawing at once**, in the editor ([47](47-note-pieces.md)). It waits for no save. It is saved with its words when the typing ends, as one
  change with one Undo. A note left without a word is never saved, unless it holds a piece ([47](47-note-pieces.md)).
- **A save that fails gives the words back.** A window shows them, with Save again.
- **The link dot makes the next note.** A tap on it opens a new note beside the first, already linked. A drag to empty
  space opens it there. The note and its link are one change.
- **Pasted text becomes notes.** Each line is one note, without its list mark. Blank lines split the text into
  paragraphs instead. At most 50 notes come from one paste, and the message says how many lines were left out. They are
  picked, so they move together, and one Undo takes them all back.
- A box that is gone, for example after Undo, is no longer selected.

## Shapes

- **Eight shapes.** Rectangle, rounded, ellipse, diamond, triangle, hexagon, slanted and drum. Shapes is in the dock
  beside Note, in Tools on a phone, and on S.
- **One press makes one.** It opens for typing in the middle of the view. A shape can also be dragged to its place.
- **A shape is a note with an outline.** Its record is a note with one more field, `shape`. So it holds text, links,
  tags, comments and colours, and it shows in search, Document and Outline.
- **A shape may have no words.** It then goes by the name of its shape. A plain note without words is still not saved.
- **Any note can become a shape, and go back.** Shape is under More on its tools. Everything else about it stays.
- **Text sits in the middle and stays inside.** The shape grows when its words need more room.
- **A link ends on the outline**, not on the box around it.

## Undo and Redo

- **Every change made on a canvas can be taken back,** step by step, up to 50 steps, and made again. That covers adds,
  moves, sizes, words, links, groups, copies and deletes.
- **Keys and buttons.** Ctrl+Z or ⌘Z is Undo. Ctrl+Shift+Z, ⌘⇧Z or Ctrl+Y is Redo. On a computer the buttons sit beside
  the zoom. On a phone they come first in Tools, which stays open for the next press.
- **One press or key is one step,** however many records it changed. A new change ends what could be made again.
- **It never writes over someone else.** When they changed the same thing since, the step is left out, and a message
  says so. Their changes to other things stay.
- **A step belongs to the page it was made on,** also when its save lands after another page was opened.
- **Undo of an add deletes only what is unchanged.** When the note or item was changed since, for example confirmed, it
  stays.
- The Undo in a message works as before, so it does not look for later changes. It counts as a step back. When the
  latest message offers an Undo for something that is no canvas change, Ctrl+Z takes that one first.
- Each canvas has its own steps. They last until the page is reloaded. Claude's own changes are not steps here: their
  message and the history of the note take them back.
- **A click picks a box at once.**
