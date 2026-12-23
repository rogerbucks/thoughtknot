---
covers: "A note that grows: its kind, its details, and opening it as a page. What moves to its canvas, how it shows elsewhere, its name, Undo and deleting."
---

# 54. A note that grows

## A kind

- **Kind** is the first part of a note's details, with one button for each kind of the workspace. None is pressed on a plain note.
- **It stays the same note.** Its place, links, comments, tags, pieces and page go along. Its first line becomes its name, and the kind's fields come before its pieces.
- It starts as not checked. Only a person's Confirm makes it official. One Undo makes it a plain note again.

## The same editor

A note with a kind opens in the same details as any other note, wherever it is opened from.

- **Its words** are its name, on the first line, and its note under it. Its pieces come next, then its kind.
- **Details** lists what its kind adds, such as owner, version, source link and dates. A detail shows once it says something. The fields of its own kind always show.
- **More details** shows all the others, so everything can still be changed. **Confirm** is beside the kind.
- **Tags, pages, to-dos and discussion** work as for a plain note. Versions and translations are for plain notes only.
- **Each change is saved by itself**, with one Undo. Only what a person changed is checked and saved.
- **The rules stay.** The name is needed, and no other note with a kind may have it. A source link starts with https. The start is not after the due date.
- **Official stays careful.** A new name, owner, version, version date or source link makes it not checked, and the message says so. Undo brings Official back.
- Adding a new one from Master data still uses a form.

## A page

When a note holds too much for a card, **Open as page** gives it a canvas of its own. It is still the same
note. Nothing is converted, and nothing is kept twice.

```mermaid
flowchart LR
  A[Note on a canvas] -->|Open as page| B[Its own canvas]
  B -->|Back| A
  A --- C[Same links, comments and address]
```

## In one piece

- **The page shows the same note**, larger and in the middle. Its words, drawings and pictures are where they were ([spec 56](56-one-surface-note.md)).
- **One note, on two canvases.** A change on one shows on the other. Other notes can be put around it on its page.
- **Ink that lay loose on the note** becomes part of it first.
- **A drawing or a picture alone** opens as well. Its page is called Drawing or Picture until the note has words.
- **Going back** gives the size the canvas had before.

## Spread out

**Spread out on its page**, under More, turns the parts into notes of their own instead. It is there before the note has
a page, and as long as the page shows the note in one piece. A note with a kind always opens this way.

- **The first line stays.** It is the note's words, and the page's name.
- **Each paragraph becomes a note** on the page's canvas. A heading goes with the text under it, and a block of code stays whole.
- **Each piece becomes a note** too. Typed text becomes plain words. A picture, sketch or file keeps its form.
- **A recording takes its moments along.** Everything that keeps a time in a recording goes in the same note as it.
- **Ink on the note goes along.** A highlight still loose over its words becomes part of them. A drawing moves with the words it is on, and stays when it is on the first line.
- **They read in the same order**, in rows from the top left, and in every other view of the page.
- **An item can open as a page as well.** Its fields and notes stay with it. An official item keeps everything it was confirmed with, so its page starts empty.
- A note on the new canvas is a note like any other. It can open as a page itself.

## Ways in

- **Open as page** is on the menu of a selected note, under More, and in the note's details. There the words are saved first. A recording has to be stopped first.
- After that, the same places say **Open page**. A double press on the card, or its **Page** sign, goes in as well. Edit still opens the note's details.
- **Motion.** The notes glide from the card to their places. With reduced motion they are there at once.
- **Back** is at the start of the top bar, and names the page it goes to.

## Where the note shows

- **On a canvas** a note in one piece shows as before. A note that was spread out shows its first line and a small picture of its page. Both have a sign with how many things are on it. The card grows for the picture only when nothing is under it.
- **The page is not shown a second time** as a sub-page card where the note's own card is.
- **In its details** a list says what else is on its page, in place of the pieces that moved there.
- **Search, Document, exports and Claude** read what is on the page as the note's own words. They read it from the page, so it is always current.
- **Document and Slides** draw its pictures, sketches and tables as well, in the page's reading order.
- **Pages and notes** lists the page inside the page it was opened from.

## One name

The page is named after the note's first line, wherever either is changed. A page opened from an internal page is internal too, so its name starts with a dot. The dot is not added to the note.

## Undo and deleting

- **Opening is one change with one Undo.** Undo is refused once one of the new notes was edited, because that edit would be lost.
- **Deleting the note for good** takes its page with it. The notes on that page are kept, as for any page.
- **Deleting only the page** keeps the note and the notes that were on it.
- **A copy of a page** copies the notes on it. The page of a copied note belongs to that copy.

## How it is stored

A page made this way is an ordinary page record with one more field, `note`, the id of its note. The new notes are
ordinary notes on its canvas. Each piece that moved leaves a block in
the note's body, with the same id. It points at the note the piece became, so an address to that piece still works.
