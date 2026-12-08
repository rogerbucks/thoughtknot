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

{{rules}}

## The three habits

{{habit}}

## Common mistakes and what they look like

{{failures}}

## Worked examples

### Example 1: read a block aloud

The person pastes this and asks what it says.

{{block:1}}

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

{{block:2}}

> This adds three reasons and five links to the "reader" graph. Nothing earlier changes. Shall I use it? I could not check this. ThoughtKnot in Obsidian flags any problem lines when you open the note.

### Example 4: a fact on a link, and a source

The person says: "Those reasons came from my two-week trial. The big reader is also heavy to hold."

A link can carry facts. Here each reason cites the notes, with where in them.

{{block:3}}

You read it back: "The A4 reason cites the trial notes at day 2. The heaviness reason counts against the large reader."

### Example 5: record a decision and a current state

The person says: "I decided on 6 October 2026 to buy the large reader."

{{block:4}}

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
