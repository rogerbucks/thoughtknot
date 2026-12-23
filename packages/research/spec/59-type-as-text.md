---
covers: "Notes, links and check items typed as lines of text: arrows, plain words, lists and ticks, seen before they are added."
---

# 59. Type notes and links as text

A person who thinks in words can type a small map instead of drawing it. Each line says one thing. The app shows what
it will make while they type, and one press puts it on the canvas as ordinary notes, links and checklists.

```mermaid
flowchart LR
  A[Type lines] --> B[See the notes and links] --> C[Add to canvas] --> D[One Undo]
```

## Standards that apply

- Check items follow the task lists of GitHub Flavored Markdown. Exceptions: the list mark may be left out, and so may
  the space in the brackets.
- The arrows and labels are those of ThoughtKnot's plain notation. The common arrows of Mermaid and D2 read too.
- WCAG 2.2, 4.1.3 Status Messages: what the text makes is said each time it changes. 1.1.1: the small picture has the
  same content as the list under it, so it is hidden from screen readers.

## The ways to write

All of them read at once, in any mix. There is no setting to choose one.

| Type                                         | It makes                                             |
| -------------------------------------------- | ---------------------------------------------------- |
| `Tea -> Coffee`                              | Two notes and a link                                 |
| `Tea -> Coffee : replaces`                   | The same, with a label                               |
| `Tea -replaces-> Coffee`                     | The same                                             |
| `Alice prefers tea`                          | A link labelled "prefers"                            |
| `Alice [cannot stand] tea`                   | A link with any words as its label                   |
| `Alice <-> Bob`, `Alice - Bob`, `Alice <- Bob` | Both ways, no direction, from Bob to Alice         |
| `A -> B -> C`, `A -> {B, C}`                 | A chain, one to several                              |
| `Alice: works on`, then a line for each item | A link from Alice to each                            |
| A line with lines indented under it          | A link to each, without a label                      |
| `- [ ] Milk`, `- [x] Eggs`                   | Check items, open and done                           |
| `Style guide is a document`                  | A note with that kind, not checked                   |
| Any other line                               | One note                                             |

- **Any arrow reads.** `-->`, `=>` and `→` are the same as `->`. A dash without spaces is part of the name.
- **Quotes keep a name whole.** `"a -> b"` is one note. Text after `//` is left out.
- **On a line with an arrow, a comma starts the next thing.** On any other line a comma is just a comma.
- **Check items go in the note above them**, which becomes a checklist. Without one they go in a checklist called
  To do. A check item is never read as a link.

## Words without an arrow

- A line reads as a link when a known verb joins two short names. Known verbs are a list of common ones, the
  workspace's own, and the labels already in use.
- It also reads when both names are known here already.
- Three words read as a link when the middle one looks like a verb: it ends in s.
- A line that ends like a sentence, with a full stop or a question mark, stays a note.
- `is a` gives a kind when the workspace has it. Otherwise it is a link labelled "is a". No kind is ever added.

## What it makes

- **A name means one note.** Capitals and spaces do not matter. A note on this canvas, or an item in this workspace,
  with that name is linked, never made twice. A link that is there already is not repeated.
- **One change with one Undo.** The new notes are picked, so they can be moved together.
- **It lands in free space**, beside a note it links to, else near the middle of the view. Links run from left to
  right. Nothing already there moves. The view moves only when some of it would be out of sight.
- Nothing typed is official. A link is a line on the canvas, and Make a relation still turns it into a relation.
- At most 200 things are added at a time. More than that is refused with the number, never cut short.

## The window

- **Type links** in Tools, or **Type notes and links** in the canvas menu, opens it. From the menu, it lands where the
  menu was opened.
- Six examples each add a line, picked so that typing replaces it.
- **What was typed is never lost.** Closing the window keeps it until it is added, while the app stays open. A save that
  fails leaves it in the window and says why.
- Ctrl+Enter, or ⌘Enter, adds.

## From a note, and from paste

- **A note whose words hold a link or a check item** has Make its notes and links under More actions. They land beside it,
  and the note stays as it is. Nothing is offered without being asked for.
- **Pasted text** is read this way when at least half of its lines are arrows or check items. Sentences without an
  arrow are pasted as notes, as before ([40](40-canvas-feel.md)).
