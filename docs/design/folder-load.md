# Loading a folder of notes and files

Issue #3589. The user brings a folder that they already have into ThoughtKnot, in the browser app.

## What the user sees

1. **Where.** Research or Private. Nothing is chosen for them. Private must be unlocked.
2. **The list.** What comes in as a note, what is kept as a file, what is here already, what has changed since the last load, and what can't come in with the reason. Nothing is stored yet.
3. **Loading.** It shows how far it is, and Stop. After a stop or a lost connection, Go on finishes it. So does choosing the same folder later.
4. **The end.** It only says that all files are accounted for when the server has counted them.

## Rules

- **The folder is only read.** The browser hands over the files to read, and has no way to write them. The server is never given a place on the disk.
- **Only the user can load, list or undo.** The routes start with `/loads`, which is not open to assistants, and each also checks who asks.
- **Nothing twice.** Each item keeps its load, path and SHA-256 in `properties_json.loaded`. A file is here already when a live item has the same contents. Two equal files need two items. An empty note is matched by its path.
- **Same folder** means the same name and at least one file in common. New files then go in the notes that are there.
- **Changed files** are left out unless the user ticks a box. Then the new one goes next to the old one, and nothing is overwritten.
- **Ids come from the load, the path and the contents**, so sending something again after a stop adds nothing.
- **Where an item came from is kept.** No change to an item rewrites it (`src/core-repo-origin.mjs`), so nobody can make a file look as if it is here.
- **Undo moves the load to the bin.** What someone changed, linked or commented on since stays, until the user says that it goes too. So does what was moved, coloured or put on a timeline, what a note that stays shows or links to, and what the user is still typing in. Links that were in the folder already don't count.
- **A load is the user's own change.** It is logged as brought in, and it does not wait in Review, also when it goes in a note that is ticked. Review and History leave out which files an item came from. A folder goes when nothing is in it.

## What becomes what

| In the folder                         | In ThoughtKnot                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A folder                              | A note that holds the others                                                                            |
| `.md`, `.markdown`, `.txt`, `.text`   | A note. One that is not clear Unicode text, or is very long, stays a file                               |
| Any other file                        | An item with the file, sealed, as in [files in notes](files-in-notes.md)                                |
| `[[Note]]`, `[x](note.md)`            | A link that opens the note, and a link in its list of links. A heading that it named stays in the words |
| `![[photo.jpg]]` on a line of its own | The photo, shown there, with its own words under it                                                     |
| A link that leads nowhere             | Stays in the words, and is counted                                                                      |
| `#tag` and `tags:` at the top         | A tag, when the app can use it. It also stays in the words                                              |
| `title:` at the top                   | The name of the note, instead of the name of the file                                                   |
| The rest of the block at the top      | A block at the end of the note                                                                          |
| Hidden and system files, empty files  | Refused, with the reason                                                                                |

An empty folder is not brought in, because the browser does not tell about it.

## Where it is

- `web/folder-load.js` is the window, with steps from `web/step-window.js`, `web/folder-load-run.js` the steps, and `web/folder-read.js` reads links and tags.
- `src/server-core-load-routes.mjs` has the routes, `src/folder-load-items.mjs` matches files with items, `src/folder-load.mjs` writes, and `src/folder-load-undo.mjs` undoes.
- The list of loads is in the note for the folder, so there is no new table.
- Links from a loaded folder don't wait in Review, because the user wrote them.
