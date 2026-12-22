---
covers: "Notes read in other languages: Claude translates on request or by itself, and only a person's Confirm marks a translation verified."
---

# Note languages and translation

A note can be read in other languages. Claude translates it, and a person checks the translation before anyone treats it as true.

## What a note keeps

- **Written in.** The note's own language, as a BCP 47 code (`lang`). Claude fills it in the first time it translates the note. A person can change it in the note's details.
- **Translations.** One per language (`tr`), each with its text, a state, who made it, and a fingerprint of the note's text it was made from (`src`).
- **States.** Auto, not checked: Claude made it. Edited, not checked: a person wrote or fixed it. Verified: a person read it beside the original and confirmed that they say the same thing.
- **Out of date.** When the note's text changes, every translation made from the old text is out of date. The board stops showing it, and a verified one no longer counts as verified.
- **Off for one note.** A note can leave out a language the workspace uses (`trOff`). Claude then never makes that translation for it.
- Editing a note on the board always edits the original text, never a translation.

## Translating

- **On request.** The note's details have a Languages part ([46](46-note-details.md)). Choose a language and press Translate. Translate again replaces a translation that is not verified.
- **Automatically.** Settings has a button for each common language, and a field for any other code. Claude then translates new and changed notes by itself, a few per call. Each note's text is tried once per set of languages, so a failure does not repeat.
- **By hand.** Edit writes or fixes a translation. It is saved as edited, not checked. When the note changes, Claude never replaces an edited or verified translation by itself. It is marked out of date, and Translate again replaces an edited one.
- Claude is told to keep the meaning and tone, Markdown marks, names, codes, numbers, dates and links. It keeps a standard's official title as written.
- A note already written in the target language is not translated into it.

## Reading in your language

- A personal setting, Show notes in, picks the language you read. It follows you to every device and nobody else sees it.
- Where a current translation exists, the board shows it in place of the original. The note is marked with the language code, and a tick when the translation is verified. Hovering shows the state and the original.
- Where none exists, or it is out of date, the board shows the original.

## Trust and integrity

These rules extend spec/12 and the trust principle in spec/01: only a person's Confirm makes something official.

- **Only Confirm verifies.** Confirm shows the original beside the translation. The person may correct the text, must tick that they read both, and then confirms. The save records who and when.
- **Checked on every save.** The schema check refuses a translation marked verified unless a person's Confirm makes it. A shared copy receiving a sync keeps a translation that was already checked.
- **Claude's writes.** A translation saved by Claude must be auto, by Claude. Anything else is refused.
- **Stale checks are refused.** If the note changes while the person is checking, Confirm is refused and asks them to open it again.
- Unknown language codes and unknown states are refused. Translations are text and are shown as text, never as markup.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Language codes: BCP 47 (RFC 5646), stored in canonical form. Names shown through the browser's `Intl.DisplayNames`.
- Translation quality process: ISO 17100:2015 separates translation from revision by a second person. Here Claude translates and a person revises; the revision is the Confirm step. Exception: a single person may both edit and confirm.
- Machine output that a person has checked: ISO 18587:2017 (post-editing of machine translation). Exception: no formal quality levels; verified means full post-editing by the person who confirms.
