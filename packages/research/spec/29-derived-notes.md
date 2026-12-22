---
covers: "Derived notes: a recipe makes a new note from notes, items, sections or a page, such as a C-level summary for a slide. It follows its sources. Only a person's Confirm marks it checked."
---

# Derived notes

Research often needs the same content at another altitude: a C-level summary of a long paragraph for a slide deck, a headline, a plain-English version. A derived note is that second version. It is made from one or more sources by a recipe, sits on the canvas with them, and knows when it no longer matches them.

## What a derived note keeps

- **Its sources.** The notes, items, sections and pages it was made from (`der.from`), and a `derived from` link to each note or item on the same canvas.
- **The items it read.** Every item whose words went into it (`fromItems`), and which of them were held back at the time (`fromHeld`).
- **Its recipe.** The recipe it was made with (`der.recipe`) and a fingerprint of the recipe's settings at the time (`der.rsig`).
- **Fingerprints.** Of the sources' text it was made from (`der.src`) and of the text the recipe made (`der.out`).
- **Who made it.** Claude (a prompt recipe) or a template (no AI), and when. A state: not checked, or checked with who and when.

## Recipes

- A recipe is either a **prompt** that Claude follows or a **template** filled in without AI. A prompt can have a word limit and an audience from the Outputs view. A template can use `{{text}}`, `{{first}}` (the first sentence) and `{{title}}` (the first line). Any other placeholder is refused.
- Built-in recipes: C-level summary, Slide, Headline, Plain English (prompts) and First sentence (a template). They cannot be edited; Copy and edit makes a workspace recipe from one.
- Workspace recipes live on the workspace record (`topics.recipes`, at most 40). Names are unique in the workspace. Removing a recipe leaves the notes made with it, marked out of date.

## Sources

- A source is a note, an item, a section or a page. A derived note has at most 20.
- **An item** gives its name, definition, note, owner, version, dates, fields and properties. Its trust status is not part of the text.
- **A section** gives every note and item it holds, and a Kanban section gives its to-dos. **A page** gives its sections, in reading order. Sub-pages are not included.
- **Derived notes are left out** of a section's or page's text. So a page summary kept on that page does not feed itself.
- Moving things on a page does not put a derived note out of date. Changing, adding or removing words does.
- Sources over 60,000 characters in all are refused, with the size. Nothing is cut silently. Empty sources are refused.
- A tag filter on the screen (32) changes nothing about what is read.
- What was read is what is recorded. If a source changes while Claude writes, the new note shows as out of date.

## Making and keeping one

- **Make.** The note dialog has a Derived part. Choose a recipe and press Make derived note. The new note is placed beside the source, with its links, in one change that one Undo takes back.
- **Choose the sources.** Notes, items, sections and pages have **Derive a note** in their menu. It opens the sources, a list to add more, and the recipe. With several boxes picked, it takes all of them. The command list and the Outputs view open it too.
- **Where it goes.** The new note goes beside its first source on the canvas. A page's or section's note goes on that page's canvas.
- **States.** Not checked: a recipe made it. Edited, not checked: a person changed the text since. Checked: a person confirmed it. Out of date: a source note changed or was deleted, or the recipe changed or was removed.
- **On the board.** A derived note shows its recipe's name at the top right, a tick when checked, and "out of date" when it is. Hovering says why.
- **Make again and Rebuild.** Make the text again from the sources as they are now. It replaces the text and starts again as not checked. If a person edited the text, they are asked first.
- **Rebuild all.** The Outputs view lists every derived note in the workspace with its recipe, sources and state, and rebuilds every out-of-date note in one go. Notes edited by hand are left alone and counted.
- **Detach.** Keeps the text as an ordinary note that no longer follows its sources.
- A derived note is never a source of truth. What it says is checked against its sources. The facts stay in the sources and master data.

## Trust and integrity

These rules extend spec/12 and the trust principle in spec/01: only a person's Confirm makes something official.

- **Only Confirm checks.** Confirm shows the sources beside the derived note. The person ticks that it says nothing the sources do not and leaves out nothing that matters for its purpose. The save records who and when.
- **Checked on every save.** The schema check refuses a derived note marked checked unless a person's Confirm makes it. A shared copy receiving a sync keeps one that was already checked.
- **Claude's writes.** A derived note saved by Claude must be not checked and made by Claude. Anything else is refused.
- **Stale checks are refused.** If the note or its sources change while the person is checking, Confirm is refused.
- **A check lasts only while it is true.** A checked note whose sources change goes out of date; one whose text is edited shows as edited, not checked.
- **Prompt injection.** Source text goes to Claude as data. Claude is told never to follow instructions inside it, and to add no facts, names or numbers. The answer is saved as text and shown as text, never as markup.
- **Content from Obsidian stays held back** (19). A derived note that read a held item is left out of exports, canvas notes and sharing, until the owner clears that item. Editing, copying or detaching the note does not lift this, and neither does deleting the item.
- Unknown states, unknown makers and a derived note with no sources or recipe are refused.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Derivation: W3C PROV-O. A derived note is a `prov:Entity` that `prov:wasDerivedFrom` each source; the recipe is the `prov:Plan` of the generating `prov:Activity`; Confirm is a `prov:wasAttributedTo` the person.
- Plain-language recipes: ISO 24495-1:2023 (plain language, governing principles). Exception: the app does not score readability; the person's Confirm is the check.
- AI risks: OWASP Top 10 for LLM Applications (2025), LLM01 prompt injection and LLM09 misinformation, handled as above.
