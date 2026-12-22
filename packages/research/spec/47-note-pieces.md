---
covers: "What a note holds besides its words: more text and recordings with their times, in any order."
---

# 47. The pieces of a note

A note is its words, and any number of pieces under them. A piece is typed text or a recording. Photos, files, sketches
and kept sound are planned as more kinds.

## The list

- **Adding.** Two buttons sit under the pieces: Type and Talk. A piece goes in at once. Nothing asks for details first.
- **Editing.** Every piece is edited where it is. A click outside saves it. Escape puts the old words back.
- **Order.** Each piece has Move up, Move down and Take out. A piece taken out comes back where it was with Undo.
- **Empty pieces.** A text piece is kept only once it has words. One that is emptied is taken out, with Undo.
- **Undo.** It takes back its own change only. Pieces added since then stay.
- **Working while things arrive.** Words that arrive never move the cursor or replace what someone is typing. Saves run
  one after the other, each on the newest copy.

## Talking

- **How it works.** Talk starts the device's own dictation, and the same button stops it and shows the time. The words
  being heard show as they come. Each phrase is saved when it is finished, so a closed page loses at most one phrase.
- **Times.** Each phrase keeps the second it began. A piece added while the note listens keeps that recording and the
  second too, and says so. The time stays with a copy of the note.
- **Several recordings.** A note can hold more than one. They are numbered in the order they were made.
- **Trust.** The words start as not checked. A person marks them as right. Correcting a phrase does not do that by itself.
- **Must: no sound is kept.** Only words and times are saved.
- **Stopping.** Closing the note stops listening and keeps the last words. When nothing was heard, nothing is added.
- **No dictation here.** Talk opens a text piece, and a line says to use the microphone key on the keyboard.
- **Limits.** Dictation runs for up to 60 minutes at a time. A recording holds up to 2,000 phrases.

## Where the words are read

Search, the Document view, exports and Claude read the pieces after the note's words. A recording that nobody checked
says so in each of them. The note's box on a canvas shows its first words only.

## How it is stored

The pieces are the blocks of the note's card body ([36](36-page-model.md)), inside the note's own record. So the recycle
bin, version history, backup, sharing, copies and moves take them along with no rules of their own. Every save checks
each piece: a recording has a length and a list of phrases, and each phrase has words and a time.

| Kind | Holds |
| --- | --- |
| Text | Markdown text |
| Recording | When it was made, its length, its phrases with their times, and when a person checked the words |
