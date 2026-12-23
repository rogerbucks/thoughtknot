---
covers: "Drawing on boards, finding boxes, arrows and writing, Claude reading the words, and the checked preview that adds notes and links."
---

# Freehand drawing

Draw on any canvas with a mouse, pen or finger. New ink on a canvas becomes part of a note by itself ([spec 56](56-one-surface-note.md)). It stays ink until the person picks some and says what to do with it. The page finds the structure, and Claude only reads the words.

## Drawing

- **Draw.** Every board has a Draw button in its top right corner, over the board, so the layout never shifts. While drawing, a pointer (mouse, pen or finger) draws a stroke instead of moving boxes or adding notes; four pen colours; Eraser removes the part of a stroke that its ring touches (below); Undo last stroke removes the person's own latest stroke; Clear drawing asks first and has Undo. Done drawing returns to normal editing.
- **Strokes.** Strokes lie over images, notes and items, never move, and are private or shared like the board's notes. Each stroke is simplified (Ramer-Douglas-Peucker, tolerance 1.2) and holds at most 1,000 points; a board holds at most 400 strokes.
- **The canvas stays still.** A canvas that is fitted to the screen is held at that zoom when Draw starts, so a stroke outside the fit never moves it.
- **No stroke is lost.** The canvas is never drawn again under a pen: a change that arrives during a stroke is shown once it ends. A new stroke shows and counts at once, before it is saved. A hand resting on the screen while a pen draws makes no stroke.
- **A save that fails is tried again.** The wait between tries grows to 30 seconds at most. After the third try a message says the ink is not saved yet. Only a save refused for good takes the stroke away, and says why.

## The tools

- **Highlighter.** It is see-through like a real pen: words and ink under it stay readable, in a light and a dark theme. Strokes of one colour never get darker where they cross. A stroke saved with `hl` is a highlighter stroke.
- **Eraser.** A ring shows its size. It takes away only what it touches: a line rubbed in the middle becomes two, and each keeps its colour, size and time. One rub is one change with one Undo, however many lines it touches.
- **Sizes.** Pen, Highlighter and Eraser each have four sizes: Fine, Medium, Thick and Extra. Each keeps its own on the device. The size button in the draw bar shows the size in hand and opens the four. The eraser in hand opens them too.
- **Brushes.** The pen has eight: Fine pen, Felt tip, Marker, Brush, Pencil, Chalk, Dashed and Dotted. They are in the size button too, above the sizes. The pen keeps its last one on the device.
- **How each looks.** A felt tip is broad and round, and lines that cross get darker. A marker has a slanted tip, so it is thick one way and thin the other. A brush starts and ends in a point, and presses harder on the way down. Pencil lets the paper show through. Chalk does too, and its edges are rough. The look is the same in every view and at every size.
- **A brush changes only the look.** It is stored as `tip` beside the same points, so erasing, picking and Convert treat every brush alike. The eraser and the glow follow how broad it looks. An unknown `tip` is drawn as a fine pen.

## Picking ink

- **Any ink can be picked**, loose or in a note. Nothing has to be grouped or made into an element first. What is picked is what an action is about.
- **A click takes a word.** A second click takes the whole phrase, and a third goes back to the word. Shift and a click adds a word, or takes it away.
- **A drag round ink**, or Lasso, takes the strokes with at least half their length inside. Notes come first when there are any.
- **Over a note** only a press right on the stroke counts, so the note can still be pressed beside it.
- **A tap** picks on a phone. One finger on ink that is not picked still moves the canvas.
- **Move it** by dragging what is picked, or with the arrow keys. Delete removes it, and Escape puts it away.
- **From the keyboard** the drawing is one stop. Enter picks a word, and Enter again the next one.
- **Its menu** has Convert, Colour, Ask Claude, Delete and More. Ask Claude sends a picture of the picked ink with the question. More has Copy, Draw more, Group, Whole phrase and Only this stroke.
- **Group** is never needed. It makes one click take the same strokes together again.

## Convert

Convert turns the picked ink into what it most likely is. It works at once, asks nothing, and is one change with one Undo. When the ink could be more than one thing, the arrow beside the button lists the others. A plain line or curve shows no Convert.

| Drawn                                  | Becomes                                                  |
| -------------------------------------- | -------------------------------------------------------- |
| Writing                                | A note, or one for each piece of writing                 |
| A loop or four sides, however rough    | A note of that size, with the words in it                |
| A diamond, triangle or circle          | A note of that shape                                     |
| A line between two boxes               | A link with no direction                                 |
| A line with a head at one end, or both | A link that points that way, or both ways                |
| A loop around boxes or notes           | A group that holds them, named by the writing at its top |
| Writing beside a line                  | The words on the link                                    |
| A scribble over other ink              | Both are removed                                         |
| A doodle                               | It stays as ink, and gets a name that search finds       |
| Older highlighter ink over a note      | A highlight on the words it covers                       |

- **Rough shapes.** A loop may be left open, or go round twice. A line may stop short of its box. An arrow may be one stroke.
- **Shapes.** A note keeps its shape as `shape`: `diamond`, `triangle` or `ellipse`. A shape that is not clear is a plain note.
- **Direction.** A line never becomes an arrow unless a head was drawn. `arrow` on the link is `none`, `to` or `both`.
- **Words that cannot be read** are never guessed. Loose writing stays as ink and a message says so. A box still becomes a note, with no words.
- **Ink that changed** while Claude was reading it is not converted.

**Highlighted words.** The mark is part of the note's words, `==like this==`, so it moves with them and Obsidian shows it too. `mkc` keeps its colour. When marks differ in colour, `mkl` lists the words and colour of each. Only whole words are marked, those at least half covered. The rest of the note keeps its look. Colour the whole note is the other way to convert it.

A highlighter stroke over words becomes such a mark as soon as it is drawn, in every view:

- **It joins the words at once.** Nothing asks first. The words do not move, and Undo in the draw bar or on the canvas takes it back.
- **Ink stays ink** when it covers no whole word, when the note shows a translation, or when the mark can't be saved. Strokes from before stay as they are until Convert.
- **The eraser** takes the mark off the words it goes over. One rub over ink and marks is one Undo.

## The whole drawing at once

The classic layout has Turn drawing into notes, which reads every stroke on the canvas and shows a list to check first.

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
