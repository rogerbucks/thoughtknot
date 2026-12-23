---
covers: "Read first. What the app is for, the rules no build may break, and the vocabulary."
---

# Purpose, principles and concepts

## 1. Purpose

A private research workspace where structured data is the source of truth and every picture is a view of it. It runs the research whiteboard standard (`standard/SKILL.md`) as software, so that:

- facts live in one place and every page shows them without copying;
- nothing is presented as official until a person confirms it against the owner's source;
- an AI does the research legwork (search, verify, review), and a person makes the trust decisions;
- upkeep (counts, navigation, layout, review) is computed rather than hand-maintained.

Users: one owner by default; colleagues the owner shares with. Reader preferences: plain English, scannable, executive level, pictures before tables.

## 2. Principles (binding)

1. **Data first.** Items, relationships, questions, sources, plan rows, reviews, notes and positions are records. Counts, as-of lines and navigation are derived.
2. **Trust labels.** Every item and relationship is `not checked`, `my link` (unofficial) or `official`. New things start `not checked`. Only a person's Confirm makes something `official`, stamped with the date. Editing an official item drops it back to `not checked`. The AI can never set `official`.
3. **Capped research loop.** At most 12 open questions per workspace.
4. **Right model for the cost of being wrong.** Broad search on the default tier. Verification, review, rule checks and board-following on the strongest tier.
5. **Checks before sharing ("Ready to share?").** Blocking checks (section 9) must pass before a workspace is called ready to share.
6. **Reviews carry tests.** Every review finding gives a falsifiable test, or it is labelled opinion.
7. **Private by default.** See section 11.
8. **The person's layout is sacred.** Positions a person sets are never moved by the app or the AI, except by an explicit tidy that can be undone.
9. **Data integrity and security are critical.** No feature may break the rules in [12](12-integrity-and-security.md).

## 3. Concepts

| Concept | Meaning |
| --- | --- |
| Workspace (topic) | One research subject. All other records belong to exactly one workspace. |
| Item | A thing the research talks about. Kinds: document, framework, term. |
| Relationship | A named, labelled link between two items (contains, maps to, implements, supersedes, depends on...). |
| Element | The smallest thing that moves on its own: an item box, a note, a link, a row, a header. |
| Container | Groups elements and decides how they are shown. Owning containers hold their own elements (a board's notes). View containers hold only a filter over records kept elsewhere. |
| Page | A step in a thread of thought. Pages nest. A page shows containers by reference. |
| Group | A labelled frame around elements on a board. Groups can contain groups. |

A fact lives in exactly one owning container or master list. Every other place it appears is a view.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Plain language: ISO 24495-1:2023. Exceptions: none.
- Accessibility: WCAG 2.2 level AA. 2.5.7 Dragging Movements: Size and place moves and resizes a box on a canvas without a drag ([05](05-board.md)). 1.4.11 Non-text Contrast is measured on every view, trust-status colours included ([30](30-interface.md)). Exceptions: none known.
