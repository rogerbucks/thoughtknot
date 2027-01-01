---
title: 'Data: tables in a container or a note, and how they are changed'
status: concept agreed with Roger on 31 December 2026. The parts marked Proposed are open. Steps 1 to 5b are built. Steps 6 and 7, and the rest of 5b, are not
issue: '#3542, #3541, #3459, #3457, #3521, #3349'
scope: the two kinds of table, sets of linked tables, using them elsewhere, the requests that change them, history and storage
---

# Data: tables in a container or a note

A container or a note can hold tables and the links between them. The rest of the app reads that set as a data source, or
shows it inside a note. For when it ships, see the [roadmap](roadmap.md).

## Decisions

| Decision                                                                                                        | By                                |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| A container can hold tables and the relationships between them, as a data source or embedded. So can a note     | Roger                             |
| The user can easily make new tables, and so can an assistant                                                    | Roger                             |
| Tables, columns and rows are added and removed by requests that the app carries out, and each one is in History | Roger                             |
| The database part gets its own adversarial review, on the design and on the built change                        | Roger                             |
| An assistant never sends a database command                                                                     | Claude, as a safety rule          |
| A property is the same on a note and in a table. It is defined once, in the glossary of the workspace           | Roger                             |
| Everything marked _Proposed_ below                                                                              | Claude. Roger tries it in 🟠 TEST |

## Two kinds of table _(Proposed)_

|           | Note table                                     | Data table                                 |
| --------- | ---------------------------------------------- | ------------------------------------------ |
| A row is  | A note, with its own links, files and comments | Plain values                               |
| Good for  | Suppliers, jobs, decisions, risks              | Prices, bank lines, readings, lookup lists |
| Stored as | Notes in a note with the Table layout (#3346)  | A table of its own in the same vault       |

These names are for this page. On screen both are a **table**.

- **The app picks, not the user and not an assistant.** Add, Table makes a note table, as in #3541. A paste or import of more
  than 1,000 rows makes a data table. The same goes for a table that an assistant makes.
- **Both have the same actions on a row and the same kinds of column**, links to another table included.
- Comment or Attach on a plain row gives that row a note, in the same step of Undo. **The values stay in the row**, and the
  note reads them from there. Removing the row takes its note to the Bin, and both come back together. Emptying only the note
  from the Bin leaves the row as it is.
- **A note table that grows past 1,000 rows keeps working.** It offers the change once.
- **Changing over** a whole table says first what would be left out, such as comments. Links from other tables are changed to
  the new rows in the same step. It is one step of Undo. A data table of more than 1,000 rows can't become notes.

## A set of tables

- The set is whatever tables are placed in the container or note. There is no separate schema to set up or name.
- One table can be placed in several sets. It is one table, not copies. **Take out of this note** and **Delete everywhere**
  stay two different actions, as they are for notes.
- Two tables in one set can have the same name. The screen then shows a number after one of them. That number is only a
  label in that place, and no name is changed.
- A table is only linked to, placed in, shown in or read by something in the same vault. There can be several vaults, and
  nothing here counts on there being one. When the user tries to link across two, the app says why it can't.
- Where a table is shown without the ones it links to, linked names still show and open.

### Links between tables _(Proposed)_

- A link is a column of the kind **Row from another table**, such as Supplier in Prices. It holds the row's id and shows its
  name, so renaming a supplier changes nothing in Prices.
- Each table has one column that names its rows. It is the first one until the user picks another.
- Typing in a link cell searches the other table, and offers "Add Acme" when there is none. When two rows are called Acme,
  both are offered with what tells them apart.
- **Allow several** lets a cell have more than one link. The cell holds the list itself, each row once. A hidden third table
  was planned here. With the list in the cell, its history, Undo, Bin and export are those of any cell.
- Two who each add or remove a link in one cell at the same time both get their way, so there is nothing to ask.
- Making a text column a link matches names first, and shows how many match, how many don't and how many are unclear. The
  other way writes the names as text. Both are in History cell by cell. **Undoing either one also converts the cells that were filled
  since**, and logs them, so a row number never shows as a value.
- A link cell holds the table and the row, so a number never stands for a row of another table.
- Both kinds of table can link to both kinds. On a note, the link is a field of the same kind.
- The Map layout draws its lines from the link columns, so it can't disagree with the data. Links may go in a circle.
- Removing a row that others use says how many first. The cell then reads "Acme (in the Bin)", and is right again when the
  row is put back. Nothing else is ever removed along with it.

## Pasting and importing _(Proposed)_

- The table is made at once. One line says what was understood, with one way to fix it: "First row used as headings. Dates
  read as day/month. 4 values don't fit. **Change** · **Undo**".
- Dates and numbers are read by the user's region (#3465). It asks only when a value can be read in two ways and nothing in
  the column settles it.
- A value that fits is stored without a region: plain digits, and dates as `2026-04-03`. So it reads the same everywhere.
- Gaps are shown: "12 empty cells came from merged cells. **Fill down**". Where the clipboard doesn't tell, it only says that
  there are gaps.
- The pasted text is kept until the user closes that line, so **Change** reads it again from the start.
- A misfit is marked, and is never read as a number later without asking. Changing a text column to numbers or dates asks how
  to read them, and is in History cell by cell.
- Codes with a zero in front stay text. One odd value doesn't turn a column of numbers into text.
- A value that doesn't fit is kept as it was typed. A total says how many values it left out.
- When it looks like a table that is there, adding to that one is offered first.
- **A large paste arrives in parts, and shows only when all of it is in.** Until then it waits in a holding place. If it stops
  halfway, the user is asked to carry on or to drop it. Nothing of it counts in any total before that.

## Requests

Everything that changes a table is one of these. The screen, an import and an assistant all use the same list.

| Request                                          | Goes back by                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `create_table`                                   | Moving the table to the Bin                                                                  |
| `add_column`, `remove_column`, `put_back_column` | Hiding or showing the column                                                                 |
| `change_column`                                  | The earlier value of each setting that changed: name, kind, place, and each choice by itself |
| `add_rows`, `remove_rows`, `put_back_rows`       | Hiding or showing those rows                                                                 |
| `change_rows`                                    | The earlier value of each cell that changed                                                  |
| `note_for_row`                                   | Taking the note off the row                                                                  |

Removing a whole table uses the same Bin as any note.

- **All or nothing.** Everything in one call is saved, or none of it, and it is one step of Undo.
- **Sent twice counts once.** Each call has a `request_id`, which counts for that caller only. A repeat changes nothing, also
  when that change was undone since. It gets the counts and row numbers again, never values, and only for what the caller can
  read now. The same id with other content is refused.
- A later request in one call can use a table or column that an earlier one makes, by a short name given in the call.
- Rows show in the order they were added, until the user sorts them.
- **Removing hides.** The Bin lists "3 rows from Suppliers" and "Column Cost from Prices", each with **Put back**. Emptying it
  says what still uses them.
- **Changing a column's kind changes no value**, except to or from a link, and from text that has to be read in a region's way.
  One that doesn't fit is kept and shown as text, as fields do.
- When the name of a new column is taken by one that shows, the user is asked, and an assistant gets that column back.
- `add_rows` can name a column that has to be unique, such as a code. A row that is there already is then reported, not added
  again.

### Several at once

This is the rule of #3521, for cells.

| What happens                                | Result                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------- |
| Different cells, also of one row            | Both are saved                                                                          |
| The same cell, by the user and an assistant | The user's value stands, whichever came first. The assistant's is in History as a clash |
| The same cell, by two assistants            | The first one stands until the user picks. The second is in History as a clash          |
| The same cell, by the user on two devices   | The screen asks which to use                                                            |

- Each changed cell says which value it started from. That is checked inside the transaction, against the vault.
- A clash never stops the rest of the call. The answer lists each one with the value that is there.
- **The settings of a column follow the same four rules**, each setting and each choice by itself. So two who each add a
  choice both keep it.
- Each cell names its column by id and by the version of its kind. When that column can't be used any more, or its kind
  changed, the call is refused and says which one it named.
- **Removing says what it read.** An assistant can't remove a row or column that the user changed since. The answer lists it,
  and the rest is removed.
- **Typing in a row that was just removed loses nothing.** The screen keeps the words and offers **Put back**. An assistant's
  words for it are a clash.
- When the vault is busy, the answer is "Busy, try again", which is safe because of the `request_id`.

### Undo

- Undo changes only what that request changed. What someone changed since is found cell by cell.
- **When others built on it, the user is asked**, with the count: "60 cells you filled in go too." An assistant is refused.
  That goes for a table, column or rows that were added, and for cells.
- A row or column remembers which change removed it. Undoing another change never brings it back. Undoing a Put back restores
  that earlier mark, so the removal can be undone after it.
- An edit to a row that is in the Bin now is left out of the undo, and the count says so. The same goes for a column. An
  earlier name that is taken now gets a number.
- Undo knows only `batch` entries of drawings today. It learns these in step 1.
- When part of a change can't go back, because it was emptied from the Bin, Undo does the rest and says so.

### Assistants

- An assistant can send every request in the list, through one tool. It names tables and columns, and the app checks each
  request and does the work.
- **The tool waits until baselines (#3457) cover data tables.** What an assistant changes is then new until the user keeps it,
  and other notes and totals use the last kept values, and say so.
- The table says so where it happens: "Research assistant changed 400 rows. **Look** · **Keep all** · **Undo**", with a mark on
  each row that is not only a colour. It also says "2 not changed, because you had edited them".
- In an hour, one connection can remove 100 rows and 3 columns and blank 1,000 cells at most. The app counts this itself, so
  naming another job doesn't start it again. Only the user puts removed things back.
- Its name, reason and job are in each entry, as #3457 says.

#### What an assistant never learns

- **A table that it can't read does not exist for it.** It gets the same "not found" as for a wrong id, with no name and no
  count. The one exception is the line "Something is hidden here" in a text (#3459).
- **What it may see is worked out first.** Filters, sorting, groups, totals, counts, labels of links and formulas then run on
  only that. A link to a row that is hidden, removed or never there looks the same each time.
- It never sees removed rows or columns, in the table, in Undo or in any history. The log routes give an assistant nothing
  about data tables. One reader made for them comes with the tool.
- That goes for every answer: a taken name, a refused column, a repeated `request_id`, a similar table that is suggested. At
  a limit it only hears "Limit reached".
- Every route for data tables refuses an assistant from the first day. So does every older route and tool that could rename,
  change or remove a note of kind `dataset`. The tool opens them one at a time, each with a test.
- Restricted outside assistants get no access to data tables.
- Row numbers have gaps, so it can tell that something was removed, but not what. This is accepted.

## Using a set elsewhere

| Use         | What it does                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------- |
| Embedded    | The stored line of #3459, `[Shown here: table](tk:note/ID?as=table)`, with the table's own id |
| Data source | Any layout, chart or calculation reads rows from it, in the way #3349 and #3841 describe      |

- There is one way to read: a request with columns, filters, sort, groups, totals and a page. It is checked against the
  table's own columns and is never database code.
- Values are compared and added with the same code as fields, with exact decimals. The database's own number conversion is
  never used, because it reads `1,234.50` as 1.
- A place Follows or is Frozen by the rule in #3457.

### For analysis: what is there, and what is not

Read in the code on 1 January 2027. The parts that are missing come after Ship 4, in the order of the [roadmap](roadmap.md). They are
Claude's suggestions, except "Data from", full pivot tables, the waterfall chart, and the two engines, which Roger asked for or
agreed to.

| To             | There today, for a data table                                                               | Not there                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Find**       | Filters with all or any, sorting by up to five columns, rows under headings by the values of a column, search in all rows                          | Views with a name (#3851), one filter for a page, a filter for each place (#3841). Top 10, folding a group away (#3840) |
| **Calculate**  | Totals under a column: sum, average, middle, lowest, highest, counts                        | Formula columns, which notes have. Values from a linked table, this period against last, running totals (#3844)       |
| **Show**       | Board, calendar, schedule, pivot, and a chart with a bar for each row or group              | Weeks, quarters and years, lines over time, full pivots (#3840). Colour rules (#3579)               |
| **Understand** | Values that don't fit are marked, counted and left out of totals. A filter finds empty ones | A summary of each column, and a check for missing, doubled and odd values (#3845)                                     |
| **Trust**      | History of each change, a place Frozen with its date, and the rows behind a pivot number    | Where the data came from, and a single figure in a sentence (#3841)                                                   |
| **Ask**        | Nothing                                                                                     | A question in plain words that sets the controls. Private data only with an AI on this device (#3846)                 |
| **Take out**   | CSV with the rows that the filter leaves. A note as a picture or PDF                        | One chart as a picture, the numbers of a pivot as a file (#3840)                                                      |

Reshaping into a new table is #3842, a linked source is #3580, and an engine of the user's own is #3843.

## Properties and the glossary

Agreed by Roger on 1 January 2027, and not built. It comes after Ship 4 and before calculations (#3844), and needs a privacy review
before any code. The details are Claude's. All of them are in #3847.

A field on a note and a column in a table are the same thing: a **property**. Kinds of value, filters and totals are shared already.
Definitions are not: all notes share one list of fields, and each data table has columns of its own.

- **A definition is an entry in the glossary of the workspace.** It has a name, its meaning in plain words and, if wanted, other
  names, a kind, and choices, a currency or a unit. The glossary of today grows by these. There is no second one. It is a note
  with the Table layout, and each entry is a note.
- **A field or column links to an entry when the user says so.** Nothing is linked by its name alone. Until then it works as today.
- It keeps a copy of the definition, and can have a heading of its own, such as Previous supplier.
- **Changing an entry** first says where it is used, and is one step of Undo. No value is changed or converted. What doesn't fit
  is kept and marked.
- **Removing an entry** takes nothing away from a note or table. They go on with their copy, and say so.
- **Private and research each have their own entries.** An assistant may read research entries, and never learns that a data table
  uses one, by name, count or refusal. What it suggests waits in Review.
- Storage stays as it is, and no database update is expected.

**With it, the base of boards and KPIs** (agreed by Roger on 1 January 2027, #3885): Goal, Measure with a target, unit and period,
Owner or role, and Driver link. How each one is stored is not designed yet, so the line above about storage does not cover them.

## History

- **One request is one line**, such as "Added 4,120 rows to Prices", with who, when, why and the job. It opens the cells a
  page at a time.
- The change log (`revisions`) gets a small `batch` entry with the counts. What changed goes in a table of its own,
  `data_changes`, in parts of 1 MB at most. So Undo, tidying and lists never load the cells.

| Every change is made of | What is kept                                                                    |
| ----------------------- | ------------------------------------------------------------------------------- |
| Rows shown, rows hidden | The row numbers that really changed, as ranges, and what had hidden them before |
| Cells                   | Before and after                                                                |
| Columns                 | Before and after of each setting                                                |
| Note of a row           | Before and after                                                                |
| Clashes                 | The value that was not used, marked so. Going back skips it                     |

- Rows that were added need no copy of their values. **Any earlier state is worked out from now, going back.** Undo,
  baselines and "What's changed since" all use that one piece of code.
- Going back through a very long history shows its progress. A checkpoint is kept for every 50 MB of changes. It holds
  values, so it goes with the table and is cleaned when the Bin is emptied.
- Tidying never joins or drops these entries.
- **Emptying the Bin is where history ends for what was emptied.** The values go from the table and from `data_changes`,
  clashes included. What was removed after the user opened the Bin stays.
- **What a Frozen place or a baseline still shows is kept** when the Bin is emptied, and the Bin says how many. This is the rule
  that notes have today.
- A dated copy of a data table is a whole one, packed, with a fingerprint. An assistant that reads one doesn't get rows or
  columns that were removed since.

## How a data table is stored _(Proposed)_

The engine has a start on this, never used by a screen: a `datasets` list, and a real table named `ds_…` for each one.

- The table is a note of kind `dataset`, so its name, place, Bin, privacy and links work as for any note. Its row in
  `datasets` holds the columns. Its rows are in its `ds_…` table.
- **A database update is needed.** It only adds: `next_row_id` and `next_col` on `datasets`, the `data_changes` table, and a
  holding place for large pastes. An older app can still open the vault, but no longer exports or imports it, so it can't
  lose what it doesn't know. The upgrade makes its usual copy first.
- `data_changes` belongs to its row in `datasets` and goes with it (`ON DELETE CASCADE`). So an older app
  that empties the Bin leaves nothing behind.
- **Numbers are never used again**, for rows and for columns. The two counters only go up, and are exported.
  They start above the highest number in the table and in its history.
- **One function makes every table and column name for a command**, and accepts only `ds_…` and `c_1`, `c_2` and so on. It is
  used on every read, write and import. What anyone types is only ever a value. Import also checks the column names of every
  other table in the file.
- Each row has a `rev`, `note_id`, and `hidden_by`, the change that removed it. Columns have the same mark in `columns_json`.
- There is an index on the rows that show and on each link column, and `data_changes` has one by table.
- Every value is stored as text: exact digits, a plain date, or as typed when it doesn't fit. Empty text and no value are
  different.
- **Columns are never dropped.** Dropping one locks the vault for seconds. Emptying first marks all
  that goes, in one transaction, and from then on it can't come back. Then it blanks the values, the name and the choices, and
  cleans `data_changes`, in small steps that carry on after a restart. Each step wipes what it frees, as emptying does today.
  A backup or export finishes this first.
- `note_id` never stops an older app from emptying that note.
- `ds_…` tables from before are rebuilt in this form, each in one transaction and before anything is read from or written to it. The same
  happens to those in an older export.
- A new table, its note and its place are one transaction.

### Export and import

- Written, checked and read line by line, because the log can be larger than memory.
- Rows go with their `rev` and `hidden_by`, columns keep their own numbers, and empty text stays apart from no value.
- A spreadsheet export marks text that starts with `=`, `+`, `-` or `@` as text, headings too. The full export doesn't.

### Limits

| What                            | Limit                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------- |
| Cells in a table                | 5 million: 200,000 rows of 25 columns                                            |
| Rows in a table                 | 200,000, with those in the Bin. Emptied ones don't count                         |
| Size of a table                 | 100 MB, so that a paste or its Undo never locks the vault for long               |
| Columns                         | 128 that show, and 500 ever made                                                 |
| One cell                        | 10,000 characters                                                                |
| One call                        | 5,000 rows and 2 MB. A larger paste goes through the holding place               |
| Cells changed in one step       | 1 million, and 25 MB before and after, because each is kept twice in the history |
| Data tables in a vault          | 500                                                                              |
| Made by one connection in a day | 10 tables and 50,000 rows                                                        |

At a limit, the app tells the user what fits before anything is saved, and never cuts a value short. When rows in the Bin are
what fills it: "20,000 removed rows still count. **Remove them for good** to make room." That is for this table only, and asks first.

Reading goes on from the last row that was seen, not by counting from the start. A read that takes over five seconds stops and
says so.

## On a phone, and read aloud

- A phone shows the name and two columns. A row opens as a list of its values.
- Headings, and the place in the table such as "row 40 of 4,120", are read aloud. It works at 200% text size.

## Order of work

Steps 1 to 5b are in `main` since 1 January 2027, except what "How step 5b is built" names as not built. Steps 6 and 7 are to do.

| Step | What                                                                                                | Seen by the user |
| ---- | --------------------------------------------------------------------------------------------------- | ---------------- |
| 1    | The database update, the requests, history, Undo, the holding place, and export and import          | No               |
| 2    | The Bin for rows and columns, reading with filters and totals, and the routes, closed to assistants | No               |
| 3    | A data table on screen, in a note and in a container, with paste and import                         | Yes              |
| 3b   | A row that becomes a note (`note_for_row`)                                                          | Yes              |
| 4    | Link columns, and the Map of a set                                                                  | Yes              |
| 4b   | Several links in one cell                                                                           | Yes              |
| 4c   | A link as a field of a note                                                                         | Yes              |
| 5a   | Follows and Frozen, with dated copies                                                               | Yes              |
| 5b   | As a source for layouts, such as a chart or a board                                                 | Yes              |
| 6    | The assistant's tool with its limits per hour and per day, after its privacy review                 | Yes              |
| 7    | Changing over a whole table                                                                         | Yes              |

Each screen comes to the browser and the Antigravity app together.

### How step 1 is built

- `src/core-data-requests.mjs` takes a call and is the only way in. `core-data-work.mjs` is the only code that changes a
  table, and it writes the history with it. `core-data-log.mjs` lists what a part of `data_changes` holds.
- An entry in the log is named after who sent the call and its `request_id`, so a repeat is found without a list of its own.
  Its answer is kept in `data_changes` without values.
- `hidden_by` is the number of the entry in the change log that removed the row or column.
- A column that was removed still counts for the size of the table, as rows in the Bin do, until it is emptied.
- An export has one file of lines for each data table, `datasets/ds_….jsonl`, because a file with commas can't tell empty text
  from no value. Older exports with commas are still read.
- A paste in the holding place belongs to who sent it, not to a table, so making a table and filling it is one step of Undo.
  It is listed and dropped by its id. A paste that was used leaves one row, so a part that comes late is not kept. The
  user sees and drops the pastes of all their devices. Emptying the Bin clears those that nobody has touched for a day.
- A call that changed nothing is in the log, so that its repeat is known, but it is no step of Undo.
- A cell of a choice column holds the id of the choice, so the choice can be renamed. The app makes the ids, so a typed word
  is only ever a name. A choice that was removed keeps its name, and readers get that name.
- An assistant's Undo is refused once someone else has changed the same thing, and so is one from the app window.
- Undo compares the state before and after the whole call. What is agreed to is asked again if the table changed since.
- Checkpoints are not written yet. Going back over 2,000 changes takes under a tenth of a second.

### How step 2 is built

- **Assistants see no data tables at all.** `src/leave-out-views.mjs` leaves them out in the database, for every tool and
  route, so an answer is the same with or without tables. A test compares them all. The routes start with `/data`, which is
  not in the list of what assistants can reach, and they refuse an assistant inside too. The user's window in Antigravity
  gets in.
- `src/core-data-read.mjs` reads: filters, order, groups, totals and pages, with the same rules as fields in notes. It keeps the
  last few orders, so the next page of 200,000 rows takes a thousandth of a second. A question that takes over 5 seconds stops.
- `src/core-data-empty.mjs` marks all that goes in one transaction, and from then on neither Put back nor Undo brings it back.
  `src/core-data-clean.mjs` then clears the table and its history in short steps, with a pause in between. What is left to do is
  kept with the vault, so it carries on after a restart. A backup or an export finishes it first. The app's own
  connection does this, also when the call came over one where data tables can't be touched.
- Whole tables with over 5,000 rows or 1 MB between them go the same way, and their notes go last.
- A table in which something was removed after the user opened the Bin, or that was put back since, is left for the next time.
- A damaged table is set aside, so that it holds up no other, and is tried again when the Bin is next emptied.
- When an assistant deletes a note that holds a data table, the table moves up or loses its link as it does for the user, and
  the answer says nothing of it. Two small hints stay: the place of a new item in a list can skip a number, and calls take
  somewhat longer.
- Undo of a change to rows that were emptied since puts back the others, and says how many could not come back.

### How step 3 is built

- `web/data-table*.js` draw a data table. All places that show one share what `data-table-model.js` has of it: pages of 100
  rows, read as they come in sight. Sorting, filters and totals are asked of the server, and kept with the table as for any note.
- A paste or a file of more than 1,000 rows becomes a data table. The app shows what it understood before it makes the
  table: headings or not, and the order of day and month. Change, beside Undo, opens the same choices afterwards.
- `web/data-table-big.js` sends more than one call takes through the holding place. Only the last call is a step of Undo.
- What is typed in a cell stays there when it can't be saved, or when it clashes, and the cell says so.
- An action on rows uses the rows that the user sees, by their numbers and values. Rows that are not on the screen are read
  first, and when the table is another one by then, nothing is done and the app says so.
- What is typed in a cell is saved when its row leaves the screen. What was typed in a row that is gone stays above the table
  until the user puts the row back with it, or lets it go.
- A column of dates is read one way for the whole column. Its own values settle the order: a day over 12, or a year that
  can't be a day. A column that doesn't tell follows the others in the file, and the user can choose. Where the year comes
  first, two-digit years can be first or last. The app says how it read them.
- One code such as 0412 anywhere in a column
  makes it text.
- Copied words that look like a formula get a mark for other programs. In this app they are pasted as they were.
- On a narrow screen, Columns in the bar lists all columns with their totals.
- Search in a note only sees what is on the screen. It says so, and offers to look in all rows and columns, as the values show
  and as they are stored. That is not a filter: the user's own filter stays, and "Show all rows again" ends it.
- When a message or button goes, the focus goes to the table, the row or the search. A message stays while the focus is in it.
- When another vault is opened, the rows are let go. Only words that are not saved stay, with the table they belong to.
- Words in a cell that are not saved yet are kept in the browser too, sealed, as with any other typing. When the app opens again,
  what was on its way is saved by itself, and what was refused or still being typed is back in its cell with the reason.
- Enter in the last row stays in that cell. Typing or pasting there then changes nothing and says so, until Enter opens the cell
  again, so that a fast typist can't replace what was just saved.
- A call that changed nothing is not in the History and offers no Undo.
- `GET /history/tables` gives the first 30 cells of a step for each table, for History. Only the user can ask.
- A choice in words, from when the column was text, gets its id when that choice is renamed, and not before, so that adding a
  choice changes no cell. Rows in the Bin keep the words.
- "Save the table as a file" has the rows that the filter leaves. "Save a copy of everything" has all of them.
- Not there yet: "Fill down" for merged cells, adding to a table that looks the same, an empty data
  table on purpose. On a wide screen, the zoom box can cover the
  start of a totals row until the note is scrolled.
- Known and small: words such as `'@home' and more` from another program lose their first quote. A phone number that starts
  with + gets a mark in other programs. Two devices that move the same choice are asked to choose between two equal names.

### How step 3b is built

- `src/core-data-notes.mjs` has the note of a row: a note of kind `row_note`, with the title that the row had. The panel of the
  row makes it and opens it. The note shows the values of the row, which it reads from the table each time.
- Asked twice, `note_for_row` gives the note that is there. When that note is in the Bin, the row gets a new one.
- A row that goes takes its note along. The note goes to the Bin as any note does, with its comments, drawings and places, by an
  entry `delete/<note>/row/…` that is a part of the change of the row. What brings the row back brings the note back by
  `putback/<note>/row/…`: Undo, Put back, or a table that comes back. History and Undo show only the change of the row. A note
  that the user deleted by itself stays in the Bin.
- The Bin lists the row, by name, "with a note", and not the note itself. Emptying removes both. A note of a removed row that a
  Frozen place shows stays, and so do items that were in the note.
- Undo of making the note, of adding the row or of putting it back asks first when the note was written in, or got a comment,
  since. What was agreed to covers only what the user was told about.
- When a note of what goes is also in another note, or is shown in the words of one, the app asks before it removes the rows
  or the table, with the name of the note and the place.
- The note of a row can't become a group, because it would then show without its row, and to assistants too.
- Assistants see no such note, as they see no data tables. The boundary tests look for the words, the ids and the log entries.
- Known and small:
  - The note keeps its title when the name in the row changes, also after the column of that name was emptied from the Bin.
  - Removing 1,000 rows that each have a note takes about two seconds, and nothing else can save meanwhile.
  - When a row has had two notes, Redo can take the first one to the Bin without asking. Undo of making a note doesn't ask when
    the row is in the Bin already, and the row then comes back without it. The words are in the Bin both times.
  - Where the note is shown elsewhere, its card doesn't say that it is of a row. "A row of …" opens the table, not the row.
  - An assistant that links two notes in a circle by way of a hidden note of a row is refused, which tells that a connection is
    there. The name of a field that only a removed note of a row used stays in the list of fields.

### How step 4 is built

- `src/core-data-links.mjs` has the rules, and `src/core-data-links-read.mjs` answers what the screen asks. A link column keeps the table that it points to in its settings, and a cell keeps
  `tk-row:<table>:<row number>`. Readers get those with a list of the names, so a renamed row changes no cell.
- In a request the table that is pointed to is `to_table`, because `table` is the one that changes. The column that names the
  rows is the first that shows, until the user picks another one.
- Words that name exactly one row become a link, whether they are typed, pasted or there before. Words that name no row, or
  more than one, stay as they are and are marked.
- A change to or from a link is logged for each cell, and Undo converts the cells that were filled since. Rows in the Bin
  change along, so they are right when they come back.
- No row gets its name from itself. Where a link would do that, in the column that names the rows, the words stay, and a
  row that is picked is refused.
- Undo never puts a link to a row that was removed for good in the place of words. It puts each other value back exactly, and
  asks before a row or table goes that cells came to point to since.
- `web/data-table-pick.js` is the box to pick a row in. A row that it adds to the other table is in the same step as
  the link, so one Undo takes back both. When two rows have the same name, none is chosen until the user does.
- Typing in a cell that has a link is looking for another row. Without a pick the link stays, unless the words name exactly
  one row. Escape leaves it as it was.
- When rows come, go or get another name, the other tables on the screen that link to them are read again.
- The panel of a row lists the rows that point to it. The app says how many do before it removes a row or a table.
- `web/data-table-map.js` gives each link column as a line to the Canvas, the Mind map, the Network and the other layouts that
  read links. A line says which column it stands for, and in how many cells. No link between notes is stored for it.
- The options of a note can name a table, such as where its line goes. An assistant gets them without it,
  and what it doesn't see is kept when it saves them (`src/leave-out-options.mjs`). The history of the options then has a
  gap, and a group that it saves with an odd value reads back empty.
- No update of the vault. An index for each link column is made when the column is.
- Known and small:
  - Names and their parents pasted together in a table that points to itself are not matched to each other. Doing the parents
    after the names does it.
  - The number of cells on a line is from when the note was opened.
  - Links can still name each other in a circle when the first column goes or moves, or by an Undo out of order. Those rows
    show their number until one of them gets another value. The links themselves are kept.
  - A link to a row without a name leaves its code in a cell that became text, once that table is removed for good.
    When the column links to another table instead, that link stays as it was.
  - A hidden id inside a list of rules in the options goes when an assistant saves that list. An id that is one plain word,
    from an import, stays in the options after its record is removed for good.
  - Undo of a change from links to words also links words that got a row of that name since.
  - Redo of one call that makes a table and links to it misses a word that was typed in between.
  - A row with the same name as another says what tells it apart in the list and in the panel, not in the cell.

### How step 4b is built

- `several` is a setting of a link column. In the cell each link has a line of its own, and words that name no row come after
  them, marked as before.
- Turning it on makes links of the words that are there. The whole is looked up first, so a name with a comma in it stays one
  name. Then each line is looked at by itself. It is split at `;`, or at commas when there is none. It becomes links only
  when every name in it has a row, or else it stays exactly as it was typed.
- Turning it off changes no cell. One that has several keeps them, and its box still shows them all. So does one that several
  links are pasted into, because nothing that is pasted should go missing.
- As text, or in a file, the names have commas between them, or `;` when one of them has a comma. As text it is a line for each
  when one of them has a `;`.
- The box only looks for the next one. Leaving it puts in what is the name of one row, and says so when it isn't. Only in an
  empty cell do such words stay.
- In the box, those that are in the cell come first with a check mark, and pressing one takes it out. Enter puts one in and
  waits for the next. Enter with nothing picked, Tab, or leaving saves. It is one step of Undo.
- What each of two added is there, and what each removed is not. That holds for the user on two devices, and for the user and an
  assistant.
- Undo leaves out only the links to rows that were removed for good. In a cell that is empty now they come back, and say so.
- `web/row-links.js` reads and makes such a cell, for the screen and the server.
- No update of the vault.
- Known and small: a cell holds about 200 links at most. One without a name becomes its number, such as `#5`, when the column
  becomes text. A change to text that would make a cell too long is refused. A row that is named by its links shows the first
  ten names, and 300 characters, also where links to it become text. In the panel of a row the list can lie over the button
  that closes the panel, and at 200% text the panel can lie over a message. Sorting and filtering go by the names as they stand in the cell.

### How step 4c is built

- Such a field is not a value in the note. Each row it links to is a relationship from the note to that row, of the kind
  `row_link`, with the id of the field. The field is a relationship from the table to itself, of the kind `link_field`, and holds the
  name. So another name is one change for all notes, whatever is in the Bin, and Undo takes back that one change.
- That is on purpose. The fields of a note go to assistants, exports, copies and searches in about 50 places, and each would have
  needed a rule to leave this one out. Relationships that end at a data table are already hidden from every assistant, with
  their history. The note's own version, check mark and baselines stay as they are.
- `link_note` puts rows in and takes them out, for one note and one field. `rename_note_links` gives the field another name on
  every note. Only the user can send them, and nothing else can write
  these two kinds of relationship. What each of two devices added is there, and what each removed is not.
- **+ Field** offers **Link to a data table**, and the fields of this kind that other notes have. The field stands after the
  others, and a press opens a panel to pick rows, go to one, rename the field, or take it off the note. A field without a row
  is not kept.
- The panel of a row lists the notes that link to it. Removing a row or a table says how many notes do, each once, and the
  Bin counts the links. The Map draws one
  line for each field.
- Removing a row for good keeps the link, which then says that the row was removed. Undo leaves out only the links to such rows,
  and says how many. A name goes back only while no other field has it.
  A field that no note shows now gives way to a new one of its name, and becomes `Owner 2`. A name goes for good with its last
  link, when the Bin is emptied.
- What is picked while the last choice is on its way goes after it. Only what the user put in and took out is sent, so it
  makes no difference what the panel showed then. While nothing answers it waits on the page, and is sent when the app answers
  again. A page that is closed before that loses it, and the message says to keep it open.
- No two fields have one name, whichever table they link to. When an assistant makes an ordinary field with such a name it gets it,
  because a refusal would tell that there is a data table. A field whose table is in the Bin keeps its name, so two can be the
  same once that table is put back.
- These relationships are not in the list of links that Review, the map and the page's own copy read. There is nothing to check.
- No update of the vault.
- Known: the field is not a column in a table of notes, and can't be sorted, filtered, grouped or used in a formula. A baseline
  does not hold it. A copy of a note in another workspace doesn't have it. A field holds 200 rows at most.

### How step 5a is built

- **A Frozen place holds a dated copy of the whole table**, not a point in its history: the rows and columns that showed, the
  choices, and what each link said. `src/core-data-copies.mjs` makes, reads and compares them. The plan was a point in the
  history. Then emptying the Bin would have to know what each place needs, and an older app would take it away.
- So this needs no update of the vault, and an older app that empties the Bin leaves a copy as it is. A table of 100,000 rows of
  10 columns takes about 4 MB and a third of a second. Packing is done before the vault is held.
- A copy is kept in `data_changes` as a checkpoint with a number below zero, so the history, Undo and the sizes take no notice
  of it. It is exported, and goes with its table. Two copies of a table that is the same are kept once.
- It is read by the same code as the table of now, so it can be searched, sorted, filtered and added up. The sort, filter
  and totals are those of then. Nothing in it can be changed, and saving it as a file saves what it shows.
- **What changed?** says how many rows were added or removed, how many values changed with the first eight, and which columns.
  Up to 5,000 rows, a change that was undone counts as none, and another name for a linked row counts as one. A longer table
  goes by its last change.
- **Emptying the Bin removes each copy that no note names any more**, also one in an older version of a note. Undo of taking out
  such a place then says that the copy is gone. What was made, taken out or replaced in the last ten minutes stays, because a
  place is frozen first and named in the note after that. The change log tells when a copy was last named.
- Only an emptying removes them, and its question says how many go. Looking in the Bin removes nothing.
- The Bin says when copies keep something that goes, such as the name of a linked row, and when copies go with their table.
- A copy is checked against its fingerprint when it is read. One that is damaged counts as gone, and holds up nothing else.
- A place that Follows shows the table as it is. Only the user can change a data table until step 6, and the user's own changes
  count at once.
- Known: a copy doesn't hold the notes of rows. A table that is an item in a frozen note isn't held. A copy of a note in
  another workspace loses the place, as it does the table.

### How step 5b is built

- **A data table in the words of a note can show as a table, a board, a calendar, a schedule, a pivot or a chart.** The line names
  it, such as `?as=board`, and the menu of the place offers all six. `web/data-table-views.js` draws the five that are new.
- **The layouts of notes draw them.** The rows are made into items of a small screen of their own, with the columns as its
  fields, and the code for notes draws that. So a view of a table and one of notes look and count the same.
- A row is no note, so it can't be chosen or linked there. Pressing one opens the panel that its number in the table
  opens, and a change in it is a normal request with its own line in the history.
- The choices (lanes, dates, what a pivot adds up, which number the bars show) stand above the view. They are kept in the
  options of the table, as its sort and filter are, so each place of the table has the same. A Frozen place keeps those of
  its day.
- The server sorts and filters. A board and a schedule draw the first 500 rows, and a chart the first 100, and say so. The lanes of such
  a board have no count or sum. A pivot
  and a calendar need all rows: up to 20,000, and above that they say that the table needs a filter.
- A view reads the rows apart from the table itself (`isWhole` in `web/data-table-model.js`), and each reads again when a
  change is made in the other (`twinsToo`). Values that wait to be saved are one list for both.
- **A row is dragged to another lane of a board, or to another day of a calendar or a schedule.** The gesture is that of notes
  (`web/note-screen-drag.js`), and `web/data-table-drag.js` says what letting go does. It is one request and one step of Undo.
  Where a second column says when it ends, that date goes along. A cell that has changed since, or that holds a value
  that waits to be saved, is left alone and the user is told. The panel of the row does the same without dragging.
- **A chart can have a bar for each group,** such as the sum for each bed. "A bar for" above the chart picks the column, a date
  also by month, and "Work out" how its number is made, or how many rows there are. `web/data-table-bars.js` asks the server for the groups with their
  totals, so they cover all rows that the filter leaves. Dates, choices and numbers keep their own order, and words stand from the
  largest to the smallest. 100 groups show. The choice is kept as `by` and `how` in `measures`.
- **Not built:** these views on the page of the table itself; pressing the bar of a group to see its rows; a pivot over more than
  20,000 rows, which the server could add up; rows of a table in a formula of a note.
- Known: in a pivot, two linked rows with the same name count as one group.
- Traps: nothing drawn for a row may keep `data-node-id`, or the screen takes it for a note. What a link says is changed into
  plain words before the layouts see it. A new option that a view keeps must be named in `optionsOf` in
  `src/baseline-places.mjs`, or a Frozen place loses it.

### How sorting by several columns and grouping are built

- One panel, "Sort and group", has the same choices as those of a table of notes. `sortRules` and `groupRules` draw both, and
  `web/data-table-order.js` saves what is chosen with the options of the table.
- The server sorts, makes the groups and adds each one up, and says at which row a group starts. `web/data-table-groups.js` works out
  which line of the table is a heading and which is a row. A heading is as high as a row, so a long table still draws only
  what is in sight.
- A row stays where it is while the user types in the column that it is grouped by. It moves once the user leaves the table.
- The groups go the other way when the table is sorted downwards by the same column first. What is empty always comes last.
- The keys go from row to row. A screen reader hears the name of a group when the user comes to another group.
- A Frozen place keeps the group too. A board and a chart have lanes and bars of their own, so the group doesn't count there.
- Not built: folding a group away. A column with more than 1,000 different values can't be a group, and the table says so.

### Notes for the build

From the reviewers, for the step that each belongs to.

- A choice whose renaming is undone after it was removed can show its earlier name in the history. This is rare.
- Step 6: when an assistant undoes adding a row, it isn't told of links from notes to that row. Now it is told how many.
- Step 6: while an assistant's change waits for the user, other places show the table without it. Emptying the Bin then keeps
  what those places show.
- An assistant that removes what another assistant changed is told so.
- A unique column is checked by `change_rows` and `put_back_rows` too.
- Changing over a table is one entry for all notes of its rows.
- What the user saw in the Bin is compared with the last time a row was hidden, not with an earlier mark.
- When a column goes or changes kind while someone types in it, the words stay on the screen.
- **Change** after a paste keeps, or asks about, cells that were edited since. The kept pasted text is cleaned when the Bin is
  emptied or rows are removed for good.
- Changing over also changes links in rows and notes that are in the Bin.

## Reviews

Separate reviewers try to break the database part twice: the design before the code is written, and the built change before
it merges. They cover database design, data safety, privacy and security, history and undo, several people and assistants at
once, speed and size, and everyday use. Serious findings are fixed and checked again. This is on top of the review of the
ship.

## Done when

- The user makes a data table from a paste of 10,000 rows, and one Undo takes it back.
- A paste that stops halfway leaves nothing in the table, and a call that is sent twice counts once.
- A removed row or column comes back with its values, also after other changes and from the Bin.
- Every request shows in History with who and when, and an earlier state can be worked out exactly.
- Two changes at the same time never lose either, and the user's value stands.
- Undo by one never takes the work of another without asking.
- Export and import give back the same rows, removed ones and history included, also with a log larger than memory.
- An older app opens the upgraded vault, and refuses to export it.
- Tests show that a private or removed table, row or column never reaches an assistant, by name, count, filter, link, history
  or refusal.
- A made-up import file with a false column name is refused.
- Emptying the Bin leaves none of the removed values in the vault, except what a Frozen place or a baseline still shows, and never locks it for more than half a second.
- The same with an older app that empties the Bin of the upgraded vault.
- An amount or date pasted in German or Australian style gives the same total everywhere.
- A table made with Add and one made from a paste can both link to another table.
- Each screen works on a phone, at 200% text size and with a screen reader.
- A table of 100,000 rows of 10 columns opens in under one second.
