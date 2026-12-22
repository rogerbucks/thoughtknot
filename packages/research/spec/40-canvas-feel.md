---
covers: "How the canvas feels to use: boxes stay where they are dropped, picked boxes act as one, and links follow a drag."
---

# 40. Canvas feel

The canvas answers at once and does what a person who knows other whiteboards expects. This area adds to Board
behaviour ([05](05-board.md)) and to the gestures in Interface ([30](30-interface.md)). It changes none of them.

## Standards that apply

- WCAG 2.2, 2.1.1 Keyboard, and 2.5.7 Dragging Movements: arrow keys move what is picked.
- WCAG 2.2, 2.5.8 Target Size (Minimum): the sign's buttons are at least 44 by 44 pixels.
- Platform shortcuts (Apple Human Interface Guidelines, Windows): Select all, Delete and Escape. Exceptions: none.
- Ctrl+D or ⌘D for a copy follows common design-tool practice, not a formal standard.

## Nothing jumps back

- **A dropped box stays.** It shows at its new place at once, and the save follows. It never returns to its old place
  while the save is on its way. Moves by Tidy up, groups and arrow keys follow the same rule.
- **A quick second move waits its turn.** It is saved after the first one lands, so it never counts as a clash with
  someone else.
- **A save that fails says so.** The box goes back to its saved place.

## Links follow

Links stay joined to a box, and to a group, while it is dragged or resized.

## Several boxes as one

Shift-click, a drag over empty space on a computer, Lasso, or Ctrl+A (⌘A) picks boxes. Then:

| Action                | Result                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Drag any picked box   | All of them move and keep their arrangement, also at the canvas's edge                            |
| Arrow keys            | They move 8, or 1 with Shift. Presses that follow each other are one save                         |
| Ctrl+D or ⌘D, or Copy | Copies of the notes and pictures, with the links between them. The copies are now the picked ones |
| Delete                | Notes, pictures and group frames go, with their links                                             |
| Escape, or Clear      | Nothing is picked                                                                                 |

- Each action is one change with one Undo.
- Moving several boxes changes no group. Dropping a single box in or out of a group still does.
- Deleting picked items takes them off this canvas only. They stay in the workspace. An item that a filter shows here
  stays, and the message says so.
- Each copy is marked "copy, not checked" and keeps the id of its original. Copies of several boxes have no "copy of"
  links drawn, so the canvas stays readable. Items are not copied this way.
- Dragging a box that is not picked moves only that box.

**The sign.** With several boxes picked, a sign says how many. It offers Group, Copy, Delete and Clear, on a phone and
on a computer.
