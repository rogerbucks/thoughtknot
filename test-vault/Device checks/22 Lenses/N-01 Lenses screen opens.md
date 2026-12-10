# N-01 Lenses screen opens

**You should see:** The Lenses screen opens in a tab of its own, with the Now lens first. Each card on it says why it is shown, such as Due soon. This note holds a thing with a date, for a card to come from.

**Test diagram:**

```gql
// graph: lenses_01 · SOURCE
(task:Task {name: 'Send the form', due: '2026-12-31'})
```

<!-- expect: clean -->

**Do this:**

1. Tap the Lenses icon in the ribbon, or run Open lenses from the command palette.
2. Look at the first lens: it is Now.
3. Read one card: it says why it is shown.

**Checklist line:**

> **N-01** Tap the Lenses icon in the ribbon, or run Open lenses. The Lenses screen fills a tab, with the Now lens first. Each card says why it is shown, such as "Due soon".

**Back to the checklist:** [N-01 in the device checklist](https://github.com/rogerbucks/thoughtknot/blob/main/packages/obsidian/test/device-checklist.md), on GitHub. Look for N-01 in its list.
