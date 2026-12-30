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
  until `#3161` converges them into one UI.
- **Unified open-file intake:** processes `<zone>/inbox/` (images, notes, PDFs, `.eml` emails, `.csv` statements, audio)
  with SHA-256 deduplication, deterministic text/page extraction, and fail-closed quarantine.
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

## Import a ThoughtKnot backup

```sh
node packages/thoughtknot/src/backup-import.mjs --backup path/to/backup.json --vault /path/to/vault --zone research --dry-run
```

## MCP Server & MCP App (Tier 2 Research Only)

`src/mcp-server.mjs` exposes the `research/` zone over stdio JSON-RPC 2.0 (MCP `2025-11-25`) along with a self-contained MCP App (`ui://thoughtknot/app.html`) for side-pane and sidebar hosting:

- **Tier 2 boundary enforced in code:** `private/` is never opened, listed, searched, or written; any attempt to pass `zone: "private"` is rejected.
- **Human-only trust gate:** AI-created notes and connectors are always forced to `trust_status: "not checked"`.

```sh
THOUGHTKNOT_VAULT_ROOT=/path/to/vault npm run mcp --workspace packages/thoughtknot
```

## Run tests

```sh
npm test --workspace packages/thoughtknot
```
