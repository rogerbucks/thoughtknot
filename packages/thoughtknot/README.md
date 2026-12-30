# ThoughtKnot (`packages/thoughtknot`)

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules (no build
step). Active runtime dependencies are `@simplewebauthn/server` (`14.2.1`) and `better-sqlite3-multiple-ciphers`
(`13.2.0`).

## What it does

- **Tier-split encrypted SQLCipher 4 storage:** stores Tier 2 in `research.sqlite` and Tier 1 in `private.sqlite`
  (on-disk SQLCipher 4 via `better-sqlite3-multiple-ciphers`, WAL mode, with WAL/SHM zeroize on lock/exit for Tier 1).
  Legacy JSON vaults (`research/` plain JSON, `private/` AES-256-GCM) migrate via `src/legacy-migrate.mjs`.
- **Declarative Type & Field Registry (47 collections):** single source of truth across all 47 collections, including
  all 16 live Mission stores read/write (`glossary` included with read/write parity).
- **Schema migrations (`001`–`004`):** `001_init.sql`, `002_node_tags.sql`, `003_nodes_fts_integrity.sql`, and
  `004_scale_indexes.sql`. Migrations record SHA-256 checksums in `vault_meta` and snapshot existing DBs before upgrading.
- **Locked on boot:** the Tier 1 key stays only in RAM while unlocked and clears automatically on idle timeout or
  **Lock Private Now** (checkpointing and zeroizing WAL/SHM sidecars when idle).
- **Human-only Confirm:** raising an item or relation to `official` is held by the bridge until a person presses
  **Confirm Official** in the host bar.
- **Embedded FTS5 search index:** both encrypted databases maintain `nodes_fts` directly in SQLCipher 4 (with
  soft-delete integrity triggers from `003_nodes_fts_integrity.sql`). Legacy JSON vaults use
  `research/.cache/thoughtknot.sqlite` and `:memory:` for `private/`.
- **Web routes (`/` vs `/app`):** `/` (`web/index.html`) serves local host auth, Tier 1 unlock/lock, and Confirm;
  `/app` (`web/mcp-shell.html` + `mcp-app.js`) serves the unified Tier 2 shell shared with the Antigravity MCP App
  until `#3161` converges them into one UI. On `/app`, `#hostAuthBar` stays hidden in MCP App mode and appears only when
  `window.__tkHostApi` is injected, and `{{BRIDGE_JS}}` is always placed before `{{APP_JS}}`.
- **Unified open-file intake:** processes `<zone>/inbox/` (images, notes, PDFs, `.eml` emails, `.csv` statements, audio)
  with SHA-256 deduplication, deterministic text/page extraction, and fail-closed quarantine. `src/intake-cli.mjs` still
  uses legacy JSON `VaultStore` storage (with SQLite mirroring when a coordinator runs), while `src/fastmail-intake.mjs`
  routes directly to `SqliteVaultStore` when local `research.sqlite` is active.
- **Online encrypted backups (`src/backup-cli.mjs`):** creates consistent encrypted SQLCipher 4 snapshots via
  `VACUUM INTO` (opening `research.sqlite` read-only and copying locked `private.sqlite` ciphertext plus wrapped
  `private/.vault-key.json`), with `verify` and `restore` subcommands and `db-rehearsal.mjs --vault <path>` for
  disposable parity checks.
- **Shared references library (`sources/`):** stores immutable emails, PDFs, and statements once across both zones,
  plus a Fastmail JMAP pull CLI (`src/fastmail-intake.mjs`).
- **Scheduled Watchers (`src/watcher-engine.mjs`, `src/watcher-daemon.mjs`):** pulls allowlisted HTTPS feeds or
  Fastmail mailboxes into `sources/` through a Clean-Room safety gate, publishing cited records stamped `not checked`.
- **Drawing-first UI:** pan/zoom canvas, obstacle-aware routing (`src/router.mjs`), and freehand ink (`boardels.pts`).
  Local Vision OCR routes strictly to loopback or Tailscale oMLX endpoints.

## Local run

```sh
THOUGHTKNOT_VAULT_ROOT=/tmp/thoughtknot-vault node packages/thoughtknot/src/server.mjs

# Enable native local HTTPS (uses mkcert when installed, or OpenSSL / Tailscale cert)
npm run tls-init --workspace packages/thoughtknot
```

## Run open-file intake & cited recall

```sh
# Single sweep over research/inbox/ with mock OCR proposals (always "not checked")
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --once --ocr-mode mock --json

# Watch research/inbox/ continuously with local/Tailscale oMLX OCR
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --watch --ocr-mode omlx

# Private zone (refuses unless THOUGHTKNOT_VAULT_PASSPHRASE is set; never writes SQLite to disk)
THOUGHTKNOT_VAULT_PASSPHRASE=... node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone private --once --json

# Cited recall via thoughtknot.sqlite (or :memory: for private/)
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --query "whiteboard" --goal goal-05 --json

# Pull emails and PDF/CSV attachments from Fastmail using encrypted App Settings (no env vars)
node packages/thoughtknot/src/fastmail-intake.mjs --vault /path/to/vault --mailbox References --json

# Run enabled due Watchers once, continuously (--daemon), or print a macOS LaunchAgent plist
node packages/thoughtknot/src/watcher-daemon.mjs --vault /path/to/vault --once --json
node packages/thoughtknot/src/watcher-daemon.mjs --vault /path/to/vault --launchd-plist

# Or manage encrypted App Settings (secrets.sealed.json, AES-256-GCM via macOS Keychain)
node packages/thoughtknot/src/app-settings.mjs show
```

## Backup, verify, restore, and rehearsal

```sh
# Dual-tier encrypted SQLCipher backup (research.sqlite read-only + locked private.sqlite ciphertext)
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --backup-dir /path/to/backups --json

# Verify a snapshot manifest, DB/blob SHA-256 hashes, and SQLite integrity
node packages/thoughtknot/src/backup-cli.mjs verify --from /path/to/backups/research-<stamp> --json

# Restore a verified snapshot into a clean vault directory (--force allows overwriting)
node packages/thoughtknot/src/backup-cli.mjs restore --from /path/to/backups/research-<stamp> --to /path/to/restored-vault --force

# Disposable migration & Canonical Bundle parity rehearsal (never mutates the source DB)
node packages/thoughtknot/src/db-rehearsal.mjs --vault /path/to/vault

# Import a legacy JSON ThoughtKnot backup
node packages/thoughtknot/src/backup-import.mjs --backup path/to/backup.json --vault /path/to/vault --zone research --dry-run
```

## MCP Server & MCP App (Tier 2 Research Only)

`src/mcp-server.mjs` exposes the `research/` zone over stdio JSON-RPC 2.0 (MCP `2025-11-25`) along with a self-contained MCP App (`ui://thoughtknot/app.html`) for side-pane and sidebar hosting (21 AI-callable tools and 8 app-only tools):

- **Tier 2 boundary enforced in code:** `private/` is never opened, listed, searched, or written; any attempt to pass `zone: "private"` is rejected.
- **Human-only trust gate:** AI-created notes, records, connectors, curated Publisher Pages (`thoughtknot_propose_page`), work-back steps, and watcher outputs are always forced to `trust_status: "not checked"`.
- **Curated Publisher Pages:** `thoughtknot_propose_page` saves topic-scoped `pages` records plus ordered `placements` (`at`, `section`, optional `preset_id`) without mutating canonical content; both the MCP App and browser PWA render curated pages with section headers and fall back to live view when none exists.
- **Watcher authoring gate:** `thoughtknot_save_watcher` refuses AI edits to `enabled: true`, `allowed_hosts`, `email_to`, or `macos_notify` unless approved by a human in the local host UI.

```sh
THOUGHTKNOT_VAULT_ROOT=/path/to/vault npm run mcp --workspace packages/thoughtknot
```

## Run tests

```sh
npm test --workspace packages/thoughtknot
```
