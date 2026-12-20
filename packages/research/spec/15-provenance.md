---
covers: "Every change keeps who, what, when, from where and the values before and after until a person signs it off; then a signed summary. Cites W3C PROV-O."
---

# Provenance until sign-off

The owner's rule: every change keeps its provenance until a person reviews it and signs it off.

## What is kept

- Each record has one log in the `provenance` collection, with id `<collection>~<record id>`.
- The log lives in the same store as its record, private or shared. It moves with the record when it is shared, made private, split or merged.
- Every change is logged. That covers saves through `put()` and `patch()`, and each step of a `runOps` change. Imports, Make a field, split, merge, moves and capture breakdowns all run through `runOps`. Each Undo and each delete is logged too.
- Each entry records:
  - when it happened (`at`) and the record version it produced (`rev`);
  - the agent (`by`): the person's user id, `claude` for Claude's tools, or `sync`;
  - how the write was made (`src`): you, ai or sync;
  - the activity (`act`), such as `Claude: add_item`, Apply search details, `Import: <source name>`, a `runOps` label, Undo, edit, create or delete;
  - what the change came from (`from`), as record ids such as the data source;
  - its sources (`urls`): the record's https links, a relationship's sourceUrl, an imported note's address or a finding's sources;
  - each changed field's value before and after (`f`), each cut to 2,000 characters. Empty, missing and false count as the same.
- A delete is kept as a tombstone entry (`gone`).
- The context is taken when the save is asked for. So overlapping Claude tool runs and clicks each get their own source and activity.

## Sign-off

- Only a person signs off. A sign-off from a Claude tool, sync or an import is refused.
- Confirming an item, a relationship or a finding signs it off. So does deciding a decision, or pressing Sign off in a record's History dialog.
- Confirm also records the signer (`verifiedBy`).
- A sign-off turns the open entries into a signed summary. Only the before and after values are dropped.
- The summary keeps who created the record and when, every agent, every source and every record it came from.
- It also keeps the fields that changed, the number of changes, whether Claude changed it, and the signer, time and version.
- The last 20 summaries are kept. Each new one also carries the earlier summary's agents, sources and derivations.
- A later change starts a new set of open entries after the summaries.

## Where to see it

- History is on each Master data row and each decision. It shows the open changes, newest first, with the Sign off button.
- Each open change shows who made it, the activity, each field's before and after, sources and derivations. The signed summaries follow.
- Changes to sign off, on Master data, lists every record in the workspace with open changes.

## Standards that apply

- W3C PROV-O. An entry is a `prov:Activity`, and `by` is its `prov:Agent`.
- Each record version (`rev`) is a `prov:Entity` made by the entry. `from` and `urls` are `prov:wasDerivedFrom`.
- A sign-off is `prov:wasAttributedTo` the signer.
- Exceptions: entries are stored as app records and not yet exported as PROV-O. Steps inside one Claude tool run are not recorded one by one.
- Integrity: provenance writes never block or fail the change they describe ([12](12-integrity-and-security.md) rule 6).
