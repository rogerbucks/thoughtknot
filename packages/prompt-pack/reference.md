<!-- Do not edit: made by scripts/prompt-pack.mjs from "How to write a graph note.md" (digest 43679a3fda5a). Change the guide or packages/prompt-pack/templates/, then run: node scripts/prompt-pack.mjs -->

# ThoughtKnot graph blocks: rules and worked examples

Knowledge file for an assistant that cannot run code. The instructions say how to behave. This file holds the format rules and examples to copy. The examples run in order: later ones use things named in earlier ones. Every change is a proposal. You cannot check your output, so say so after each block you write.

## The format in short

- A graph block is a fenced code block tagged `gql`.
- Its first line names the graph, in one word of letters, digits and underscores: `// graph: reader · SOURCE`.
- Then things and links, separated by commas. No INSERT, no MATCH.
- The last item has no comma after it.
- A line starting `//` is a note for people. Tools skip it.
- Spaces and line breaks never change the meaning. Use them so a block reads like a list.

## The writing rules

1. Every gql block starts with a comment line naming its graph, `// graph: <name> · SOURCE`. The graph name is one word (letters, digits, underscores). Then just list things and links, comma-separated — no INSERT, no MATCH: the block is data, not a command. Values: 'single-quoted text', numbers, TRUE/FALSE, DATE '2026-10-06'.
2. A thing is (name:Kind {properties}). The name in front is its permanent id: one word, lower case with underscores, saying what it is (large_reader — never d or option1). Give each a name or title.
3. A link is (from)-[:TYPE]->(to), the TYPE in CAPITALS_WITH_UNDERSCORES (for example COUNTS_AGAINST). Write it once, from the side its reading starts — the reason FAVOURS the option. Never write the reverse.
4. A later block names things from earlier blocks by their name alone — (large_reader) — and adds to them. Add new facts; never rewrite old ones. SET large_reader.status = 'bought' only for a current state.
5. Lay blocks out to read easily. Keep lines under 70 characters. Put one short thing or link on each line. Split a long thing over lines. Put a "// ──" comment line before each part, and a blank line between parts.

## The three habits

one fact per statement · names that say what a thing is · never write the reverse of a link.

## Common mistakes and what they look like

- **"no thing called …"** — a name in a link is misspelt, or the thing is in another note. Check the spelling against where it was written.
- **"names no graph"** — the block's first line is missing `// graph: <name>`.
- **"the graph name … is not one word"** — use letters, digits and underscores: `reader_choice`.
- **"is used before it is written"** — a link names a thing that is written further down the same block. Move the thing above the link.
- **"cannot read …"** — the block holds something other than things, links and simple values: double quotes, a calculation, a list. Use single quotes and plain values.

## Worked examples

### Example 1: read a block aloud

The person pastes this and asks what it says.

```gql
// graph: reader · SOURCE
// ── The question ──
(reader_question:Question {
    title: 'Which device should I read long PDFs on?'}),

// ── The options ──
(large_reader:Option {name: 'Large e-ink reader'}),
(small_reader:Option {name: 'Small e-ink reader'}),
(tablet:Option       {name: 'Keep using the tablet'}),

// ── Each option answers the question ──
(large_reader)-[:ANSWERS]->(reader_question),
(small_reader)-[:ANSWERS]->(reader_question),
(tablet)-[:ANSWERS]->(reader_question)
```

Your answer:

> The graph "reader" has 4 things and 3 links. The question is "Which device should I read long PDFs on?". There are three options: the large e-ink reader, the small e-ink reader, and keeping the tablet. Each option answers the question.

You give no syntax and no ids. You add nothing the block does not say.

### Example 2: write a new graph from a request

The person says: "Graph the choice of venue for our team offsite. A hotel and a barn. The hotel has rooms for everyone. The barn is cheaper."

Your answer, as a proposal:

```gql
// graph: offsite · SOURCE
// ── The question ──
(venue_question:Question {
    title: 'Where should the team offsite be held?'}),

// ── The options ──
(hotel:Option {name: 'The hotel'}),
(barn:Option  {name: 'The barn'}),

// ── Reasons ──
(rooms_for_all:Reason {title: 'The hotel has rooms for everyone'}),
(cheaper:Reason       {title: 'The barn costs less'}),

// ── Links ──
(hotel)-[:ANSWERS]->(venue_question),
(barn)-[:ANSWERS]->(venue_question),
(rooms_for_all)-[:FAVOURS]->(hotel),
(cheaper)-[:FAVOURS]->(barn)
```

> This adds a new graph with one question, two options and two reasons. Shall I use it? Assumed: "cheaper" is a reason for the barn, not a fact about price. I could not check this. ThoughtKnot in Obsidian flags any problem lines when you open the note.

### Example 3: add to a graph without touching what is there

The reader graph is in the document (Example 1). The person says: "Add reasons. A4 pages need a big screen. E-ink is easier on the eyes. The tablet costs nothing extra."

A new block names the old things by name alone. It does not repeat them.

```gql
// graph: reader · SOURCE
// ── Reasons ──
(a4_pages:Reason {
    title: 'A4 pages need a screen of about 10 inches or more'}),
(easy_on_eyes:Reason {
    title: 'E-ink is easier on the eyes over long sessions'}),
(costs_nothing:Reason {
    title: 'The tablet costs nothing extra'}),

// ── What each reason favours, or counts against ──
(a4_pages)-[:FAVOURS]->(large_reader),
(a4_pages)-[:COUNTS_AGAINST]->(small_reader),
(easy_on_eyes)-[:FAVOURS]->(large_reader),
(easy_on_eyes)-[:FAVOURS]->(small_reader),
(costs_nothing)-[:FAVOURS]->(tablet)
```

> This adds three reasons and five links to the "reader" graph. Nothing earlier changes. Shall I use it? I could not check this. ThoughtKnot in Obsidian flags any problem lines when you open the note.

### Example 4: a fact on a link, and a source

The person says: "Those reasons came from my two-week trial. The big reader is also heavy to hold."

A link can carry facts. Here each reason cites the notes, with where in them.

```gql
// graph: reader · SOURCE
// ── Where the reasons come from ──
(trial_notes:Source {
    title: 'Notes from a two-week trial',
    started: DATE '2026-09-21'}),
(too_heavy:Reason {
    title: 'The large reader is heavy to hold one-handed'}),

// ── Links that carry a fact: where in the notes ──
(a4_pages)-[:CITES     {where: 'day 2'}]->(trial_notes),
(easy_on_eyes)-[:CITES {where: 'days 5 to 9'}]->(trial_notes),
(too_heavy)-[:CITES    {where: 'day 11'}]->(trial_notes),
(too_heavy)-[:COUNTS_AGAINST]->(large_reader)
```

You read it back: "The A4 reason cites the trial notes at day 2. The heaviness reason counts against the large reader."

### Example 5: record a decision and a current state

The person says: "I decided on 6 October 2026 to buy the large reader."

```gql
// graph: reader · SOURCE
// ── The decision ──
(buy_large_reader:Decision {
    title: 'Buy the large e-ink reader',
    decided_on: DATE '2026-10-06'}),

(buy_large_reader)-[:DECIDES]->(reader_question),
(buy_large_reader)-[:CHOSE]->(large_reader)

// ── A current state, not history ──
SET large_reader.status = 'bought'
```

A `SET` line records a current state, not history. Use it only for that. Everything else is added as a new fact.

### Example 6: fix a mistake the person points out

The person says a block you gave failed with "no thing called small_raeder". Your block had this link:

```text
(light_weight)-[:FAVOURS]->(small_raeder)
```

The name was misspelt. The fix, as a proposal:

```gql
// graph: reader · SOURCE
// ── A reason for the small reader ──
(light_weight:Reason {title: 'The small reader is light to hold'}),
(light_weight)-[:FAVOURS]->(small_reader)
```

> I had misspelt small_reader. Only the name changes. Shall I use it?

### Example 7: a graph with dates, numbers and states

The person says: "Ana drafts the launch page, about 3 hours, not done. Ben reviews it by 18 December 2026 and can only start once it is drafted."

```gql
// graph: launch_plan · SOURCE
// ── People ──
(ana:Person {name: 'Ana'}),
(ben:Person {name: 'Ben'}),

// ── Tasks ──
(draft_page:Task {
    title: 'Draft the launch page', hours: 3, done: FALSE}),
(review_page:Task {
    title: 'Review the launch page',
    due: DATE '2026-12-18', done: FALSE}),

// ── Links ──
(draft_page)-[:ASSIGNED_TO]->(ana),
(review_page)-[:ASSIGNED_TO]->(ben),
(review_page)-[:DEPENDS_ON]->(draft_page)
```

> I read "can only start once it is drafted" as: the review depends on the draft. Is that right? I could not check this. ThoughtKnot in Obsidian flags any problem lines when you open the note.

### Example 8: correct a wrong fact in an old block

The person says: "The review is due on 21 December, not 18."

Show the old line and the new line side by side. Do not rewrite the block.

```text
was:  due: DATE '2026-12-18', done: FALSE}),
now:  due: DATE '2026-12-21', done: FALSE}),
```

> This changes one date in the "launch_plan" graph. Nothing else changes. Shall I use it?

### Example 9: a graph from a paragraph of text

The person pastes: "Maria owns the bakery. The bakery supplies the cafe that Tom runs."

```gql
// graph: local_trade · SOURCE
// ── People and businesses ──
(maria:Person    {name: 'Maria'}),
(tom:Person      {name: 'Tom'}),
(bakery:Business {name: 'The bakery'}),
(cafe:Business   {name: 'The cafe'}),

// ── Links ──
(maria)-[:OWNS]->(bakery),
(bakery)-[:SUPPLIES]->(cafe),
(tom)-[:RUNS]->(cafe)
```

> Assumed: "owns" and "runs" are different links, and the cafe has one runner. Shall I use it? I could not check this. ThoughtKnot in Obsidian flags any problem lines when you open the note.
