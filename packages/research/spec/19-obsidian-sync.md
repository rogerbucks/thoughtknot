---
covers: "One note per item in a vault, read back field by field, with clashes a person settles. Content from Obsidian stays inside until the owner clears it, and writing built from it stays internal. Sync in place with a vault folder in the desktop app. The core the Obsidian plugin shares."
---

# Two-way sync with Obsidian

A workspace can live in an Obsidian vault as well as in the app. The app writes one note per item. The owner edits the
notes in Obsidian, and the app reads the changes back, field by field. A field changed on both sides is a clash, and a
person picks which value stays. Nothing from a vault ever makes an item official.

This is not the one-way data source in 08. That one imports any vault's notes as new records. This one keeps the
app's own records and their notes in step.

## Standards that apply

- **Markdown:** CommonMark, with Obsidian's `[[wikilinks]]`.
- **Note properties:** YAML 1.2 front matter. Every value is written as JSON, which is valid YAML, so Obsidian reads
  it. The reader also takes what Obsidian's property editor writes back: plain and quoted values, and block lists.
- **Zip:** PKWARE APPNOTE 6.3.10, stored with no compression, with UTF-8 file names (flag bit 11).
- **Merging:** a three-way merge, as in `diff3`, by field and not by line.

## The note

- **Path:** `ThoughtKnot/<workspace>/<kind label>/<item name>.md`. A name is cleaned of the characters that Obsidian,
  macOS or Windows refuse. Two items with one name get " 2", " 3" and so on.
- **Properties the app owns:** `tk-id` is the item's id, and `tk-workspace` the workspace's. `tk-sync` is a
  fingerprint of the fields as written. `tk-status` shows the trust label, and is never read back.
- **Properties for fields:** `name`, `kind`, `code`, `owner`, `version`, `aliases` (aka) and `source` (url). Every
  other property is one of the item's properties (`props`).
- **Tags:** the item's tags go out as Obsidian's own `tags` property, a list. A list, or words split by spaces or
  commas, with or without `#`, comes back in lower case. An item with no tags writes no `tags` line, so its
  fingerprint is the same as before tags were synced (32).
- **Body:** the definition first. Then `## Note` with the note, and `## Links` with one line per link from the item:
  `- <verb> [[<other item's name>]]`. Only those two headings split the body. Any other heading is part of the text.
- Typed field values (`f`), trust labels, review state and comments are not synced.

## Writing to the vault

- **Write to Obsidian (.zip)** on the Data sources view saves one zip of every item in the workspace (the `downloads`
  capability). The owner unpacks it into the vault, or saves it there and lets the plugin bring it in (below).
- When the zip is saved, each item records what it wrote: `vault` {path, hash, base (the fields), at}. This is one
  change through runOps, with Undo. A declined save records nothing.

- When the workspace has a board, the zip also holds `ThoughtKnot/<workspace>/<workspace> board.md`. It is the board
  note for Claude chat (23), with each board's layout. Its classification is `Confidential`. So Claude chat shows it
  only once the owner lets Claude read Confidential notes.
- The board note keeps items from Obsidian. The vault is the owner's own, so writing to it is not sharing outside.
- A read, and a data source over the vault, both skip the board note. It never becomes an item.

## Reading from the vault

- **Read changes from the vault** takes the vault folder. Only notes with a `tk-id` are read. A note for another
  workspace, or for an item no longer in the app, is counted and left alone. Notes without an id are left for a data
  source.
- A note whose fields still match its own `tk-sync` was not edited in Obsidian, so it brings nothing.
- Otherwise the app merges three copies of each field. The base is what the app last wrote or read for that note. The
  other two are the app's value now and the vault's value now. Each property is its own field.
  - Only the vault changed it: the vault's value comes in.
  - Only the app changed it, or both made the same change: the app's value stays.
  - Both changed it, differently: a **clash**. The app's value stays, and the vault's value waits in `vault.clash`.
  - The base is unknown (the note is from an older zip than the item's last write): every difference is a clash.
- A `kind` the workspace does not have is a clash, never taken. An empty name is never taken.
- A link line naming an item in this workspace adds that link when the two are not yet linked. It is saved as
  `my link`, with `by: 'vault'`. A link line removed in the vault removes nothing.
- An official item that takes any value other than its tags from the vault goes back to `not checked`. Tags only find
  things, so a change to tags alone keeps it checked (32). The result says it needs the
  owner's Confirm again (01, principle 2).
- After a read, the note as read becomes the base. So reading the same vault again brings nothing new, and keeps
  waiting clashes.
- The whole read is one change through runOps, with Undo. Writes are marked as from sync (12).

## Clashes

- The Data sources view lists each clash: the item, the field, the app's value and Obsidian's.
- **Keep the app's** drops the clash. The next write sends the app's value to the vault.
- **Use Obsidian's** puts the vault's value on the item. An official item goes back to `not checked`.

## Content from Obsidian stays inside

The owner's rule: content from an Obsidian vault is never shared outside without the owner's say-so. Public
information added in the app has no such limit.

- **The mark.** An item is from Obsidian when a data source imported it from a vault (`ext.ref` is an `obsidian://`
  link), or a vault read changed it. A read records `obsidian` {at, fields (each field taken from the vault),
  shareOk}. This is the item's provenance, and it stays.
- **Held back.** An item from Obsidian with no `shareOk` is held. So are its links, notes and comments that point at
  it, and the sources its note named. A note with the mark of its own, such as a copy, is held too. They are left out of
  every route out:
  - moving records to the shared store (Share, in 08): they stay private, and a toast counts them;
  - the shared copy for named people;
  - Export, Send to an app, the share sheet and Copy as text: the export ends with a line that counts them;
  - Copy report: a toast counts them;
  - writing for an audience (the Outputs view, in 07): built from a held item, it is internal, even for a publishable
    audience. Its Copy is refused with the reason. Once cleared and rebuilt, it can be publishable.
- **Clearing.** The Data sources view lists held items under "From Obsidian: kept inside", with what came in and
  when. **Allow sharing** clears one, and **Allow sharing for all** clears the list. It records `shareOk` {by, at}.
  Only the app owner's own click can clear an item. A Claude tool, a sync or another person is refused (12).
- New content from a vault read clears `shareOk` again, so each new vault change needs the owner's say-so.

## Asking before Claude gets it

- **What Claude reads.** Claude is outside too. What it reads by itself leaves held items out (04).
- **Asking first.** A button can still send a held item to Claude, such as Verify, Suggest tags, Translate, Analyse picture
  or writing for an audience. The app then names the held items and waits. **Send this time** sends them once.
  **Don't send** or Escape sends nothing. It asks each time, and a cleared item is never asked about.
  A mission has a question of its own, which can remember an answer for a note or a folder ([65](65-missions.md)).
- The check sits on the one call every Claude request goes through. It looks for a held item's name, code, other names,
  words and source link. A picture is checked by the record it belongs to.
- Languages that a workspace fills in by itself leave held notes out, because nobody pressed anything.

## What the sync never does

- It never deletes an item, a link or a note.
- It never makes anything official, and never reads `tk-status`.
- It never shows note text as markup: every value is data (12).
- A data source run over a vault that holds ThoughtKnot's notes merges them as above. It never imports them again as
  new items.
- An item's edit form keeps `vault`, `ext`, `fromFeed` and `obsidian` when it saves the whole item.

## Sync in place

In the ThoughtKnot desktop app, a workspace syncs with a vault folder on disk directly, with no zip to unpack.

- **Where.** Data sources has a "Sync with your vault folder" section. The owner types the vault's folder once. It must
  start with `~/` or `/` and have no `..` part, or nothing is written. Each device remembers its own folder.
- **Needs.** The installed desktop app, with full access to files, which the owner allows once. In a browser, or
  without that access, the section says so and points to the zip.
- **Sync now** reads first. Every note in the workspace's ThoughtKnot folder goes through the same field-by-field
  read as a folder read. Then each item's note is written in its place.
- **What is never written over:**
  - a note with a clash to choose: the vault keeps its text until the owner picks;
  - a note with edits the app has not taken in yet;
  - a note that changed on disk while the sync ran;
  - a note that is not ThoughtKnot's, such as the owner's own note in that folder.
  - a note under a folder that is a link, since a link could lead outside the vault.
- A note keeps its place when its item is renamed, so a vault link to it still works.
- Each note is written beside its place first, then moved over it. A note is never left half written.
- Sync never deletes a file, and a sync with nothing new writes nothing.
- The outcome stays under the button: what came in, what was written, and what was left as it is and why.

## The Obsidian plugin

- **Bring in notes from the research app** is a command of ThoughtKnot's Obsidian plugin. It takes a zip the app wrote,
  saved anywhere in the vault, so nothing needs unpacking by hand.
- Each note goes to its place in the ThoughtKnot folder, one at a time:
  - no note there yet: it is written;
  - a note the owner has not edited since the app wrote it: the app's version replaces it;
  - a note with edits the app has not read yet: it stays as it is, and is counted. Read the vault in the app, then write
    again.
- The board note is always replaced: it is made, never edited.
- Only Markdown notes inside the ThoughtKnot folder are written. A zip that is compressed, damaged or cut short is
  refused, and nothing is written.
- A notice counts what came in, what was replaced, what was the same and what was kept.
- The plugin uses the same core as the app, so a note means the same thing on both sides.
- The sync core touches no page, store or other part of the app. It turns an item into a note and back, merges three
  copies and builds the zip. It runs on its own, outside the page, and a test runs it that way.
- The plugin cannot reach the app's store. So in a browser the zip is the way in, and in the desktop app sync in place
  is.
