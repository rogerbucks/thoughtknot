---
covers: "A note that grows: its kind, and opening it as a page. What moves to its canvas, how it shows elsewhere, its name, Undo and deleting."
---

# 54. A note that grows

## A kind

- **Kind** is the first part of a note's details, with one button for each kind of the workspace. None is pressed on a plain note.
- **It stays the same note.** Its place, links, comments, tags, pieces and page go along. Its first line becomes its name, and the kind's fields come before its pieces.
- It starts as not checked. Only a person's Confirm makes it official. One Undo makes it a plain note again.

## A page

When a note holds too much for a card, **Open as page** gives it a canvas of its own. It is still the same
note. Nothing is converted, and nothing is kept twice.

```mermaid
flowchart LR
  A[Note on a canvas] -->|Open as page| B[Its own canvas]
  B -->|Back| A
  A --- C[Same links, comments and address]
```

## What moves

- **The first line stays.** It is the note's words, and the page's name.
- **Each paragraph becomes a note** on the new canvas. A heading goes with the text under it, and a block of code stays whole.
- **Each piece becomes a note** too. Typed text becomes plain words. A picture, sketch or file keeps its form.
- **A recording takes its moments along.** Everything that keeps a time in a recording goes in the same note as it.
- **They read in the same order**, in rows from the top left, and in every other view of the page.
- **An item can open as a page as well.** Its fields and notes stay with it. An official item keeps everything it was confirmed with, so its page starts empty.
- A note on the new canvas is a note like any other. It can open as a page itself.

## Ways in

- **Open as page** is on the menu of a selected note, under More, and in the note's details. There the words are saved first. A recording has to be stopped first.
- After that, the same places say **Open page**. A double press on the card, or its **Page** sign, goes in as well. Edit still opens the note's details.
- **Motion.** The notes glide from the card to their places. With reduced motion they are simply there.
- **Back** is at the start of the top bar, and names the page it goes to.

## Where the note shows

- **On a canvas** the card shows its first line, a small picture of its page, and a sign with how many things are on it. The card grows for the picture only when nothing is under it.
- **The page is not shown a second time** as a sub-page card where the note's own card is.
- **In its details** a list says what is on its page, in place of the pieces that moved there.
- **Search, Document, exports and Claude** read what is on the page as the note's own words. They read it from the page, so it is always current.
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
ordinary notes on its canvas. In the note's body, each piece that moved leaves a block that points at the note it became,
under the same id, so an address to that piece still works.
