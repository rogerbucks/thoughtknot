---
covers: "Graph, a page's elements and how they link: groups, highways, one element, and linking two elements by hand."
---

# 44. Graph view

Graph answers three questions about a page. What belongs together? What links the parts? What is not connected yet?

## Standards that apply

- WCAG 2.2, 2.5.7 Dragging Movements: Link to does the same job as dragging a dot.
- WCAG 2.2, 2.1.1 Keyboard: every dot, group, highway and button takes the keyboard focus. Enter or Space presses it.
- WCAG 2.2, 2.5.8 Target Size (Minimum): dots, highways and the collapse button are at least 24 by 24 pixels to press.
- WCAG 2.2, 1.4.1 Use of Colour: every group has its name, and an element's group is also in words on its card.
- WCAG 2.2, 4.1.3 Status Messages: saving a property and the number of matches are said without moving the focus.
- WAI-ARIA 1.2 button role, with `aria-pressed` for what is picked and `aria-expanded` for what is open. Exceptions: none.
- `prefers-reduced-motion`: with it, groups change place at once.

Grouping follows modularity (Newman, 2004). It is a method from network research, not a formal standard.

## What it shows

- **Every element of the page is a dot**: items, notes and, on a Kanban, its cards. What a person hid stays out.
- **Groups.** Elements that link to each other more than to the rest sit in one group. It is named after the
  best-linked element.
- **Few links.** When under 30% of the elements are linked, the page groups by section, Kanban column or kind instead.
- **Highways.** All links between two groups become one highway. It shows how many links it carries, and an arrow
  for each direction they run. Links with no direction give it no arrow.
- **Not connected yet.** Elements that nothing on the page links to have a group of their own. A person can link each
  one, or mark it as fine on its own. That choice is part of the page's Graph recipe, and it can be put back.
- **Groups start open**, however many elements there are. Nothing is hidden before a person asks. Each group collapses
  and expands, and one button does all of them.
- On a narrow screen the groups stand in one column, and nothing scrolls sideways.

## Two looks

- **Graph**, the first one, draws each element as a dot with its links.
- **Blocks** lists each group's elements by name, one line each, best-linked first. It suits reading and research. Links
  inside a group are not drawn. Pressing an element lights up the lines and the highways it touches.
- **More looks** draws the same notes in seven other ways, such as a tree or rings (spec/60).
- Both looks share the groups, the highways, the card and linking by hand. The choice is part of the page's recipe.

Groups, highways and places are worked out from the page each time. They are never saved.

## Pressing things

- **An element.** Its links light up, and the card beside the map shows what it says and everything it touches. That
  covers its own group, other groups, and other pages.
- **A highway.** It opens in place and lists its links.
- **A group.** The card lists the links inside it.
- **Nothing.** The card says how the groups were made. It lists the sub-pages and the links out of the page.
- The same press again, or Escape, lets go.

## Zoom steps

Four steps change how much Graph shows. From left to right they are:

1. **Whole workspace.** Every page is a group, and elements on no page have a group of their own. An element on several
   pages shows on the first one.
2. **One step out.** This page keeps its groups. The page above, its sub-pages and every page with a linked element are
   one group each.
3. **This page.** Graph starts here.
4. **One idea.** One element, with the groups it touches. Each group shows all its elements, and the linked ones are lit.

- **Plus** goes right and closer. **Minus** goes left and shows more. A pinch on a trackpad, or Ctrl and the wheel, takes
  one step.
- A group opens and folds in place, and the step stays the same.
- Everything else works in every step: the two looks, the highways, the cards and linking.
- A page's card opens that page. "Fine on its own" is a choice about this page, so only the two near steps offer it.
- In One idea, pressing another element moves there. Escape goes back to This page.
- On a phone, the bar shows minus, the name of the step and plus.
- The step is not saved. It stays while the app is open.

## Groups a person arranges

- **Name a group.** Pick a group and type a name on its card. An empty name brings back the one Graph gives it.
- **Move an element.** Pick another group on its card, or drag its dot onto an empty part of that group. "A new group"
  gives it one of its own. "Let its links decide" takes it back.
- Both are part of the page's Graph recipe, and both have Undo. No element or link changes.
- Each choice hangs on an element. When links change and the groups are worked out again, the name and the move hold.
- Only groups made from links can be arranged. A section, a column or a kind is a fact about its elements.

## Suggested links

A suggestion is a pair of elements that nothing links yet. Nothing is linked until a person accepts.

- **Where they come from.** The app works most of them out itself (spec/27). Two items share links but have none between
  them, or they sit apart and share words few others use. Each item keeps the two closest to it.
- **Ink can suggest one too.** Ink drawn from one element to another shows here as a suggested link, between items or
  notes. It says which way it was drawn. Accept makes the person's own link. Turn down leaves the ink as it is.
- **Ask Claude to look harder** sends the items shown, and the reasons a person gave before. It adds up to ten pairs. An
  item held back from Obsidian is never sent.
- **On the map** they are amber and dashed. A highway shows how many it carries as +N. A group's name says how many are
  inside it. Picking an element draws its own.
- **On the card** each one uses the shared suggestion card (spec/42). It shows both items, why it is suggested, what that
  rests on, how sure it is, and what accepting changes.
- **Accept** saves a link of the person's own and opens its properties. It is never official. **Turn down** means it is
  not suggested again. Both take a reason, and neither needs one. Both have Undo.
- **Discuss** opens a conversation with Claude about that pair.
- One button shows or hides them all. They start shown.

## Linking two elements

1. **Drag one dot onto another**, or press **Link to** on an element's card. On a phone, use Link to.
   A change from elsewhere waits until the dot is let go, so it never ends a drag.
2. **Link to is a search.** It finds any element in the workspace, whichever page it is on. Every word typed must be in
   the name, the text or the place.
3. **Before a person types**, it lists every element, with the likely matches first. They share words that few other elements use, and
   each one says which words. This runs in the app and sends nothing to Claude.
4. **Only elements not connected yet** narrows the list to those.
5. **The list is always whole.** It never cuts off with a count or a button. More rows are added as a person scrolls.

Items link to items as a relation. A note links to an item as a note about it. Two notes link when they are on the same
canvas. Kanban cards are not linked here.

## A link's properties

- **The link is saved at once**, as the person's own link. It is never official.
- Its properties then open on the card: how the two relate, the direction, why it matters, a source and a note. All are
  optional.
- **Each change is saved as it is made.** There is no form and no Save button.
- **Edit link** opens the same properties later, beside any link on a card.
- The direction is one way, the other way, both ways or none. Pressing the chosen one again takes it back to not stated.
- **Show flow** moves dots along the link's line, to its arrow. It is off until a person asks, and a link with no arrow
  does not offer it. It is only a look (spec/40), so an official link stays official. The canvas shows it too.
- It is offered only where Graph draws the line: not in Blocks, and not for an element on another page.
- Lines between elements flow. A highway never does, as its links can point different ways.
- A verb that sets an order is refused, as everywhere else. A source must start with `https://`. The reason shows in
  the panel, and the saved link stays as it was.
- Changing the verb, the match or the direction of an official link makes it the person's own link. What was confirmed
  is no longer what it says.
- Remove link takes it away, with Undo.
- While a person is in the panel, a change from elsewhere updates the map only. No words are lost.
