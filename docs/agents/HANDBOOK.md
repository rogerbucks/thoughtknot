# Handbook for AI sessions

The detail behind [AGENTS.md](../../AGENTS.md). Read the part you need when you need it.

ThoughtKnot now lives in `packages/thoughtknot/` (Node 24+ PWA and Tier 2 MCP App). Legacy packages (`core`, `research`,
`graph-spec`, `python`, `swift`, `requirements/`, `docker/`) and older scripts (`tests-first.mjs`,
`build-status-run.mjs`, `plain-docs.mjs`, and similar) are archived at git tag `archive/pre-studio-streamline`.

## Run the tests cheaply

- `npm run test:ai` — the whole suite, quietly. One line when all pass (`ok N tests`). For each failure: `file:line name`,
  a short expected and actual (cut at 200 characters), and the first stack frame in our code. Tests' own logging is
  dropped.
- `npm test` — the same suite, verbosely.
- `npm run db:rehearsal --workspace packages/thoughtknot` — database rehearsal check (also run by `pre-push`).
- Never run bare `node --test`: only `npm test`, `npm run test:ai`, and `npm test --workspace packages/thoughtknot` are
  capped by `scripts/run-ceiling.mjs`. Its line `run-ceiling: stopped the run …` means a test runs away: fix the test.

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
- **Run slow checks side by side or in the background**, but stay inside one worktree per task.

## What CI runs

`.github/workflows/ci.yml` runs on every pull request and push to `main`:

- `lint`: `npm ci`, `npm audit signatures`, `npm run format:check`, `npm run lint`,
  `node scripts/check-classification.mjs --all`, and `node scripts/check-data-guard.mjs --all`.
- `test`: `npm ci` and `npm test`.
- `code-scan`: CodeQL analysis (`javascript-typescript, actions`) checked by `scripts/code-scan.mjs`.
- `public-readiness`: `node scripts/check-classification.mjs --all` and `node scripts/check-data-guard.mjs --all`.

## Before a merge: the full commands

```sh
npm test
npm run lint
npm run format:check
node scripts/check-classification.mjs --all
node scripts/check-data-guard.mjs --all
npm run db:rehearsal --workspace packages/thoughtknot
```

On a CI failure, read only the failed job's log: `gh run view <id> --log-failed`. Not the whole run.

## Before you open a pull request

- **Merge commits only**, never squash or rebase.
- **PR metadata:** include a `Requirements:` line, your `agent:` label (`agent:claude` or `agent:antigravity`), no
  `claude.ai/code/session_` link or `Claude-Session:` trailer, and each test in the same commit as its code.
- **Sign off as Roger, never as an AI:** [CONTRIBUTING.md](../../CONTRIBUTING.md), "Signing off your work", gives the
  exact line.
- **When a dependency changes:** run `node scripts/notices.mjs` to update `THIRD_PARTY_NOTICES.md`.
- **Merging.** Mark the PR ready once checks pass. The Auto-merge workflow (`dependabot-merge.yml`) turns auto-merge on,
  and the bot merges it as a merge commit once CI is green. Never merge or turn auto-merge on yourself.
- **If auto-merge stays off** after you mark it ready, turn it back to a draft, wait 30 seconds, and mark it ready again.

## Standing approvals

Roger has already said yes to these (22 Dec 2026), so do not ask again:

- An AI session may open, update and mark ready its own pull requests in `thoughtknot` and `skillknot`.
- The merge coordinator may add the `fixes-main` label to a pull request that repairs a red `main`.

Neither covers merging, a release, the repository's settings or a check that fails. Never add a `claude.ai/code/session_`
link to a commit or a pull request.

## SQLite standard

Keep every SQLite database fast from its first table onwards. Do not rely on memory; let the shared helper and tests
check each change for you.

- **One way to open a database:** In Node code, open SQLite only through
  [packages/thoughtknot/src/sqlite-kit.mjs](../../packages/thoughtknot/src/sqlite-kit.mjs) (`openSqlite`, `migrateSqlite`,
  `runInTransaction`, `closeSqlite`).
- **Version every schema change:** Use `PRAGMA user_version` with ordered migrations inside `migrateSqlite`. Never edit
  a live table ad hoc without a migration step and an upgrade test.
- **Batch every multi-row write:** Wrap multi-row inserts, updates and deletes in `BEGIN IMMEDIATE ... COMMIT` through
  `runInTransaction` (or `sqliteBackend`'s transaction wrapper). Write freshness or version markers last so a failed
  write can never look fresh.
- **Prove every hot query with a plan check:** Add every new `WHERE`, `DELETE`, `JOIN` or `ORDER BY` query to the
  `EXPLAIN QUERY PLAN` suite in [packages/thoughtknot/test/sqlite-kit.test.mjs](../../packages/thoughtknot/test/sqlite-kit.test.mjs).
  An unintended full-table `SCAN` or `USE TEMP B-TREE` fails the run.
- **Keep private search in memory:** Tier 1 (`private/`) indexes must open `:memory:` with the `memory` profile only.
  Never write private plaintext to a disk `.sqlite` file.

## Where things live

- [CONTRIBUTING.md](../../CONTRIBUTING.md) — conventions, checks, signing off, and workflow permissions.
- [packages/thoughtknot/GUIDE.md](../../packages/thoughtknot/GUIDE.md) — app layout, storage rules, and tests.
- [packages/thoughtknot/AGENTS.md](../../packages/thoughtknot/AGENTS.md) — app-specific agent instructions.
- `test/policy.test.js` — repository policy checks (licence, exact pins, allowed runtime deps, SHA-pinned Actions).
- `scripts/` — command-line checks and helpers (`check-classification.mjs`, `check-data-guard.mjs`, `check-parse.mjs`,
  `code-scan.mjs`, `git-env.mjs`, `notices.mjs`, `pre-push.mjs`, `quality-secrets.mjs`, `quiet-reporter.mjs`,
  `run-ceiling.mjs`).

## Files never to read

A search skips these (`.ignore`); do not open them either. They are generated or bulky, and reading one costs tokens for
nothing. Change them only by running the command that makes them (where active).

- `dist/` — local build output, if present.
- `package-lock.json` — npm lock file.
- `test/tests-first/` — legacy tests-first replay records retained from pre-streamline commits
  (`archive/pre-studio-streamline`).
- `THIRD_PARTY_NOTICES.md` — generated by `node scripts/notices.mjs`.
- `licences/texts/` — third-party licence texts referenced by those notices.

Search one on purpose with `rg --no-ignore PATTERN path`.
