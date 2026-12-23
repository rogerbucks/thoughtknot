# Every requirement

223 requirements, each with a number that never changes. As of 23 December 2026, 6:30 AM Brisbane time, from the main branch at `7089cd0a4`.

**How to read it.** Must: it is not ThoughtKnot without it. Should: a full rebuild has it. Could: add it last.

- **Live**: in the app now.
- **Being built**: designed, with a change open or under way. Build it as written here.
- **Planned**: agreed, not started. The detail may still change.
- **Parked**: on hold. Leave it out of a first rebuild.

The links under each heading go to the full rules. A later row wins only when [the README](README.md) says so.

## Scoreboard

| Area | All | Live | Being built | Planned | Parked |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Rules no version may break](#rules-no-version-may-break) | 12 | 12 | 0 | 0 | 0 |
| [Workspaces, pages and Home](#workspaces-pages-and-home) | 18 | 17 | 0 | 1 | 0 |
| [Canvas](#canvas) | 33 | 33 | 0 | 0 | 0 |
| [Drawing by hand](#drawing-by-hand) | 12 | 12 | 0 | 0 | 0 |
| [Notes, items and links](#notes-items-and-links) | 22 | 22 | 0 | 0 | 0 |
| [Views of a page](#views-of-a-page) | 20 | 20 | 0 | 0 | 0 |
| [Finding things](#finding-things) | 9 | 9 | 0 | 0 | 0 |
| [Capture and Inbox](#capture-and-inbox) | 10 | 9 | 0 | 1 | 0 |
| [Research and trust](#research-and-trust) | 15 | 14 | 0 | 0 | 1 |
| [Plans and decisions](#plans-and-decisions) | 10 | 10 | 0 | 0 | 0 |
| [Working with Claude](#working-with-claude) | 11 | 11 | 0 | 0 | 0 |
| [Vocabularies](#vocabularies) | 5 | 5 | 0 | 0 | 0 |
| [Documents, citations and exports](#documents-citations-and-exports) | 8 | 7 | 0 | 0 | 1 |
| [Sharing and other people](#sharing-and-other-people) | 3 | 1 | 0 | 0 | 2 |
| [Sync with other tools](#sync-with-other-tools) | 6 | 5 | 1 | 0 | 0 |
| [Safety, history and recovery](#safety-history-and-recovery) | 9 | 9 | 0 | 0 | 0 |
| [Access for everyone](#access-for-everyone) | 10 | 10 | 0 | 0 | 0 |
| [Phone and desktop](#phone-and-desktop) | 6 | 6 | 0 | 0 | 0 |
| [Speed and size](#speed-and-size) | 4 | 4 | 0 | 0 | 0 |
| **Total** | **223** | **216** | **1** | **2** | **4** |

## Rules no version may break

Full rules: [01](../spec/01-purpose-and-invariants.md), [12](../spec/12-integrity-and-security.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| RUL-01 | The data is the record. Every picture, list and count is worked out from it, so none can disagree with it. | Must | Live |
| RUL-02 | Everything Claude or an import adds starts as "Not checked". | Must | Live |
| RUL-03 | Only a person's own press of Confirm makes anything official. No AI tool, import, sync, restore or bulk action can. | Must | Live |
| RUL-04 | Changing the facts of an official record puts it back to "Not checked". | Must | Live |
| RUL-05 | A link a person draws is "My link". It becomes official only through Confirm, with a source. | Must | Live |
| RUL-06 | Nothing a person wrote is lost in silence. A failed save says so and keeps the words. | Must | Live |
| RUL-07 | A move writes the new copy before it deletes the old one. | Must | Live |
| RUL-08 | Everything is private to its owner until that person shares it. | Must | Live |
| RUL-09 | Text from records, files, the web or AI is shown as text. It is never run as markup or code. | Must | Live |
| RUL-10 | An action happens at once and offers Undo. The app does not ask "are you sure" when Undo can put it back. | Must | Live |
| RUL-11 | The app never interrupts work with an offer. Suggestions wait where they apply. | Must | Live |
| RUL-12 | Plain English on every screen, readable at executive level. | Must | Live |

## Workspaces, pages and Home

Full rules: [01](../spec/01-purpose-and-invariants.md), [06](../spec/06-pages-and-containers.md), [30](../spec/30-interface.md), [36](../spec/36-page-model.md), [39](../spec/39-getting-started.md), [41](../spec/41-finding-things.md), [48](../spec/48-smart-templates.md), [49](../spec/49-linked-copies.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| WSP-01 | A workspace holds one subject. It has a name, six framing answers (who, what, when, where, why, how), its own kinds and link words, and its pages. | Must | Live |
| WSP-02 | A page has a name, a place in a tree of pages, an order and one or more sections. A page can hold sub-pages. | Must | Live |
| WSP-03 | A page whose name starts with a dot is internal. Internal pages stay out of shared copies and reports. | Must | Live |
| WSP-04 | One element can sit on several pages. It is the same element, not a copy, so an edit shows everywhere. | Must | Live |
| WSP-05 | Add existing puts an element that is already in the workspace on the page in view. | Must | Live |
| WSP-06 | Home shows the workspaces with a small picture of each, what needs attention, and where the person left off. | Must | Live |
| WSP-07 | A first visit shows a welcome with two buttons: "Explore a sample" and "Start a workspace". | Must | Live |
| WSP-08 | The sample workspace shows each main part of the app with made-up data. It is the person's own copy. | Should | Live |
| WSP-09 | First steps on Home tick themselves off as they are done, and can be put away. | Should | Live |
| WSP-10 | Opening something that exists keeps the person's place. The side panel opens beside it. | Must | Live |
| WSP-11 | A workspace can be copied, split into two or merged with another, with a preview and Undo. | Should | Live |
| WSP-12 | Links can join elements in different workspaces. Each side shows where the other one lives. | Should | Live |
| WSP-13 | A shared layout can set how a set of sub-pages looks, and one change updates them all. | Should | Live |
| WSP-14 | A view lists elements that are on no page. It suggests a page for each, with the reason. | Should | Live |
| WSP-15 | A page can be saved as a template with its sub-pages and contents. Using it makes fresh, unchecked copies. | Should | Live |
| WSP-16 | Smart templates know what each part means: 2x2, SWOT, decision tree, cause and effect, for and against. A note takes its meaning from where it sits. | Could | Live |
| WSP-17 | A linked copy in another place says when its original changed, shows the difference, and lets the person take the change or keep theirs. | Could | Live |
| WSP-18 | Every element, note and placement lives in one store with one shape, and each view is a saved layout over it. | Could | Planned |

## Canvas

Full rules: [05](../spec/05-board.md), [30](../spec/30-interface.md), [40](../spec/40-canvas-feel.md), [41](../spec/41-finding-things.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| CAN-01 | The canvas has no edge. It pans and zooms freely, from 10% to 400%. | Must | Live |
| CAN-02 | A box stays exactly where it is dropped. Nothing jumps back or re-arranges by itself. | Must | Live |
| CAN-03 | Notes, items, groups, images, tables and sub-pages all sit on the canvas and move the same way. | Must | Live |
| CAN-04 | Pressing a box selects it and shows its menu. Double-click, Enter or F2 edits its words in place. | Must | Live |
| CAN-05 | Shift, a drag round boxes, or Lasso picks several. They then move, colour, group and delete as one. | Must | Live |
| CAN-06 | Drag, corner resize, and fit to text all work on notes, items, groups and images. The other side stays automatic. | Must | Live |
| CAN-07 | Boxes snap to the edges and centres of others within 7 px. The middle of a gap wins over other magnets. | Must | Live |
| CAN-08 | Dragging the dot on a selected box makes a link. Dropped on empty space, it makes the next note as well. | Must | Live |
| CAN-09 | Links are smooth curves that follow their boxes while they move. | Must | Live |
| CAN-10 | A link can point one way, both ways or no way, and its arrowheads show which. | Must | Live |
| CAN-11 | A link's words say how two things relate. The person can add why, a source and a note later. | Must | Live |
| CAN-12 | Undo and Redo work step by step for every change on a canvas, up to 50 steps. | Must | Live |
| CAN-13 | Undo never overwrites a later change made somewhere else. | Must | Live |
| CAN-14 | Holding a press for half a second opens the menu for that box. A quick right click does nothing. | Must | Live |
| CAN-15 | Dragging with the right button does the opposite of the tool in hand: pan with Pointer, select with Pan. | Should | Live |
| CAN-16 | The wheel or two fingers on a trackpad move the canvas. A pinch, or Ctrl or Cmd and the wheel, zooms around the pointer. | Must | Live |
| CAN-17 | A minimap shows the whole canvas and moves the view when dragged. | Must | Live |
| CAN-18 | Groups hold boxes and other groups. Moving a group moves what is in it. | Must | Live |
| CAN-19 | Tidy up straightens the picked boxes, or the whole canvas, as one step with Undo. | Should | Live |
| CAN-20 | Pasting several lines makes a note from each line. | Should | Live |
| CAN-21 | Page cards show sub-pages on the canvas, live, and open in place. | Should | Live |
| CAN-22 | Images and SVG pictures can be added by file, paste or drop. SVG is made safe first. | Must | Live |
| CAN-23 | Notes have a note colour and a text colour, from quick colours or a full selector. | Should | Live |
| CAN-24 | Pressing empty canvas adds nothing. Note, or the N key, adds a note in the middle of the view and starts typing. | Must | Live |
| CAN-25 | A note can be dragged out of the dock to a place on the canvas. | Must | Live |
| CAN-26 | The dock, zoom and minimap never cover each other, at any window size. | Must | Live |
| CAN-27 | Deleting on a page takes the element off that page only. Deleting it for good is in the side panel, with Undo. | Must | Live |
| CAN-28 | Kanban sections show their cards on the canvas as boxes that move freely, without changing their stage. | Should | Live |
| CAN-29 | One small bar of tools sits beside whatever is selected and never covers it. A faint outline shows what a press will pick. | Should | Live |
| CAN-30 | A press on or near something picks the closest one. Pressing again goes to what lies beneath. | Should | Live |
| CAN-31 | Eight shapes, such as a rectangle, ellipse or diamond, are notes with an outline. They hold words, links and tags, and any note can become one. | Should | Live |
| CAN-32 | With several things picked, one bar makes a new page from them, a copy, a summary, a group, a colour or tags, at once. | Could | Live |
| CAN-33 | A picked link has its own bar: its words, which ends carry an arrow, and Delete. | Should | Live |

## Drawing by hand

Full rules: [14](../spec/14-freehand-drawing.md), [52](../spec/52-ink-everywhere.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| INK-01 | Draw works with a mouse, a finger or a pen on any canvas. | Must | Live |
| INK-02 | Every stroke is kept, however fast the person draws. | Must | Live |
| INK-03 | Ink stays ink when drawing ends. Nothing asks to convert it. | Must | Live |
| INK-04 | Claude can read handwriting and propose notes and links. The person sees them before they are added. | Should | Live |
| INK-05 | Pen, highlighter and eraser each have four sizes, and each keeps its last one. | Must | Live |
| INK-06 | The highlighter is see-through, and does not get darker where strokes of one colour cross. | Must | Live |
| INK-07 | The eraser removes only the part it touches. One rub is one Undo. | Must | Live |
| INK-08 | The pen has four styles: Fine pen, Marker, Pencil and Dashed. | Should | Live |
| INK-09 | Ink can be picked by the word, the phrase or a drag round it, then moved, coloured or deleted. | Should | Live |
| INK-10 | Convert turns picked ink into notes, shapes, links or groups at once, with one Undo. Words it cannot read are never guessed. | Should | Live |
| INK-11 | Ink can be drawn in every view. It holds on to the words, picture or item it was drawn on, and shows there in other views. | Could | Live |
| INK-12 | Highlighter ink over a note marks the words it covers, and the mark moves with the words. | Should | Live |

## Notes, items and links

Full rules: [02](../spec/02-data-model.md), [05](../spec/05-board.md), [13](../spec/13-comments.md), [16](../spec/16-rich-edit.md), [36](../spec/36-page-model.md), [46](../spec/46-note-details.md), [47](../spec/47-note-pieces.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| ELE-01 | A note holds free words with simple formatting: bold, italic, lists, headings, links, quotes, code and tables. | Must | Live |
| ELE-02 | Formatting is seen as it will look while typing. It is stored as Markdown. | Must | Live |
| ELE-03 | Escape in a note on a canvas or in Document keeps the words. In a one-line field, a card, Outline or the details panel it puts the old words back. | Must | Live |
| ELE-04 | An item is a note with a kind, such as a standard or a term. It has a reference, a name, an owner, a version, an as-of date and a source. | Must | Live |
| ELE-05 | Giving a note a kind turns it into an item in place, and keeps its links. | Must | Live |
| ELE-06 | Each workspace can add its own kinds, fields and link words to the starting set. | Must | Live |
| ELE-07 | Fields have types: text, long text, number, percent, date, choice, yes or no, web address, and link to another item. | Must | Live |
| ELE-08 | A link has a word, its opposite word for the other direction, a status, and an optional reason and source. | Must | Live |
| ELE-09 | Words that suggest an order, such as "then" or "step", are refused on links unless the source sets that order. | Must | Live |
| ELE-10 | Comments can be put on a page, an element or a place on the canvas, with replies, mentions and Resolve. | Must | Live |
| ELE-11 | Vocabulary checks warn when a link joins two kinds that should not be joined. | Should | Live |
| ELE-12 | A card holds fields, headings and free words in any order. Each block has a lasting address. | Must | Live |
| ELE-13 | An element can hold parts, such as a table and its rows. Each part keeps its own trust label. | Must | Live |
| ELE-14 | Tables have typed columns and a totals row. Checklists show how many steps are done. | Should | Live |
| ELE-15 | A parent shows how many parts it has, how many are ticked and how many are not checked. | Should | Live |
| ELE-16 | An element lists every page it is on. | Should | Live |
| ELE-17 | A note's details show its words, tags and pages first. Everything unused is under More. | Must | Live |
| ELE-18 | With several notes picked, one panel edits them all, says "Mixed" where they differ, and has one Undo. | Must | Live |
| ELE-19 | One note can hold text, sketches, recordings with their words and times, photos, files and PDF pages, in any order. | Should | Live |
| ELE-20 | A table can be pasted from, and copied as, CSV or Markdown. | Could | Live |
| ELE-21 | Talking into a note types the words as they are heard, with their times. The sound is kept only if the person turns that on. | Must | Live |
| ELE-22 | A note's pieces can be played back as a timeline, with or without sound. | Should | Live |

## Views of a page

Full rules: [06](../spec/06-pages-and-containers.md), [07](../spec/07-views-and-navigation.md), [28](../spec/28-content-first.md), [38](../spec/38-planning-views.md), [41](../spec/41-finding-things.md), [43](../spec/43-view-gallery.md), [44](../spec/44-graph-view.md), [53](../spec/53-slides.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| VIW-01 | One page can be seen as Canvas, Document, Outline or Slides. All show the same records. | Must | Live |
| VIW-02 | Changing the view never changes the data. The choice is kept for each page. | Must | Live |
| VIW-03 | Document reads from top to bottom, with a contents list. Words can be edited in place. | Must | Live |
| VIW-04 | Outline shows pages, sections and elements as a tree that folds. | Must | Live |
| VIW-05 | Slides shows the page one screen at a time, full screen, with keys to move. | Must | Live |
| VIW-06 | Graph shows every element of a page as a dot, how they link, and what is not connected yet. | Should | Live |
| VIW-07 | Timeline, Project plan, Matrix, Decision table and Workflow appear only when the page has data that fits. | Should | Live |
| VIW-08 | Dates move by dragging on the Timeline or with the arrow keys, with Undo. | Should | Live |
| VIW-09 | Kanban shows cards in stages: Backlog, Next, Doing, Blocked, Done. | Must | Live |
| VIW-10 | A page's sections can be a canvas, a table, a list or a Kanban, each with its own filter. | Must | Live |
| VIW-11 | A card glides to its new stage and the change is said in words. | Should | Live |
| VIW-12 | Four quick views stay one press away, on keys 1 to 4. A gallery (G) shows every view as a small picture of the page. | Should | Live |
| VIW-13 | A page can have a default view, which a person's own choice on a device overrides. | Should | Live |
| VIW-14 | Kanban is a view of its own. Cards keep the order the person gives them, with a reason. | Should | Live |
| VIW-15 | Graph sorts elements into groups, joins groups with highways, and links two elements by dragging. | Should | Live |
| VIW-16 | Every view edits its words in place, Outline and Kanban included. | Should | Live |
| VIW-17 | Document, Outline and Slides read a page in one order, which the person can change without moving anything on the canvas. | Should | Live |
| VIW-18 | Claude suggests an order for the Kanban, with a reason for each move. | Could | Live |
| VIW-19 | Slides cuts a page into slides that fit the screen, wide or phone-shaped. Text never shrinks, and a cut can be moved. | Should | Live |
| VIW-20 | Claude can suggest the cuts and slide titles when asked, as a preview. | Could | Live |
| VIW-21 | Anything on a slide, or one part of it, can be placed and sized by hand, by drag, key or button, with a way back. The page does not change. | Should | Live |
| VIW-22 | A slide offers other layouts that fit what is on it, and a deck has six themes. The words and the cuts stay, and each choice has one Undo. | Should | Live |
| VIW-23 | Things on a slide can come in one by one, on a press or by themselves, and a deck can fade or glide from slide to slide. Presenting can run by itself, with Pause. Less motion is respected. | Should | Live |
| VIW-24 | A PowerPoint file has the slides as they are on the screen, with their places, layouts, theme and motion, each thing a box that can still be changed. | Should | Live |
| VIW-25 | Claude can suggest a look for the whole deck when asked: theme, layouts and motion, each with its reason, as a preview. | Could | Live |

## Finding things

Full rules: [07](../spec/07-views-and-navigation.md), [30](../spec/30-interface.md), [32](../spec/32-tags.md), [34](../spec/34-document-reader.md), [41](../spec/41-finding-things.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| FND-01 | Search (Ctrl or Cmd+K) finds pages, elements and commands in one box. | Must | Live |
| FND-02 | A side panel lists the pages and elements of the workspace, and a person can drag from it to a page. | Must | Live |
| FND-03 | Tags can be typed as #word in any text, or added in the details. | Must | Live |
| FND-04 | Every view can be filtered by tags, with and, or and not. | Must | Live |
| FND-05 | Tags can be renamed, merged and deleted everywhere, with Undo. | Should | Live |
| FND-06 | Search can ask Claude when plain matching finds nothing. It says that it did. | Should | Live |
| FND-07 | Long lists are never cut off. The heading gives the true total, and more rows load while scrolling. | Must | Live |
| FND-08 | Search also finds Inbox notes and the words inside documents, scanned pages and links whose words were added. | Should | Live |
| FND-09 | All the pictures on a canvas or in a workspace can be analysed in one go, with one Undo. | Should | Live |

## Capture and Inbox

Full rules: [11](../spec/11-capture.md), [35](../spec/35-scratch-notes.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| CAP-01 | A thought can be typed or spoken from any screen (Alt+N), and is saved at once as it was said. | Must | Live |
| CAP-02 | Claude can break a capture into items, questions, to-dos and notes in the background. All start unchecked, with Undo for the whole batch. | Must | Live |
| CAP-03 | The words as captured are never changed. | Must | Live |
| CAP-04 | The desktop app captures from any program with one key (Alt+Shift+N). | Should | Live |
| CAP-05 | Claude can suggest where to file a note, and says why. | Should | Live |
| CAP-06 | A note not filed after seven days gets one quiet reminder. | Should | Live |
| CAP-07 | One private Inbox holds every capture and every note not yet filed. | Must | Live |
| CAP-08 | An Inbox note can be dragged to any page. | Should | Live |
| CAP-09 | A thought can be sent to the Inbox from a Claude chat that can use the person's own artifacts. | Could | Live |
| CAP-10 | Short typed lines, such as "a -> b", make notes and links. | Could | Planned |

## Research and trust

Full rules: [03](../spec/03-research-and-trust.md), [09](../spec/09-acceptance-tests.md), [26](../spec/26-research-tools.md), [27](../spec/27-theses-and-blind-spots.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| RES-01 | Up to 12 open questions wait in a queue, each with why it matters. | Must | Live |
| RES-02 | A search answers a question in 60 words or fewer, with its source, its confidence and what could not be confirmed. | Must | Live |
| RES-03 | Verify looks for the owner's own source and lists the differences. Only the person confirms. | Must | Live |
| RES-04 | "Ready to share?" lists what is still open and links to each fix. A count shows in the top bar. | Must | Live |
| RES-05 | A page is not ready while it has unchecked high-impact items, missing facts, or an as-of date over 30 days old. | Must | Live |
| RES-06 | A page is also not ready with too many questions, order words, broken links, or a review older than the last change. | Must | Live |
| RES-07 | Claude reviews the work as a critic. Each finding has a test that could prove it wrong, or is labelled opinion. | Must | Live |
| RES-08 | The review also reads decisions, the backlog and links between notes. | Should | Live |
| RES-09 | Sources can be found, graded, checked for retraction and archived, with the exact words quoted. | Should | Live |
| RES-10 | A thesis or assumption carries how sure the person is, what it rests on, and a verdict only they can settle. | Should | Live |
| RES-11 | When something a thesis rests on falls, the thesis is marked as shaken. | Should | Live |
| RES-12 | Blind spots sorts what is known and not known into five kinds, and looks through ten lenses. | Should | Live |
| RES-13 | Methods let research follow a standard, a process or a procedure, with steps and evidence. | Should | Live |
| RES-14 | A standard's official title, status and edition can be looked up at its publisher. | Could | Live |
| RES-15 | A reference manager can be linked. | Could | Parked |

## Plans and decisions

Full rules: [07](../spec/07-views-and-navigation.md), [20](../spec/20-stage-motion.md), [38](../spec/38-planning-views.md), [42](../spec/42-talk-it-over.md), [45](../spec/45-discussions.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| PLN-01 | A to-do has an action, a reason, a priority, an owner, a stage, dates and the place it belongs to. | Must | Live |
| PLN-02 | A place shows a badge with the count of its open to-dos. | Must | Live |
| PLN-03 | A decision keeps the question, options with pros and cons, the choice, the reason, who and when. | Must | Live |
| PLN-04 | A decision can be replaced by a newer one. Both stay on the record. | Should | Live |
| PLN-05 | Every suggestion shows what it is about, its context and why it was made. | Must | Live |
| PLN-06 | Every suggestion offers Accept, Discuss and Turn down. A reason is optional. | Must | Live |
| PLN-07 | Discuss opens a conversation with Claude about that one choice, beside the choice itself. | Must | Live |
| PLN-08 | One view lists every discussion, open and settled, with a link to its place. | Should | Live |
| PLN-09 | The path a card took through its stages can be played back, step by step. | Could | Live |
| PLN-10 | A discussion can be closed as a proposed decision or as a to-do. Claude sums up a long one only when asked. | Should | Live |

## Working with Claude

Full rules: [04](../spec/04-ai.md), [21](../spec/21-translation.md), [22](../spec/22-image-analysis.md), [29](../spec/29-derived-notes.md), [42](../spec/42-talk-it-over.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| AIA-01 | "Ask or do..." takes a request about the page. Claude shows its plan as a list, and the person applies it. | Must | Live |
| AIA-02 | Everything Claude adds says it came from Claude and is not checked. | Must | Live |
| AIA-03 | Claude's tools can read and propose. None can confirm, share or delete for good. | Must | Live |
| AIA-04 | Ask Claude is a longer conversation that can use the workspace's records. | Must | Live |
| AIA-05 | The app works without AI. Buttons that need it say so and stay out of the way. | Must | Live |
| AIA-06 | A derived note is made from others by a recipe, such as a C-level summary of 50 words. It says when its sources change. | Should | Live |
| AIA-07 | An output rewrites the workspace for an audience, with its length and tone. | Should | Live |
| AIA-08 | Notes can be read in other languages. A translation is checked only when a person confirms it. | Should | Live |
| AIA-09 | An image can be analysed for its words, layout, mood, data and colours. The person confirms each finding. | Should | Live |
| AIA-10 | Claude can follow along on a canvas and suggest links and gaps, and can be paused. | Should | Live |
| AIA-11 | A translation can be corrected by hand and is then never replaced by itself. | Should | Live |

## Vocabularies

Full rules: [17](../spec/17-vocabularies.md), [25](../spec/25-vocabulary-health.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| VOC-01 | A vocabulary is a set of terms with definitions, quoted sources and versions, kept on a Global, client or local shelf. | Should | Live |
| VOC-02 | One client's shelf is never visible from another's. | Should | Live |
| VOC-03 | Terms map to terms in other vocabularies as exact, close, broader, narrower or related. | Should | Live |
| VOC-04 | A health check finds missing terms, one word with two meanings, hidden synonyms, and thin or crowded categories. | Should | Live |
| VOC-05 | A vocabulary exports as SKOS, the web standard for vocabularies. | Could | Live |

## Documents, citations and exports

Full rules: [08](../spec/08-privacy-sharing-export.md), [23](../spec/23-board-notes.md), [33](../spec/33-citations-and-documents.md), [34](../spec/34-document-reader.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| DOC-01 | PDF, Word, text and web page files open in the app. Highlighted words become notes that cite the page. | Should | Live |
| DOC-02 | Exports go to Word, PDF, PowerPoint, Markdown, a web page and CSV, with numbered, author-date or footnote citations. | Should | Live |
| DOC-03 | Reference lists export as BibTeX, RIS and CSL JSON. | Should | Live |
| DOC-04 | Copy report leaves out internal pages, plans, rules and reviews. | Should | Live |
| DOC-05 | A canvas can be saved as a note that a Claude chat can draw. | Should | Live |
| DOC-06 | Claude can read scanned pages when asked. The words are marked as not checked, beside the scan. | Should | Live |
| DOC-07 | An export can be copied with its formatting, to paste into Apple Notes, Mail or Word. | Could | Live |
| DOC-08 | A font pack lets PDF export show every writing system. | Could | Parked |

## Sharing and other people

Full rules: [08](../spec/08-privacy-sharing-export.md), [37](../spec/37-named-sharing.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| SHR-01 | A shared copy is a snapshot of chosen pages. It holds nothing internal, and says what was left out. | Must | Live |
| SHR-02 | A workspace can be shared live with named people as owner, editor, commenter or viewer. | Should | Parked |
| SHR-03 | What one client can see is kept from another by the store itself, not only by the screen. | Should | Parked |

## Sync with other tools

Full rules: [08](../spec/08-privacy-sharing-export.md), [19](../spec/19-obsidian-sync.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| SYN-01 | Items sync with an Obsidian vault, one note each. The person settles any clash field by field. | Should | Live |
| SYN-02 | What comes from Obsidian stays inside the app until the owner clears it. | Should | Live |
| SYN-03 | An Obsidian plugin shows the same canvases in Obsidian. | Should | Live |
| SYN-04 | The plugin's phone layout gives the drawing the first place, with one row of controls. It is built and waits for the next plugin release. | Should | Being built |
| SYN-05 | In the desktop app, sync works on the vault folder directly. It never deletes a file or writes over an edit it has not read. | Should | Live |
| SYN-06 | What the person confirmed can be copied as one request that Claude Code turns into a draft change on GitHub. | Could | Live |

## Safety, history and recovery

Full rules: [12](../spec/12-integrity-and-security.md), [15](../spec/15-provenance.md), [18](../spec/18-backup-and-restore.md), [31](../spec/31-recycle-bin-and-versions.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| SAF-01 | Every save is checked against the record's shape, and refused with a reason when it does not fit. | Must | Live |
| SAF-02 | If a record changed somewhere else first, the save stops and shows both versions. | Must | Live |
| SAF-03 | Every change keeps who, what, when, from where, and the values before and after. | Must | Live |
| SAF-04 | Deleted things stay in the recycle bin for 30 days and come back whole. | Must | Live |
| SAF-05 | Each record keeps its last 50 versions. They can be compared and restored, as a new version. | Must | Live |
| SAF-06 | A restore never brings back an official label. It returns as "Not checked". | Must | Live |
| SAF-07 | Seven daily snapshots are kept, and a full backup can be downloaded and restored after a preview. | Must | Live |
| SAF-08 | A change with several parts happens whole or not at all, even if the app closes half way. | Must | Live |
| SAF-09 | The app asks for the fewest permissions it needs, and each outside service is off until used. | Must | Live |

## Access for everyone

Full rules: [01](../spec/01-purpose-and-invariants.md), [09](../spec/09-acceptance-tests.md), [10](../spec/10-settings.md), [30](../spec/30-interface.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| ACC-01 | Every screen meets WCAG 2.2 AA, checked by automated tests on every view. | Must | Live |
| ACC-02 | Everything a mouse can do, the keyboard can do. Every drag has another way. | Must | Live |
| ACC-03 | Focus is always visible and returns to where it was when a panel closes. | Must | Live |
| ACC-04 | Changes that happen elsewhere on screen are announced to screen readers. | Must | Live |
| ACC-05 | Colour never carries meaning alone. A word or shape says it too. | Must | Live |
| ACC-06 | Touch targets are 44 px, and mouse targets 36 px. | Must | Live |
| ACC-07 | Reduced motion turns every animation off. | Must | Live |
| ACC-08 | Light, dark and "same as device" themes. All colours have both values. | Must | Live |
| ACC-09 | Display presets: Standard, Easier to read and Fewer distractions. Text size, spacing and contrast also adjust. | Should | Live |
| ACC-10 | One switch shows or hides the words beside every icon. | Should | Live |

## Phone and desktop

Full rules: [07](../spec/07-views-and-navigation.md), [30](../spec/30-interface.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| PHN-01 | On a phone the content fills the screen, with three buttons at the bottom: Menu, Ask or do, and Tools. | Must | Live |
| PHN-02 | One finger moves the canvas. Two fingers move and zoom it. | Must | Live |
| PHN-03 | A pinch is never taken as a press. | Must | Live |
| PHN-04 | Panels open as sheets from the bottom, and nothing scrolls sideways. | Must | Live |
| PHN-05 | A tablet or small laptop gets the desktop layout without overlaps. | Must | Live |
| PHN-06 | The desktop app has a dock icon, a menu bar item and the capture key. | Should | Live |

## Speed and size

Full rules: [05](../spec/05-board.md), [12](../spec/12-integrity-and-security.md).

| No. | The app must do this | Priority | Status |
| --- | --- | --- | --- |
| PER-01 | A canvas of several hundred boxes drags and zooms without a visible delay. | Must | Live |
| PER-02 | A new thing never waits for the store. It shows at once and saves behind. | Must | Live |
| PER-03 | Speed is tested by counting work done, not by the clock. | Must | Live |
| PER-04 | The app starts even if part of the store does not answer, and names what is missing. | Must | Live |
