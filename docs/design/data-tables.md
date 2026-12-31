---
title: 'Data: tables in a container or a note, and how they are changed'
status: concept agreed with Roger on 31 December 2026. The parts marked Proposed are open. Not built
issue: '#3542, #3541, #3459, #3457, #3349'
scope: the two kinds of table, sets of linked tables, using them elsewhere, the requests that change them, and history
---

# Data: tables in a container or a note

A container or a note can hold tables and the links between them. The rest of the app reads that set as a data source, or
shows it inside a note. For when it ships, see the [roadmap](roadmap.md).

## Decisions

| Decision                                                                                                        | By                                   |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| A container can hold tables and the relationships between them, as a data source or embedded. So can a note     | Roger                                |
| The user can easily make new tables, and so can an assistant                                                    | Roger                                |
| Tables, columns and rows are added and removed by requests that the app carries out, and each one is in History | Roger                                |
| An assistant never sends a database command                                                                     | Claude, as a safety rule             |
| Everything marked _Proposed_ below                                                                              | Claude. Roger tries it in 🟠 TEST |

## Two kinds of table _(Proposed)_

|                | Note table                                        | Data table                                    |
| -------------- | ------------------------------------------------- | --------------------------------------------- |
| A row is       | A note, with its own links, files and comments    | Plain values                                  |
| Good for       | Suppliers, jobs, decisions, risks                 | Prices, bank lines, readings, lookup lists    |
| Size           | Up to about 1,000 rows                            | Up to 200,000 rows                            |
| Stored as      | Notes in a note with the Table layout (#3346)     | A table of its own in the same vault          |
| History        | One entry for each row                            | One entry for each request                    |

**Which one the app picks.** The user is never asked. Add, Table makes a note table, as in #3541. Pasting or importing more
than 1,000 rows makes a data table. An assistant asks for one or the other, and is told this same rule.

**Changing over.** "Make this row a note" and "Turn the rows into notes" (1,000 at most) go one way, and "Turn into a data
table" the other. The second says first what would be left out, such as comments. Both are one step of Undo.

## A set of tables

- The set is whatever tables are placed in the container or note. There is no separate schema to set up or name.
- One table can be placed in several sets. It is one table, not copies.
- Names need to be different only inside one set. The app adds a number when two are the same.
- A table and everything linked to it are in the same vault. A private table never links to one that is not private.

### Links between tables _(Proposed)_

- A link is a column that points to a row of another table, such as Supplier in Prices. It holds the row's id and shows its
  name, so renaming a supplier changes nothing in Prices.
- A link column can point to a data table or to a note table.
- Many to many is a table of its own with two link columns. The app makes it when the user asks for it.
- The Map layout draws its lines from the link columns. They are kept in one place, so the map can't disagree with the data.
- Removing a row that others link to says how many first. Those cells then say "No longer there", and they are right again
  when the row is put back. Nothing else is ever removed along with it.

## Using a set elsewhere

| Use         | What it does                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------- |
| Embedded    | The stored line of #3459, `[Shown here: table](tk:note/ID?as=table)`, with the table's own id   |
| Data source | Any layout, chart or calculation reads rows from it, in the way #3349 describes                 |

- There is one way to read: a request with columns, filters, sort, groups, totals and a page. It is checked against the
  table's own columns and is never database code.
- A place Follows or is Frozen by the rule in #3457.

## Requests

Everything that changes a table is one of these. The screen, an import and an assistant all use the same list.

| Request         | Can be undone by                                      |
| --------------- | ----------------------------------------------------- |
| `create_table`  | Moving the table to the Bin                           |
| `add_column`    | Removing the column                                   |
| `change_column` | Its earlier name, kind, choices or place              |
| `remove_column` | Putting it back with its values                       |
| `add_rows`      | Removing those rows                                   |
| `change_rows`   | The earlier value of each cell                        |
| `remove_rows`   | Putting them back                                     |

Removing a whole table uses the same Bin as any note.

- **All or nothing.** One call holds up to 50 requests. All of it is saved, or none, and it is one step of Undo.
- **Nothing is overwritten unseen.** A change says which version of the row or of the columns it started from. If that has
  changed since, the call is refused and says so.
- **Removing hides.** Rows and columns stay in the vault until the Bin is emptied. Only then are the values gone, from the
  table and from the history.
- **Changing a column's kind changes no value.** One that does not fit is kept and shown as text, as fields do.
- **Numbers keep their exact digits**, so amounts add up to the cent.

### Assistants

- An assistant can send every request in the list, through one tool. It names tables and columns, and the app checks each
  request and does the work.
- What it changes is new since the baseline until the user keeps it. Until baselines cover data tables, it can't change one
  that the user has checked.
- A table that it can't read does not exist for it: no name, no count, and the same "not found" as for a wrong id. That also
  goes for the other end of a link, and for a name that is already taken.
- It never sees removed rows or columns, in the table or in its history.

## History that stays small

A history of 100,000 rows can't be an entry for each. A request is one entry, and it holds only what is needed to go back.

| Request         | What the entry holds                              | For 10,000 rows of 10 columns     |
| --------------- | ------------------------------------------------- | --------------------------------- |
| `add_rows`      | The first and last row number                     | Two numbers                       |
| `remove_rows`   | The row numbers, as ranges                        | Two numbers, when they are in one |
| `change_rows`   | Before and after of the cells that really changed | One column: 10,000 pairs          |
| Column requests | Before and after of that column's settings        | One pair                          |

- **Any earlier state can be worked out**, by starting from now and going back through the entries. Undo, a baseline and
  "What's changed since" use that one piece of code.
- History shows one line, such as "Added 4,120 rows to Prices", and opens the cells a page at a time.
- Tidying the history never joins or drops these entries.
- A baseline of a data table is a point in its history with a fingerprint of the rows. This needs to be agreed with #3457.

## How a data table is stored _(Proposed)_

The engine has a start on this, never used by a screen: a `datasets` list, and a real table named `ds_…` for each one.

- The table is a note of kind `dataset`, so its name, place, Bin, privacy and links work as for any note. Its row in
  `datasets` holds the columns (`columns_json`) and their version (`schema_rev`). Its rows are in its `ds_…` table.
- The app makes up the `ds_…` name and the column names `c_1`, `c_2` and so on. What the user or an assistant types is only
  ever a value, never part of a command.
- Each `ds_…` table has a `row_id` that is never used twice, a `rev` for the version of the row, and `deleted_at`.
- Every value is kept as text with its exact digits, and read by the kind of its column, with the same code as fields
  (`web/field-values.js`). So changing a kind rewrites nothing.
- `add_column` adds a real column. `remove_column` marks it as removed in `columns_json`, and it is only dropped when the
  Bin is emptied. A column's number is never used again.
- History uses the change log that is there (`revisions`), as `batch` entries, because tidying leaves those whole.
- All of it is in one transaction with the note and its place, so a stop halfway leaves nothing behind.
- No file is added to `src/migrations/`. An older app opens the vault, keeps the tables and doesn't show them.
- Limits: 128 columns, 200,000 rows, 5,000 rows in one request, 10,000 characters in one cell. A larger paste goes in parts
  that share one step of Undo.

## Order of work

| Step | What                                                                                              | Seen by the user |
| ---- | ------------------------------------------------------------------------------------------------- | ---------------- |
| 1    | The requests, history, Undo and export for data tables                                            | No               |
| 2    | Emptying the Bin of removed rows and columns, reading with filters and totals, and the routes     | No               |
| 3    | A data table on screen, in a note and in a container, with paste and import                       | Yes              |
| 4    | Link columns, and the Map of a set                                                                | Yes              |
| 5    | As a source for layouts and embeds, with Follows and Frozen                                       | Yes              |
| 6    | The assistant's tool, after its privacy review                                                    | Yes              |
| 7    | Changing over between the two kinds                                                               | Yes              |

Steps 1 and 2 add no database update. Each screen comes to the browser and the Antigravity app together.

## Reviews

Roger asked for an adversarial review of the database part. Separate reviewers try to break it twice: this design before the
code is written, and the built change before it merges. They cover database design, data safety, privacy and security,
history and undo, several people and assistants at once, speed and size, and everyday use. Serious findings are fixed and
checked again each time. This is on top of the review of the ship.

## Done when

- The user makes a data table from a paste of 10,000 rows, and one Undo takes it back.
- A removed row or column comes back with its values, also after other changes.
- Every request shows in History with who and when, and an earlier state can be worked out exactly.
- Two changes to one row at the same time never lose either without saying so.
- Export and import give back the same tables, removed rows and history included.
- A test for each assistant tool shows that a private table never reaches it, by name, count, link or refusal.
- Emptying the Bin leaves none of the removed values in the vault.
- A table of 100,000 rows opens in under one second.
