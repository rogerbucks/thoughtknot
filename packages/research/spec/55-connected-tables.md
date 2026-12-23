---
covers: "Connected tables: link columns, live lists that follow links, totals that count once, summaries with levels, asking in words, and tables in Graph."
---

# 55. Connected tables

A table's rows can link to the rows of other tables. The tables then answer questions together: which suppliers have
no quote for steel, and what does each country cost?

A row lives in one table. Every other place that shows it reads it from there, so there is one value to correct.

## Standards that apply

- WCAG 2.2, 1.3.1 Info and Relationships: every table here has real column headers. A summary has row headers too.
- WCAG 2.2, 2.1.1 Keyboard: every link, filter, level and number takes the keyboard focus, and Enter or Space presses it.
- WCAG 2.2, 4.1.3 Status Messages: the number of lines, and how much is not checked, are said without moving the focus.
- WCAG 2.2, 1.4.1 Use of Colour: a number with unchecked rows has a dotted line. Its tooltip says how many.
- W3C RDF Data Cube: a table that links to others reads as observations with dimensions and measures. No file is written
  in that format. Exceptions: none.

## Link columns

- **A column can link to rows of another table**, or of its own table. A heading opens the column's settings. "What it
  holds" lists the types and every table of the workspace.
- **A link cell shows each linked row.** Its button lists every row of the other table, and typing narrows the list. A
  press links or unlinks at once. A name nobody has can be added as a new row and linked in one change.
- **Both sides show the link.** It is stored once, in the row that has the column. The other table shows it as an extra
  column, worked out each time, so the two never disagree.
- **Text turns into links by name.** A cell with several names, apart by commas or semicolons, links to each of them.
  A name with no row gets one. "A new table, made from these values" makes the other table as well. Links turn back into
  text the same way. Each is one change with one Undo.
- **Values that do not fit a new type stop the change**, and the message names their rows. Nothing is lost.
- **A table says what one row is**: "One row is one quote, for its supplier and product."
- **A deleted row leaves a broken link**, marked as such. Restoring the row mends it.
- **It works with contains links too.** Where notes can sit in many notes (spec/36), a new linked row gets a contains
  link to its table. It has no parent field.
- **Links stay inside one workspace.** Rows copied or moved to another keep the links between them. A link to a table
  that stays behind becomes the name it showed.
- A link in a cell is part of its row. It is not a research link, so it has no trust label of its own.

## Live lists over tables

- **A list starts from a table, or from every note of a kind.** Picking one makes the list at once. An open table has
  "Make a live list".
- **A column can follow links**, such as Supplier › Country. It goes along a link column, back along another table's link
  column, or along a research link such as "supports". A path is written out and has at most four links, so it always ends.
- **Many matches stay in one cell**, or become one number: how many, total, average, lowest or highest. "One line per
  quote" gives each match its own line.
- **Gaps show.** A row with no match stays in the list and says None.
- **Filters follow links too.** Two filters through the same link ask for one row that is both: a quote for steel, under 50. "None like this" asks that there is no such row.
- **Totals count each row once.** A supplier's fee is added once, however many quotes the supplier has.
- **The list says how much is not checked**, counting every row that it reads.
- **A cell that shows one row's own value is edited there**, and the row itself changes. A list never makes anything
  official.
- **The question stands above the rows** in words and as filters that can be taken away. Every choice is saved at once,
  with Undo.
- When the table that a list starts from is deleted, the list says so.

## The table map

While a column or a filter is picked, the tables show as a small map, laid out by how many links away each one is.
Pressing a neighbour follows the link to it. The same links are also buttons under the map.

## Summaries

- **Summary groups a list.** One choice goes down, one goes across, and one says what each cell shows.
- **Levels.** A group rolls up along a link, such as supplier to country, and drills down again. A date rolls up to
  month, quarter and year.
- **Pressing a number shows the rows behind it**, with their trust labels.
- **Paths that share a link share its row.** A price is set against the product of its own quote.
- **A row linked to two groups is in both.** The totals are counted from the rows, not from the cells, so it still
  counts once.

## Asking in words

- A question makes a list: "suppliers with no quote for steel".
- Claude is sent the names of tables, columns, choices, links and kinds, and no rows. Names held back from Obsidian are
  masked.
- The answer must use names that are there. One that does not fit makes no list, and the message says which.
- What was understood is the list itself, so a person can read it and put it right.
- Claude can also read the tables, ask the same kind of question, and save a list. What Obsidian holds back is left out.

## Tables in Graph

- **Tables, beside the zoom steps, shows every table of the workspace.** Each table is a group, and each row is a dot.
- It starts as a map: every group is folded, and a highway says how many links join two tables. A group opens to its rows.
- **A table that joins two others can be drawn as lines.** Each quote becomes a line from its supplier to its product,
  with its price.
- The card lists each table, how many rows it has, and what one row is.

## Not here

Formulas, merged cells and copies of a row in two tables stay out. A summary is worked out each time and never saved as
numbers.
