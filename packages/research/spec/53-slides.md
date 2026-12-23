---
covers: "Slides: how a page is cut into slides that fit the screen, moving a cut, full screen, the same slides in PowerPoint, and Claude's suggestion."
---

# Slides

Slides shows a page as a deck that fits the screen. It takes the page's reading order ([41](41-finding-things.md)), so
the words are the page's own. A change on the page shows on the slides at once.

## How a page is cut

- **One size.** A slide is wide (16 to 9) or phone-shaped. A phone starts with phone slides. The picked shape is kept
  with the page, for everyone.
- **A slide starts at each section**, and at each sub-page. Its title is the section's name, or the page's name when the
  page is one canvas.
- **It fills until the next piece does not fit.** Text never shrinks. What is over goes on the next slide, marked
  "(continued)".
- **What fits stays whole.** A group, a note or an item moves to the next slide rather than being cut.
- **What is longer than a slide** is cut between paragraphs, list points, table rows or sentences. It is never cut inside
  a sentence. A table repeats its header.
- A heading stays with what follows it.
- **What an element holds** is on the slide too: its table, steps, card fields and parts, to read only. A table's rows
  and a card's blocks are places a cut can go.
- **A picture sits beside the words** on a wide slide, and below them on a phone slide. That holds for a picture on the
  canvas, a picture or sketch inside a note, and a named drawing. A picture inside a list of parts stays under its part.
- **A note opened as a page** ([54](54-note-as-page.md)) shows what is on its page. That page has no slides of its own
  beside it.
- A line under the slides says how many pen strokes are on the canvas only.
- **One per section** is the other choice. Each section is one slide, which scrolls when it is long.
- The fit is measured on a real slide out of sight, so what is measured is what is shown.

## Changing the slides

A press on something on the slide picks it. The bar under the slide then offers:

- **Start a slide here**, and **Remove this cut** to take that back.
- **Join to the slide before**, where a new section or a kept group started the slide. A full slide still carries on.
- **Leave off the slides.** It stays on the page. A list below the slides names each one, with Put back.
- **Edit**, which changes the words in every view.
- **Rename slide** gives this slide its own title.

Each is one change with Undo. It is kept as a layout of the Slides view ([36](36-page-model.md)), so no other view
changes. New content on the page flows in at its place, and the cuts stay.

## Showing them

- Previous and Next, the arrow keys, Page Up, Page Down, Space, Home and End move between slides. The small slides below
  open the one pressed. Focus stays on the slide, and a polite live region says "Slide 2 of 5".
- **Full screen** shows the slide alone. A press on its left third goes back, and anywhere else goes on. Escape ends it.

## PowerPoint

A page saved as Slides (.pptx) has a title slide and then these same slides, always in the wide shape. The citations
and the references follow as before ([33](33-citations-and-documents.md)). What may not leave the app is taken out first.

- Each picture, sketch and drawing is a picture of its own in the file, so it can be moved or resized there.
- Pictures stand in a column beside the words. A slide with only pictures shows them in rows.
- A picture carries its description for a screen reader.
- A picture that cannot be read stays as its name. One linked from a website is not read until you allow that site.

## Claude's suggestion

- **Suggest with Claude** runs only when pressed. Claude reads the page's words and proposes the cuts, a title that
  states each slide's point, and what to leave off.
- It shows as a preview. **Use this** saves it as one change with Undo. **Discard** drops it.
- Claude never changes the page's words. Ids it made up are ignored. Content from an Obsidian vault is not sent
  ([19](19-obsidian-sync.md)).

## Not built yet

- Moving something to a slide out of the reading order.
- A shorter version of a long text, as a derived note.

## Standards that apply

- WCAG 2.2, 1.4.10 Reflow: a phone gets phone-shaped slides. Exceptions: the small slides are pictures of the large one.
- WCAG 2.2, 2.1.1 Keyboard: each thing on a slide can be reached with Tab and picked with Enter. Exceptions: none.
- WCAG 2.2, 2.5.8 Target Size: buttons are at least 44 px on a phone. Exceptions: none.
