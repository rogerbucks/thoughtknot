# Developing the research board app

The app ships as one file, `app/index.html`, because a Claude artifact is one page. It is **built**, not written: never edit `app/index.html` by hand.

## Layout

| Path | What lives there |
| --- | --- |
| `src/shell.html` | Page skeleton: header, tabs, side bar, dialog. Holds three markers the build fills. |
| `src/css/*.css` | Styles, one file per area or module, joined in name order. The `00-` files are the base; a module adds `NN-name.css` with its own number. |
| `src/js/NN-name.js` | One concern per file, joined in name order inside one closure, so every file sees the others' functions. |
| `standard/SKILL.md` | The standard. The build embeds it, so the app and the repo cannot disagree. |
| `SPEC.md`, `spec/`, `BACKLOG.md`, `DEVELOPING.md` | Embedded too (App docs view, `46-docs`), so editing any of them changes `app/index.html`: run the build. |
| `build.mjs` | `node build.mjs` writes `app/index.html`, which is never committed. `--check` fails if `src/` does not build. |
| `tests/` | Browser tests against the built app with a mock Claude runtime (`mock.js`). `test/scenarios-<from>-<to>.test.js` runs the scenarios whose first letter is in that range, and compares each output with `tests/expected/` (`tests/run-scenarios.mjs`). A new scenario joins its part by its name. The tests need Playwright and a Chrome: install Playwright, or set `PLAYWRIGHT_PATH` to its folder, and set `CHROME` to the browser's path if Playwright has none of its own. `--update` accepts new output; review the diff before committing it. |

## Module map and number registry

Every module has a claim file in `numbers/`, named by its number or range (`84a.md`, `73-75.md`). Its frontmatter gives the spec file, `status: claimed` or `open PR`, and its area. Its text says what the module does. The `area:` line puts the module in an area of `requirements/architecture.gql`, so a new module edits no shared list. The build turns these files into the table below, so no one edits a shared table and parallel PRs do not clash here.

A claim whose modules are all in `src/js` shows as merged. Takes over lists the names a module replaces from an earlier module. Change one of those names, and the table shows who depends on it. Before work starts, add your claim file with the next free number. `test/app.test.js` fails if a module has no claim, or if this file has hand-written rows.

<!-- number-registry -->

Free: 52-69 for view types. 70-89 are full. A new feature module takes a letter after the module it depends on
(`NNa-name`). The build joins files in name order, so `84a-` loads after `84-`. Nothing may sort after `90-shell`,
because code there runs after start-up. Spec files: take the number after the highest one in `spec/` or in a claim.

## Working in parallel

1. One workstream, one branch, one PR. Keep each PR inside the files its stream owns.
2. Shared files (`00`-`04`, `90`): add new code at the end of the file rather than editing in the middle, so merges stay clean.
3. `app/index.html` is generated and not committed, so branches never conflict on it. Run `node build.mjs` to make it.
4. Before pushing: `node build.mjs`, then `THOUGHTKNOT_CHROME=<chrome> npm run test:ai -- packages/research/test/*.test.js`, and the repository checks in docs/agents/HANDBOOK.md.
5. Update the spec in the same PR: `spec/NN-area.md` holds each area. CI (`check_spec.py`) fails a PR that changes `src/` without touching the spec, unless a commit message says `[spec: no change]`. Cite a published standard where one applies and spell out only the exceptions.
6. Never add rows to a shared table. A new area file starts with a `covers` line in its frontmatter. A new browser scenario gets `spec/09-tests/<name>.md`, one short point per line. The build makes the index and the tests table from them. `test/app.test.js` checks that every scenario has its file.
7. A test never waits a fixed time. A browser scenario waits on a condition: a selector, a store value, or `settle(page)` from `tests/pw.cjs`. `settle` waits until the app's short timers and animations have finished. `test/app.test.js` fails a scenario that calls `waitForTimeout`, `setTimeout` or `setInterval`. A performance check counts operations, never time. Scenarios and performance checks run on the app's default interface. A scenario in `tests/classic-ui.json` still starts on the classic layout; that list only shrinks.
8. `node perf/run.cjs` counts the app's function calls for a few hot actions on a large workspace. It fails a count more than 10% over `perf/baseline.json`. CI runs it on a PR that changes a hot path, every night and before a release. After a deliberate change, run it with `--update` and commit the new baseline.
9. Only one session publishes the live artifact, and only from `main` after a merge, so two threads never race on the artifact version.
10. A module adds a view with `regView(id, {label, place, rank})` and a Claude tool with `regTool(tool, {layer})`, both from `src/js/10a-registry.js`. It changes another module's tool with `editTool(name, fn)`. The side bar, the labels and Claude's tool list read from there, so no shared list needs an edit. `test/app.test.js` fails code that pushes to `VIEWNAMES` or reassigns `chatTools` or `viewLabel`.
11. A module's styles go in its own `src/css/NN-name.css`, never in `shell.html` or in a style tag made in code. `test/app.test.js` keeps the older style tags in code from growing.

## Rules about a save

A rule about a save is a guard: `gw.guard(fn)` from `src/js/02a-gateway.js`. It runs for one save and for each step of a many-record change. `byPerson()` says whether a person is making the write. `test/app.test.js` fails a module that replaces `guardWrite` or, newly, another write function.

## Long lists

Never hold rows back (spec/30). Draw a list with `growList(key, list, fn, opt)`, and a table's rows with `capRows`, both from `src/js/10b-long-lists.js`. They add the rest by themselves as the end comes near. `test/app.test.js` fails "Show more" and "and N more".

## Where the data lives

| Store | Path | Who can read it |
| --- | --- | --- |
| Private | `data/users/<user id>/rb/<collection>` | That person only, the app owner included. Everything starts here. |
| Shared | `shared_<collection>` | Everyone who can open this copy of the app. Only what someone shares. |
| Old shared | `<collection>` (top level) | Everyone. Data saved before private storage; the owner moves it with one click. |

`S.db` hides the split: `S.db.doc('items/x')` goes to the store that holds the item (or, for a new one, the store of its topic), so views keep using `put`, `patch` and `del`. Each loaded record carries `_home` (`p` or `s`), which is never saved. A topic shared in part keeps its full record private and a name-only stub (`stub: true`) in the shared store.

For Claude reading or fixing data with the database tools: a person's records are under their own private path, which only their own tools can read.

Named sharing: a copy of the app (same page and capabilities, empty database) that the owner shares from claude.ai. The Share dialog embeds the copy and sends it the workspace in batches (`{rb:'sync', seq, topic, docs, last, ids}`); the copy saves each batch into its shared store, acknowledges with `{rb:'ack', seq, ok}`, and on the last batch removes records the source no longer has. A copy accepts a sync only when its viewer is its owner.
