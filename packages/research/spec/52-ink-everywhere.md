---
covers: "Ink in every view: what it holds on to, how it shows in other views, links that ink implies, and drawings as elements."
---

# Ink in every view

Spec/14 covers drawing on a canvas. The same pen, highlighter and eraser work in every other view too.

## Where to draw

- **The pen** is at the foot of a page and of a document in the reader. In the other views it is in Tools, and on the P key.
- **Views.** Document, Outline, Table, Kanban, Slides, a full-screen slide, the reader and the list views all take ink.
- **Pictures.** Draw on it, in a picture's own window, opens it large. The ink then shows wherever the picture does.
- **While drawing** two fingers or the wheel still scroll the page. Done goes back to normal use.
- **Hide ink** is the eye beside the pen. It is a choice for the device, and it changes nothing that is stored.

## What ink holds on to

A stroke is not kept as a place on the screen. It is kept by what it was drawn on, so it stays right when the view is sorted, narrowed or opened on a phone.

| Drawn                        | Holds on to                            | In other views          |
| ---------------------------- | -------------------------------------- | ----------------------- |
| Under, through or over words | Those words                            | Shows on the same words |
| A ring round words           | Those words                            | Shows on the same words |
| On a picture                 | The place on the picture               | Shows on the picture    |
| Beside or on one item        | The item                               | A dot on the item       |
| Round several items          | All of them                            | A dot on each           |
| From one item to another     | Both ends                              | A dot on each           |
| On nothing                   | The view, at its distance from the top | Does not show           |

- **A dot** says that there is ink from another view, and names the view. A press shows the ink there too.
- **Changed words.** When the words are gone the ink does not show. It comes back if they do.
- **Highlighter in the reader** makes one of the document's own highlights, so it is listed there and can become a claim.
- **Eraser.** A line along words loses the words that are rubbed. A ring round several items lets go of the one that is rubbed. Undo in the drawing bar takes back an erase as well as a stroke.
- **Taking an item off a page** takes its ink out of sight with it. The ink stays on the item, so both are back with Undo,
  or when the item is put on a page again.
- **Deleting an item** takes its ink with it. One Undo brings both back.

**How it is stored.** The strokes are the ones of spec/14, in the container `~ink`, with `at`: what they hold on to, the view and the page. Points are parts of that thing's own frame.

## Picking and Convert

A click right on ink picks it, as on a canvas. A press beside it still goes to what is under it. Convert is first in the menu, works at once and asks nothing.

| Picked                               | Becomes                                                               |
| ------------------------------------ | --------------------------------------------------------------------- |
| A line between two items             | A link, with a direction only if a head was drawn                     |
| A ring round notes of one canvas     | A group on that canvas; or links between them, under the arrow button |
| A ring round other items             | Links between them                                                    |
| Highlighter over the words of a note | `==like this==` in the note                                           |
| Writing beside an item               | A comment on it                                                       |

## Links that ink implies

- **A line** from one item to another implies a link. **A ring** round several implies that each goes with the next.
- **Never made by itself.** They are worked out from the ink each time and shown as drawn, not checked. The Graph view offers them.
- **Accept** makes a link of the person's own. It is never official. **Turn down** is kept on the stroke, so it is not offered again. Both take an optional reason and have Undo.
- **Only what is missing.** A pair that already has a link is left out.
- **Claude is told** what was marked and what the ink implies, in plain words. The text says that nobody has checked it, so Claude never treats it as a fact.

## A drawing as an element

- **Ink is loose** until someone gives it a name, what it is for, a reason or a comment. Any of these makes it an element of the kind Drawing. Nothing asks for them.
- **Name, reason and comments** is in the menu of picked ink. Closing it with nothing written makes nothing.
- **What it can do.** It is found by search, can be linked, tagged and commented on, and shows with its picture in the Document view of its canvas. Its status is not checked, and only Confirm makes it official.
- **On a canvas** the ink is the drawing: no box is drawn for it. One click takes all its strokes.
- **Rubbing out the last stroke** removes the drawing too, unless it is official, linked, commented on or placed elsewhere.
- **Deleting the drawing** leaves the ink.

## Standards that apply

- WCAG 2.2 2.5.1 and 2.1.1: drawing by hand is path-based by its nature. All that ink can become can also be made from a menu with the keyboard.
- WCAG 2.2 1.4.11: a dot has at least 3:1 contrast, and its name says what it is.
