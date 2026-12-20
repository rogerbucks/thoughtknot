# Developing the research board app

The app ships as one file, `app/index.html`, because a Claude artifact is one page. It is **built**, not written: never edit `app/index.html` by hand.

## Layout

| Path | What lives there |
| --- | --- |
| `src/shell.html` | Page skeleton: header, tabs, side bar, dialog. Holds three markers the build fills. |
| `src/styles.css` | All styles. |
| `src/js/NN-name.js` | One concern per file, joined in name order inside one closure, so every file sees the others' functions. |
| `standard/SKILL.md` | The standard. The build embeds it, so the app and the repo cannot disagree. |
| `build.mjs` | `node build.mjs` writes `app/index.html`, which is never committed. `--check` fails if `src/` does not build. |
| `tests/` | Browser tests against the built app with a mock Claude runtime (`mock.js`). `test/app.test.js` runs each scenario and compares its output with `tests/expected/`. The tests need Playwright and a Chrome: install Playwright, or set `PLAYWRIGHT_PATH` to its folder, and set `CHROME` to the browser's path if Playwright has none of its own. `--update` accepts new output; review the diff before committing it. |

## Module map (who owns what)

| Files | Area |
| --- | --- |
| 00 core, 02 state, 03 dialogs, 04 derived | Shared plumbing. Change with care: everything depends on them. |
| 01 standard data, 29 standard text | The standard's rules as data, and the full text view. |
| 05 Claude calls, 18 view claude, 40 actions | Search, verify, research passes, chat and its tools. |
| 06 pictures, 10-17 views | Overview, Master data, Research, Review, .Plan, .Rules, How it works. |
| 20 board, 22 minimap and tidy, 23 groups | The interactive Board. |
| 21 pages and containers, 25 page views, 30 spatial | Pages, containers and their views. |
| 24 comments, 28 people | Comments, mentions, presence. |
| 26 navigator, 32 sidebar | Navigator tab and the side bar. |
| 27 rules tools | Rule order, contradiction check, one-click fix. |
| 31 links | Links to other Claude artifacts, Docs and pages. |
| 33 sharing | Private storage per person, the Share dialog, moving old shared data, and the shared copy for named people. |
| 35 workspaces | Split part of a workspace into a new one, merge workspaces, with preview and Undo (stream F). |
| 36 model | The data model as data: kinds, verbs with meanings and inverses, mapping strengths, the get_model tool and relationship warnings (stream O). |
| 37 box edit | Box sizes, snap magnets, resize, fit to content, inline editing, drag modifier keys, Undo toasts, table, list and Kanban editing (stream D). |
| 38 outputs | Audiences per workspace and the Outputs view: writing per audience, built-from tracking, stale badges, rebuild only what is stale (stream O). |
| 39 settings | User, workspace and app settings, presets, the pinned navigator default. |
| 40 actions | Claude actions. |
| 41-46 (planned) | 41 sources (G), 42 images (K), 43 comment views (L), 44 search (M), 45 plan anchors (N), 46 app docs (I). View-type modules take 50-69. |
| 47 capture | Capture a thought by voice (the `dictation` capability) or typing, the Inbox view, the background breakdown queue and its Undo (stream V). |
| 90 shell | Start-up, routing (hash: `view-t<topic>-p<page>-s<selected>`, so Back and Forward work), header wiring. |

## Working in parallel

1. One workstream, one branch, one PR. Keep each PR inside the files its stream owns.
2. Shared files (`00`-`04`, `90`, `styles.css`): add new code at the end of the file rather than editing in the middle, so merges stay clean.
3. `app/index.html` is generated and not committed, so branches never conflict on it. Run `node build.mjs` to make it.
4. Before pushing: `node build.mjs`, then `THOUGHTKNOT_CHROME=<chrome> npm run test:ai -- packages/research/test/app.test.js`, and the repository checks in docs/agents/HANDBOOK.md.
5. Update the spec in the same PR: `SPEC.md` is the index, `spec/NN-area.md` holds each area. CI (`check_spec.py`) fails a PR that changes `src/` without touching the spec, unless a commit message says `[spec: no change]`. Cite a published standard where one applies and spell out only the exceptions.
6. Only one session publishes the live artifact, and only from `main` after a merge, so two threads never race on the artifact version.

## Where the data lives

| Store | Path | Who can read it |
| --- | --- | --- |
| Private | `data/users/<user id>/rb/<collection>` | That person only, the app owner included. Everything starts here. |
| Shared | `shared_<collection>` | Everyone who can open this copy of the app. Only what someone shares. |
| Old shared | `<collection>` (top level) | Everyone. Data saved before private storage; the owner moves it with one click. |

`S.db` hides the split: `S.db.doc('items/x')` goes to the store that holds the item (or, for a new one, the store of its topic), so views keep using `put`, `patch` and `del`. Each loaded record carries `_home` (`p` or `s`), which is never saved. A topic shared in part keeps its full record private and a name-only stub (`stub: true`) in the shared store.

For Claude reading or fixing data with the database tools: a person's records are under their own private path, which only their own tools can read.

Named sharing: a copy of the app (same page and capabilities, empty database) that the owner shares from claude.ai. The Share dialog embeds the copy and sends it the workspace in batches (`{rb:'sync', seq, topic, docs, last, ids}`); the copy saves each batch into its shared store, acknowledges with `{rb:'ack', seq, ok}`, and on the last batch removes records the source no longer has. A copy accepts a sync only when its viewer is its owner.
