# ThoughtKnot

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules. It runs as
both a local web app (PWA) and a Tier 2 Antigravity MCP App, using `@simplewebauthn/server` (`14.2.1`) and
`better-sqlite3-multiple-ciphers` (`13.2.0`).

## Where things live

- `src/`: Node 24 server, Tier-split SQLCipher 4 engine (`sqlite-engine.mjs`, `sqlite-migrations.mjs`,
  `sqlite-vault-store.mjs`, `key-ring.mjs`, `blob-store.mjs`), online encrypted `VACUUM INTO` backups and recovery
  (`vault-backup.mjs`, `backup-restore.mjs`, `backup-cli.mjs`, `db-rehearsal.mjs`), curated Publisher Pages
  (`publisher.mjs`, `publisher-mcp.mjs` with `thoughtknot_propose_page`), and declarative Type & Field
  Registry (47 collections, 16 live Mission stores read/write including `glossary` parity). Also holds legacy JSON
  sealing (`intake-cli.mjs` retains JSON fallback, while `fastmail-intake.mjs` routes to `SqliteVaultStore` when local
  `research.sqlite` exists), canonical bundle export/import (`exit-hatch.mjs`, v1→v2 upcast), backup import routing
  (`backup-import.mjs`), connector routing, oMLX Vision, and `mcp-server.mjs`.
- `src/migrations/`: Versioned SQLCipher 4 DDL migrations (`001_init.sql`, `002_node_tags.sql`,
  `003_nodes_fts_integrity.sql`, `004_scale_indexes.sql`), protected by SHA-256 checksums in `vault_meta` and
  pre-migration encrypted snapshots on existing databases.
- `web/`: `/` (`index.html`) serves local host auth, Tier 1 unlock/lock, and Confirm; `/app` (`mcp-shell.html`,
  `mcp-app.js`) serves the unified Tier 2 shell shared with the Antigravity MCP App until `#3161` converges them. On
  `/app`, `#hostAuthBar` stays hidden by default and reveals when `window.__tkHostApi` is injected; `{{BRIDGE_JS}}` is
  placed before `{{APP_JS}}`.
- `test/`: Node test suite (`*.test.mjs`), run with `npm test --workspace packages/thoughtknot` (or `npm run test:ai`).

## Backup, verify, restore, and rehearsal

```sh
# Dual-tier encrypted SQLCipher backup (research.sqlite read-only + locked private.sqlite ciphertext)
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --backup-dir /path/to/backups --json

# Verify manifest signature, DB/blob SHA-256 hashes, and SQLite integrity
node packages/thoughtknot/src/backup-cli.mjs verify --from /path/to/backups/research-<stamp> --json

# Restore a verified snapshot into a clean vault directory (--force allows overwriting)
node packages/thoughtknot/src/backup-cli.mjs restore --from /path/to/backups/research-<stamp> --to /path/to/restored-vault --force

# Disposable migration & Canonical Bundle parity check (never mutates the source DB)
node packages/thoughtknot/src/db-rehearsal.mjs --vault /path/to/vault
```

## Rules

- Tier 1 (`private.sqlite`) never crosses the MCP server or cloud tools; it unlocks only locally in RAM and zeroizes
  WAL/SHM sidecars on clean lock or exit.
- AI proposals are always stamped `trust_status: "not checked"`. Raising a record to `official` requires a human
  Confirm action in the local host bar.
