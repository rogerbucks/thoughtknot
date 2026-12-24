# Rebuild pack

Everything needed to build ThoughtKnot again in another system, with the same functions, look and feel. A reader needs no access to the code.

![A canvas with notes, groups and links. A dark menu sits above the selected note, with tools at the bottom and views at the top.](pictures/canvas.jpg)

## What is in it

| Read | When you need | It holds |
| --- | --- | --- |
| [requirements.md](requirements.md) | What to build | Every requirement, numbered, with its priority and status |
| [look-and-feel.md](look-and-feel.md) | How it looks and behaves | Colours, type, layout, motion, gestures, keys and wording |
| [platform-and-ai.md](platform-and-ai.md) | What it runs on | Each service it needs, a substitute, and every AI job |
| [starting-data.md](starting-data.md) | What it starts with | Kinds, link words, lists, limits and the sample workspace |
| [tokens.json](tokens.json) and [icons.json](icons.json) | Exact values | Design values and icon shapes, ready to import |
| [The specification](../SPEC.md) | The full rules | One file for each area, including [the data model](../spec/02-data-model.md) and [the tests](../spec/09-acceptance-tests.md) |

## The idea in one picture

```mermaid
flowchart LR
  A[Capture a thought] --> B[Lay it out on a canvas]
  B --> C[Research it with Claude]
  C --> D{A person checks the source}
  D -->|Confirm| E[Official]
  D -->|Not yet| F[Not checked]
  E --> G[Share as a page, document or slides]
  F --> C
```

- **Who** it is for: one person who researches a subject and has to explain it to others.
- **What** it is: a canvas, a set of records and an AI helper over the same data.
- **Why** it exists: facts drift between pages, and guesses get shown as facts. Here one record feeds every view, and only a person makes a fact official.

## Which rule wins

Some older text has been overtaken. When two places disagree, use the first in this list.

1. [The rules no version may break](requirements.md#rules-no-version-may-break).
2. The corrections in the next table.
3. The rest of this pack.
4. The specification.

| Subject | Older text says | Build this |
| --- | --- | --- |
| Font | Inter | Noto Sans for text, Bricolage Grotesque for card headings |
| Escape in a note on a canvas | Drops the change | Keeps the words. In a one-line field, a card, Outline or the details panel it puts the old words back |
| Done after drawing | Asks what to do with the ink | Keeps the ink and asks nothing |
| Ink on a canvas | Stays loose until it is converted | It joins the note it is on or beside, or becomes a note. Only lines between notes and rings round them stay loose |
| Views without data | Are not offered | Every view opens, and takes the missing data there |
| Names | Topic, board, container | Workspace, canvas, section |
| Names | Gate checks | Ready to share? |
| Names | Element, pages and elements | Note, or a note with a kind. Pages and notes |
| Layout | A classic layout with tabs | Leave it out. Build the new interface only |

## The order to build in

Each stage works on its own, so people can use it before the next one starts.

| Stage | Build | Why now |
| --- | --- | --- |
| 1. Safe records | Store, checks on save, history, recycle bin, backup, themes, keyboard | Everything else stands on it |
| 2. Canvas | Notes, items, groups, links, images, Undo, zoom, touch | It is what people use most |
| 3. Pages and views | Page tree, Document, Outline, Slides, Kanban, tables, search, tags | One set of records, many views |
| 4. Trust | Trust labels, sources, questions, Confirm, Ready to share? | It is what makes the app different |
| 5. Claude | Research, Ask or do, capture, review, derived notes | It needs stages 1 to 4 to be safe |
| 6. In and out | Documents, citations, exports, sync, vocabularies, desktop app | Each part can be added alone |

Build the Must rows of each area first. Then add the Should rows. Leave Parked rows out. Rows marked On trial are the way the data model is going, so plan the store for them from the start: every note, item and placement in one store, and one note inside many notes.

## How to know it is done

- [ ] Every Must row in the register works on a computer and on a phone.
- [ ] The scenarios in [the acceptance tests](../spec/09-acceptance-tests.md) pass.
- [ ] No AI tool, import, sync or restore can make a record official. Test each route.
- [ ] Every view passes an automated WCAG 2.2 AA check, in light and in dark.
- [ ] A person who knows ThoughtKnot can use the new one without being told what moved.

## What not to copy

- The single-file build, the numbered modules and the live-listener budget. They answer limits of today's platform.
- The names of today's storage folders. Keep the records and their fields.
- Any real workspace. Use the sample in [starting-data.md](starting-data.md).

## Keeping it current

The statuses in the register carry a date. When a feature goes live, change its row to Live and correct the row if the feature changed. A number is never used again for something else.
