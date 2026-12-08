# The Lenses screen

This note sets out the Lenses screen, part of section 33 of
[the editor requirements](../../requirements/editor-requirements.md). Its first slice is wave 16b (workstream LN1).
Roger approved this brief on 8 Dec 2026 (Q-46).

## The job

- **What it is for.** To see what needs you across the whole vault, and act on it, without opening note after note.
- **Who it is for.** Roger first, on his iPhone with his real vault. A desktop gets the same screen with more room.
- **What a lens is.** In Roger's words: "Lenses from my point of view are ways of looking at information."

## The lens, as a unit

- **A lens is a saved question over the whole vault**, and a view of its answer.
- **The question** is its filters: a tag, a folder and one property's value. It has a sort too.
- **The view** is a list of cards, or a board grouped by a chosen property such as status.
- **A saved lens is a small note.** Its properties hold the filters, the view and the sort. So it syncs through
  Obsidian Sync, and another note can link to it.
- **The fisheye and its kin are now "bends".** "Lens" means only a saved question (bends_named_lens_saved). Old notes
  that name a `lens` on a Render line still read.

## The Now lens: the home

The screen opens on Now. It shows, most pressing first, each with why:

- **Overdue, then due soon**, by a `due` date property (`due_date`, `due-date` and `deadline` count too). Soon is
  within a week.
- **Open questions:** notes whose status is open.
- **Changed since you last looked:** notes changed since the screen was last opened on this device.

It is worked out on the device from Obsidian's metadata cache. It never calls an AI (never_in_background).

## The phone layout

- **Top:** which lens (Now or a saved one), List or Board, Group by on a board, and Save lens.
- **Middle:** the cards. A tap opens the note. A card's status changes in place, through Obsidian's own front matter
  writer.
- **Bottom, in thumb reach:** the filter chips. An applied filter is a chip with a way to remove it. A chip opens a
  sheet from the bottom on a phone, and a popover on a desktop.
- **Rules:** every target at least 44px, nothing scrolls sideways, plain words in sentence case.

## The first slice

In:

- A full-screen view, opened from the ribbon and a command. It is the plugin's own view, not a Bases view.
- The index from the metadata cache: properties, tags, links, folder and change time. It is kept up to date one note
  at a time, so a big vault stays quick. At most 50 cards are drawn until Show more.
- The Now lens, the chips, a list and a board, a status changed on a card, and saved lenses.

Out, for later slices:

- Items inside graph blocks.
- AI of any kind.
- Table, timeline and graph views.
- Swipe actions and quick capture.

## The test of done

On Roger's iPhone, with his real vault, using one thumb:

1. Open Lenses and see what needs him on Now.
2. Change a status on a card.
3. Save a view as a lens.

He does all three without opening a note.

## Later: private AI

When AI comes to lenses, it goes through a private route. The model runs on Roger's Mac and the phone reaches it over
Tailscale. Nothing goes to an outside service, and a person still sends each request.
