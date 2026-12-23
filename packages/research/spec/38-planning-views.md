---
covers: "Start and due dates on elements and to-dos, and the planning views: Timeline, Project plan, Matrix, Decision table and Workflow. Each opens on every page and takes the missing data right there."
---

# Dates and planning views

Research has a schedule as well as a structure. Dates say when something starts and when it is due. The planning views draw the same elements as a timeline or a project plan. A person sees order, overlap and slippage at a glance. They always open, and what they can't place yet waits beside the picture. They are views only: every change they make is an ordinary edit of the element, with Undo.

## Dates

- **Start and due.** Items, notes and to-dos may carry `start` and `due`, each a calendar date written as year-month-day (ISO 8601). Both are optional. A start after the due date is refused, in the form and in every view.
- **Where they are set.** The details of a note with a kind and the to-do form have Start and Due boxes. Every planning view has a Dates action on each row. To-dos keep their free-text When as well, for words such as "before the review".
- **Overdue in words.** A thing whose due date has passed and that is not done shows **Overdue**. One due within 7 days shows **Due soon**. Colour is never the only sign. Done means a status or stage of done, complete or closed, or 100 percent done.

## Values by role

A view asks for a value by its role, not by a field name, so each workspace can keep its own fields. The value is read from the first place that has it:

1. The element's own field: `start` for start, `due` for end.
2. A typed field of the element's kind with that role (spec/02, typed fields), such as a plan field set's Start and End.
3. A property with a matching name, ignoring case. The names are: start or begin; due, end or deadline; date or when; duration or days. Then milestone; percent or progress; depends on or after. Then actor, lane or role; next or then; order or step.

An end may also come from a start and a duration in days. It is worked out, never saved.

A change made in a view is written back to the place the value came from. So a property date stays a property, and a typed field stays that field. A change to several values is one change with one Undo. No view ever marks anything official (spec/01, principle 2).

## Every view opens

No view refuses to open because data is missing. It draws what it can. The rest is added in the view itself.

- **What waits.** Notes and to-dos the view can't place yet are listed beside the picture, or under it on a phone. The heading says how many. The project plan gives each one a row of its own in place of the list.
- **Drag or press.** Drag a name into the picture, and what it would get shows beside the pointer. Escape cancels. Pressing the name does the same without a drag, so a keyboard or a finger can do everything a mouse can. By touch, a drag starts from the grip, so a swipe still scrolls.
- **Saved on the note.** Each change is an ordinary edit of the note, with Undo. A plain note can hold dates and properties, as a note with a kind does. It keeps them when it is given a kind.
- **Add a note.** The list ends with a box that adds a note to the page's first canvas. A page with no canvas gets one, in the same change.
- **Typing is safe.** A change from elsewhere never redraws a row while a person types in it.

## Where the views appear

- **On a page.** The page's view switch lists Whiteboard, Outline, Slides and Graph. It then lists every planning view, on every page. A page's content is what its containers hold, on the page and its sub-pages, plus the to-dos attached to those pages.
- **In the new interface.** The four views used last are one press away, and All views opens a gallery of every view (spec/43).
- **For to-dos.** The workspace's to-do list can show as a List, a Timeline or a Project plan.
- **Settings per view.** Choices such as lanes, scale and sort are kept per page and view. Until the page model's view recipes arrive (spec/36), they are kept per person in this browser.

## Timeline

- **What it shows.** Things with a date, along one date axis. A thing with a start and a due date is a bar. A thing with one date is a dot. Labels name the thing and say Overdue or Due soon.
- **Missing dates.** A note dropped on the axis starts on that day. A to-do is due on that day. Pressing the name opens its dates.
- **Room to drop.** While things wait, the axis shows at least four weeks. With nothing dated it shows the next eight. It keeps its range after a drop, so the picture stays still.
- **Lanes.** By kind (the default), owner or status, or one lane. Within a lane, marks that would overlap move to a row of their own.
- **Scale.** Fit (the default), weeks, months or quarters. Month starts are labelled, and so is today's date when it is in range.
- **Moving dates.** Drag a mark sideways to move all its dates by whole days. Focus a mark and press the left or right arrow to move it a day, or with Alt a week. Shift and an arrow move only the due date. Enter, or a click without a drag, opens the Dates dialog. Focus stays on the mark after the redraw.
- **In words.** A table under the picture lists the same things in date order: when, what, kind, owner and status.

## Project plan

- **What it shows.** One row per thing with a start and an end. The bar runs from the start to the end of the due day and fills to its percent done. A milestone with one date is a diamond.
- **Missing bars.** A thing with no start and end has an empty row under the bars. Drag across the row to draw its bar, from the start day to the due day. Press the row, or Enter, to type the dates. A thing with one date shows a dot there.
- **Dependencies.** A depends-on value names another thing by its title or reference, or a "depends on" relationship links two items. Each is drawn as an arrow from the end of the first to the start of the second. When the second starts before the first ends, the arrow is dashed, and the Check column says "Starts before … ends".
- **Moving dates.** As on the timeline. Dragging the right end of a bar changes only the due date. A duration-only end is not dragged; its row says the end comes from the duration.
- **Controls.** Scale, sort by start date or by order number, and Show done.
- **In words.** A table lists each task with start, due, days, percent done, status, owner, what it depends on and the Check column.

## Matrix

The matrix has two forms, and a switch between them. It opens in the one that has something to show.

- **2 × 2.** Things placed by two of their values, one across and one up, with a dashed line at the middle of each axis. Each axis is a field the things share whose values can be ordered. That means numbers, percent, yes or no, and words such as low, medium and high. It also means a choice field's values, in their listed order.
- **Quarters.** Each quarter can be given a name, such as "Quick wins". A table under the picture lists each thing, its two values and its quarter.
- **Swap.** One press swaps what is across with what is up. The quarter names turn with it. Picking the field the other axis shows swaps the two as well.
- **Choosing the axes.** A pair that no thing has both of would show nothing, so the picker says so beside the field. When such a pair is chosen, the view offers pairs that do show something. A chosen axis stays when every value on it becomes the same. It also stays when its last value goes, and the things wait in the list.
- **With nothing to compare.** The matrix starts with Effort across and Value up. Both are Low, Medium or High, and any note can have them. New field adds one of the person's own.
- **Moving a thing.** Drag a dot, or focus it and use the arrow keys. A drag changes only the axis it clearly moved along, so a small slip changes nothing. The new values show during the drag. Escape cancels it. Each move is one change with Undo. A value keeps its kind. A word snaps to the nearest word its kind offers, whole numbers stay whole, and yes or no stays yes or no.
- **Typing a value.** Select a dot, or press Enter on it, to type its two values.
- **Things at one spot.** They share one dot that shows how many there are. Select it to list them by name.
- **Nothing goes missing.** Every thing on the page is either on the matrix or named in the list under it. The list has first the things with no value yet. Drag one into place to set both values, or press it to type them. Then come the kinds that don't have that field at all.
### Comparison grid

- **What it shows.** Things of one kind side by side, one column each, with a row per field they share. A kind that shares fewer than two shows the matrix's two fields as well, ready to fill in.
- **What differs.** A ≠ marks a value that differs from the most common one in its row. "Only rows that differ" hides rows where every value is the same. Select a cell to edit that value, with Undo. A wide grid draws more columns as it is scrolled sideways.
- **What it leaves out.** Properties that other views read as structure: conditions and outcomes, next steps and dependencies. A built-in field that holds the same value everywhere, such as the default impact, is left out too.

## Decision table

- **Rules.** A rule is any thing with properties named "if <input>" or "when <input>", its conditions, and "then <output>", its outcomes. Rules are listed in order number order, then by title. One with only a condition or only an outcome is listed too, and says what it needs. The checks leave it out.
- **Conditions.** A condition is a value, a list of values ("a, b"), or "not a". Empty or "-" matches anything.
- **The table.** One column per input on the left and one per output on the right. This follows the decision tables of OMG's Decision Model and Notation (DMN). Select a cell to edit it. The change is written to that property, with Undo.
- **Typing a rule.** The last row is empty. Type a name, a value for each If and what follows, then press Enter. The rule is added as a note. An empty table starts with one If and one Then, and each is named in its heading. + If and + Then add more. Nothing is saved until the rule has a condition named and an outcome.
- **From a note.** Drag a waiting note onto the table, or press it, and the row is for that note.
- **Hit policy.** Unique, the default, means each case should meet exactly one rule. First means the first rule that matches wins.
- **Checks.** The view builds every case from the values the conditions name, up to 400 cases. It lists every case no rule covers. With more than 400 cases, it says it checked 400 of them. Under Unique, it also names each pair of rules that both match a case and give different outcomes.
- **Try a case.** Pick a value for each input, and the view names the rule the case meets and its outcomes, and marks the rule's row.

## Workflow

- **Steps.** A step is a thing that names its next step, or is named as one. The next step comes from a "next", "then" or "next step" property naming another thing by title, name or reference. A "next", "then", "leads to" or "followed by" relationship works too, and so does a line on the canvas with one of those labels.
- **Drawing an arrow.** Drag from a waiting note, or from the dot on a step, to the note that comes next. Or press one, then the other. The arrow is a "next" link. Between two notes with a kind, or two notes on one canvas, the canvas shows it too. It is the person's own link, never official.
- **Taking one away.** The table lists each next step with a button that removes its arrow, with Undo.
- **Lanes.** One lane per actor, from an "actor", "lane" or "role" property. Steps with none share a "No actor" lane, shown last. Add a lane makes an empty one to move steps into.
- **Order.** Steps run left to right by the longest path from a start. A start is a step nothing leads to. A loop with no way in starts at its first step in the page's order. A link that leads back to an earlier step is a loop, drawn as a dashed arc.
- **Summary.** The view names the starts and the ends. It warns when there is more than one start.
- **Changing who does a step.** Drag a step to another lane, or focus it and press the up or down arrow. The actor changes, with Undo.
- **In words.** A table lists each step with its actor, its next steps (saying which loop back) and its status.
- Five more pictures of the same steps are in spec/61.

## Kanban of a page's notes

A page with a Kanban section shows that section (spec/06). On any other page, Kanban shows the page's own notes and to-dos in the same five columns.

- **Columns.** A to-do is in its stage. A note is in the column its `stage` property names.
- **Moving a card.** Drag it to another column, or use its arrows. Dragging a note back to the list takes it off the Kanban.
- **Not on the Kanban.** Notes with no stage wait beside the columns. Pressing one puts it in the first column.

## Table

A page with smart templates shows each one as a table (spec/48). On any other page, Table shows every note and to-do in rows, with Start, Due and a column for each field any of them has. Press a cell to edit it. New field adds a column.
