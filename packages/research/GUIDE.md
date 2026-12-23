# The research app

ThoughtKnot as a Claude artifact: one HTML page that runs inside Claude. It holds research driven by Claude, boards,
pages and containers, and the research board standard. It is a host in the Apps layer. It does not use the core yet:
that is Phase 4 of the move (spec section 81).

## How it is built

- **Sources:** `src/shell.html`, the style sheets in `src/css` and the modules in `src/js`. `build.mjs` joins the modules in name
  order inside one closure. So no module stands alone, and none is linted until it is TypeScript.
- **The page:** `node packages/research/build.mjs` writes `app/index.html`. It is generated and never committed, so
  branches never conflict on it. Build it before you publish or run one scenario on its own.
- **The standard:** `standard/SKILL.md`. The build embeds it word for word. `python3 rebuild.py --check` fails when the
  app or `board.json` gives another version.
- **Module numbers** set the load order. `00-core.js` opens the closure and `90-shell.js` closes it. New view modules
  take 50 to 69.

## How it is tested

- `test/app.test.js` checks the build, the standard and the board generator (`test/test_rebuild.py`).
- `test/scenarios-*.test.js` run the browser scenarios in `tests/*.cjs`, split by first letter so no file nears its
  time limit. Each runs over a stand-in for the artifact runtime (`tests/mock.js`). It prints lines that must match
  `tests/expected/<name>.txt`.
- Run them with `THOUGHTKNOT_CHROME=<path to Chrome> npm run test:ai -- packages/research/test/*.test.js`.
- Keep helpers out of `test/`: every file there runs as a test. They go in `tests/`.

## Where the rest is

- `SPEC.md` and `spec/`: what the app does, in rebuild order.
- `BACKLOG.md`: planned work, by stream. `DEVELOPING.md`: which stream owns which module.
- `THOUGHTKNOT-LESSONS.md`: what the earlier ThoughtKnot taught this app.
