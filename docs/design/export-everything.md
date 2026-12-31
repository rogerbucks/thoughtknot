# Saving a copy of everything

Issue #3590, second half. The user takes all their notes out of ThoughtKnot as ordinary files, in the browser app.

## What the user sees

1. **Which part.** Research or Private, never both in one copy. Nothing is chosen for them.
2. **What they get.** The counts, what is not in it, and that the copy is not protected. For Private also that the Downloads folder may be copied to the cloud or to another backup, and the passphrase is asked again.
3. **Saving.** The browser downloads one ZIP file. The window shows how far it is, and Stop.
4. **The end.** Whether the copy is complete, the files that could not be read, and how to bring the notes back.

## What is in the ZIP

One folder, `ThoughtKnot Research 2026-12-31` or `ThoughtKnot Private 2026-12-31`, with:

| Part                | Holds                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Notes/`            | Each note as Markdown, in folders as in the app, with its files next to it. This folder can go back in with [Load a folder](folder-load.md) |
| `Tables/`           | Each group of notes with fields, and each data table, as CSV                                                                                |
| `Lists/`            | All notes, links, comments, highlights, timelines, fields, other records, and every file with its size and SHA-256, as CSV                  |
| `Read me first.txt` | What it is, the counts, what is missing, and how to bring it back                                                                           |

- The words of a note stay as they are. A link to a note becomes a link to its file, and a photo or file shows as in other Markdown apps.
- The block at the top of a note has its tags and fields, and its title when a file can't have that name.
- A note that holds others becomes a folder. When it has words of its own, they are in a note of the same name in that folder.
- A drawing becomes an SVG picture next to its note.

`Lists/Boxes.csv` says which box each item is in, in Named boxes and Cause and effect, and which flashcards the user knows (`src/export-boxes.mjs`). The two sides of a matrix are fields of the item. A note without words whose items stand in other folders, such as a canvas, has links to them.

Notes and folders are counted apart: a note that only holds others is a folder, and has no file.

The list of timelines has a row for each timeline, moment, sound and step (`src/export-timelines.mjs`).

Not in it: older versions, the bin, frozen copies, how things are laid out, settings and keys. A backup has those. Words that are still being typed are not in it either, and the window and the Read me say so. What is marked private in a research note stays out, and is counted: a part, a part inside another, or the whole note, which leaves only an empty note called "Marked private" in its place. What is drawn, said or linked on it, its timeline and its data table stay behind with it, and a sum over it is left out too, also the answer that the app had saved. So do words that only that part has, in an older field, a highlight or the quote of a comment (`src/export-private.mjs`).

## Rules

- **Only the user can start one.** It needs the user's own sign-in in the browser. The routes start with `/exports`, which is closed to assistants, and to the window inside an assistant's app.
- **Private asks for the passphrase again**, with the same limit on wrong tries as unlocking. That the notes are open only shows that someone opened them earlier.
- **A ticket first, then the download.** The request with the passphrase gives a ticket for one plain download, for a minute, in the same session. A lock or a sign-out ends it, also halfway.
- **Half a copy never looks whole.** The list at the end of a ZIP goes last. A copy that stops does not have it, and the connection ends with an error.
- **Nothing is written to disk by the server**, and nothing is kept by the browser's cache.
- **Names are safe on every disk.** No path leads out of the folder, and no two differ only in capitals.
- **A cell that a spreadsheet could run is made text.** A plain negative number stays a number.
- **The private notes log that a copy was made, and when.** History shows it. The research copy reads only the research notes, and says nothing of private ones.

## What does not survive coming back

Loading the `Notes` folder brings back the notes, folders, files, links and tags. Fields come back as words in a block at the end of the note. Comments, highlights and timelines are only in `Lists`. To put everything back as it was, use a backup.

A new workspace (#3553) refuses this until files work there.

## Where it is

- `web/export-all.js` is the window. It shares its steps with Load a folder, in `web/step-window.js`.
- `src/server-core-export-routes.mjs` has the routes and `src/export-all.mjs` makes the copy.
- `src/export-tree.mjs` says where each note goes, `src/export-words.mjs` turns its links, `src/export-lists.mjs` makes the CSV files, `src/export-names.mjs` the names, and `src/zip-write.mjs` the ZIP.
