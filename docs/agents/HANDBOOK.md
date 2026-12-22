# Handbook for AI sessions

The detail behind [AGENTS.md](../../AGENTS.md). Read the part you need when you need it.

## Run the tests cheaply

- `npm run test:ai` — the whole JavaScript suite, quietly. One line when all pass (`ok N tests`). For each failure:
  `file:line  name`, a short expected and actual (cut at 200 characters), and the first stack frame in our code. Tests'
  own logging is dropped. One file: `npm run test:ai -- path/to/file.test.js`; `npm run -s` hides npm's banner.
- `npm run test:changed` — only the tests a change reaches: those named after it and every test that imports it, directly
  or through other modules. The whole suite runs, saying why, for `package.json`, a workflow or a file no test reaches;
  `-- --list` shows the plan. A folder named in pieces is missed, so run the full suite before a merge.
- `npm run test:ai:py` — the Python library's tests, quietly (needs `uv`). Add test file names to run only those.
- Write docs and comments in plain language for ADHD readers: `node scripts/plain-docs.mjs <path>` lists what to fix.
- Never run bare `node --test`: only these npm scripts and `npm test` are capped, by `scripts/run-ceiling.mjs`. Its
  line `run-ceiling: stopped the run …` means a test runs away: fix the test; raise `THOUGHTKNOT_TEST_*` only if need be.

## Which model, and when to use a helper

Roger approved this plan on 22 Dec 2026: great quality at lower cost.

| Job | Model | Effort |
| --- | --- | --- |
| Building features, fixing hard bugs | Opus | medium |
| Data integrity and security changes | Opus | high |
| The weekly architecture review | Fable | high |
| Fixed, scripted checks, and the review of each pull request | Sonnet | default |
| Read-only checks that are easy to verify, and wide searches | Haiku | default |

- **Work alone by default.** A helper (subagent) pays off when the work is too big for one conversation, or when a wide
  search would fill it. Otherwise it costs more and loses detail.
- **Name the model for every helper.** Without one it runs on the session's own model. `.claude/agents/` has two:
  `scout` searches on Haiku, and `reviewer` looks at a risky change on Opus.
- **Raise the effort before you change the model.** Never review at low effort: it misses too much.
- **One feature, one session.** A long conversation is read again at every turn, so start a new one for the next feature.
- **Run slow checks side by side or in the background**, but never two `npm run prepare-pr` in one worktree.

## What CI runs

A pull request, draft or ready, runs only the tests its change reaches (`scripts/ci-plan.mjs`). It also runs `GUARDS`,
the few tests that read the whole repository, such as the areas of `requirements/architecture.gql`. The safety checks
always run: lint, types, the build, tests-first and the PR checks. The code scan runs whenever code changed. Main, the
nightly and a release run everything. Add the label `ci:full` to a pull request to run everything from its next push.

A change to an app, a package nothing else uses, runs only that app's tests and the quick repository tests. See
CONTRIBUTING.md, "What CI runs for a change".

## Before a merge: the full commands

`npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `node scripts/check-classification.mjs --all`;
in `python/graph_spec` also `uv run --locked ruff check`, `ruff format --check` and
`python -m unittest discover -s tests`.

On a CI failure, read only the failed job's log: `gh run view <id> --log-failed`. Not the whole run.

## Before you open a pull request

- **Merge commits only**, never squash or rebase. `pr-checks.yml` checks the rest: a `Requirements:` line, your
  `agent:` label, no `Claude-Session:` link, and each test in one commit with its code.
- **Never disorient the user.** In every view, keep the person's place, glide instead of jumping, move nothing
  unasked and give a way back. The rules are principle 8 in `requirements/ethos.gql`, shown on the wiki's Ethos page.
- **Sign off as Roger, never as an AI:** CONTRIBUTING.md, "Signing off your work", gives the exact line. CI checks it.
- **Rewrite what CI checks.** A test: `node scripts/tests-first.mjs --update`, or `node scripts/tests-first.mjs --excuse`
  for one that passed first. A whole file not replayed in a commit: `--excuse --whole-file`, one reason for all of it
  (CONTRIBUTING.md, "Tests seen failing first"). A doc: `node scripts/plain-docs.mjs`.
- **More of the same.** A dependency: `node scripts/notices.mjs`. A slice done: `node scripts/readme-status.mjs --write`.
  A fixed sleep removed: `node scripts/fixed-sleeps.mjs --tighten`.
- **Merging.** Mark it ready. No "all good" needed. The Auto-merge workflow (`dependabot-merge.yml`) turns auto-merge on,
  and the bot merges it as a merge commit once CI is green. Never merge or turn auto-merge on yourself: the merge
  commit would then carry a person's name.
- **If auto-merge stays off** after you mark it ready, turn it back to a draft, wait 30 seconds, and mark it ready again.

## Standing approvals

Roger has already said yes to these (22 Dec 2026), so do not ask again:

- An AI session may open, update and mark ready its own pull requests in `thoughtknot` and `skillknot`.
- The merge coordinator may add the `fixes-main` label to a pull request that repairs a red `main`.

Neither covers merging, a release, the repository's settings or a check that fails. Never add a claude.ai session link
to a commit or a pull request.

## Where things live

- [CONTRIBUTING.md](../../CONTRIBUTING.md) — how a change is made (spec, then test, then code), the conventions, the naming.
- [packages/core/GUIDE.md](../../packages/core/GUIDE.md) — the host-free core: reading, drawing, edits.
- [packages/graph-spec/GUIDE.md](../../packages/graph-spec/GUIDE.md) — the graph format library in plain JavaScript.
- [packages/sync/GUIDE.md](../../packages/sync/GUIDE.md) — sync between devices: the five layers and the keys.
- [packages/boundary/GUIDE.md](../../packages/boundary/GUIDE.md) and [packages/web/GUIDE.md](../../packages/web/GUIDE.md)
  — what crosses to work, and the web layer.
- The hosts: [packages/obsidian/GUIDE.md](../../packages/obsidian/GUIDE.md),
  [packages/claude-code/GUIDE.md](../../packages/claude-code/GUIDE.md), [packages/app/GUIDE.md](../../packages/app/GUIDE.md),
  [packages/vscode/GUIDE.md](../../packages/vscode/GUIDE.md).
- [packages/cowork/GUIDE.md](../../packages/cowork/GUIDE.md) — the Copilot Cowork skill.
- [packages/research/GUIDE.md](../../packages/research/GUIDE.md) — the research app, a single-file Claude artifact.
- [python/graph_spec/GUIDE.md](../../python/graph_spec/GUIDE.md) — the Python library.
- Tests mirror the code: `src/zoom.ts` is tested in `test/zoom.test.js`. Tests that span modules sit in the root `test/`
  and are listed in [docs/tests-that-span-modules.md](tests-that-span-modules.md).
- `scripts/` — tools that run from the command line: the quiet runners, `tests-first.mjs`, `check-classification.mjs`, `check-parse.mjs` (the pre-commit parse check).
- `test-vault/` — run `scripts/reset-test-vault.mjs` before and after any session in it, to restore it.

## Files never to read

A search skips these (`.ignore`); do not open them either. They are generated or bulky, and reading one costs thousands
of tokens for nothing. Change them only by running the command that makes them.

- `packages/graph-spec/dist/`, `dist/`, `packages/app/src-tauri/target/` — build output; `npm run build`, `cargo build`.
- `main.js` — the built plugin; CI builds it from a tag.
- `packages/claude-code/mod/hooks/graph.js` and `packages/claude-code/mod/bin/` — the built mod; `npm run build`.
- `package-lock.json`, `python/graph_spec/uv.lock`, `packages/app/src-tauri/Cargo.lock` — lock files.
- `test/tests-first/` — the record of tests seen failing first, a file per commit; `node scripts/tests-first.mjs --update` writes it.
- `THIRD_PARTY_NOTICES.md` — made by `node scripts/notices.mjs`. `public-api.json` is no longer committed: the code is the declaration (a local copy: `node scripts/public-api.mjs --update`).
- `licences/texts/` — the licence texts those notices quote.
- `packages/research/tests/fixtures/pdf-pack.json` — the PDF scenario's small fonts; `node packages/research/pdf-pack.mjs --fixture`.
- `packages/research/src/fonts/` — the app's screen fonts, Latin subsets of the pins in `ui-fonts.json`; `node packages/research/ui-font-pack.mjs`.
- `test-vault/.obsidian/` — the test vault's settings and plugin copies.

Search one on purpose with `rg --no-ignore PATTERN path`.
