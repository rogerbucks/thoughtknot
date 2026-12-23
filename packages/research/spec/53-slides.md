---
covers: "Slides: cutting a page to fit the screen, placing things by hand, layouts, themes, motion, presenting, PowerPoint, and Claude's suggestion."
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
- **Show another version** shows a version derived from it, such as its C-level summary ([29](29-derived-notes.md)).

Each is one change with Undo. It is kept as a layout of the Slides view ([36](36-page-model.md)), so no other view
changes. New content on the page flows in at its place, and the cuts stay.

## Placing things by hand

Anything on a slide can be moved: the title, a note, a picture, a group's name, a table, or one part of a note.

- **A drag moves it.** Lines show when it is level with something else, and it settles there. Alt keeps it loose. Escape
  drops the drag.
- **A second press picks one part**, such as one list point. The bar also has **Whole** and **One part**.
- **The round handle** makes it wider or narrower. The words keep their size and wrap again.
- **Place** offers nine spots on the slide. **Larger**, **Smaller**, **Wider** and **Narrower** do what a drag does.
- The arrow keys move what has the focus by 8, and by 40 with Shift. Keys pressed one after another are one change. With
  the focus on the slide itself, the arrows change the slide.
- **Back in place** returns one thing. **Back to the layout** returns everything on the slide.
- Each is one change with Undo.

What was placed leaves its gap, so nothing else moves and the cuts stay as they are. The page and the canvas do not
change. Wide and phone slides keep their places apart. A part of a note is known by its words, so it keeps its place when
others are added. A finger scrolls the page, until it is on what is picked.

The places are kept in the layout of the element ([36](36-page-model.md)). They are numbers in the slide's own units. A
part is kept as a short mark, not as its words.

## Layouts

**Layout** under the slide opens a tray of small slides. Each is this slide in another arrangement. One press uses it.

- **Usual** is the arrangement above. The others are Picture first, Full picture, Cover, Big number, Cards, Steps down,
  Circle, Map and Large words.
- **Only what fits is offered.** Each one is tried on the real slide, with the largest letters that fit. A picture layout
  needs a picture, and Big number needs a text that opens with a number.
- **Cards, steps and a circle** spread out the things on the slide, or the points of its one list. **Map** puts the notes
  where they are on the canvas, and draws their links with their words. A circle draws the links too.
- **The words and the cuts never change.**
- What was placed by hand on that slide goes into the new layout. One Undo brings back both.
- When more is added and the layout no longer fits, the slide shows as usual, and the tray says so. It comes back when it
  fits again.
- Circle and Map are for wide slides. Wide and phone slides keep their layouts apart.

## Themes

**Theme** opens the same tray with six looks: Plain, Night, Poster, Journal, Forest and Easy to read. A theme sets the
colours, the letters and one quiet shape for the whole deck. It is one change with Undo, for everyone who opens the page.
A sub-page takes the theme of the deck, unless it has its own.

The letters are ones that computers and phones have, or that
come with the app. So the app loads nothing from elsewhere. The theme is measured with the slide, so a cut can move when
the letters are wider.

The layout is kept in the layout of the slide's first element ([36](36-page-model.md)). The theme is kept in the page's
recipe for Slides.

## Motion

**Motion** opens the choices for how things come in.

- **This slide** shows all at once, or one by one, on a press or by itself. Each point of a list is one thing. A point
  added later comes in too. The title and the pictures are there from the start.
- **What is picked** can have its own motion: Fade, Rise, Wipe, Grow, or none. It starts on a press, with the one before,
  or by itself after it. **Earlier** and **Later** change its turn. This works for a whole thing and for one part.
- Numbers on the slide show which press brings each thing in. A small arrow marks what comes before any press.
- **Between slides** is None, Fade or Glide, for the whole deck. With Glide, what is on both slides moves from its old
  place to its new one. The app knows it is the same by the note it comes from, so there is nothing to set up.
- In a map or a circle a link draws itself once both its ends are there.
- Each choice is one change with Undo. Wide and phone slides keep their motion apart.

A person who asked for less motion sees the same steps, but each thing is there at once. A browser that cannot glide shows
the next slide at once.

## Presenting

- Previous and Next, the arrow keys, Page Up, Page Down, Space, Home and End move between slides. The small slides below
  open the one pressed. Focus stays on the slide, and a polite live region says "Slide 2 of 5".
- **Present** shows the slide alone, on the whole screen. A press brings in the next thing, and then the next slide. A
  press on the left third goes one step back. The keys do the same. Escape ends it.
- **Run by itself** plays the deck. It waits as long as it takes to read what has just come in. **Pause** stops it.
- What comes in is read out by a screen reader.

## PowerPoint

A page saved as Slides (.pptx) has a title slide and then these same slides, always in the wide shape. The citations
and the references follow as before ([33](33-citations-and-documents.md)). What may not leave the app is taken out first.

- **It looks as on the screen**: the places, the layout, the theme's colours and the links of a map. A picture that fills a
  side is cut the same way.
- **Each thing is a box of its own**, and so is each point of a list, a table and a link. All of it can be moved and
  changed there.
- Each picture, sketch and drawing is a picture of its own in the file, so it can be moved or resized there.
- **Motion** becomes PowerPoint's own effects, in the same order. **Glide** becomes Morph. A version without Morph shows a
  fade.
- The letters are ones an office computer has: Arial, Georgia, Verdana or Arial Black. So a line can break elsewhere.
- "Run by itself" is not in the file. PowerPoint has its own way to do that.
- A picture carries its description for a screen reader.
- A picture that cannot be read stays as its name. One linked from a website is not read until you allow that site.

## Claude's suggestion

- **Suggest with Claude** runs only when pressed. Claude reads the page's words and proposes the cuts, a title that
  states each slide's point, and what to leave off.
- It shows as a preview. **Use this** saves it as one change with Undo. **Discard** drops it.
- Claude never changes the page's words. Ids it made up are ignored. Content from an Obsidian vault is not sent
  ([19](19-obsidian-sync.md)).
- **Ask Claude for a look** also runs only when pressed. Claude reads what each slide says and which layouts fit it. It
  proposes a theme, a layout and the motion for each slide, and what happens between slides.
- The look is a preview too, with the reason for the theme and for each slide. **Another look** asks again. **Use this**
  saves all of it as one change with Undo.
- Claude can pick only a layout that fits. A slide with something placed by hand is left as it is.

## Not built yet

- Your own colours and letters as a theme.
- Moving something to a slide out of the reading order.

## Standards that apply

- WCAG 2.2, 1.4.3 Contrast: the letters of each theme have at least 4.5 to 1. Exceptions: words over a picture that a
  person placed there.
- WCAG 2.2, 1.4.10 Reflow: a phone gets phone-shaped slides. Exceptions: the small slides are pictures of the large one.
- WCAG 2.2, 2.1.1 Keyboard: each thing on a slide can be reached with Tab and picked with Enter. Exceptions: none.
- WCAG 2.2, 2.2.2 Pause, Stop, Hide: a deck that runs by itself has Pause. Exceptions: none.
- WCAG 2.2, 2.3.3 Animation from Interactions: with less motion, nothing moves. Exceptions: none.
- WCAG 2.2, 2.5.7 Dragging Movements: each drag has buttons that do the same. Exceptions: none.
- WCAG 2.2, 2.5.8 Target Size: buttons are at least 44 px on a phone. Exceptions: none.
