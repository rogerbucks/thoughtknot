# ThoughtKnot (`packages/thoughtknot`)

Zero-dependency, open-file visual thinking workspace built on Node 24+ and native browser ES modules (no build step).

## What it does

- **Two-zone open-file vault:** keeps `research/` (Tier 2) as plain JSON files across all 27 collections. It seals `private/` (Tier 1) per record with AES-256-GCM.
- **Locked on boot:** the Tier 1 key stays only in RAM while unlocked and clears automatically on idle timeout or **Lock Private Now**.
- **Human-only Confirm:** raising an item or relation to `official` is held by the bridge until a person presses **Confirm Official** in the host bar.
- **Rebuildable search index:** research FTS5 cache lives in `research/.cache/thoughtknot.sqlite`; `private/` stays strictly in RAM (`:memory:`) and clears immediately on lock or exit (`node:sqlite`).
- **Unified open-file intake:** processes `<zone>/inbox/` (images, notes, PDFs, `.eml` emails, `.csv` statements, audio) with SHA-256 deduplication, deterministic text/page extraction, and fail-closed quarantine. OCR proposals and cited `--query` recall write through `VaultStore`.
- **Shared references library (`sources/`):** stores immutable emails, PDFs, and statements once across both zones. Research and Planning cite the same source and page span. Includes a zero-dependency Fastmail JMAP pull CLI (`src/fastmail-intake.mjs`).
- **Scheduled Watchers (`src/watcher-engine.mjs`, `src/watcher-daemon.mjs`):** pulls allowlisted HTTPS feeds or Fastmail mailboxes into `sources/` through a Clean-Room safety gate. It checks applicability against `assets` and publishes cited Analysis Artefacts (`items/`, `pages/`, `risks/`), all stamped `not checked`.
- **Drawing-first PWA:** pan/zoom canvas, obstacle-aware routing (`src/router.mjs`), and freehand ink (`boardels.pts`). Local Vision OCR routes strictly to loopback or Tailscale oMLX endpoints.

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
