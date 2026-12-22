# ThoughtKnot (research board app)

ThoughtKnot is this app's product name. What the earlier ThoughtKnot taught it is in [THOUGHTKNOT-LESSONS.md](THOUGHTKNOT-LESSONS.md).

A single-file Claude artifact that runs the research whiteboard standard as a working app, instead of a canvas that has to be hand-built and hand-checked.

To build the same app in another system, start with the [rebuild pack](rebuild/README.md).

## The principle

**The data is the source of truth. A picture is a view of it.**

A research board fails in three ways: facts drift between pages, guesses get presented as official, and the upkeep (links, counts, layout, review) eats the time meant for research. So:

1. **Structured data, not a canvas.** Items, relationships, questions, sources, plan rows and reviews are records. Counts, as-of lines and navigation are computed, so they cannot go stale.
2. **Trust labels are enforced, not requested.** Everything starts `not checked`. Only a human Confirm click, stamped with the date, makes anything `official`. Editing an official item drops it back.
3. **Research is a capped loop.** Orange questions (max 12) go to search, come back as findings, get confirmed at the owner's source, and raise new questions. Nothing a model returns skips the human check.
4. **Right model for the cost of being wrong.** Sweeps on the default tier. Verification and review on the complex tier. The quick tier is not used for research.
5. **Checks before sharing ("Ready to share?").** Blocking checks: no unchecked High-impact items, complete official records, fresh as-of date, queue cap, no order-implying labels, no broken relationships, a review newer than the last change.
6. **Adversarial review with tests.** A reviewer that has not seen the work must give a falsifiable test per finding. No test means it is labelled opinion.
7. **Private by default.** Data stays in the artifact database. Sharing is a separate, deliberate act: Copy report leaves out Plan, Rules and Review. Anything that must not leave does not go in the app.

## Views

Overview, Map, Master data, Research, Ask Claude, Review, .Plan, .Rules, How it works.

## Claude features

- **Run search**: one question, web search, JSON finding with sources.
- **Verify**: checks an item against the owner's source. You confirm.
- **Complete a research pass**: runs the open queue, saves items as not checked, accepts answers, adds raised questions within the cap. Two rounds at most.
- **Ask Claude**: chat with tools to read the board and add questions, items, relationships and plan rows. It cannot mark anything official.

## Limits

- Search finds pages. It cannot open a link you give it, so you confirm the owner's page yourself.
- Uses the viewer's own Claude limits.
- Several people can work on one topic: the app shows who is here and puts author names on notes and comments. There is no per-page access control.

## Run it

Build with `node build.mjs` (see GUIDE.md), then publish `app/index.html` as a Claude artifact with capabilities `{"db": {}, "sample": {"webSearch": true}, "user": {"scopes": ["profile"]}}`. The `db` rules for named sharing are in spec/37.

## Origin

Follows the research whiteboard standard in `standard/SKILL.md`, which states its own version; `rebuild.py --check` fails if the app or board says otherwise. The whiteboard plumbing (claims, `ifVersion`, 50-op limits, top bars, page links, visual overflow checks) is gone. The rules that carry trust (labels, gate, loop, review) are kept and enforced.

## What lives here

| Path | What it is | Edit it? |
| --- | --- | --- |
| `standard/SKILL.md` | The research whiteboard standard, the normative text. `rebuild.py --check` holds the app and the board to it | Yes. Change its `Version` line on every edit |
| `src/` | The app's source: `shell.html`, `styles.css` and one module per concern in `js/` | Yes. See [DEVELOPING.md](DEVELOPING.md) |
| `build.mjs` | Joins `src/` and the standard into `app/index.html` | Yes |
| `app/index.html` | The built app, one file, as published. Generated, never committed | Never. Run `node build.mjs` |
| `tests/` and `test/scenarios-*.test.js` | Browser scenarios against the built app with a mock runtime, and the parts that run them | Yes |
| `rebuild.py` | Generates the whiteboard's pages from the standard | Yes |
| `BACKLOG.md` | The app's to-do list | Yes |
| `board.json` | The generated board: pages, elements, order | Never by hand. Run `rebuild.py` |

## Keep them in step

- `app/index.html` is generated, never committed. `node packages/research/build.mjs` makes it, and the tests
  build it first
- `python3 packages/research/rebuild.py` regenerates `board.json` after a change to the standard
- `python3 packages/research/rebuild.py --check` fails when the app's or the board's stated
  version differs from the standard's, when the copy of the standard embedded in the app (the
  `standard-text` script block) differs from `standard/SKILL.md`, or when `board.json` is stale.
  CI runs it on every push
- `python3 packages/research/rebuild.py --ops DIR --board-url URL --current FILE` writes the
  database ops that apply the rebuild to a live whiteboard, in batches of at most 50. `FILE` is a
  JSON Lines export of the board's current elements. Each write to an existing element still
  needs its `ifVersion`
- The board's own elements, `e901` to `e904` (.Plan, the change log, board rules 25 onwards and
  the named readers), are never written by a rebuild. It only moves them clear of what it draws

## Sources

The standard grew out of building a research board on the
[NIST Cybersecurity Framework](https://www.nist.gov/cyberframework). Its trust rules draw on
common practice: verify facts at the owner's source, label unofficial mappings, and review
adversarially with a falsifiable test for each finding.
