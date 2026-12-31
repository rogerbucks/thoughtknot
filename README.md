# ThoughtKnot

ThoughtKnot is a local-first visual thinking, mission, and research workspace (`packages/thoughtknot/`). It runs as a Node 24+
local web app (PWA) and a Tier 2 MCP App, with native browser ES modules and no build step.

Legacy packages (`core`, `research`, `graph-spec`, `python`, `swift`, `requirements/`, `docker/`) were archived at git
tag `archive/pre-studio-streamline`.

## At a glance

| You want to | Go to |
| --- | --- |
| Know what it sends, and when | [Privacy and network use](#privacy-and-network-use) |
| Build it or change it | [Developing](#developing) and [CONTRIBUTING.md](CONTRIBUTING.md) |
| Explore the app package | [packages/thoughtknot/GUIDE.md](packages/thoughtknot/GUIDE.md) and [packages/thoughtknot/README.md](packages/thoughtknot/README.md) |

## What is here

- `packages/thoughtknot/`: the local-first visual thinking, mission, and research app (`src/`, `src/migrations/`, `web/`,
  and `test/`).
- `scripts/`: repository checks and test helpers (`check-classification.mjs`, `check-data-guard.mjs`,
  `check-parse.mjs`, `code-scan.mjs`, `notices.mjs`, `pre-push.mjs`, `quiet-reporter.mjs`, `run-ceiling.mjs`).
- `test/`: repository policy checks (`policy.test.js`). Legacy tests-first replay records remain in
  `test/tests-first/` for history.
- `docs/agents/`: short guides for AI sessions (`HANDBOOK.md` and `ROLES.md`).
- `licences/` and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): bundled third-party licence texts and notices.

## Privacy and network use

The short version is the [privacy page](https://thoughtknot.app/privacy.html). It explains what is kept, where, for how
long, and how to delete it.

ThoughtKnot stores data in two separate encrypted SQLCipher 4 databases (via `better-sqlite3-multiple-ciphers`,
using WAL mode with zeroized sidecars on clean lock/exit for Tier 1):

- **`research.sqlite` (Tier 2):** encrypted workspace store holding all 47 collections (from the declarative Type &
  Field Registry) and all 16 live Mission stores (including `glossary` read/write parity). Supports legacy JSON vaults
  via `src/legacy-migrate.mjs`.
- **`private.sqlite` (Tier 1):** encrypted host-exclusive store unlocked only in RAM via the local passphrase /
  WebAuthn passkey flow. WAL/SHM sidecars are checkpointed and zeroized on clean lock or exit. Tier 1 never crosses the
  MCP server or cloud tools.

CLI routing note: `src/fastmail-intake.mjs` opens `SqliteVaultStore` automatically when a local `research.sqlite` is
present, whereas `src/intake-cli.mjs` still retains its legacy JSON `VaultStore` fallback (mirroring changes when a
coordinator is active).

### Web routes (`/` vs `/app`)

**In the browser, `/` is the one front door.** Roger decided it on 1 January 2027. The `/app` screens fold into it over time,
and Antigravity keeps its own window. What has to move first is in #3349, section 8. Until then both work, on the same notes.

- **`/` (`web/index.html`):** local host auth, Tier 1 unlock/lock, and Confirm controls.
- **`/app` (`web/mcp-shell.html` + `web/mcp-app.js`):** unified Tier 2 shell shared with the Antigravity MCP App.
  `#hostAuthBar` stays hidden in MCP App mode and is revealed only when the local host injects `window.__tkHostApi`.
  `{{BRIDGE_JS}}` is always placed before `{{APP_JS}}` so bridge hooks exist before app initialisation.

No code here sends your notes to a server of ours, as there is none.

## Developing

You need Node 24 or later. [CONTRIBUTING.md](CONTRIBUTING.md) covers conventions and review rules.

```sh
npm ci
git config core.hooksPath .githooks
npm start
```

To run the Tier 2 MCP server instead:

```sh
THOUGHTKNOT_VAULT_ROOT=/path/to/vault npm run mcp
```

### Backups, verification, and rehearsal

Online encrypted backups use SQLCipher `VACUUM INTO` (`src/backup-cli.mjs` opens `research.sqlite` read-only and copies
locked `private.sqlite` ciphertext plus wrapped `private/.vault-key.json`):

```sh
# Dual-tier encrypted backup with retention pruning
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --backup-dir /path/to/backups --json

# Verify a snapshot manifest, SHA-256 hashes, blobs, and SQLite integrity
node packages/thoughtknot/src/backup-cli.mjs verify --from /path/to/backups/research-<stamp> --json

# Restore a verified snapshot into a clean target directory (--force allows overwriting)
node packages/thoughtknot/src/backup-cli.mjs restore --from /path/to/backups/research-<stamp> --to /path/to/restored-vault --force

# Rehearse migrations and Canonical Bundle parity on a disposable copy
node packages/thoughtknot/src/db-rehearsal.mjs --vault /path/to/vault
```

### Checks and tests

```sh
npm test
npm run test:ai
npm run lint
npm run format:check
node scripts/check-classification.mjs --all
node scripts/check-data-guard.mjs --all
npm run db:rehearsal --workspace packages/thoughtknot
```

Never run bare `node --test`; `npm test` and `npm run test:ai` are capped by `scripts/run-ceiling.mjs`.

Turning on `.githooks` enables two local checks:

- **Pre-commit:** runs `check-classification.mjs`, `check-data-guard.mjs --staged`, and `check-parse.mjs` to catch
  confidential or personal content, data leaks, and syntax errors.
- **Pre-push (`scripts/pre-push.mjs`):** runs `check-data-guard.mjs --push`, `format:check`, `lint`, `test:ai`, and
  `db:rehearsal`.

In an emergency, skip the pre-push check with `git push --no-verify` or `THOUGHTKNOT_SKIP_PRE_PUSH=1 git push`. CI
still checks the pull request.

Only collaborators can open pull requests and issues for now, and each pull request's conversation is locked when it
opens. Ideas and questions are welcome in [GitHub Discussions](https://github.com/rogerbucks/thoughtknot/discussions).
[CONTRIBUTING.md](CONTRIBUTING.md) says how to ask to join.

## Supply chain

- **Exact pins.** Every dependency is pinned to an exact version (`packages/thoughtknot` declares only two runtime
  dependencies: `@simplewebauthn/server` `14.2.1` and `better-sqlite3-multiple-ciphers` `13.2.0`). The lockfile is
  committed, and installs use `npm ci`.
- **No install scripts.** `.npmrc` sets `ignore-scripts=true`.
- **Verified.** CI runs `npm audit signatures` before linting.
- **Slow to adopt, quick to patch.** Dependabot proposes version updates each week, after a seven-day wait. Security
  updates come at once.
- **Pinned actions.** Every GitHub Action is pinned to a full 40-character commit SHA. Workflows default to read-only
  permissions (`contents: read`). The few jobs that write, and why, are listed in "Who may write what" in
  [CONTRIBUTING.md](CONTRIBUTING.md).
- **Content and secret checks.** `scripts/check-classification.mjs` and `scripts/check-data-guard.mjs` run in CI and in
  local git hooks to catch personal details, paths, emails, and secrets.
- **No test framework.** Tests use the runner built into Node.

## Licence

Mozilla Public License 2.0 (MPL-2.0). See [LICENSE](LICENSE).

- Anyone may use, fork and change the code.
- A changed file stays under the same licence, so its changes stay open.
- The code may still sit inside a larger work under other terms.

What the app bundles from others is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
