# N-03 Card status and Save lens

**You should see:** Changing a card's status from its picker writes the new value into its note. Pressing Save lens and naming it makes a note of that name under Lenses/.

**Test diagram:**

```gql
// graph: lenses_03 · SOURCE
(task:Task {name: 'Pay the invoice', status: 'open'})
```

<!-- expect: clean -->

**Do this:**

1. Open the Lenses screen and pick a card.
2. Change its status from the picker, then open its note: it holds the new value.
3. Go back and press Save lens, and give it a name.
4. Look under Lenses/ in the file list: a note of that name is there.

**Checklist line:**

> **N-03** Change a card's status from its picker, then open its note: the note holds the new value. Press Save lens and name it: a note of that name appears under Lenses/.

**Back to the checklist:** [N-03 in the device checklist](https://github.com/rogerbucks/thoughtknot/blob/main/packages/obsidian/test/device-checklist.md), on GitHub. Look for N-03 in its list.
