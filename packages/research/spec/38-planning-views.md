---
covers: "Start and due dates on elements and to-dos, and the planning views: Timeline, Project plan, Matrix, Decision table and Workflow, each shown only when the data fits."
---

# Dates and planning views

Research has a schedule as well as a structure. Dates say when something starts and when it is due. The planning views draw the same elements as a timeline or a project plan. A person sees order, overlap and slippage at a glance. They are views only: every change they make is an ordinary edit of the element, with Undo.

## Dates

- **Start and due.** Items, notes and to-dos may carry `start` and `due`, each a calendar date written as year-month-day (ISO 8601). Both are optional. A start after the due date is refused, in the form and in every view.
- **Where they are set.** The item form and the to-do form have Start and Due boxes. Every planning view has a Dates action on each row. To-dos keep their free-text When as well, for words such as "before the review".
- **Overdue in words.** A thing whose due date has passed and that is not done shows **Overdue**. One due within 7 days shows **Due soon**. Colour is never the only sign. Done means a status or stage of done, complete or closed, or 100 percent done.

## Values by role

A view asks for a value by its role, not by a field name, so each workspace can keep its own fields. The value is read from the first place that has it:

1. The element's own field: `start` for start, `due` for end.
2. A typed field of the element's kind with that role (spec/02, typed fields), such as a plan field set's Start and End.
3. A property with a matching name, ignoring case. The names are: start or begin; due, end or deadline; date or when; duration or days. Then milestone; percent or progress; depends on or after. Then actor, lane or role; next or then; order or step.

An end may also come from a start and a duration in days. It is worked out, never saved.

A change made in a view is written back to the place the value came from. So a property date stays a property, and a typed field stays that field. A change to several values is one change with one Undo. No view ever marks anything official (spec/01, principle 2).

## Where the views appear

- **On a page.** The page's view switch lists Whiteboard, Outline, Slides and Graph. It then lists each planning view that the page's content supports, and no other. A page's content is what its containers hold, on the page and its sub-pages, plus the to-dos attached to those pages.
- **In the new interface.** On a computer, the top bar shows the first three views, and a More views list holds the rest. On a phone, the menu lists every view that fits, each with its icon.
- **For to-dos.** The workspace's to-do list can show as a List, a Timeline or a Project plan, again only when the to-dos support it.
- **Settings per view.** Choices such as lanes, scale and sort are kept per page and view. Until the page model's view recipes arrive (spec/36), they are kept per person in this browser.

## Timeline

- **What it shows.** Things with a date, along one date axis. A thing with a start and a due date is a bar. A thing with one date is a dot. Labels name the thing and say Overdue or Due soon.
- **Fit.** At least two things with a date.
- **Lanes.** By kind (the default), owner or status, or one lane. Within a lane, marks that would overlap move to a row of their own.
- **Scale.** Fit (the default), weeks, months or quarters. Month starts are labelled, and so is today's date when it is in range.
- **Moving dates.** Drag a mark sideways to move all its dates by whole days. Focus a mark and press the left or right arrow to move it a day, or with Alt a week. Shift and an arrow move only the due date. Enter, or a click without a drag, opens the Dates dialog. Focus stays on the mark after the redraw.
- **In words.** A table under the picture lists the same things in date order: when, what, kind, owner and status.

## Project plan

- **What it shows.** One row per thing with a start and an end. The bar runs from the start to the end of the due day and fills to its percent done. A milestone with one date is a diamond.
- **Fit.** At least one thing with a start and a due date, or a start and a duration.
- **Dependencies.** A depends-on value names another thing by its title or reference, or a "depends on" relationship links two items. Each is drawn as an arrow from the end of the first to the start of the second. When the second starts before the first ends, the arrow is dashed, and the Check column says "Starts before … ends".
- **Moving dates.** As on the timeline. Dragging the right end of a bar changes only the due date. A duration-only end is not dragged; its row says the end comes from the duration.
- **Controls.** Scale, sort by start date or by order number, and Show done.
- **In words.** A table lists each task with start, due, days, percent done, status, owner, what it depends on and the Check column.

## Matrix

The matrix has two forms. The view offers each one the data supports, and a switch between them.

- **2 × 2.** Things placed by two of their values, one across and one up, with a dashed line at the middle of each axis. Each axis is a field the things share whose values can be ordered. That means numbers, percent, yes or no, and words such as low, medium and high. It also means a choice field's values, in their listed order. It fits when two such fields vary across at least two things.
- **Quarters.** Each quarter can be given a name, such as "Quick wins". A table under the picture lists each thing, its two values and its quarter.
- **Swap.** One press swaps what is across with what is up. The quarter names turn with it. Picking the field the other axis shows swaps the two as well.
- **Choosing the axes.** A pair that no thing has both of would show nothing, so the picker says so beside the field. When such a pair is chosen, the view offers pairs that do show something. A chosen axis stays when every value on it becomes the same. When its last value goes, the view says which other field it shows.
- **Moving a thing.** Drag a dot, or focus it and use the arrow keys. A drag changes only the axis it clearly moved along, so a small slip changes nothing. The new values show during the drag. Escape cancels it. Each move is one change with Undo. A value keeps its kind. A word snaps to the nearest word its kind offers, whole numbers stay whole, and yes or no stays yes or no.
- **Typing a value.** Select a dot, or press Enter on it, to type its two values.
- **Things at one spot.** They share one dot that shows how many there are. Select it to list them by name.
- **Nothing goes missing.** Every thing on the page is either on the matrix or named in the list under it. The list has first the things with no value yet, and selecting one sets it. Then come the kinds that don't have that field at all.
### Comparison grid

- **What it shows.** Things of one kind side by side, one column each, with a row per field they share. It fits when two things of one kind share two fields. A ≠ marks a value that differs from the most common one in its row. "Only rows that differ" hides rows where every value is the same. Select a cell to edit that value, with Undo. A wide grid draws more columns as it is scrolled sideways.
- **What it leaves out.** Properties that other views read as structure: conditions and outcomes, next steps and dependencies. A built-in field that holds the same value everywhere, such as the default impact, is left out too.

## Decision table

- **Rules.** A rule is any thing with properties named "if <input>" or "when <input>", its conditions, and "then <output>", its outcomes. Rules are listed in order number order, then by title. It fits when there are at least two rules.
- **Conditions.** A condition is a value, a list of values ("a, b"), or "not a". Empty or "-" matches anything.
- **The table.** One column per input on the left and one per output on the right. This follows the decision tables of OMG's Decision Model and Notation (DMN). Select a cell to edit it. The change is written to that property, with Undo.
- **Hit policy.** Unique, the default, means each case should meet exactly one rule. First means the first rule that matches wins.
- **Checks.** The view builds every case from the values the conditions name, up to 400 cases. It lists every case no rule covers. With more than 400 cases, it says it checked 400 of them. Under Unique, it also names each pair of rules that both match a case and give different outcomes.
- **Try a case.** Pick a value for each input, and the view names the rule the case meets and its outcomes, and marks the rule's row.

## Workflow

- **Steps.** A step is a thing that names its next step, or is named as one. The next step comes from a "next", "then" or "next step" property naming another thing by title, name or reference. A "next", "then", "leads to" or "followed by" relationship works too. It fits when there is at least one such link.
- **Lanes.** One lane per actor, from an "actor", "lane" or "role" property. Steps with none share a "No actor" lane, shown last.
- **Order.** Steps run left to right by the longest path from a start. A start is a step nothing leads to. A loop with no way in starts at its first step in the page's order. A link that leads back to an earlier step is a loop, drawn as a dashed arc.
- **Summary.** The view names the starts and the ends. It warns when there is more than one start.
- **Changing who does a step.** Drag a step to another lane, or focus it and press the up or down arrow. The actor changes, with Undo.
- **In words.** A table lists each step with its actor, its next steps (saying which loop back) and its status.
