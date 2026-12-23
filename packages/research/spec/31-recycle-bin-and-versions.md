---
covers: "Deleted things stay 30 days in a recycle bin and come back whole. Each record keeps 50 versions, compared side by side and restored as new. Restores never make anything official."
---

# Recycle bin and version history

The owner asked for a recycle bin and for version history with comparison. Nothing a person deletes or overwrites is lost at once.

## Recycle bin

- Every delete first keeps a copy of the record in the recycle bin. If that copy cannot be written and read back, nothing is deleted.
- The copy lives in the same store as the record: private copies stay private, and shared ones stay shared.
- Deletes made together form one entry, such as a note with its links, or a whole workspace. A change of many records keeps its copies inside the same journaled change ([12](12-integrity-and-security.md)), so a change cut off midway leaves no stray copies.
- A move is not a delete. Sharing, making private, splitting and merging put no copies in the bin.
- A position on a board goes into the bin only with the element or block it places.
- The Recycle bin view lists every workspace's deletions, newest first, with who deleted them, when, the activity and how many days are left. An entry with several records lists each of them by name.
- It is reached through search and the command palette, like other views outside the five jobs.
- Restore puts a whole entry back as one journaled change, with Undo. A record whose workspace was also deleted brings the workspace back with it.
- A restored record is official only if its Confirm stamp came back with it, the same rule as restoring a backup ([18](18-backup-and-restore.md)).
- Something already back, for example after Undo, is no longer listed.
- Entries are kept for 30 days and then removed. Only a person can delete an entry for good or empty the bin, after a warning that this cannot be undone. Claude's tools cannot do either.
- Deleting a workspace now says it stays in the recycle bin for 30 days.

## Version history

- Each save keeps a full copy of the record as a version, in the same store as the record. The newest 50 versions of each record are kept.
- A version records when it was made, the version number, the agent (a person, Claude or sync), the activity and the fields that changed.
- The first save after history starts also keeps the version before it, marked as an earlier version.
- Quick edits by the same agent and activity within two minutes fold into one version. Moving or resizing something on a board makes no version.
- A record that moves to the other store takes its versions with it, so a record made private leaves no copies in the shared store.
- Deleting a record for good from the bin also deletes its versions.
- Version history opens from the context menu of an element, note, link, relationship, page or block, and from each record's History dialog.
- Pick two versions to compare them side by side, field by field. Words removed are struck through on the left, and words added are marked on the right. Unchanged fields can be shown too.
- Restore saves the chosen version as the newest version, so the current one stays in the history. It shows Undo.
- Only a person can restore. A restored version is official only with its Confirm stamp, and the message asks for Confirm again.
- Restores and Undo are recorded in provenance ([15](15-provenance.md)) like any other change.

## A canvas on a past date

- A whole canvas can be seen as it looked on a past day. The search box (Ctrl or Cmd with K) offers "See this canvas on a past date" on every canvas.
- The picture comes from the daily snapshots ([18](18-backup-and-restore.md)), which hold every position. Versions leave moves out.
- A slider and two buttons go through the days kept. For each day it says how many notes and links there were, and how many were added, taken off or moved since.
- It is only for looking at. Nothing is written, and the live canvas stays as it is.
- A canvas made after that day says that it did not exist yet.
- Snapshots hold private records only. A shared workspace is told so, and a private one with shared notes says that they are missing.

## Standards that apply

- W3C PROV-O: each version is a `prov:Entity`, and `prov:wasRevisionOf` links it to the one before. A restore is a `prov:Activity` by a person.
- ISO/IEC 27001:2022 Annex A 8.13 (information backup) and GDPR Article 5(1)(f) (integrity): deletes and overwrites can be recovered.
- WAI-ARIA and WCAG 2.2 success criterion 1.4.1 (use of colour): changed words are marked by strike-through and underline as well as colour.
- Exceptions: a daily snapshot leaves out the bin and the versions, since the store holds them already. The backup file has both. History never blocks a save: if a version cannot be written, the save still stands.
