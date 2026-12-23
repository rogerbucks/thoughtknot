---
covers: "Words, drawings and pictures in one note, a drawing as a note by itself, ink that keeps to its word, resizing, and what stays loose."
---

# 56. A note is one surface

Words and drawings sit together in one note, each in its place. Nobody has to make that note first.

## By itself

```mermaid
flowchart LR
  A[Draw on a canvas] --> B{Where?}
  B -->|On a note, or right beside it| C[Part of that note]
  B -->|Nothing beside it| D[A note of its own]
  B -->|A line between notes, a ring round notes| E[Stays loose ink]
```

- **When.** Once the pen is put away with Done, or the person goes to another canvas. No button, and nothing to answer. While they draw, nothing moves.
- **One drawing** is every stroke near the next one, or inside it, whatever pen drew it.
- **On a note**, or up to 28 px beside it, a drawing joins the note. It joins the drawing it is next to there.
- **Alone**, it is a note with no words. It shows only the ink, at the same place and size.
- **Loose ink stays** for a line that starts or ends at a note, and for a ring round notes. So does ink on a picture, a shape or an item. Convert still turns those into links and groups. A ring round one drawing is part of it.
- **Ink from before** stays as it was.
- **One Undo** makes it loose ink again. It then stays loose.

## Pictures

- **A picture put on a note**, or up to 28 px beside it, becomes part of that note. This is when a person adds it there or drags it there.
- **Its place** is where it was put. On the words, it goes below them, so no word is covered.
- **Added in the editor**, a picture goes below what the note shows.
- **It stays by itself** when something points to it: a link, a comment, a group, ink on it, a copy or an analysis. So does a picture that is only a web link.
- **Take the picture out**, under More, makes it a picture by itself again. One Undo does the same right after.

## Resizing it

- **Larger takes in**: a note made larger takes in the pictures and drawings it now goes round. The pointer says how many join.
- **Smaller lets go**: a piece whose middle is outside goes back on the canvas, where it is. A drawing becomes a note by itself.
- **The words stay**, and so does a drawing on a word.
- **What can't join is never hidden**: a picture with a link stays by itself and is drawn on top of the note.
- **A drawing alone** only grows and shrinks.
- One Undo takes back the size and the pieces together.

## Its place

- **On a word**, a drawing keeps to that word. When the words change, it goes where the word goes. A comma or a capital changes nothing.
- **Below the words**, it stays below them. More words push it down, and never cover it.
- **The box grows** to hold both. Words added to a drawing alone go above it.
- **A resize** of a drawing alone makes the drawing larger or smaller. With words, it gives the words more or less room.

## Working on it

- **A press is on the note**, so it moves, links and copies as one.
- **The eraser** works on it as on loose ink. A drawing alone goes with its last stroke, with its links, in one change.
- **Convert** is on the menu of a drawing alone. It stays the same note, with its links and comments, and has words now. On a note with words it is under More.
- **Pick the ink**, under More, picks the strokes. They can then be moved, coloured, copied or deleted.
- **Open as page** shows the same note larger, with every piece in its place ([spec 54](54-note-as-page.md)).

## In the editor

The editor shows the same note, with each drawing where it is on the canvas.

- **A pen** draws at once, also over the words.
- **A mouse** draws in the room under the words. A click there types. On a phone, a finger does the same in a new note.
- **Draw** lets a mouse or a finger draw anywhere. **Done** goes back to typing.
- **While typing**, a drawing follows its word at once.

## In Document

- **A drawing on a word** lies on that word in Document too, also while the words are typed.
- **A drawing below the words**, and a picture, come under them, from the top down. A drawing alone shows only its ink.
- **A slide** keeps each piece apart, because it can stand on another slide than its word.

## How it is kept

A picture is an `image` block with the same `on`, without a word to keep to.

A drawing is a `sketch` block of the note's body ([spec 47](47-note-pieces.md)) with a place, `on`. `x`, `y` and `w` are in the note's own units, from where its words begin. `q`, `n`, `dx` and `dy` tie it to the nth word `q`. `b` says that `y` counts from the end of the words.

So it is copied, shared, backed up and deleted with the note, and shows in every view that shows a sketch. A new stroke is saved loose first, marked `fresh`, so none is lost on the way.

**Must: no change is lost.** Changes to one note's words or drawings take turns. The next one waits until the last one is
back from the store. When that takes too long it is refused, and a highlight stays ink.
