# ThoughtKnot

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules. It runs as
both a local web app (PWA) and a Tier 2 Antigravity MCP App, using `@simplewebauthn/server` (`14.2.1`) and
`better-sqlite3-multiple-ciphers` (`13.2.0`).

## Where things live

- `src/`: Node 24 server, Tier-split SQLCipher 4 engine (`sqlite-engine.mjs`, `sqlite-migrations.mjs`,
  `sqlite-vault-store.mjs`, `key-ring.mjs`, `blob-store.mjs`), and declarative Type & Field Registry (47 collections,
  16 live Mission stores read/write including `glossary` parity). Also holds legacy JSON sealing, canonical bundle
  export/import (`exit-hatch.mjs`, v1→v2 upcast), backup import routing (`backup-import.mjs`), intake, connector
  routing, oMLX Vision, and `mcp-server.mjs`.
- `src/migrations/`: Versioned SQLCipher 4 DDL migrations (`001_init.sql`, `002_node_tags.sql`,
  `003_nodes_fts_integrity.sql`, `004_scale_indexes.sql`), protected by SHA-256 checksums in `vault_meta` and
  pre-migration encrypted snapshots on existing databases.
- `web/`: `/` (`index.html`) serves local host auth, Tier 1 unlock/lock, and Confirm; `/app` (`mcp-shell.html`,
  `mcp-app.js`) serves the unified Tier 2 shell shared with the Antigravity MCP App until `#3161` converges them.
- `test/`: Node test suite (`*.test.mjs`), run with `npm test --workspace packages/thoughtknot` (or `npm run test:ai`).

## Rules

- Tier 1 (`private.sqlite`) never crosses the MCP server or cloud tools; it unlocks only locally in RAM and zeroizes
  WAL/SHM sidecars on clean lock or exit.
- AI proposals are always stamped `trust_status: "not checked"`. Raising a record to `official` requires a human
  Confirm action in the local host bar.
