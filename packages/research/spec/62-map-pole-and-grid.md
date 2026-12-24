---
covers: "Map, Pole, and a Kanban with rows and other columns (Lanes and Grid)."
---

# 62. Map, Pole, and Kanban rows

Three more ways to see a page's notes: where they are, what they are for, and in lanes.

Map and Pole open on any page. Notes with no place yet wait in a list beside the picture. Every change is saved on the
note or the link, with Undo. A table under the picture says the same in words. All pages shows the notes of every page.

## Map

- A note is where its **latitude** and **longitude** say. With none, it is in the middle of the country it names, in
  "place", "country", "jurisdiction" or "region".
- **Putting a note on the map.** Drag it to a spot, or press it and type a country or a point. The table takes both too.
- A country can be a name, a two-letter code or a common other name, such as "UK". A name the map does not know is
  refused, and the message says what to type.
- Typing a country takes an old point away, because the point would win.
- **Moving the map.** Drag it, use the arrow keys (they keep working when the page redraws), or press Closer, Fit to notes and World. An arrow key on a note nudges
  that note.
- Notes at one spot share a mark with their number. Pressing it lists them all.
- **Nothing is fetched.** The outline and the countries are inside the app. No map service is called, so nobody learns
  what is on the page.
- The outline is simplified from Natural Earth (public domain), and takes no side on any border.

## Pole

- A **goal** stays put at the edge. A note is a goal when it says "goal: yes", or when its kind is goal, intent or
  objective.
- Every other note sits near the goals it is for, and away from those it is against.
- **For** is a link that says "supports". **Against** is a link that says "works against". The view also reads a few
  other words, such as "helps" and "contradicts".
- Drag a note onto a goal to make it for that goal. Press a note to choose For, Neither or Against for each goal.
- A full line is for, and a dashed line is against. Escape lets go of the note.

## Kanban with rows and other columns

- Two choices sit above every Kanban. **Rows** puts the cards in lanes, and starts as None. **Columns** starts as Stage.
- Both can be the stage, the kind, the owner, who does it, or any property with 2 to 12 values.
- A drag or an arrow button moves a card. It changes the row and the column on the note in one step, with Undo.
- A card keeps its kind, because a kind belongs to the note itself.
- Cards with no value wait beside the columns. Rows have a lane for them at the end.
- Add a row and Add a column make a new, empty one.
- The gallery finds these as **Lanes** and **Grid**, and opens Kanban with rows and columns chosen.
- The choice is this person's own. With no rows, and stage as the columns, Kanban works as before.

## Standards that apply

- WCAG 2.2, 2.1.1 Keyboard and 2.5.7 Dragging Movements: everything a drag does can be done with presses.
- WCAG 2.2, 1.4.1 Use of Colour: for and against differ in the line and in words.
- WCAG 2.2, 1.1.1 Non-text Content: each mark says the note's name and its place or goals.
- ISO 3166-1 gives the two-letter country codes. ISO 6709 gives the order: latitude first, then longitude.
