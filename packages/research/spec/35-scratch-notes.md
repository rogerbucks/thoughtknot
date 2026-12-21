---
covers: "A private Scratch area for notes not filed yet: File into a workspace, page or board with Undo, Break down, Archive and the 7-day nudge."
---

# Scratch notes

Thinking often comes before structure. Scratch notes give each person a safe place to jot things down before they know where they belong. Nothing lands in the research until the person files it.

## The Scratch area

- **One per person, private.** It is a workspace record marked `scratch: true` in the person's private store (spec/08). It is made the first time the person opens it. Its page "Scratch notes" shows its Main board, and an internal page ".Archive" holds an Archive board.
- **Outside the workspaces.** It never shows in the workspace picker, the workspace tree, Move to or Copy to. It is reached from **Scratch notes** at the top of the side bar, which shows the count of unfiled notes. The address names it, so Back and Forward work.
- **Works like a board.** A scratch note is any board element: a note, a picture, a drawing, or a group holding several. Notes take comments, to-dos and links as on any board.
- **Not shared.** Share is refused in the Scratch area. Filing is the only way out, and filing into a shared workspace follows that workspace's sharing.

## File into…

- **Where.** File into… is on the note dialog and the context menu of a note, picture or group on the Scratch board. With several notes picked, it files them all. The picker lists the person's workspaces (their Main board), each page and each board on a page. A page with no board gets one, as a new page does.
- **What moves.** The picked notes; the members of a picked group; links between notes that move; their comments; and to-dos attached to them. A link from a moved note to a note left behind is removed, and the message says how many. A group that loses some members keeps the rest.
- **Where they land.** Below what the target board already holds, keeping their layout.
- **One change.** Everything moves in one journaled batch (`runOps`, spec/12), schema-checked before any write, with provenance for each record (spec/15) and one Undo. Nothing changes trust: notes stay not checked, items keep their status.

## Claude's suggestion

- **Ask Claude where it belongs** sends the notes' text (at most 20 notes, 400 characters each) and the list of places to Claude. Claude answers with one place and a reason.
- **A proposal only.** The suggestion is shown beside the picker with **Use this**, which only selects it. Nothing moves until the person presses File. A suggestion that names no listed place is dropped.

## Break down, Archive and the nudge

- **Break down…** sends the text of the picked notes to the Inbox of a workspace the person picks (spec/11), with its Break down to-do. The scratch notes go in the same batch; Undo brings them back. Only text notes can be broken down. A pick that holds a picture, a drawing or an item, even inside a group, is refused, so nothing is lost.
- **Keep as scratch note.** The capture dialog (+ Thought, Alt+N) offers it beside Save to Inbox. In the Inbox, a thought not yet broken down can become a scratch note instead. The capture and its to-do go in one batch with Undo.
- **Archive** moves notes to the Archive board; **Back to Scratch** returns them. Archived notes are not counted as unfiled.
- **7-day nudge.** When any scratch note is more than 7 days old, a notice offers Show, File into…, Break down…, Archive and Next week. Next week hides it for 7 days. This is the Ephemeral note lifecycle in the backlog.

## For the redesigned interface

The Capture job (spec/30) reads `scratchCount()` for its badge, opens the area with `openScratch()`, and offers File into… through `scratchFileInto(ids)` when `isScratch(topicId)` is true.

## Not yet

- Dragging a scratch note onto a page in the side bar.
- Scratch notes in app-wide Search.
- Filing glides the note to its new home (stage motion, spec/20).
