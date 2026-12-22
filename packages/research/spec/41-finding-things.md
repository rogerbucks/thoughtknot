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
- Edit beside a note or item opens its form. The change shows in every view.
- A section shown as a table, list or Kanban keeps that form.
- Pen strokes stay on the canvas, and a line says how many there are. What a person hid for themselves stays hidden.
- Links to the sub-pages close the document.
- The view is built from the page every time and changes no data. The choice is kept per person and page.

## Pages and elements panel

A panel lists every page and element of the workspace. It is off until someone opens it, because the content comes
first. It is called Pages and elements everywhere.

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
- A group shows 8 lines, and Show more brings the rest, so a large workspace stays quick to read.
- **Find a page or element** filters both as the person types. Every word must match. Escape empties it first.
- Picking a name goes there. An element is selected and brought to the middle of the view. An element on no page opens
  in its own window.

### Adding what exists already

A tick marks what is on this canvas. Anything else has a +, which puts it in the
nearest free place to the middle of the view. A mouse or pen can also drag the name onto the canvas.

- It is the same element, never a copy, so a change to it shows wherever it is.
- One change is saved, with Undo. Adding never changes the element or its status.
- With a document or outline in view, the + adds to the page's first canvas.
- Someone who may only read the workspace sees no +.

## One note on several pages

A note can be on several canvases, as an item can. Adding it from the panel gives it a place there.

- The words, the size, the links and the comments are the note's own, so they are the same everywhere. Each canvas keeps
  its own place for it, and a drag changes that place only.
- The canvas where a note was made is its home. The store keeps every other place as a layout record that names the note.
- **Remove from this canvas** and the Delete key take it off one canvas. When that is its home, the next canvas becomes
  the home. **Delete everywhere** asks first, then takes the note, its links and its places as one change with Undo.
- Deleting a canvas keeps each note that is on another one too.
- A shared page takes its notes along, whatever their home, and the vault hold still applies ([19](19-obsidian-sync.md)).
- A page that moves to another workspace leaves behind a note whose home stays, and drops its place.

## Standards that apply

- WCAG 2.2, 1.3.1 Info and Relationships and 2.4.6 Headings and Labels: real headings, in order. Exceptions: none.
- WCAG 2.2, 1.3.2 Meaningful Sequence: the text order is the reading order. Exceptions: none.
- WCAG 2.2, 2.5.7 Dragging Movements: the + does what a drag does. Exceptions: none.
- WCAG 2.2, 2.1.1 Keyboard: every row, arrow and + is a button. The page actions open with the Menu key. Exceptions:
  none.
