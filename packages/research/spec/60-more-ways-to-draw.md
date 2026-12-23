---
covers: "Graph, more ways to draw it: looks inside Graph, and the link and group views that are a look of their own."
---

# 60. More ways to draw a page's links

Graph draws groups. These are fifteen more pictures of the same notes and links. Each answers a different question.

## Two kinds

- **Looks inside Graph.** More looks, above the map, holds nine. The choice is part of the page's Graph recipe.
- **Views of their own.** Six more are in the gallery (spec/43), each with its own card and place in the quick views.
- **The gallery finds all of them by name.** Typing "radial" shows its card, and Enter opens Graph with that look.

| Look inside Graph | The question it answers |
| --- | --- |
| Force | Which notes pull together? |
| Network | How does everything link, with every name in sight? |
| Flow | What leads to what, from left to right? |
| Tree | What sits under what, along one kind of link? |
| Radial | How far is each note from the one in the middle? |
| Ego | What is one link away, and what is two? |
| Containment | Which notes are inside which? |
| Path between two | How does one note reach another, in 1 to 6 steps? |
| Walk a path | Where do the links lead, one step at a time? |

| View | The question it answers |
| --- | --- |
| Chord | Which kinds link to each other most? |
| Arc | How do links run along the reading order? |
| Hive | How do the kinds link, and which notes have the most links? |
| Treemap | Which notes are biggest, by links, words or a number? |
| Density | Where is the page crowded? |
| Centroid | How do the groups link as wholes? |

## What they all do

- **Every note shows, once.** So does a note with no links. No picture stops at a count.
- **The same card and the same links.** Pressing a note lights its links and opens Graph's card. Linking by hand,
  suggested links, tags and Undo work as they do in Graph (spec/44).
- **Notes hold still.** Pressing a note moves nothing. A change of look glides, unless the person asked for less motion.
- **Wide pictures scroll inside their own frame**, so the page never scrolls sideways. Fit to width shows all of one at
  once.
- **All pages** draws every page's notes in one picture (spec/57).
- **An empty page** says so, and offers to add a note there.
- Places are worked out from the page each time, and never saved. The same page always gives the same picture.

## What a person can choose

- **Radial and Ego.** Any note can go in the middle. It starts as the best-linked one.
- **Tree.** One kind of link, or all of them, and which end is on top. A note with two parents hangs under the first. The
  other links are counted, and drawn when a note is pressed.
- **Flow.** Links that go back make a loop. They are dashed, and the picture says how many there are.
- **Containment.** A note is put inside another by a press or a drag, and taken out the same way, with Undo. A note never
  goes inside itself, or inside a note it holds.
- **Path between two.** Any two notes. It starts as the best-linked note and the one furthest from it. It shows the
  shortest ways, or every way up to 2, 3, 4, 5 or 6 steps, and lists them in words. Follow the arrows keeps to the way
  the links point.
- **Walk a path.** Each press goes one link further, and the walk stays drawn with a number on each note. Back one takes
  the last step away. A walk is kept with the page's Graph recipe, and changes no note.
- **Treemap.** The size is links, words, or any property that holds a number.
- **Density.** Pressing a square lists every note in it.
- **Centroid.** Pressing a line between two groups lists the links it stands for.

## Standards that apply

- WCAG 2.2, 2.1.1 Keyboard: every note, square and line that can be pressed takes the focus. Enter or Space presses it.
- WCAG 2.2, 1.1.1 Non-text Content: each note says its name, its kind and what the picture shows about it.
- WCAG 2.2, 1.4.1 Use of Colour: kinds, sizes and groups are also in words.
- WCAG 2.2, 2.5.7 Dragging Movements: everything a drag does can be done with presses.
