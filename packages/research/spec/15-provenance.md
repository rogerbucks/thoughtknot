# Provenance until sign-off

The owner's rule: every change keeps its provenance until a person reviews it and signs it off.

## What is kept

- One log per record in the `provenance` collection, with id `<collection>~<record id>`. It lives in the same store as its record (private or shared) and moves with it when a workspace or a part is shared, made private, split or merged.
- Every change is logged: saves through `put()` and `patch()`, each step of a multi-record change run through `runOps` (data-source imports, Make a field, split, merge, moves, capture breakdowns), each Undo, and each delete.
- Each entry records:
  - when it happened (`at`) and the record version it produced (`rev`);
  - the agent (`by`): the person's user id, `claude` for Claude's tools, or `sync`; and how the write was made (`src`: you, ai or sync);
  - the activity (`act`): a Claude tool by name (for example `Claude: add_item`), Apply search details, an import run (`Import: <source name>`), a `runOps` change by its label, Undo, edit, create or delete;
  - what the change came from (`from`: record ids, such as the data source) and its sources (`urls`: the record's https links, a relationship's sourceUrl, an imported note's address, a finding's sources);
  - each changed field's value before and after (`f`), each clipped to 2,000 characters. Empty, missing and false count as the same.
  - a delete is kept as a tombstone entry (`gone`).
- The context is taken when the save is asked for, so overlapping Claude tool runs and clicks are each recorded with their own source and activity.

## Sign-off

- Only a person signs off; a sign-off attempted from a Claude tool, sync or an import is refused.
- A sign-off happens when a person Confirms an item or relationship as official, Confirms a finding, decides a decision, or presses Sign off in a record's History dialog. Confirm also records the signer (`verifiedBy`).
- A sign-off condenses the open entries into a signed summary: who created the record and when, every agent, every source, every record it came from, the fields that changed, the number of changes, whether Claude changed it, and the signer, time, version and kind of sign-off. Only the before and after values are dropped. The last 20 summaries are kept; each new one also carries the earlier summary's agents, sources and derivations.
- A later change starts a new set of open entries after the summaries.

## Where to see it

- History on each Master data row and each decision: the open changes, newest first, with who, the activity, each field's before and after, sources and derivations, and the Sign off button; then the signed summaries.
- Changes to sign off on Master data: every record in the workspace with open changes.

## Standards that apply

- W3C PROV-O. An entry is a `prov:Activity`; `by` is the `prov:Agent` it is `prov:wasAssociatedWith`; each record version (`rev`) is a `prov:Entity` that `prov:wasGeneratedBy` the entry; `from` and `urls` are `prov:wasDerivedFrom`; a sign-off is a `prov:wasAttributedTo` the signer. Exceptions: entries are stored as app records, not exported as PROV-O yet; Claude's internal steps inside one tool run are not recorded separately.
- Integrity: provenance writes never block or fail the change they describe ([12](12-integrity-and-security.md) rule 6).
