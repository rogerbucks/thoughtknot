# Developing the research board app

The app ships as one file, `app/index.html`, because a Claude artifact is one page. It is **built**, not written: never edit `app/index.html` by hand.

## Layout

| Path | What lives there |
| --- | --- |
| `src/shell.html` | Page skeleton: header, tabs, side bar, dialog. Holds three markers the build fills. |
| `src/styles.css` | All styles. |
| `src/js/NN-name.js` | One concern per file, joined in name order inside one closure, so every file sees the others' functions. |
| `standard/SKILL.md` | The standard. The build embeds it, so the app and the repo cannot disagree. |
| `SPEC.md`, `spec/`, `BACKLOG.md`, `DEVELOPING.md` | Embedded too (App docs view, `46-docs`), so editing any of them changes `app/index.html`: run the build. |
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
| 24 comments, 43 comment views, 28 people | Comments, mentions, presence; how comments show (icon, title link, card), pinned comments on boards and pages, and the hover and long-press preview (stream L). |
| 26 navigator, 32 sidebar | Navigator tab and the side bar. |
| 27 rules tools | Rule order, contradiction check, one-click fix. |
| 31 links | Links to other Claude artifacts, Docs and pages. |
| 33 sharing | Private storage per person, the Share dialog, moving old shared data, and the shared copy for named people. |
| 35 workspaces | Split part of a workspace into a new one, merge workspaces, with preview and Undo (stream F). |
| 36 model | The data model as data: kinds, verbs with meanings and inverses, mapping strengths, the get_model tool, relationship warnings, typed field sets per kind, element properties (YAML-style, with table columns through tableCols in 37) and decision records (stream O). |
| 37 box edit | Box sizes, snap magnets, resize, fit to content, inline editing, drag modifier keys, Undo toasts, table, list and Kanban editing (stream D). |
| 38 outputs | Audiences per workspace and the Outputs view: writing per audience, built-from tracking, stale badges, rebuild only what is stale, and the reviewer panel's feedback (stream O). |
| 39 settings | User, workspace and app settings, presets, the pinned navigator default. |
| 40 actions | Claude actions. |
| 41 sources | Data sources (Obsidian vault folders, web pages, connector tools) feeding the workspace, and the shared connector layer that Export's Send to an app uses (streams G and E). |
| 44 search | The Search view: whole app, workspace, page, page and subpages, optional linked pages; Exact and Ask Claude modes (stream M). |
| 42 images | Images and SVG pictures on boards: add (upload, link, drop, paste), Focus with crop, size, description and SVG text and colour editing, image thumbnails under non-board views (stream K). Wraps the board's entry points (`boxOf`, `boardSvg`, `clickBox`, `inlineEdit`, `resizeTo`, `fitBox`, `copyBox`, `boardState`); 21 and 25 hold one wrapper each at the end. |
| 46 app docs | The App docs view (stream I). View-type modules take 50-69. |
| 47 capture | Capture a thought by voice (the `dictation` capability) or typing, the Inbox view, the background breakdown queue and its Undo (stream V). |
| 15 view plan, 45 plan anchors | The .Plan view and its filters; actions attached to places (`plans.at`), badges with open counts and adding an action from a place (stream N). 45 decorates other modules' views by wrapping functions they call by name (commentsUI, cmBadge, rowActs, pageTree, navResults, VIEWS.pages, chatTools), so those files stay untouched; keep those signatures stable. |
| 48 integrity | Schema check and version number on every save (`guardWrite`), the change journal for multi-record changes (`journaled`, `recoverJournals`), and AI-marked tool writes (`aiSample`). See spec/12. |
| 49 board tools | Board toolbar (select, lasso, pan, zoom, fit, minimise), hide and show per person, link label edit and split, page collapse and Hide for me (stream H). `freehand()` is the shared pointer capture for lasso and drawing. |
| 51 vocab tree                                      | Tree views from the graph (spec/17): kinds and parts hierarchies, several parents, loops, a Tree view for container pages, the Library tree and `get_tree`. Exposes `vocabTree(vocabId, rootId, mode)`. Wraps `viewsFor`, `renderView`, `libraryPanel` and `chatTools`.                                                                                                                                                                                                                                     |
| 80 vault core, 81 vault sync, 82 vault privacy | Two-way sync with an Obsidian vault (spec/19). 80 is host-free, so the Obsidian plugin can load it: keep it free of the page, the store and other modules. 81 adds the Data sources section, wraps `VIEWS.feeds` and `importNotes`, and wraps `put` so an item's edit form keeps `vault`, `ext`, `fromFeed` and `obsidian`. 82 holds content from Obsidian back from every route out until the owner clears it: it wraps `xBlocks`, `showReport`, `move`, `topicDocs`, `sendToInstance`, `put` and `patch`. |
| 70 ink | Freehand drawing on boards, the eraser, finding boxes, arrows and writing in a drawing, Claude reading the words, and the checked preview that adds notes and links with one Undo (stream Q). Wraps `boardSvg` and `boardState`. |
| 73 vocabulary | The vocabulary library (spec/17): vocabularies, concepts with qualifier and clause, home and reference vocabularies with version policies, Upgrades waiting, the term picker, roles, the Obsidian sharing label and `get_vocabulary`. Wraps `chatTools`, `xBlocks` and `guardWrite`. |
| 73a skos                                           | SKOS export of a vocabulary in Turtle (spec/17), with ISO 25964 generic and partitive links and private concepts held back. Wraps `libraryPanel`.                                                                                                                                                                                                                                                                                                                                                           |
| 74 crosswalk | Crosswalks between vocabularies (spec/17): `maps to` and `differs from` links across vocabularies, pairs to check, false-friend warnings in the picker, the Crosswalk dialog and `propose_crosswalk`. Wraps `libraryPanel`, `termPicker`, `vocabTool`, `chatTools` and `guardWrite`. |
| 75 ontology | Link rules (spec/17): verb domain and range, sub-kinds, is a kind of versus is part of, loops; warn in draft and block Confirm until fixed or explained (`ontoWhy`); the research kinds pack and its vocabulary. Wraps `relCheck`, `guardWrite` and `dataModel`. |
| 75b vocab health | The vocabulary health check (spec/25): missing terms, one word with two meanings, hidden synonyms, growing Other buckets, scores, fixes proposed by Claude or the check and applied only by a person's Confirm (`topic.vhealth`), `get_vocabulary_health` and `propose_vocabulary_fix`. Must load after 73 to 75. Wraps `VIEWS.data`, `libraryPanel`, `chatTools` and `guardWrite`. |
| 72 provenance | Per-record change log kept until a person signs off, signed summaries, the History dialog and Changes to sign off (spec/15). Hooks: put, patch and del in 02, runOps and undoOps in 35, partDocs in 33, Claude tools in 48. |
| 71 context menu | Right-click, long-press and Menu-key actions for whatever was pressed; other modules register with `ctxAction()`; mark a block with `ctxMark(el, kind, id, page)`. |
| 71a nav actions | The side bar tree's drag and drop, Cut, Copy and Paste, Move to, Copy to, reorder, rename and Undo for pages and their containers (stream X, spec/07). Wraps `drawSide` and reads each row's `data-key`. |
| 71b orphans | The Orphans view: broken records, containers on no page and elements on no page; place on a page or delete with what hangs off, one journaled change with Undo (stream Y, spec/07). |
| 89b reasoning, 89c blind spots | Theses and assumptions with confidence, what each rests on, working confidence, verdicts only a person settles, and the Theses view; the Blind spots view with five kinds of knowing, Claude's creative lenses as proposals, and links that might open new research areas (spec/27). Each wraps `guardWrite`, `chatTools`, `viewLabel` and `draw`; 89c uses 89b's functions. |
| 71c motion | Stage motion: a change of stage glides to its new place, with the change said in words (spec/20). |
| 84a translate | Note languages and translation: the Languages part of the note dialog, Claude's translations on request and by workspace setting, Confirm to verify, the board in the reader's language, and the save rule that only Confirm verifies (spec/21). Wraps `validateRec`, `render`, `noteG`, `noteForm` and `VIEWS.settings`. |
| 84b derived | Derived notes: recipes (prompt or template), the Derived part of the note dialog, out-of-date and edited states, Confirm to check, Rebuild all in the Outputs view (spec/29). |
| 75a methods | Methods the research itself uses (spec/24): standards, frameworks, policies, processes, procedures and workflows as steps to follow, criteria to check against or a lens; steps, evidence, Confirm, the Methods view, and Claude's `get_methods`, `use_method`, `draft_steps`, `record_step`. Stores `topic.methods`; wraps `guardWrite`, `chatTools`, `viewLabel` and `draw`. Uses `kindLine` and `addResearchKinds` from 75 when present. |
| 76 markdown | Markdown to safe page elements and back, and Markdown as plain lines for the board (spec/16). |
| 77 rich edit | WYSIWYG in-place note editing: toolbar, keys, tables, paste as Markdown (spec/16). |
| 78 rich views | Notes formatted beyond the board: the note dialog's editor, table and list views, the page outline (spec/16). |
| 79 desktop | Install as a Claude desktop app, the app icon, the global Alt+Shift+N capture shortcut and the menu bar item (the `desktop` capability, spec/11). |
| 83 services | The one gate to outside services: `svcAllow(id)` asks the person once, keeps their list, and wraps `aiSample` (web search) and `connCall` (spec/12, security 10). |
| 84 image analysis | What a picture holds: Analyse picture (Claude reads sentiment, layout, words, things and data; the page counts the palette), findings as not-checked image properties with provenance, Confirm, Edit, Remove (spec/22). Wraps `imgFocus` and `boardState`; adds a context menu action. |
| 85 backup | Backup file, daily snapshots in the private store, and a checked, planned, journaled restore with Undo (spec/18). |
| 86 evidence | The Evidence view and research tools (stream R, spec/26): find sources with approved words, check citations and retractions, snapshots with their quote. 87 and 88 are kept for release 1 growth; 89 holds release 2. |
| 87 extract | Extract elements from a source, matched by name, code and other names; possible duplicates (stream R release 3, spec/26). |
| 88 standards | Standards lookup: the publisher's record beside the element until Use these (stream R release 3, spec/26). |
| 89 grade gaps | Evidence grades (rules, Claude, Accept) and the gap finder, added to the Evidence view (stream R release 2, spec/26). |
| 89a zotero | Reference manager link through the person's connector, and CSL-JSON download (stream R release 3, spec/26). |
| 89d content first | Tags page chrome (`cf-hide`, `cf-tool`) that the new interface hides (spec/28). Its lean switch is retired: 89h makes `cfTools` always true, so the classic layout shows every tool. Wraps `VIEWS.pages`, `sidePinned` and `draw`. |
| 89e-89o interface | The redesigned interface (spec/30). 89e: design tokens, the icon set (`icon`, `ibtn`, `tbtn`), the labels setting and the per-device switch for the new interface (`uiNew`, body class `ui2`). Styles are injected from the module and scoped to `body.ui2`. 89f-89g: the five jobs, the desktop rail, the top bar, the phone bottom bar and menu sheet, and the command palette (`uiPalette`); hooks `UI.tools` and `UI.ask` for the later steps. 89h-89l: board gestures, the element menu, the tool and note rings (wraps `ctxOpen`), Delete with Undo, the context strip (`uiStripOpen`), Tools and Reorder, the desktop dock and zoom; wraps `boardSvg`, `noteG` and `clickBox`. 89m-89o: the Ask sheet (plan, Confirm, one Undo), Draw with the draw bar, page colours and the picker, the sketch-to-notes offer, the screen budget (`uiFill`) and the new interface as the default; wraps `put`, `inkCol`, `boardSvg` and `draw`. |
| 90 shell | Start-up, routing (hash: `view-t<topic>-p<page>-s<selected>`, so Back and Forward work), header wiring. |

## Number registry

Module and spec numbers are claimed before work starts, so parallel work never takes the same number. Each claim is its own file in `numbers/`, named by the number or range (`84a.md`, `73-75.md`). Its frontmatter gives the spec file and `status: claimed` or `open PR`, and its text says what the module does.

A claim whose modules are all in `src/js` shows as merged. Check the table, add your file in your first PR, and take the next free number. `test/app.test.js` fails if a module from 50 up has no claim.

<!-- number-registry -->

Free: 52-69 for view types. 70-89 are full. A new feature module takes a letter after the module it depends on
(`NNa-name`). The build joins files in name order, so `84a-` loads after `84-`. Nothing may sort after `90-shell`,
because code there runs after start-up. Spec files: take the number after the highest one in `spec/` or in a claim.

## Working in parallel

1. One workstream, one branch, one PR. Keep each PR inside the files its stream owns.
2. Shared files (`00`-`04`, `90`, `styles.css`): add new code at the end of the file rather than editing in the middle, so merges stay clean.
3. `app/index.html` is generated and not committed, so branches never conflict on it. Run `node build.mjs` to make it.
4. Before pushing: `node build.mjs`, then `THOUGHTKNOT_CHROME=<chrome> npm run test:ai -- packages/research/test/app.test.js`, and the repository checks in docs/agents/HANDBOOK.md.
5. Update the spec in the same PR: `spec/NN-area.md` holds each area. CI (`check_spec.py`) fails a PR that changes `src/` without touching the spec, unless a commit message says `[spec: no change]`. Cite a published standard where one applies and spell out only the exceptions.
6. Never add rows to a shared table. A new area file starts with a `covers` line in its frontmatter. A new browser scenario gets `spec/09-tests/<name>.md`, one short point per line. The build makes the index and the tests table from them. `test/app.test.js` checks that every scenario has its file.
7. Only one session publishes the live artifact, and only from `main` after a merge, so two threads never race on the artifact version.

## Where the data lives

| Store | Path | Who can read it |
| --- | --- | --- |
| Private | `data/users/<user id>/rb/<collection>` | That person only, the app owner included. Everything starts here. |
| Shared | `shared_<collection>` | Everyone who can open this copy of the app. Only what someone shares. |
| Old shared | `<collection>` (top level) | Everyone. Data saved before private storage; the owner moves it with one click. |

`S.db` hides the split: `S.db.doc('items/x')` goes to the store that holds the item (or, for a new one, the store of its topic), so views keep using `put`, `patch` and `del`. Each loaded record carries `_home` (`p` or `s`), which is never saved. A topic shared in part keeps its full record private and a name-only stub (`stub: true`) in the shared store.

For Claude reading or fixing data with the database tools: a person's records are under their own private path, which only their own tools can read.

Named sharing: a copy of the app (same page and capabilities, empty database) that the owner shares from claude.ai. The Share dialog embeds the copy and sends it the workspace in batches (`{rb:'sync', seq, topic, docs, last, ids}`); the copy saves each batch into its shared store, acknowledges with `{rb:'ack', seq, ok}`, and on the last batch removes records the source no longer has. A copy accepts a sync only when its viewer is its owner.
