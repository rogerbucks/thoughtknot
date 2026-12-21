# Editor requirements

This is the one source of what ThoughtKnot's editor must do. It is a graph kept as one file per section. Every tool
joins the files, in order, into one graph note with one `gql` block. The words around the blocks are for people.

- **Change it here**, in a pull request. Add a requirement to its section's file as soon as it is agreed.
- **A test moves forward**, from planned to partial to written. It moves back only when its rule's words change. Each
  written test of the old words is then marked partial in the same change (test_record_follows_rule).
- **Every tool reads these files** through `scripts/requirements-files.mjs`. The checks, the slice board, the wiki
  and the GitHub mirror all read the joined graph. Run `node scripts/check-requirements.mjs` to check it.
- **A new section** gets its own file, named by its number and title. A test goes in the file of the first requirement
  it proves.
- **Every graph line ends in a comma**, the last one too. The join drops the last.
- **To mend a clash**, run `node scripts/requirements-split.mjs`. It writes every file afresh from the joined graph.
