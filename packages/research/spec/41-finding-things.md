---
covers: "Finding and reading what a workspace holds: the Document view of a page."
---

# 41. Finding things

Someone new can find what a workspace holds, read it, and use it, without being told how.

## Document view

Document shows a page from top to bottom, like a written document. It is one of the four quick views until others are used more (spec/43).

- The page's name is the title. Each section is a heading, and so is each group on a canvas. A page with one canvas
  shows no heading for it.
- Notes show in full, with their formatting. Items show their name, status, owner, version, definition and note.
  Pictures show with their name as a caption, and their alt text for screen readers.
- The order is the page's reading order ([36](36-page-model.md)). A drag on the canvas never changes it.
- **Typing in place.** One click on words opens them for typing where they are, with the caret where the click was.
  The formatting is the canvas's own. A click elsewhere, Escape or Ctrl and Enter keeps the words. Undo takes them back.
- That holds for a note's words, its text pieces and its parts. It holds for what is on a note's own page, and for an
  item's name and definition. A click on a link or a button does what it always does. Selecting words to copy them opens nothing.
- **The left margin** holds the grip and then a pencil, Edit. Edit beside a note types at the end of its words, and beside
  an item it opens the form. On the right are Up, Down, Remove, and three dots for a note's details. They show when the
  pointer or the focus is on the row.
- A section shown as a table, list or Kanban keeps that form.
- Pen strokes stay on the canvas, and a line says how many there are. What a person hid for themselves stays hidden.
- Links to the sub-pages close the document.
- The view is built from the page every time and changes no data. The choice is kept per person and page.

### One reading order, and changing it

Document, Outline and Slides read a page in the same order: its sections, then in each what sits in no group, then each
group.

- **Up and Down** on each note, item and picture move it one place. Past the end of its block it goes into the next
  group, or out of its own. The buttons keep the focus, so a second press goes on.
- **The grip** drags it to any place in its section. A line shows where it lands. Escape stops the drag.
- Groups and sections have Up and Down beside their heading.
- **Use the canvas order** puts everything in the order the canvas shows: from the top, and left to right in a row. It
  is there only when the two differ.
- Each is one change with Undo. The canvas keeps its places, and a drag on the canvas never changes the order.
- On a phone, a tap on words types there. The buttons of that paragraph, the grip and Edit too, show below it.

### What an element holds

- A table, a checklist, card fields and free text, and parts all show in full under the element, in its own order.
- A part on the same canvas as its parent shows once, inside the parent. Outline lists it there too.
- A step can be ticked in Document. **Edit table**, **Edit steps** and **Edit card** open the matching editor.

## Pages and notes panel

A panel lists every page and element of the workspace. It is off until someone opens it, because the content comes
first. It is called Pages and notes everywhere.

**Opening it.** The second button of the rail, the B key, Add existing in Tools, the phone's menu, or the command
palette. The same ways close it, and so do its Close button and Escape. A computer remembers the choice for that
device. A phone starts with the panel closed.

### What the panel shows

**Where it sits.** On a computer it is down the left side, and the canvas moves over to make room. On a phone it covers
the lower part of the screen, so the canvas stays in view above it.

- **Pages** come first, as a tree. A page that holds sub-pages opens and closes. The + beside a page adds a page inside
  it, and the + beside the heading adds a page at the top level. Right-click or a long press gives Rename, Move to and
  the other page actions ([07](07-interface.md)).
- **Elements** follow in groups: notes, then each kind the workspace uses. Each line gives the name, and where the
  element is: on this canvas, on a named page, or not on a page yet. An element with sub-elements opens to show them.
- A group shows every element it has, with the count in its heading. A long one draws the rest as the panel scrolls.
  A press on the heading closes it.
- **Find a page or note** filters both as the person types. Every word must match. Escape empties it first.
- Picking a name goes there. An element is selected and brought to the middle of the view. An element on no page opens
  in its own window.

### Adding what exists already

A tick marks what is on this canvas. Anything else has a +, which puts it in the
nearest free place to the middle of the view. A mouse or pen can also drag the name onto the canvas.

- It is the same element, never a copy, so a change to it shows wherever it is.
- One change is saved, with Undo. Adding never changes the element or its status.
- With a document or outline in view, the + adds to the page's first canvas.
- Someone who may only read the workspace sees no +.

### Several at once

Ctrl (Cmd on a Mac) and a press picks a row. Shift and a press picks every row up to that one. The Select button in the
panel's header is for a finger or the keyboard. Once it is on, each press picks a row or lets it go.

- A bar under the list says how many are picked, and offers only what fits them. It can **Add** those not here yet and
  **Remove** those that are.
- A drag from a picked row takes the other picked ones too. A drag from any other row takes that one alone.
- They land in rows of up to four, in the order they were picked, and stay selected on the canvas.
- Each of these is one change with one Undo.
- Escape ends a drag first, then the picking, then closes the panel.

## One note on several pages

A note can be on several canvases, as an item can. Adding it from the panel gives it a place there.

- The words, the size, the links and the comments are the note's own, so they are the same everywhere. Each canvas keeps
  its own place for it, and a drag changes that place only.
- The canvas where a note was made is its home. The store keeps every other place as a layout record that names the note.
- Taking it off its home makes the next canvas it is on the home ([below](#taking-off-a-page-and-deleting)).
- Deleting a canvas keeps each note that is on another one too.
- A shared page takes its notes along, whatever their home, and the vault hold still applies ([19](19-obsidian-sync.md)).
- A page that moves to another workspace leaves behind a note whose home stays, and drops its place.

## Taking off a page, and deleting

On a page, Delete never loses anything. Deleting for good happens in one place, the panel.

- **Remove from this page** is on the bar of a picked note or item, in its ring and under the Delete key. It takes the
  element off every canvas of that page. Several picked boxes leave as one change.
- The element stays in the workspace, with its words, links and comments. On no page, the panel says "Not on a page".
- A note taken off its only page has the Main canvas as its home, which no page shows.
- The tick on a panel row takes the element off the page too. The + puts it back in its old place, while that is free.
- A link needs both its ends to be drawn. It is kept while one end is away, and shows again when that end is back.
- A group forgets a box that leaves. A group with nothing left goes.
- A picture, a drawing, a link and a group frame belong to their canvas, so Delete deletes them. So it does an empty
  note, a note in the Inbox, and a note that is only on the Main canvas.
- An item that a canvas shows by a filter, or because of the note it came from, leaves too. The canvas lists it as taken
  off, and the + takes it off that list.
- In Document view each note and item has the same Remove. In a table, a list or a Kanban, Remove takes the row off that
  section. "Put back" under it brings back every row taken off.

### Deleting for good, and sections

- **Delete** is in the menu at the end of a panel row, under the names of the pages the element is on. It takes the
  element, its links, relationships, places and comments as one change. It does not ask. The message names the pages.
- Each of these has Undo. What is deleted stays in the recycle bin ([31](31-recycle-bin-and-versions.md)).
- **Sections** are listed in the panel: each table, list and Kanban, and each canvas that is not one page's own. The tick
  takes a section off the open page and the + adds it.
- Deleting a section or a page there keeps the notes and items that were on it, and the links between them. Its
  drawings, pictures and frames go. A page takes along the sections no other page shows. Its sub-pages move up one level.
- Hide for me is gone from the canvas. The panel names what was hidden before, and Show brings it back.

## Standards that apply

- WCAG 2.2, 1.3.1 Info and Relationships and 2.4.6 Headings and Labels: real headings, in order. Exceptions: none.
- WCAG 2.2, 1.3.2 Meaningful Sequence: the text order is the reading order. Exceptions: none.
- WCAG 2.2, 2.5.7 Dragging Movements: the + does what a drag does. Exceptions: none.
- WCAG 2.2, 2.1.1 Keyboard: every row, arrow and + is a button. The page actions open with the Menu key. Exceptions:
  none.
