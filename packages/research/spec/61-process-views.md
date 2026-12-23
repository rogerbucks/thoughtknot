---
covers: "Other: five more pictures of one process: State machine, Pipeline, Event flow, Petri net and Actor model."
---

# 61. Process views

Workflow (spec/38) shows who does each step. Five more views show the same steps and arrows in other ways. An arrow drawn in one of them shows in all of them.

| View | What it shows | What it leaves out |
| --- | --- | --- |
| State machine | Each note as a state, with what moves it to the next | Timing |
| Pipeline | A column for each step number, and how much is done | Loops, which it lists in words |
| Event flow | What happens, and what is done about it, from top to bottom | Timing |
| Petri net | What must be ready before a step can run | Timing |
| Actor model | A box for each actor, and the messages between them | Timing, and loops inside one actor |

Each view says in words what it leaves out.

## What they share

- **Every view opens**, on any page. Notes that have no place yet wait in a list beside the picture.
- **Linking.** Press a note, then the one that comes next, or drag from one to the other. Escape lets go.
- **Every change is saved on the note or the link**, with Undo. Nothing official is made or changed without the person: a
  changed official link becomes the person's own link.
- **A table under the picture says the same in words.** Arrows can be taken away there.
- **All pages** shows the steps of every page in one picture.

## State machine

- A dot leads to where it starts. A state with a double edge is where it ends.
- **What happens** and **Only if** are typed in the table. They show on the arrow as "event [condition]".
- Two ways out of a state for the same event, with nothing to choose between them, get a warning.
- The words belong to the link. A link that is only a name in a note's "next" property keeps them on that note, in
  `nextOn`.

## Pipeline

- The step number is the note's "order". Without one, it is the number of arrows that lead up to the note, plus one.
- A card moves to another step by a drag or its arrow buttons. The last column makes a new step.
- Each step says how many of its notes are done.

## Event flow

- An event has pointed ends and a step has round corners. The table turns one into the other.
- The choice is kept in the note's "flow type" property. A note that does not say is a step.
- Two events in a row get a question: what is done between them?

## Petri net

- Events are places, drawn as circles. Steps are bars.
- Two steps in a row get a small place between them, and two events get a small bar.
- **Tokens at the start** are typed in the table, and kept in the note's "tokens" property. With none typed, each place
  that nothing leads to has one.
- **Trying it out.** There is a button for each step that can run. It moves the tokens. Nothing is saved, and Start again
  goes back.

## Actor model

- A step goes to an actor by a drag onto its box, or by pressing the step and then the actor's name.
- Add an actor makes an empty box. Actors are the lanes of Workflow, so they show there too.
- An arrow to another actor's step is a message. Its words are typed in the table. They are the same words as the event in
  State machine.

## Standards that apply

- WCAG 2.2, 2.1.1 Keyboard and 2.5.7 Dragging Movements: everything a drag does can be done with presses.
- WCAG 2.2, 1.4.1 Use of Colour: events, steps, starts and ends differ in shape, and are named in words.
- WCAG 2.2, 4.1.3 Status Messages: a run of the Petri net says what it did and what can run next.
- State machines follow UML 2.5.1 in the start, the end and "event [condition]". Actions on a change are not kept. Petri
  nets follow the plain place and transition net of ISO/IEC 15909-1, with one token on each arrow.
