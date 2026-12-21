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
