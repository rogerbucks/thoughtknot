# ThoughtKnot (research board app): product specification

This spec describes the app well enough that a person or an AI could rebuild it on any platform. It is vendor-neutral: where the current build uses a particular runtime, the requirement comes first and the current binding second ("Current build: ...").

The spec stands alone. It names no source files, modules or work streams, so it can be copied elsewhere as it is. Lines that start "Current build:" describe how this build meets a rule, and a rebuild may meet it another way. Planned work is marked **Planned** and says what it will do; everything else describes the app as built.

## Standards first

Where a published standard already covers a behaviour (WCAG, WAI-ARIA, SKOS, W3C PROV, Pointer Events, platform conventions, file formats), each area file cites it under "Standards that apply" and lists only the exceptions. A rebuild follows the cited standard except where an exception says otherwise. New behaviour does the same: cite the standard if one applies, and spell out only what differs.

## Read in this order

Load only what the task needs. Files 01, 02 and 12 are needed for any rebuild; the rest are one area each. File 12 is a critical requirement: every PR is checked against it.

| # | File | What it covers |
| --- | --- | --- |
| 01 | [Purpose, principles and concepts](spec/01-purpose-and-invariants.md) | Read first. What the app is for, the rules no build may break, and the vocabulary. |
| 02 | [Data model](spec/02-data-model.md) | Every collection and field. Build storage from this. |
| 03 | [Research, trust and the sharing gate](spec/03-research-and-trust.md) | Trust labels in practice, the research loop and the gate checks. |
| 04 | [AI interactions](spec/04-ai.md) | Tools the AI may use, model tiers, rule check and fix, comment replies. |
| 05 | [Board behaviour](spec/05-board.md) | The interactive canvas: notes, links, groups, tidy, follow mode, box sizing, snap magnets, inline editing, the drag modifier keys, and images and SVG pictures. |
| 06 | [Pages, containers and views](spec/06-pages-and-containers.md) | How pages show containers, view kinds, Kanban and the spatial view. |
| 07 | [Views and navigation](spec/07-views-and-navigation.md) | Each tab, the Navigator, side bar and responsive layout. |
| 08 | [Privacy, sharing and export](spec/08-privacy-sharing-export.md) | Private storage, sharing in the app and through shared copies, moving old data; splitting and merging workspaces; planned export. |
| 09 | [Acceptance tests](spec/09-acceptance-tests.md) | Automated and manual tests a rebuild must pass. |
| 10 | [Settings](spec/10-settings.md) | User, workspace and app settings, display presets, precedence and what is deliberately not a setting. |
| 11 | [Capture](spec/11-capture.md) | Speak or type a thought, the Inbox, background breakdown, Undo, and other routes in. |
| 12 | [Data integrity and security (critical)](spec/12-integrity-and-security.md) | Rules no feature may break: no silent loss, move before delete, validation, protected trust labels, provenance, private by default, no markup from data, safe links, checked messages, least privilege, AI content as data. Cites OWASP ASVS 5.0 L2, OWASP LLM Top 10, CSP 3, GDPR. |
| 13 | [Comments anywhere](spec/13-comments.md) | Comments on the board, pages and elements; icon, title link or card; hover and long-press preview. |
| 14 | [Freehand drawing](spec/14-freehand-drawing.md) | Drawing on boards, finding boxes, arrows and writing, Claude reading the words, and the checked preview that adds notes and links. |
| 15 | [Provenance until sign-off](spec/15-provenance.md) | Every change keeps who, what, when, from where and the values before and after until a person signs it off; then a signed summary. Cites W3C PROV-O. |
| 16 | [WYSIWYG note editing](spec/16-rich-edit.md) | Notes edited as they look, Markdown kept as the stored form, and what keeps it safe. |
| 17 | [Vocabularies](spec/17-vocabularies.md) | A library of vocabularies (each a workspace) joined by mappings: concepts with qualifiers, quoted definitions with clauses, version policies, disambiguation, sharing labels. Cites W3C SKOS, ISO 704 and ISO 1087. |
| 18 | [Backup and restore](spec/18-backup-and-restore.md) | Backup file, daily snapshots, and a checked, planned, journaled restore with Undo that never restores trust. |
| 19 | [Two-way sync with Obsidian](spec/19-obsidian-sync.md) | One note per item in a vault, read back field by field, clashes a person settles, content from Obsidian kept inside until the owner clears it, and the core the Obsidian plugin shares. |
| 20 | [Stage motion](spec/20-stage-motion.md) | Things that change stage glide to their new place, with the change said in words; reduced motion respected. |
| 21 | [Note languages and translation](spec/21-translation.md) | Notes read in other languages: Claude translates on request or by itself, and only a person's Confirm marks a translation verified. |
| 22 | [What a picture holds](spec/22-image-analysis.md) | Analysing an image for its likely sentiment, layout, words, things, data and palette, as not-checked properties the person confirms. |
| 23 | [Board notes](spec/23-board-notes.md) | A board saved as a ThoughtKnot note, so Claude chat draws it as laid out and the vault keeps it; trust words, classification and Obsidian records held back. |
| 24 | [Methods the research uses](spec/24-methods.md) | Standards, frameworks, policies, processes, procedures and workflows that the research follows or checks against: roles, steps, evidence, Confirm and Claude's tools. |
| 27 | [Theses, assumptions and blind spots](spec/27-theses-and-blind-spots.md) | Statements to prove or disprove and things taken as true, with confidence, what each rests on and verdicts only a person settles; five kinds of knowing, creative lenses and links that might open new research areas. Cites ICD 203. |

## Keeping this spec current

- A change to the app's behaviour changes this spec in the same change. How the repository enforces that is in its developer notes.
- New behaviour goes in the section it belongs to, with its rules stated so they can be tested.
- When a planned item is built, replace **Planned** with the behaviour as built.
- Name behaviour, never code: no file names, module numbers, work-stream letters or pull request numbers.
- Keep each area file under about 300 lines. Split an area into two files rather than let one grow.
