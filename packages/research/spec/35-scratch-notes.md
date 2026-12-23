---
covers: "Notes not filed yet in the private Inbox workspace: File into a workspace, page or canvas with Undo, Break down, Archive and the 7-day nudge."
---

# Notes not filed yet (the Inbox)

Thinking often comes before structure. The Inbox gives each person a safe place to jot things down before they know where they belong. Nothing lands in the research until the person files it.

## The Inbox

- **One per person, private.** It is a workspace record marked `inbox: true` in the person's private store (spec/08); older records also carry `scratch: true`. It is made the first time the person opens it or captures a thought. Its page "Notes" shows its Main canvas, and an internal page ".Archive" holds an Archive canvas. Captured thoughts live there too (spec/36).
- **Outside the workspaces.** It never shows in the workspace picker, the workspace tree, Move to or Copy to. It is reached from the Capture job and from **Notes** under Inbox at the top of the side bar. The side bar shows the count of notes not filed yet. The address names it, so Back and Forward work.
- **Works like a board.** A note there is any canvas element: a note, a picture, a drawing, or a group holding several. Notes take comments, to-dos and links as on any board.
- **Not shared.** Share is refused in the Inbox. Filing is the only way out, and filing into a shared workspace follows that workspace's sharing.

## File into…

- **Where.** File into… is on the note dialog and the context menu of a note, picture or group on the Inbox canvas. The element menu of the new interface has it too. With several notes picked, it files them all. The picker lists the person's workspaces (their Main board), each page and each board on a page. A page with no board gets one, as a new page does.
- **What moves.** The picked notes; the members of a picked group; links between notes that move; their comments; and to-dos attached to them. A link from a moved note to a note left behind is removed, and the message says how many. A group that loses some members keeps the rest.
- **Where they land.** Below what the target board already holds, keeping their layout.
- **One change.** Everything moves in one journaled batch (`runOps`, spec/12), schema-checked before any write, with provenance for each record (spec/15) and one Undo. Nothing changes trust: notes stay not checked, items keep their status.

- **Drag onto a page.** On the Inbox canvas, dragging a note onto a page in the side bar files it into that page. The row is outlined while the note is over it. It is the same change as File into, with Undo. Any page list may offer it by marking a row with `data-drop-page`.
- **It glides home.** Each filed note that was on screen travels to its new home, so the person sees where it went. The home is the page's or workspace's row beside the canvas. With no such row on screen, it is the message that says where the note went. A press ends the glide. With reduced motion, or more than 40 notes, nothing glides. The note is filed before the glide starts, and the glide writes nothing.

## Claude's suggestion

- **Ask Claude where it belongs** sends the notes' text (at most 20 notes, 400 characters each) and the list of places to Claude. Claude answers with one place and a reason.
- **A proposal only.** The suggestion is shown beside the picker with **Use this**, which only selects it. Nothing moves until the person presses File. A suggestion that names no listed place is dropped.

## Break down, Archive and the nudge

- **Break down…** turns the text of the picked notes into one thought in the Inbox (spec/11). The person picks the workspace it is for, and its Break down to-do goes there. The notes go in the same batch; Undo brings them back. Only text notes can be broken down. A pick that holds a picture, a drawing or an item, even inside a group, is refused, so nothing is lost.
- **Keep as a note.** The capture dialog (+ Thought, Alt+N) offers it beside Save to Inbox. In the Inbox, a thought not yet broken down can become a note instead. The capture and its to-do go in one batch with Undo.
- **Archive** moves notes to the Archive board; **Back to the Inbox** returns them. Archived notes are not counted as not filed.
- **7-day nudge.** When any note in the Inbox is more than 7 days old, a notice offers Show, File into…, Break down…, Archive and Next week. Next week hides it for 7 days. This is the Ephemeral note lifecycle in the backlog.

## Search

Search over all workspaces also reads the Inbox, and names it as Inbox. Only its owner sees it, as with any private record. Opening a result opens the Inbox canvas.

## For the redesigned interface

The Capture job (spec/30) opens the Inbox workspace. Its badge adds the notes not filed yet (`UI.unfiled`) to the thoughts waiting. The element menu offers File into… through `UI.scratch` when the Inbox is open.
