---
covers: "Backup file, daily snapshots, and a checked, planned, journaled restore with Undo that never restores trust."
---

# Backup and restore

A person can save all their data to one file, and the app keeps daily snapshots. Restore puts data back without breaking the integrity rules in [12](12-integrity-and-security.md).

## Backup

- **Must: one file.** The Backup button in the header downloads one JSON file (`format: thoughtknot-backup`, `version: 1`).
- It holds every record the person can read, with its store (private or shared) and its `rev`. The person may pick private records only.
- The `provenance` collection is included, so the change log survives a restore.
- **Must: deleted and earlier copies too.** The file also holds what is in the recycle bin and the earlier versions of each record, in two lists: `bin` and `versions` ([31](31-recycle-bin-and-versions.md)).
- A list that cannot be read whole is left out. When the file would be too big to restore, the versions are left out, and then the bin. The message says what is missing.
- A file from before this has neither list, and still restores. An older app restores the records of a newer file and skips both lists.

- **Must: only whole backups.** A download or a snapshot waits until every collection has loaded, so it never leaves records out.

## Snapshots

- **Must: daily snapshots.** The app keeps a snapshot of the private store in `data/users/<id>/rb/backup`.
- It keeps the newest seven, then the last of each week for 4 weeks and of each month for 12 months. The older ones may take 10 MB in all, and the oldest go first.
- It skips a day when nothing changed. A snapshot is split into parts of at most 200 KB, since the store takes at most 256 KiB in one document.
- When the list of snapshots cannot be read, no new one is made. Writing the list again would lose the others.
- **Must: packed snapshots.** Snapshots share the person's store with their data, so each is stored compressed (gzip, as text). A browser that cannot compress stores plain records. Older plain snapshots still restore.
- **Must: store budget.** Each person's store holds about 100 MB. Board positions and presence records may be at most 4 KB each. Relationships, plans and comments may be at most 250 KB each. A save over its budget is refused with its size and the limit.
- Backup and restore shows how full the store is: records, change logs and snapshots. Past 80 percent the app warns once a day.

## Restore

- **Must: restore is checked.** A file is parsed as data. Unknown collections, bad ids and records that fail the write checks are skipped and counted.
- **Must: wait until loaded.** A restore is refused until every collection has loaded. A record not seen yet would look deleted, so the restore would overwrite it and Undo would delete it.
- **Must: one write path.** A restore passes the write gateway, so every rule a feature adds holds for it too. A record that breaks one is left out and counted, and the rest is restored.
- **Must: started by a person.** A Claude tool cannot start a restore.
- **Must: only your own backup.** A backup from another person is refused.
- **Must: restore is planned.** Before anything is written, the person sees how many records will be added, put back, kept and skipped.
- **Must: restore is one change.** It runs through the change journal as source `restore`. It completes or rolls back, and one Undo takes it back.
- **Must: no stale overwrite.** Each restored record gets the next `rev`, so an older open tab cannot overwrite it.
- **Must: trust is never restored.** A restored item keeps `official` only with the `verifiedAt` stamp of the person's Confirm. Otherwise it comes back as not checked. A checked note or translation needs its stamp too. The recycle bin follows the same rule.
- **Should: remove newer.** An option, off by default, removes records made since the backup. It only ever removes the person's own records.

## The recycle bin and earlier versions

- A restore only adds copies. It never replaces one that the store holds, so running it again is safe.
- A deleted record comes back to the bin while its 30 days last, and only when the record itself is not there.
- An earlier version comes back only for a record that is there, restored or in the bin.
- The plan says how many copies will be added. The person's Undo takes them away again.
- These copies are written after the records, outside the change journal. If some cannot be saved, the message says how many, and restoring again adds them.
- A copy never makes anything official: putting it back follows the trust rule above.

## Tests

A browser scenario checks the download, the checks on a bad file, the plan, the journaled restore and its Undo, and the snapshots. A second one covers the recycle bin and earlier versions, and a file without them.
