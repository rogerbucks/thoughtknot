# Handbook for AI sessions

The detail behind [AGENTS.md](../../AGENTS.md). Read the part you need when you need it.

ThoughtKnot now lives in `packages/thoughtknot/` (Node 24+ PWA and Tier 2 MCP App). Legacy packages (`core`, `research`,
`graph-spec`, `python`, `swift`, `requirements/`, `docker/`) and older scripts (`tests-first.mjs`,
`build-status-run.mjs`, `plain-docs.mjs`, and similar) are archived at git tag `archive/pre-studio-streamline`.

## Run the tests cheaply

- `npm run test:one -- <file...>` — targeted inner-loop run via `scripts/dev-fast.mjs test` (`run-ceiling.mjs` +
  `quiet-reporter.mjs`, `<2s` feedback on single test files).
- `npm run check:fast` — single-command preflight via `scripts/dev-fast.mjs check`: runs fast mechanical changed-file
  checks (`<= 385` lines under `packages/thoughtknot/src/`, `<= 100` lines/function, zero `innerHTML`/`outerHTML`/
  `insertAdjacentHTML`/`window.prompt(`, `web/index.html` vs `web/mcp-shell.html` parity) followed by `lint`,
  `format:check`, `check-classification.mjs --all`, `check-data-guard.mjs --all`, `db:rehearsal`, and `test:ai`.
- `node scripts/dev-fast.mjs ship-packet [base-ref]` — writes a compact changed-file & mechanical-check digest for tiered
  ship reviewers.
- `node packages/thoughtknot/src/tk-cli.mjs <cmd>` — forward-compatible Tier 2 CLI (`spaces`, `search`, `list`,
  `get`, `propose-note`, `propose-record`, `intake-run`, `link`, `review-diff`) routed through `src/space-plugin.mjs` /
  `src/space-router.mjs` + `src/mcp-handlers.mjs` (never raw SQLite; `private.sqlite` unreachable; Finance views and AI
  trust levels enforced; writes stamped `not checked`). Uses the connection for assistants without a secret;
  supports `--in <workspace-code>`, `--fields <comma-list>`, single-encoded `--json`, `--limit`/`--offset`, and optional
  `--summarize` / `--review-diff` via loopback/Tailscale `OmlxClient` that degrades cleanly offline.
- `npm run test:ai` — the whole suite, quietly. One line when all pass (`ok N tests`). For each failure: `file:line name`,
  a short expected and actual (cut at 200 characters), and the first stack frame in our code. Tests' own logging is
  dropped.
- `npm test` — the same suite, verbosely.
- `npm run db:rehearsal --workspace packages/thoughtknot` — database rehearsal check (also run by `pre-push`).
- Never run bare `node --test`: only `npm test`, `npm run test:ai`, `npm run test:one -- <file...>`, and
  `npm test --workspace packages/thoughtknot` are capped by `scripts/run-ceiling.mjs`. Its line
  `run-ceiling: stopped the run …` means a test runs away: fix the test.

## Which model, and when to use a helper

Roger approved this plan on 22 Dec 2026: great quality at lower cost.

| Job                                                         | Antigravity           | Claude           |
| ----------------------------------------------------------- | --------------------- | ---------------- |
| Building features, fixing hard bugs                         | Orchestrator (Neon)   | Opus (medium)    |
| Data integrity and security changes                         | Orchestrator (Carbon) | Opus (high)      |
| The weekly architecture review                              | Carbon (high)         | Fable (high)     |
| Fixed, scripted checks, and the review of each pull request | Hydrogen / flash      | Sonnet (default) |
| Read-only checks that are easy to verify, and wide searches | flash or flash_lite   | Haiku (default)  |

- **Keep the main session thin (~25K-35K tokens).** Any task reading `>3` files or writing `>150` lines delegates
  discovery to a read-only `scout`/`research` helper (`flash` / Haiku, returning `<600` tokens) and delegates
  multi-file worktree edits plus `npm run test:one` / `npm run check:fast` loops to an execution helper (`flash` /
  Sonnet for routine work, `pro` / Opus for deep architecture or security, returning `<400` tokens). Prefer targeted
  file edits over full-file rewrites so tool transcripts stay small.
- **Reuse one ship-review digest:** Run `node scripts/dev-fast.mjs ship-packet` once and feed that digest to the tiered
  ship reviewers (`2` data/security gates on `pro` / Opus, `8` quality/UX gates on `flash` / Sonnet) rather than
  re-reading the repository ten times.
- **Protect the prompt cache:** Never switch models mid-session once context exceeds `50K` tokens (switching models
  invalidates ~90% of the prompt KV cache; delegate or start a fresh session on the target model instead). Compact or
  hand off before parking an `>80K`-token session idle for more than `10` minutes.
- **Name the model for every helper.** Without one it runs on the session's own model. Antigravity uses
  `.agents/agents/`: `scout` searches on `flash`, and `reviewer` looks at a risky change on `pro`. Claude Code uses
  `.claude/agents/`: `scout` searches on Haiku, and `reviewer` looks at a risky change on Opus.
- **Use `/swarm` only for independent parallel slices.** Run workers on the execution model and `@verifier` on the
  planning model.
- **Raise the effort before you change the model.** Never review at low effort: it misses too much.
- **One feature, one session.** A long conversation is read again at every turn, so start a new one for the next feature.
- **Run slow checks side by side or in the background**, but stay inside one worktree per task.

## What CI runs

`.github/workflows/ci.yml` runs on every pull request and push to `main`:

- `lint`: `npm ci`, `npm audit signatures`, `npm run format:check`, `npm run lint`,
  `node scripts/check-classification.mjs --all`, and `node scripts/check-data-guard.mjs --all`.
- `test`: `npm ci` and `npm test` on Node 26. `test-lowest-node` does the same beside it on Node 24, the lowest supported
  version, and `test` passes only when both do.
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
- **PR metadata:** include `Requirements: #N` and `Closes #N` (or `Part of #N`), your `agent:` label (`agent:claude` or
  `agent:antigravity`), no `claude.ai/code/session_` link, no `Claude-Session:` trailer, no `Co-Authored-By:` AI
  trailer, and each test in the same commit as its code.
- **Sign off as Roger, never as an AI:** add
  `--trailer "Signed-off-by: Roger Bucks <264575592+rogerbucks@users.noreply.github.com>"` and never add
  `Co-Authored-By:` AI trailers. See [CONTRIBUTING.md](../../CONTRIBUTING.md), "Signing off your work".
- **When a dependency changes:** run `node scripts/notices.mjs` to update `THIRD_PARTY_NOTICES.md`.
- **Merging.** Mark the PR ready as soon as the full commands above pass on your machine. Do not wait for CI on the
  draft first: marking it ready starts CI again, beside the review, so the wait only adds about four minutes.
  The Auto-merge workflow (`dependabot-merge.yml`) turns auto-merge on, and the bot merges it as a merge commit once CI
  is green. Never merge or turn auto-merge on yourself.
- **When another build is pushing too:**
  - Before you start, list the files that open pull requests change (`gh api repos/{owner}/{repo}/pulls/N/files`). Take
    work that touches other files first.
  - Merge `main` in once, just before you mark a PR ready. After that, merge it in only for a conflict or when another PR
    changed the same files, because each push to a gated PR starts a new review.
  - `merge-conflict` on your PR means GitHub runs no checks on it. Merge `main` in and push. The label can take ten
    minutes, so if checks do not start, look at `mergeable_state` yourself.
  - Only one open PR at a time may add a file to `src/migrations/`. Say so in its title.
  - Put new screen code in a new file, and the app bundle finds it by its imports.
- **Gated areas wait for the review.** A pull request that touches `ships.json` release cuts, `.github/` workflows, or
  guard scripts (`scripts/review-gate.mjs`), or carries the `gemini-review` (or legacy `claude-review`) label, is labelled
  `awaiting-review` and merges only after deterministic CI and automated Gemini review (`gemini-review.yml`, using
  `GEMINI_API_KEY`) of its newest commit pass. Use `npm run push:ready` locally to run deterministic pre-push checks plus
  a read-only `agy -p` diff review before pushing and marking ready. Fix a serious finding with a push, or answer it in a
  comment and run the failed job again. If Gemini hits rate or quota limits, `gemini-review.yml` flags
  `review-quota-fallback` while keeping `awaiting-review` set. To unblock a `review-quota-fallback` PR:
  - **Backup review & recording:** The pull request owner or coordinator session runs a SHA-matched local Antigravity
    backup review against that exact `HEAD` commit (`npm run push:ready -- --dry-run` or `agy -p`) and records the exact
    `HEAD` SHA, verdict, and findings summary on the linked GitHub issue (or PR comment if unlocked, or session handoff).
  - **Merging:** Either re-run `Gemini review` once quota resets (`gh run rerun <id> --failed`), or **Roger** reviews
    and accepts the SHA-matched backup review, clears `awaiting-review` and `review-quota-fallback`, and merges. Sessions
    never merge directly or bypass failing checks.
- **If auto-merge stays off** after you mark it ready, turn it back to a draft, wait 30 seconds, and mark it ready again.

## Standing approvals

Roger has already said yes to these (22 Dec 2026), so do not ask again:

- An AI session may open, update and mark ready its own pull requests in `thoughtknot` and `skillknot`.
- The merge coordinator may add the `fixes-main` label to a pull request that repairs a red `main`.

Neither covers merging, a release, the repository's settings or a check that fails. Never add a `claude.ai/code/session_`
link to a commit or a pull request.

## Safe coding invariants

- **Worktree isolation:** Code in a sibling git worktree (e.g. `../ThoughtKnot-claude-<slug>` on `claude/<slug>`); never
  edit the primary checkout directly. If the worktree needs `node_modules`, clone or install it as a real directory
  (`cp -Rc ../ThoughtKnot/node_modules ./node_modules` or `npm ci`) — never symlink it, because
  `check-data-guard.mjs --push` rejects an untracked symlink.
- **DOM & security hygiene:** Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `window.prompt(`. Preserve strict
  CSP (`frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`, `form-action 'self'`).
- **Any language:** Show dates, numbers and money through `web/region.js`, and keep a new screen's words with
  `web/words.js`. The short list is in [docs/design/language-and-region.md](../design/language-and-region.md).
- **Tier 1 & external MCP boundaries:** `private/` and `private.sqlite` stay local in RAM and never cross MCP or cloud
  tools. Keep `external-research` and `/mcp/external` fail-closed (never load `private.sqlite`, `AppSettingsStore`,
  Keychain secrets, or Mission stores; return uniform `not_found` refusals for out-of-scope records).
- **Problem log:** record an unexpected error through `ctx.problems` ([problem-log.md](../design/problem-log.md)). Never add
  a message, title, id or address to it, and never let a tool return what it says.
- **Trust & watcher approval gates:** Every AI proposal stays `trust_status: "not checked"` with
  `created_by_kind: "ai"`. Only a human Confirm action promotes a record to `official`, and AI tools cannot change
  protected watcher settings (`enabled: true`, `allowed_hosts`, `email_to`, `macos_notify`, `trust_level`,
  `working_ttl_days`).
- **Size caps, copy & public safety:** Keep `packages/thoughtknot/src/` files `<= 385` lines and functions `<= 100`
  lines. Zero user-visible legacy `"Studio"` copy, zero absolute home-folder paths, and zero personal data in code,
  tests, docs, or commits.
- **Supply-chain policy (`test/policy.test.js`):** Only `better-sqlite3-multiple-ciphers` and `@simplewebauthn/server`
  are allowed as runtime dependencies in `packages/thoughtknot` (none in other packages), all dependencies pinned to
  exact versions, Node built-in test runner only, and GitHub Actions `uses:` pinned to 40-character commit SHAs.
- **Fresh-eyes review on risky changes:** Run `.claude/agents/reviewer.md` (`model: opus`, `effort: high`) or
  `.agents/agents/reviewer.md` (`model: pro`) before marking ready any PR touching SQLCipher/migrations, Tier 1,
  auth/passkeys, MCP scope/tokens, watchers, or backup/restore.

## SQLCipher 4 storage standard

Keep every encrypted SQLCipher 4 database fast, consistent, and safe from its first table onwards. Let the shared
engine, migrations, backup CLI, and tests check each change for you.

- **One way to open encrypted vaults:** In Node code, open on-disk vaults only through
  [packages/thoughtknot/src/sqlite-engine.mjs](../../packages/thoughtknot/src/sqlite-engine.mjs) (`openEncryptedSqlite`,
  `openResearchDb`, `openPrivateDb`, `StudioSqliteDb`). Mandatory SQLCipher 4 PRAGMA order: `cipher = 'sqlcipher'` and
  `legacy = 4` must run before `key = "x'...'"`.
- **Two separate encrypted databases (`better-sqlite3-multiple-ciphers`):**
  - **`research.sqlite` (Tier 2):** encrypted workspace database (`cache_size = -16000`, `temp_store = MEMORY`, WAL
    mode, cross-process change detection via `PRAGMA data_version` and `vault_meta.change_seq`).
  - **`private.sqlite` (Tier 1):** encrypted on-disk database owned exclusively by `server.mjs` (`mode 0600`,
    `temp_store = MEMORY`, `mmap_size = 0`, `secure_delete = ON`). Its key lives only in RAM while unlocked via
    `PrivateKeyRing`; clean lock/close verifies `wal_checkpoint(TRUNCATE)` before zeroizing `-wal` and `-shm` sidecars
    (`zeroizeSidecars`). Tier 1 never crosses MCP or cloud tools.
- **Version every schema change:** Add numbered `.sql` files under `packages/thoughtknot/src/migrations/` (`001`–`007`)
  and run them through `applyMigrations` in
  [packages/thoughtknot/src/sqlite-migrations.mjs](../../packages/thoughtknot/src/sqlite-migrations.mjs). Migrations
  enforce SHA-256 checksum drift detection in `vault_meta` and create pre-migration encrypted `VACUUM INTO` snapshots
  (retaining the latest 3) before upgrading existing databases.
  - All pending files run in one transaction, so a stop part-way leaves the vault at its old format.
  - A file that only adds tables or columns should say so with `-- oldest_reader: N`, the oldest format whose app can
    still open the vault. Without that line, older apps refuse the vault. Changing or removing anything old needs no
    line. Both cases are tested in `test/going-back-to-an-older-app.test.mjs`.
  - A new table or column needs a row in `test/full-vault-fixture.mjs`, and a new MCP tool needs its calls in
    `test/assistant-boundaries.test.mjs`. The tests fail until they are there.
  - `view_overrides` rows with an `owner_id` starting `app:` are kept for layout settings, not saved views.
- **Batch writes and detect conflicts:** Wrap multi-row writes in `BEGIN IMMEDIATE ... COMMIT` through
  `StudioSqliteDb.writeImmediate` (which atomically bumps `vault_meta.change_seq`), and use `casUpdate` for optimistic
  `WHERE rev = ?` updates.
- **Online encrypted backups and recovery:** Take consistent snapshots with `VACUUM INTO` via
  [packages/thoughtknot/src/vault-backup.mjs](../../packages/thoughtknot/src/vault-backup.mjs) and
  [packages/thoughtknot/src/backup-restore.mjs](../../packages/thoughtknot/src/backup-restore.mjs) (copying immutable
  blobs and wrapped Tier 1 `.vault-key.json` first, and checking that snapshots never carry plaintext SQLite headers).
  Use [packages/thoughtknot/src/backup-cli.mjs](../../packages/thoughtknot/src/backup-cli.mjs) for `backup` (default,
  `--once`, `--keep`, `--backup-dir` / `--backup-root`, `--launchd-plist`), `verify --from <dir>`, and
  `restore --from <dir> --to <dir> [--force]`. Rehearse migrations and Canonical Bundle round-trip parity on disposable
  copies with `node packages/thoughtknot/src/db-rehearsal.mjs --vault <path>` (never mutates the source DB).
- **Legacy JSON fallback note:** `packages/thoughtknot/src/sqlite-kit.mjs` (`node:sqlite`) remains only for legacy JSON
  vault FTS caches (`research/.cache/thoughtknot.sqlite` and `:memory:` for `private/`), never for primary SQLCipher 4
  vaults. A command that saves research notes needs `research.sqlite` to be there (`src/command-store.mjs`), and never writes them
  as plain files.

## Content model & container authoring

ThoughtKnot separates canonical data from arrangement (`Content != Placement != Layout`) across `THOUGHTKNOT_TOOLS`
(**38 total: 26 AI-callable, 12 app-only**):

- **Three roles (`006_container_roles.sql`):**
  - **Elements (`role="element"`):** reusable content records (`note`, `items`, `media`). Creating a note via
    `thoughtknot_propose_note` automatically creates a real topic-container placement (`placement-auto.mjs`).
  - **Containers-with-Layouts (`role="container"`):** `topic` (default layout `spatial`), `page`, `section`, `mission`,
    `grouping`, or promoted notes/items (default layout `flow`). Supported `default_layout` modes: `flow`, `spatial`,
    `columns`, `grid`, `tabs`, `table`, `chart`; optional `default_chrome` (`unbounded`, `whisper`, `boxed`) and
    `nesting_style` (`flush`, `indented`).
  - **Lenses (`role="lens"`):** live query views (`livelists`) with empty `content_json` (`{}`).
- **Promotion & non-destructive reuse:** `promoteNodeToContainer` (or `promoteParent: true` in
  `thoughtknot_propose_placements`) upgrades only `note`/`items` elements to `role="container"` while preserving
  `content_json`, `trust_status`, `verified_at`, and `rev`. Elements can be placed in multiple containers/groupings at
  once; removing a placement deletes only the placement row, never the underlying element.
- **MCP authoring tools:**
  - `thoughtknot_propose_container`: creates or updates a container and optional atomic child placements without
    mutating canonical child records. Validates children exist, rejects self-loops and cycles, and always stamps
    `trust_status: "not checked"` and `created_by_kind: "ai"`.
  - `thoughtknot_propose_placements`: creates, reorders, or positions placements in a container (`mode: "upsert"` or
    `"replace_ai_only"`). `replace_ai_only` never deletes or overwrites human-created placements.
  - `thoughtknot_propose_page`: authors curated topic-scoped `pages` records plus ordered placements without mutating
    underlying content.
- **Safety & trust gates:** Tier 1 (`private/`) references are rejected, `official` is refused for AI actors (and
  substantive AI updates demote previously `official` containers to `not checked`), and `thoughtknot_save_watcher`
  blocks AI edits to `enabled: true`, `allowed_hosts`, `email_to`, `macos_notify`, `trust_level`, or `working_ttl_days`
  without local human approval.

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
