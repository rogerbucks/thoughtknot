# Photos, sound, video and files in notes

One way to keep a file, for the whole app: notes, drawings, the timeline and slides. Issue #3503.

## What the user sees

- Drop, paste or choose a file on a note, or add it in the New Note box. It becomes an item in that note, with Undo.
- Photos show, and sound and video play, in place. Every other kind, PDF and SVG included, has a button to save it.
- A file that is too big is refused in plain words, before anything is sent. Nothing looks stored when it isn't.

| Kind           | Most   |
| -------------- | ------ |
| Photo          | 25 MB  |
| Sound          | 50 MB  |
| Video          | 100 MB |
| Any other file | 25 MB  |

A file is sealed and opened whole, in memory, so the limits are about speed and memory as well as space.

## How a file is kept

- `src/media-files.mjs` uses `storeAssetFile` in `src/stored-files.mjs`, as the inbox does. No new store, table or column.
- The file is sealed with the key of its vault and named after its SHA-256, so the same file is stored once.
- The item is a node of kind `media`. `representations.original` says which file it has, and `content_json` has the ending, the kind and the size. The name becomes the title of the item, and a new title replaces it everywhere but in the history. A saved copy is called after the title. Backups and emptying the bin already go by the first.
- A copy that is there already is read back and compared, and written again if it is damaged.
- Before a file is written its name goes on the list of files to remove unless used, and comes off once its item is there. So a file that never gets an item goes, even after a crash. After that its presence is checked once more, because another window can have emptied the bin.
- A photo is kept as it came, with where it was taken. The copies in `note-picture.js` are drawn again, so they don't have it. Anything new that shares the file itself has to remove it.
- A file goes when the bin is emptied and no item, frozen copy or history needs it.

## How a file is opened safely

- What a file is comes from its own first bytes. Its name and what the browser says are never trusted.
- Only known photos, sounds and videos are sent to be shown. Anything else is sent as `application/octet-stream` or PDF, to save only.
- Every answer has `Content-Security-Policy: default-src 'none'; sandbox`, `nosniff`, a same-origin resource policy and `no-store`.
- A player asks for a part at a time, at most 4 MB. The opened file stays in memory for 30 seconds after the last part, 200 MB in all, and that copy is overwritten when it is let go or the private vault locks. The parts already sent, and what was made while opening it, are left to the system.
- The name goes in a header and not in the address, because addresses end up in logs.

## Who can

- Only the signed-in user, through the app's own routes: `POST /api/core/{zone}/files` and `GET /api/core/{zone}/files/{item}`.
- An assistant is refused on both, in both vaults, and in its own window a note says that files can only be added in ThoughtKnot itself.
- An assistant can read the title, the kind, the size and the SHA-256 of a file in Research, as of anything there. It can't give an item another file.
- A private file needs the open private vault. When that locks, a page with private notes open starts again, so nothing of them stays on the screen or in its memory (`web/private-lock.js`). Signing out does the same.

## For other parts of the app

- `capture(ctx, plan)` and `chooseFiles(ctx)` in `web/note-files.js` add files to the open note. `addToNote` adds them to any note.
- `fileUrl(ctx, node)` is the address of an item's file, or null where it can't be opened. It works in `img`, `audio`, `video` and as a CSS background.
- Something that uses a picture without being its item, such as a texture, keeps the id of the item. It has to count as a use before the bin is emptied, and that is added with the first such use.
