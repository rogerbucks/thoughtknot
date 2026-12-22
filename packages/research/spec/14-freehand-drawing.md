---
covers: "Drawing on boards, finding boxes, arrows and writing, Claude reading the words, and the checked preview that adds notes and links."
---

# Freehand drawing

Draw on any board with a mouse, pen or finger, then turn the drawing into notes and board links. The page finds the structure; Claude only reads the words; the person checks everything before it is saved.

## Drawing

- **Draw.** Every board has a Draw button in its top right corner, over the board, so the layout never shifts. While drawing, a pointer (mouse, pen or finger) draws a stroke instead of moving boxes or adding notes; four pen colours; Eraser removes the part of a stroke that its ring touches (below); Undo last stroke removes the person's own latest stroke; Clear drawing asks first and has Undo. Done drawing returns to normal editing.
- **Strokes.** Strokes lie over images, notes and items, never move, and are private or shared like the board's notes. Each stroke is simplified (Ramer-Douglas-Peucker, tolerance 1.2) and holds at most 1,000 points; a board holds at most 400 strokes.
- **Highlighter.** It is see-through like a real pen: words and ink under it stay readable, in a light and a dark theme. Strokes of one colour never get darker where they cross. A stroke saved with `hl` is a highlighter stroke.
- **Eraser.** A ring shows its size. It takes away only what it touches: a line rubbed in the middle becomes two, and each keeps its colour, size and time. One rub is one change with one Undo, however many lines it touches.
- **Sizes.** Pen, Highlighter and Eraser each have four sizes: Fine, Medium, Thick and Extra. Each keeps its own on the device. The size button in the draw bar shows the size in hand and opens the four. The eraser in hand opens them too.
- **The canvas stays still.** A canvas that is fitted to the screen is held at that zoom when Draw starts, so a stroke outside the fit never moves it.
- **No stroke is lost.** The canvas is never drawn again under a pen: a change that arrives during a stroke is shown once it ends. A new stroke shows and counts at once, before it is saved. A hand resting on the screen while a pen draws makes no stroke.
- **A save that fails is tried again.** The wait between tries grows to 30 seconds at most. After the third try a message says the ink is not saved yet. Only a save refused for good takes the stroke away, and says why.

## From a drawing to notes

- **Turn drawing into notes.** Shapes and arrows are found in the page from the geometry alone: a closed stroke (ends within a quarter of its smaller side, at least 30 by 24) is a box; an open stroke at least 40 long whose two ends lie within 18 units of two different boxes (drawn boxes or existing notes, items and images) is a link from its first end to its last, and small strokes at its end are its arrowhead; other strokes are writing, which belongs to the smallest box holding its centre, else to an arrow whose half-way point is within 50 units (its label), else to a cluster of nearby writing that becomes a note of its own. Only reading the words uses Claude (below).
- **Check, then add.** A preview lists every proposed note (B for a box, T for free writing) and link (L, with its two ends named), each with a tick box and its words in an editable field. Nothing is written before Add to board. A ticked note needs words; a ticked link whose end is an unticked note is refused with the reason, and nothing is written. Add to board writes the notes (at the drawn place and size, `fromInk` naming their strokes), then board links (never relationships), then, if "Remove the strokes" is ticked (default), the strokes used. Every write is logged: if one fails, all earlier writes are taken back and the person is told nothing was added. One Undo removes the notes and links and puts the strokes back. Notes made this way are the person's own, so Claude follows them like any other note.

## Claude reads the words

Turn drawing into notes sends Claude one PNG picture of the board's strokes, with orange tags (B1, T1, L1 ...) on the parts the page found, and asks for one JSON object mapping each tag to the words exactly as written, "" when unreadable, with no guessing or correcting. Only the tags asked for are kept, each as plain text up to 300 characters; anything else in the answer is ignored. Claude never decides what is a box or a link, never places anything, and its reading is only a suggestion in the preview (above). Without Claude, or where it cannot see pictures, the preview opens with empty fields and says why. The picture holds only the strokes, not the rest of the board.

## Integrity and security

- Every stroke is saved with `put` and checked like any record (spec/12). Points are plain numbers: anything else ends a stroke when it is read. A colour is one of four names, never a value from data.
- A conversion, an erase of several strokes and Clear drawing are each one `runOps` change, every step with its undo: checked before anything is written, rolled back in full if a write fails, and taken back by one Undo.
- Claude's answer is data: only the tags asked for are kept, as plain text shown with `textContent`. It never chooses positions, ends of links or trust labels, and notes made from a drawing are the person's own only after they press Add to board.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Drawing: W3C Pointer Events (pen, touch and mouse alike, coalesced events for smooth lines, `touch-action: none` while drawing). WCAG 2.2 2.5.1 and 2.1.1: freehand drawing is path-based by its nature (the "essential" exception); everything it produces can also be made with Add note and Connect, by keyboard. W3C InkML is not used: strokes are kept as plain point lists.
