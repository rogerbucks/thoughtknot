---
covers: "The redesigned interface: design tokens, one icon set with a labels setting, five jobs in the navigation, board gestures, the Ask-or-do bar and Draw."
---

# 30. Interface

The board fills the screen. Actions appear where the finger or cursor already is. This area sets the look, the
navigation and the board's controls for phone, tablet and desktop. It builds on Content first (spec 28), which hides
chrome, and replaces that chrome with a designed set of controls.

The new interface is the default. "Use the new interface" in Settings turns it off for one device, which brings
back the classic layout.

## Standards that apply

- WCAG 2.2, 1.4.3 Contrast (Minimum): text contrast of at least 4.5 to 1.
- WCAG 2.2, 1.4.11 Non-text Contrast: at least 3 to 1 for what a person must see to use the app. That is field edges, icons that stand alone, the keyboard's outline, and the lines and shapes of a drawing. It is measured on every view, light and dark. Exception: a note's own edge stays pale, because its words show where it is. It gets a full edge when the device asks for more contrast.
- WCAG 2.2, 1.4.1 Use of Color: status always has a word as well as a colour.
- WCAG 2.2, 2.5.8 Target Size (Minimum): touch targets of at least 44 by 44 pixels here, above the 24 pixel minimum.
- WCAG 2.2, 2.5.1 Pointer Gestures: every gesture has a single-pointer, visible equivalent.
- WCAG 2.2, 4.1.2 Name, Role, Value: every icon button has a name and shows pressed and expanded states.
- WCAG 2.2, 2.5.3 Label in Name: a button's name holds the words and the count shown on it.
- WCAG 2.2, 2.1.1 Keyboard: a table or picture wider than its place takes the focus, so the arrow keys can scroll it.
- All WCAG 2.2 A and AA rules that a machine can judge are checked on every view. The check runs on a phone and a desktop, light and dark.
- WAI-ARIA Authoring Practices 1.2: menu button, dialog and toolbar patterns.
- Apple Human Interface Guidelines and Material Design 3: controls at the bottom of a phone, within thumb reach.

## Principles

1. **Content first.** Chrome takes at most 15% of the first screen on a phone and 10% on a desktop.
2. **No tool modes for everyday work.** Gestures place, link and select. Draw is the only real mode.
3. **Actions go where attention already is:** on the element, under the thumb, or in one bar at the bottom.
4. **Claude does the clerical work.** It shows a plan, waits for Confirm, and every change can be undone.
5. **Icons first.** One labels setting puts text on every button on the device.
6. **The same features everywhere.** Desktop, tablet and phone differ only in layout.
7. **Plain words.** The interface never says container, element or .Plan.
8. **Nothing is held back.** A list shows every item, with the true total in its heading. A long one draws the rest by
   itself as the person scrolls. "Show more", "Load more", "and 5 more", "5 not shown" and lists cut short in silence
   are banned. Groups start open, and the person may close them. Opening a menu, such as More, is not covered.

## Tables

1. **The header stays in sight.** In every view and window with a table, the column names stay at the top while the rows
   scroll under them. That holds while typing in a note in Document too.
2. **A table that fits scrolls with the page.** Its header stops under the top bar. A table wider than its place is a box
   that scrolls both ways and is never taller than the screen. Its header stops at the top of the box.
3. **A long column name wraps.** It takes more lines rather than widening its column or being cut off. Only a single word
   longer than the column can widen it.
4. A control reached with the keyboard is not left hidden under the header (WCAG 2.2, 2.4.11 Focus Not Obscured).
5. Print shows the whole table.

## Visual system

One small set of tokens replaces ad hoc styles. New controls use these tokens and never fixed values.

| Token     | Value                                                                                        |
| --------- | -------------------------------------------------------------------------------------------- |
| Font      | Inter, falling back to the system font. Interface sizes 12, 14 and 16 px; titles 28 px       |
| Spacing   | 4, 8, 12, 16, 24 and 32 px                                                                   |
| Radius    | 8 px controls, 10 px notes, 12 px bars and panels, 18 px sheet tops                          |
| Ground    | #F7F7F5 with a 20 px dot grid in #D9D9D5                                                     |
| Surface   | #FFFFFF with a #E2E2DF border                                                                |
| Ink       | #1C1C1E; muted text #6B6B70                                                                  |
| Accent    | #4338CA, for the primary button only; selected tint #EAE9FB with #312E81 text                |
| Status    | Official #15803D, My link #2563EB, Not checked #B45309                                       |
| Danger    | #B91C1C; on a dark menu #FCA5A5                                                              |
| Highlight | #FEF08A note fill, #EAB308 pen                                                               |
| Icons     | Line icons with a 1.8 px stroke at 18 to 22 px, one set across the app, each in its own tint |

**Light and dark.** Every token has a dark value. The interface follows the device's light or dark setting. The Theme
choice in Settings (Follow my device, Light or Dark) overrides it. Dark values keep text contrast at 4.5 to 1 or more.

| Dark token         | Value                                                  |
| ------------------ | ------------------------------------------------------ |
| Ground and surface | #121214 and #1C1C1F                                    |
| Ink and muted text | #F2F2F4 and #A1A1A8                                    |
| Accent             | #6A62EE                                                |
| Status             | Official #4ADE80, My link #60A5FA, Not checked #FBBF24 |
| Danger             | #F87171                                                |

The font is not fetched from outside: the app uses Inter where the device has it and the system font otherwise.

**Button styles.** There are three. Primary is filled with the accent, at most one per screen. Secondary is white with
a border. Quiet is an icon or text with no border. Dropdowns are never used as action buttons; actions go in menus.

## Navigation

The app has five jobs. Every other view is reached through search, the command palette or the menu.

| Job        | Holds                                           | Badge                  |
| ---------- | ----------------------------------------------- | ---------------------- |
| Home       | The last board, then every workspace            | None                   |
| Capture    | Inbox, scratch notes and voice capture          | Count of unfiled items |
| Pages      | The pages and canvases of the current workspace | None                   |
| Check      | "Ready to share?": fixes first, passes collapsed | Count of fixes         |
| Ask Claude | A conversation about the workspace              | None                   |

**Moved to search and the palette.**

- Views: Overview, Navigator, Master data, Data sources, Research, Review, Outputs, Decisions, the plan and the rules.
- More views: Orphans, Methods, Evidence, Theses, Blind spots and App docs.
- Actions: New topic, Private, Backup, Split or merge and Export.

**Desktop and tablet** (768 px wide and up). A 68 px icon rail holds search (Ctrl+K or ⌘K), Pages and notes
([41](41-finding-things.md)), the five jobs, Discussions ([45](45-discussions.md)) and Settings.
With labels on, it widens to 232 px and lists the workspace's canvases. The top bar holds the breadcrumb, which also
switches canvases and workspaces, the views used last with All views ([43](43-view-gallery.md)), the share pill and
Share. From 1100 px wide those views show names beside their icons.

**Phone.** The top bar holds the canvas's name with its workspace under it, help, and Share with its fix-count badge. The
view is named too when it is not Canvas. The bottom bar
holds Menu, the Ask-or-do field and Tools. Menu opens a bottom sheet. Search comes first, then "View this page as"
(Canvas, Document, Outline, Slides, Graph), Pages and notes, and Discussions. The five jobs, the workspace's canvases, Settings and the labels setting follow.

**Menu search.** Results show while the person types. The menu moves to the top of the screen, clear of the keyboard.

**Share pill.** It reads "Not ready to share · N to fix" and opens Check. Share is the only primary button on the
screen.

**Command palette.** Ctrl+K or ⌘K opens it on a desktop, and the search in the rail or the menu opens it anywhere. It
finds the five jobs, every view, the workspace's canvases, other workspaces, items by name and the workspace actions.
Arrow keys move and Enter runs. Every match is listed. Text that is not a command is offered as "Ask Claude: <text>", which goes to Claude's
plan. That line stays in sight under a long list.

## The first screen

The app opens on Home, unless a link names a place. Home is about every workspace, so it has no Share button.

1. **Carry on.** The last board opened on this device comes first, with an Open button and a small picture. The picture
   shows the top left of the board, with the words and status colours of its notes, items and cards.
2. **Workspaces.** Every workspace follows, the latest change first, with its number of boards. Opening one goes to the
   board last open in it. A workspace with no board opens its report, the Overview.
3. **First visit.** With no workspace yet, Home is a short welcome with two choices: Explore a sample, or Start a
   workspace. The gesture guide waits until the first board opens. Getting started (spec 39) says what each one does.
4. **A link opens its board.** A link to something deleted, or not shared with this person, opens Home with a message
   that says so. It never opens another board in its place. If the workspace arrives a moment later, the link opens.
5. **The person can choose.** "Open the app on" in Settings offers Home, My last board, Overview and other views.

Which boards were opened last is kept on the device only.

## Board canvas

The board fills the space between the top bar and the bottom bar or dock, and starts right under the top bar. Empty
space anywhere on the canvas is part of the board. A board page does not scroll under the bars;
the board scrolls inside. Containers on a board show their content, never their own toolbars.

**Gestures (phone and tablet).**

| Gesture                                 | Result                                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Tap empty space                         | Clears the selection, and adds nothing                                                          |
| Tap a note                              | Selects it and opens the element menu                                                           |
| Drag a selected note's link dot         | Draws a link to another note. On empty space, or with a tap on the dot, a new linked note opens |
| Drag on empty space                     | Moves the board, also from Fit                                                                  |
| Drag with Lasso on                      | Picks the notes inside the loop                                                                 |
| Two fingers                             | Pan and zoom, also from Fit                                                                     |
| Long-press empty space                  | The tool ring                                                                                   |
| Long-press a note                       | The note ring                                                                                   |
| Swipe down from the top of the board    | Search                                                                                          |

### Keeping the place

The board stays where the person left it when it is drawn again, for example after their own edit or someone else's.
Selecting a note is no reason to move it either, and coming back to a board brings back its place. On a phone there is
room on every side, so any note can be moved to the middle of the screen.

Lasso turns off on a phone once it has picked something, so a drag moves the board again. The Pan tool drags the board
with one finger or the mouse, also from Fit. A finger that starts on a note pans too, and a tap on a note still opens its
menu.

On a desktop a click works as a tap, but adds no note on empty space. Space with a drag pans. The right button held
still works as a long-press. The mouse's own rules are in [40](40-canvas-feel.md).

### Menus and rings

**Element menu.** Tapping an element opens a small dark menu above it, or below it near the top of the screen. On a phone:
Edit, Note colour, Text colour, Link, Remove from this page and More. On a desktop: Edit, Note colour, Text colour, Link, Comment, Status,
Tags, Ask Claude, Details, Remove from this page and More.

More opens the full action strip: Edit, Note colour, Text colour, Comment, Status, Tags, Details, Ask Claude and
Remove from this page. A picture or a group frame has Delete there. Actions other areas register for that kind of element
follow, such as Derive a note or Copy text.

Status and Note colour show only where they apply. Status is for master data items: Not checked, My link, or Confirm as
official, which opens Details. Only a person's Confirm marks an item official.

**Tool ring.** Long-press on empty space opens a ring of 8 slices around the point: Note, Draw, Highlighter, Image,
Link, Lasso, Ask Claude and All tools. A note made from the ring lands where the person pressed. The ring stays whole
on screen. Lifting the finger that opened it presses nothing.

**Note ring.** Long-press on a note opens Edit, Note colour, Text colour, Link, Comment, Status, Ask Claude and
Remove from this page.

**Delete.** Remove from this page is in the element menu, the note ring and the action strip. The Delete key does the
same on a desktop. It keeps the element and its links ([41](41-finding-things.md)), never asks, and has Undo. Deleting for good is
in the Pages and notes panel. A picture, a drawing or a group frame is deleted at once, with Undo.

**Note colour and Text colour.** On a plain note, a press uses the chosen colour at once. The colour selector opens with it,
to change the colour or take it off. Text that would be hard to read on its note is shown in a darker or lighter shade.

**Undo.** Ctrl+Z or ⌘Z takes back the latest change, on a canvas step by step ([40](40-canvas-feel.md)). Elsewhere it
presses the Undo of the latest message.

## Ways in and out

Every state has a visible way out, and leaving one never loses work.

1. **A mode says it is on.** On a phone, a sign above the bottom bar names Pan, Lasso, linking or the notes picked, with
   Done, Cancel, Group or Clear. A computer shows it only when several boxes are picked.
2. **A tap that closes only closes.** Tapping the board to put away Tools or a ring does nothing else.
3. **Leaving a board tidies up.** The note being typed is saved. Menus, rings, strips and sheets close. Linking, picks and
   Draw turn off, and so do Pan and Lasso on a phone.
4. **An empty new note is not kept.** A note left without a word goes again.
5. **Someone else deletes the note.** Its menu closes. If it was being typed in, the words go into a new note, and a
   message says so.
6. **Typing at a readable size.** On a phone, a note on a board drawn small comes up to reading size while it is edited.
   The board goes back to its place after.
7. **Half-typed words wait.** The comment box opens again with what was in it. So does a form, such as an item's, that is
   closed with changes in it. A note's details save by themselves ([46](46-note-details.md)). A message says they are kept, and the form offers to discard them. Cancel drops them, and
   Save saves them.
8. **Back leaves the board.** Choosing notes adds no steps to the browser's history.
9. **Escape puts away one thing at a time,** the nearest first. The order is: the note being typed, whose words are kept;
   a window, menu, ring or strip; Draw, Connect, Pan or Lasso; what is picked; then a section that fills the page. Draw
   keeps the strokes and asks what to do with them, as Done does.
9. **Two fingers are never a tap.** A second finger ends what the first one began on a note. The note stays where it was,
   and no menu or ring opens.

## Tools and the context strip

Tools is a grey wrench icon, never a coloured plus. It opens every tool in the context strip, and a second press closes
it.

**Tools, in their default order:** Note, Image, Table, Draw, Pan, Lasso, Group, Tidy up, Fit, Export, Voice, Connect,
Comment and Ask Claude. The last chip is Reorder.

Away from a board, Tools offers only what works there: Table, Export, Voice and Ask Claude.

**Context strip rules.**

1. It sits directly above the bottom bar, or floats above the dock on a desktop. It shows only when something calls for
   it: Tools, Pointer, a status choice or the full action strip.
2. It fills the visible area first, starting beside the button that opened it. A button on the right fills from the
   right, and a centre button or a selected note from the centre.
3. It fills the bottom row first, then the row above. It never uses more than 2 rows on a phone, or 1 on a desktop.
4. Anything left over goes into a sideways-scroll area, marked off by a faint dashed line.
5. Chips are at least 44 by 44 px, with 6 px gaps.

**Reorder.** Reorder lets the person pick a tool, move it with Move left and Move right, and press Done. Press-and-drag
also works. The order is kept per person on each device.

**Desktop dock.** Pointer, Note, Draw, Image, Connect and Tools float at the bottom centre, with zoom (−, the size, +) in
the bottom-right corner. Pointer opens Select, Pan and Lasso; the chosen mode becomes the button's icon.

**Shortcuts** are named in tooltips. On a canvas: V Pointer, N Note, P Draw, I Image, L Connect, T Tools
and Delete. Anywhere: B Pages and notes, Ctrl+K or ⌘K Search or command, Ctrl+Z or ⌘Z Undo.

**Gestures have alternatives.** Every gesture has a visible equivalent. The tool ring is in Tools, linking is the element
menu's Link, Lasso is in Tools and Pointer, and search is in Menu. The help button on a phone reopens the gesture
guide, which shows once on a touch screen, when the first board opens.

## Ask or do

The bar in the middle of the phone's bottom bar, and the Ask button in the desktop dock, open the Ask sheet. A person
types or speaks a request, or picks a suggestion.

1. **About what is selected.** With a note or item selected, the sheet says so, and the request is about it.
2. **A plan first.** Claude answers in plain words and lists each change it proposes under "Claude will". Nothing
   changes yet.
3. **Confirm or Discuss.** Confirm makes every change as one step, with Undo in the message. Discuss opens a
   conversation about the plan ([42](42-talk-it-over.md)). One of its choices puts the request back in the field to edit.
4. **Only safe changes.** Claude can add, edit, link, highlight, group or delete notes, and set an item to Not checked
   or My link. It can never mark anything official: only the person's Confirm does that. A proposed change it can't
   make is left out, and the sheet says how many were left out.
5. **What Claude sees.** Claude gets the board's names, notes and links. Notes that came from Obsidian or a feed stay
   out of the request. The Ask sheet makes no web calls.
6. **Marked as Claude's.** Notes and links that a plan adds carry Claude's name. The change history records the
   whole plan as Claude's, under the person's request.

7. **Putting the sheet away keeps everything.** Half-typed words, a running request and a plan are all there when it
   opens again. A reply that comes while the sheet is away shows a message with "See the plan", and the bar says so too.
   Stop ends a running request, and Discard drops a plan. A plan always goes to the board it was asked about, and says
   which one when another board is on screen.

## Draw

Draw is the only real mode. On a phone it starts from Sketch an idea in the Ask sheet, the tool ring or Tools. On a
desktop the dock's Draw button starts it.

- The bottom bar, or the dock, becomes the draw bar: Pen, Highlighter, Eraser, Colour, Size, Undo stroke and
  Done. On a desktop it also has the quick colours and the canvas's 3 most used. On a phone Colour and Done always
  show.
- A second finger pans and drops the stroke the first one began. Holding the pen still never opens a ring.
- A message at the top says the board is in Draw, and that two fingers still pan.
- **Highlighter** draws a wide see-through stroke. It is also a slice of the tool ring, and Note colour in the
  element menu colours a whole note. To mark words only, draw over them and press Convert ([14](14-freehand-drawing.md)).
- **Done** only puts the pen away. Nothing pops up about the ink: what to do with it is up to the person.

## Colour

**Tool icons.** Each tool's icon has its own tint, so it is quick to find. The shape and the name still say what it is.
Every tint has at least 3 to 1 contrast on its ground, light and dark. Tools stays grey. Settings is a cog.

**Chosen colours.** Pen, Highlighter and Text each keep a colour of their own, per device. Changing one leaves the others
alone. A bar under the icon shows the colour that tool will use, and the tooltip names it. The highlighter and Note
colour share one colour.

**The colour selector.** Colour in the draw bar opens it. So does a second press on Pen or Highlighter, and Note colour
or Text colour on a note. From top to bottom it shows:

1. **Most used on this canvas.** The colours of its strokes, highlights and text, most used first, at most 16.
2. **Quick colours.** Five for each tool.
3. **Grid, Spectrum and Sliders,** for any other colour.

A press uses the colour at once. The selector stays open until Escape, Close or a press outside, which only closes it.
On a phone it sits at the bottom. For a note in the lower half it sits at the top, so the note stays in view.

Colours need no adding to a page: using one is enough for everyone to see it there.

## Labels and icon buttons

- **Show labels on all buttons** sits in Settings, under "Interface on this device", and at the foot of the phone menu.
  It is off by default and kept per device. When on, every icon button shows its text: bars, the rail, strips, rings,
  the element menu and Share. Menu lists always show text.
- Every icon button is a real button, reachable by Tab, with an accessible name. On a desktop its tooltip names its
  shortcut.
- A tooltip shows after a quarter of a second, or at once when the pointer goes from one button straight to the next. A
  key, a press or leaving the button hides it. It also shows on keyboard focus, and never on touch.
- Every icon button is at least 44 by 44 px on a touch screen and 36 by 36 px with a mouse.
- A button that turns something on shows it as pressed. A button that opens a menu or strip shows it as expanded.

## Interface zoom

A person can make the interface bigger or smaller, apart from the canvas.

- **What changes size:** the bars, the rail, panels, menus, windows, messages, and the text of every page and view.
- **What does not:** the canvas, the graph, the timeline and the Gantt chart. Each has its own zoom, which works as before.
- **Steps:** 80, 90, 100, 110, 125, 150, 175 and 200%.
- **Keys:** Alt with + or −, and Alt with 0 for 100%. On a Mac it is Option. There it does nothing while typing, because
  Option types a sign. Ctrl and Cmd stay with the browser, whose own zoom changes everything.
- **On screen:** −, the size and + sit in Settings under "Interface on this device", and near the foot of the phone menu.
  The command list has the same three actions. Pressing the size goes back to 100%.
- **It never breaks the layout.** The largest step is the one that leaves a computer 768 px of its own, and a phone
  312 px. In a smaller window the zoom steps down by itself, and goes back when there is room.
- A key says the new size in a message. It does not replace an Undo on offer.
- The view is not redrawn, so the place on the canvas stays and a note being typed in stays open.
- It is kept per device. It adds to the text size choice in Settings.
- A menu or bar beside a note still opens beside it, whole and on the screen.
- WCAG 2.2, 1.4.4 Resize Text: the browser's own zoom still reaches 200% and is never blocked.

## Messages

Messages appear at the top, just under the title bar. They never cover the bottom bar, the context strip or the element
menu. They carry Undo where it applies. A message never takes a press meant for the board under it: only its own
buttons can be pressed.

## Reduced motion

Ring and sheet animations are off when the device asks for reduced motion.
