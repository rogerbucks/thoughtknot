# Contributing

**Who can contribute.** For now, only collaborators may open pull requests and issues. This holds until the community
release. Ideas, questions and bug reports are welcome in
[GitHub Discussions](https://github.com/rogerbucks/thoughtknot/discussions), which anyone may join. To ask to join as a
collaborator, start a discussion there and say what you would like to work on.

ThoughtKnot lives in `packages/thoughtknot/` (a local-first Node 24+ PWA and Tier 2 MCP App). Legacy packages (`core`,
`research`, `graph-spec`, `python`, `swift`, `requirements/`, `docker/`) and older scripts such as
`scripts/tests-first.mjs` and `scripts/build-status-run.mjs` were archived at git tag `archive/pre-studio-streamline`.

## How a change is made

- **Start from an issue.** Every change is tied to an issue on the repository's GitHub Project, with a `Requirements:`
  line in the pull request body (for example, the issue or requirement id).
- **Keep each test with its code.** Add or update tests in the same commit as the code they cover.
- **Every change goes through a pull request.** No one pushes straight to `main`. Merge commits only — never squash or
  rebase.
- **Auto-merge lands green pull requests.** Add your `agent:` label (`agent:claude` or `agent:antigravity`) and mark the
  pull request ready when checks pass. The Auto-merge workflow merges it once CI is green, so never merge directly. A
  gated pull request (touching release, workflow, or guard paths in `scripts/review-gate.mjs`, or carrying the
  `gemini-review` label) also waits for Gemini's review to pass.
- **UK spelling** in code, comments, messages and the interface.
- **Plain language for every reader, ADHD readers included.** Keep sentences short and direct, lead with the point, and
  use lists and tables where they help. Leave out filler words.

## Checks and tests

Run these checks before opening or pushing a pull request:

```sh
npm run format:check
npm run lint
npm test
node scripts/check-classification.mjs --all
node scripts/check-data-guard.mjs --all
npm run db:rehearsal --workspace packages/thoughtknot
```

- **`npm run test:ai`** runs the full test suite quietly (one line when all pass, concise failure summaries otherwise).
- **`npm test`** runs the full suite verbosely. Both are capped by `scripts/run-ceiling.mjs` — never run bare
  `node --test`.
- **Local git hooks** (`git config core.hooksPath .githooks`):
  - `pre-commit` runs `check-classification.mjs`, `check-data-guard.mjs --staged`, and `check-parse.mjs`.
  - `pre-push` runs `check-data-guard.mjs --push`, `format:check`, `lint`, `test:ai`, and `db:rehearsal`.
- **CI** (`.github/workflows/ci.yml`) runs `npm audit signatures`, `format:check`, `lint`,
  `check-classification.mjs --all`, `check-data-guard.mjs --all`, `npm test`, and CodeQL (`scripts/code-scan.mjs`).

On a CI failure, read only the failed job's log: `gh run view <id> --log-failed`.

## Signing off your work

Every commit in a pull request ends with a sign-off line under the
[Developer Certificate of Origin](https://developercertificate.org):

```
Signed-off-by: Your Name <you@example.com>
```

`git commit -s` adds it.

- **A commit any AI agent writes carries Roger's sign-off, not the agent's.** Claude and Antigravity are such agents. End
  the commit with: `Signed-off-by: Roger Bucks <264575592+rogerbucks@users.noreply.github.com>`. Add it with
  `git commit --trailer`.
- **No private session links.** Never add a `claude.ai/code/session_` link or `Claude-Session:` trailer to a commit or
  pull request body.

The project is licensed under the [Mozilla Public License 2.0](LICENSE). People who take part follow the
[code of conduct](CODE_OF_CONDUCT.md), and a fork goes by its own name ([TRADEMARKS.md](TRADEMARKS.md)). Report security
problems in private, as [SECURITY.md](SECURITY.md) says, never in a public issue.

## Code style and naming

- **Formatter:** Prettier for JavaScript, CSS, JSON and YAML (`.prettierrc.json`: 120 characters, single quotes). Run
  `npm run format` to fix formatting and `npm run format:check` to verify.
- **Linter:** ESLint (`eslint.config.mjs`) via `npm run lint` with `--max-warnings 0`.
- **Pinned tools:** Dependencies are pinned to exact versions (`@simplewebauthn/server` `14.2.1` and
  `better-sqlite3-multiple-ciphers` `13.2.0`), install scripts are disabled (`.npmrc`), and tests use Node's built-in
  test runner only. `test/policy.test.js` checks these rules.
- **Files:** kebab-case (`sqlite-engine.mjs`). Tests mirror code under `packages/thoughtknot/test/*.test.mjs`.
- **Names:** PascalCase for classes and types, camelCase for functions, methods and variables, `UPPER_SNAKE` for
  module-level constants. Prefix unused parameters with `_`.
- **Tier boundary:** Tier 1 (`private.sqlite`) stays strictly local, encrypted at rest with SQLCipher 4, and unlocked
  only in RAM (WAL/SHM sidecars are checkpointed and zeroized on clean lock or exit). It never crosses the MCP server
  or cloud tools.

## Layout

- `packages/thoughtknot/src/`: Node 24+ server, embedded SQLCipher 4 engine (`sqlite-engine.mjs`,
  `sqlite-migrations.mjs`, `research.sqlite` / `private.sqlite`), online encrypted backup/verify/restore CLIs
  (`backup-cli.mjs`, `backup-restore.mjs`, `vault-backup.mjs`, `db-rehearsal.mjs --vault <path>`), declarative Type &
  Field Registry (47 collections, 16 live Mission stores including `glossary` parity), intake (`intake-cli.mjs` still
  retains legacy JSON fallback, while `fastmail-intake.mjs` routes to `SqliteVaultStore` when local `research.sqlite`
  exists), watchers, and MCP server. `sqlite-kit.mjs` remains only for legacy JSON vault FTS caches. Guide:
  [packages/thoughtknot/GUIDE.md](packages/thoughtknot/GUIDE.md).
- `packages/thoughtknot/src/migrations/`: Versioned SQLCipher 4 schema migrations (`001_init.sql`,
  `002_node_tags.sql`, `003_nodes_fts_integrity.sql`, `004_scale_indexes.sql`).
- `packages/thoughtknot/web/`: Native browser ES module host app (`/`, `index.html`: auth, Tier 1 unlock, Confirm) and
  unified Tier 2 shell (`/app`, `mcp-shell.html` + `mcp-app.js`, shared with the Antigravity MCP App until `#3161`
  converges; `#hostAuthBar` stays hidden unless `window.__tkHostApi` is injected, and `{{BRIDGE_JS}}` runs before
  `{{APP_JS}}`).
- `packages/thoughtknot/test/`: Node built-in test suite (`*.test.mjs`).
- `scripts/`: Repo checks and helpers (`check-classification.mjs`, `check-data-guard.mjs`, `check-parse.mjs`,
  `code-scan.mjs`, `git-env.mjs`, `notices.mjs`, `pre-push.mjs`, `quality-secrets.mjs`, `quiet-reporter.mjs`,
  `run-ceiling.mjs`).
- `test/policy.test.js`: Repository policy checks (MPL-2.0 licence, exact pins, allowed runtime dependencies,
  SHA-pinned Actions, no `write-all` permissions).
- `docs/agents/`: Short operating guides for AI sessions (`HANDBOOK.md`, `ROLES.md`).

## Who may write what

Every workflow defaults to a read-only token (`contents: read`). Only the jobs below ask for write permissions.

| Workflow | Job | Writes | Why |
| --- | --- | --- | --- |
| `gemini-review` | `flag-quota` | pull requests | Labels a gated pull request `review-quota-fallback` (leaving `awaiting-review` set) if Gemini hits rate or quota limits. |
| `gemini-review` | `release` | contents, pull requests (plus `actions: read`) | Turns auto-merge on for a gated or `gemini-review`-labelled pull request once its review has passed. |
| `dependabot-merge` | `merge` | contents, pull requests (plus `actions: read`) | Turns auto-merge on (merge commits) for Dependabot and ready owner pull requests, or labels a gated/`gemini-review` one `awaiting-review`. |
| `lock-conversations` | `lock` | pull requests | Locks each pull request's conversation, as only collaborators contribute. |
| `main-guard` | `guard` | actions, contents, pull requests | Starts CI and `stuck-prs` on `main` after bot merges, and holds or releases auto-merge while `main` fails. |
| `project-status` | `sync` | issues | Clears `in-progress` and syncs linked GitHub Project status on issue/PR events. |
| `project-status` | `sweep` | issues (plus `contents: read`, `pull-requests: read`) | Sweeps recently merged PRs on `main` to close linked issues and update Project status. |
| `stuck-prs` | `flag` | pull requests | Labels a pull request that conflicts with `main`, or whose auto-merge waits on a check that never ran. |
| `wiki` | `publish` | contents | Makes the GitHub wiki the same as `wiki/`. It counts as the repository's contents. |
