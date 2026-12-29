# ThoughtKnot

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules. It runs as
both a local web app (PWA) and a Tier 2 Antigravity MCP App.

## Where things live

- `src/`: Node 24 server, Tier-split SQLite3MC engine (`sqlite-engine.mjs`, `key-ring.mjs`, `blob-store.mjs`), and
  two-zone vault store. Also holds AES-256-GCM sealing, intake, connector routing, oMLX Vision, and `mcp-server.mjs`.
- `src/migrations/`: Versioned SQLite3MC DDL migrations (`001_init.sql`).
- `web/`: Browser ES module app (`index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`) and publisher page
  renderer.
- `test/`: Node test suite (`*.test.mjs`), run with `npm test --workspace packages/thoughtknot`.

## Rules

- Tier 1 (`private/`) never crosses the MCP server or cloud tools; it unlocks only locally in RAM.
- AI proposals are always stamped `trust_status: "not checked"`. Raising a record to `official` requires a human
  Confirm action in the local host bar.
