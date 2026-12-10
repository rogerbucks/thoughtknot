# N-02 Filter chips and Board

**You should see:** Adding a Tag, Folder or Property chip narrows the notes shown, and removing one widens them again. Show as switches the cards between a List and a Board.

**Test diagram:**

```gql
// graph: lenses_02 · SOURCE
(task:Task {name: 'Book the trip', tag: 'travel'})
```

<!-- expect: clean -->

**Do this:**

1. Open the Lenses screen.
2. Add a Tag chip, a Folder chip and a Property chip, one at a time: the notes shown narrow each time.
3. Remove one chip: the notes shown widen.
4. Switch Show as between List and Board.

**Checklist line:**

> **N-02** Add a Tag, Folder and Property chip, then remove one. The notes shown narrow and widen to match. Switch Show as between List and Board.

**Back to the checklist:** [N-02 in the device checklist](https://github.com/rogerbucks/thoughtknot/blob/main/packages/obsidian/test/device-checklist.md), on GitHub. Look for N-02 in its list.
