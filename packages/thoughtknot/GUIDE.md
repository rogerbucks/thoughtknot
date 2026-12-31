# ThoughtKnot

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules. It runs as
both a local web app (PWA) and a Tier 2 Antigravity MCP App, using `@simplewebauthn/server` (`14.2.1`) and
`better-sqlite3-multiple-ciphers` (`13.2.0`).

## Where things live

- `src/`: Node 24 server, Tier-split SQLCipher 4 engine (`sqlite-engine.mjs`, `sqlite-migrations.mjs`,
  `sqlite-vault-store.mjs`, `key-ring.mjs`, `blob-store.mjs`), canonical container/placement invariants
  (`core-constraints.mjs`, `placement-auto.mjs`, `mcp-container-tools.mjs`, `mcp-container-tools-schema.mjs`), online
  encrypted `VACUUM INTO` backups and recovery (`vault-backup.mjs`, `backup-restore.mjs`, `backup-cli.mjs`,
  `db-rehearsal.mjs`), curated Publisher Pages (`publisher.mjs`, `publisher-mcp.mjs` with `thoughtknot_propose_page`),
  and declarative Type & Field Registry (47 collections, 16 live Mission stores read/write including `glossary` parity).
  Also holds legacy JSON sealing (commands save research notes only through `command-store.mjs`, in the encrypted
  `research.sqlite`), canonical bundle export/import (`exit-hatch.mjs`, v1→v2
  upcast), backup import routing (`backup-import.mjs`), connector routing, oMLX Vision, and `mcp-server.mjs`.
- `src/migrations/`: Versioned SQLCipher 4 DDL migrations (`001_init.sql`, `002_node_tags.sql`,
  `003_nodes_fts_integrity.sql`, `004_scale_indexes.sql`, `005_working_trust_tier.sql`, `006_container_roles.sql`),
  protected by SHA-256 checksums in `vault_meta` and pre-migration encrypted snapshots on existing databases.
- `web/`: `/` (`index.html`) serves local host auth, Tier 1 unlock/lock, and Confirm; `/app` (`mcp-shell.html`,
  `mcp-app.js`) serves the unified Tier 2 shell shared with the Antigravity MCP App until `#3161` converges them. On
  `/app`, `#hostAuthBar` stays hidden by default and reveals when `window.__tkHostApi` is injected; `{{BRIDGE_JS}}` is
  placed before `{{APP_JS}}`.
- `test/`: Node test suite (`*.test.mjs`), run with `npm test --workspace packages/thoughtknot` (or `npm run test:ai`).

## Plugin releases vs. `--dev` mode

- Daily plugin (`plugins/thoughtknot/`): runs `mcp-server.mjs` with hot-reload **OFF** by default. Manage immutable
  release copies under `~/.thoughtknot/plugin-releases/` with `npm run plugin:install -- --ship <number>`, `npm run plugin:status`, and
  1-step `npm run plugin:rollback` (backed by `scripts/plugin-release.mjs` and atomic `current`/`previous` symlinks).
  Install and rollback also restart the Mac's web, backup and watcher jobs on that release (`scripts/plugin-services.mjs`).
  Install also moves a live vault out of Antigravity's scratch folder (`scripts/plugin-vault-move.mjs`).
- Dev plugin (`plugins/thoughtknot-dev/`, `disabled: true` by default): runs `mcp-server.mjs --dev` with hot-reload
  **ON** and defaults to a disposable temp vault (`thoughtknot-dev-vault` under the OS temp dir), ignoring ambient
  `thoughtknot.json`, remote SQLCipher, and Keychain lookups.
- Both `/app` (MCP App) and `/` (PWA) display the live package version badge (`v0.10.0` or `v0.10.0 · dev`) sourced
  from `packages/thoughtknot/package.json` and optional `release.json`.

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

## Content model: Elements, Containers & Lenses

ThoughtKnot enforces `Content != Placement != Layout`:

- **Elements (`role="element"`):** reusable canonical content (`note`, `items`, `media`). Saving a note via
  `thoughtknot_propose_note` automatically creates a real placement in its topic container (or explicit `parent_id`).
- **Containers-with-Layouts (`role="container"`):** `topic`, `page`, `section`, `mission`, `grouping`, or promoted
  notes/items with `default_layout` (`flow`, `spatial`, `columns`, `grid`, `tabs`, `table`, `chart`), optional
  `default_chrome` (`unbounded`, `whisper`, `boxed`), and `nesting_style` (`flush`, `indented`).
- **Several assistants on one note:** a tool that writes a whole record needs `started_from`, the `current_version` that
  the assistant read. `core-repo-several.mjs` puts its change on top of what others did since. Where both changed the
  same words, the saved ones stay and the other version is kept in the change log, under `clashes`, for the user.
- **Lenses (`role="lens"`):** live query views (`livelists`) that hold no inline `content_json` (`{}`).
- **Non-destructive reuse & promotion:** the same element can appear in multiple containers or groupings via separate
  placements. Removing a placement removes only the grouping reference, never the underlying element. Promoting a `note`
  or `items` element (`promoteNodeToContainer` / `promoteParent: true`) preserves `content_json`, `trust_status`,
  `verified_at`, and `rev`.
- **MCP authoring (`THOUGHTKNOT_TOOLS`: 26 AI-callable, 12 app-only):** use `thoughtknot_propose_container` to author
  narrative containers with atomic child placements, `thoughtknot_propose_placements` (`mode: "upsert"` or
  `"replace_ai_only"`) to reorder/position children safely without overwriting human placements, and
  `thoughtknot_propose_page` to publish curated topic pages.

## Rules

- Tier 1 (`private.sqlite`) never crosses the MCP server or cloud tools; it unlocks only locally in RAM and zeroizes
  WAL/SHM sidecars on clean lock or exit.
- AI proposals are always stamped `trust_status: "not checked"` and `created_by_kind: "ai"` (never `official`).
  Raising a record to `official` requires a human Confirm action in the local host bar.
- In `thoughtknot_propose_placements`, `mode: "replace_ai_only"` only replaces or removes AI-created placements;
  human-created placements are always preserved.
- For third-party/external local stdio MCP clients, launch `src/mcp-server.mjs` with
  `--profile external-research --topics <ids> [--collections <ids>] [--read-only | --allow-propose [--allow-create-topics --topic-prefix <prefix>]] [--vault <path>] [--expect-vault-id <id>] [--client-id <label>]`
  (implemented in `src/mcp-scope.mjs` and `src/mcp-scope-helpers.mjs`). It skips ambient config, Keychain lookups,
  remote SQLCipher adapters, and `private.sqlite`, hard-blocks all 16 live Mission stores plus `sources`, `files`,
  `journal`, `recipes`, `feeds`, `provenance`, and `page_presets`, opens `research.sqlite` read-only by default, and
  exposes `thoughtknot_propose_note`, `thoughtknot_propose_connector`, `thoughtknot_propose_record`,
  `thoughtknot_propose_container`, and `thoughtknot_propose_placements` only when `--allow-propose` is set (all stamped
  `trust_status: "not checked"` and `created_by_kind: "ai"` with optional `--client-id` provenance). Prefixed topic
  creation requires both `--allow-create-topics` and `--topic-prefix <prefix>` matching
  `/^[a-z0-9][a-z0-9_-]{1,31}-$/` (rejected outside `external-research`, without `--allow-propose`, or with
  `--read-only`). All other tools (including `thoughtknot_propose_page`, `thoughtknot_compose_page`, app, backup, core,
  derived, mission, intake, reference, and watcher tools) and `resources/*` remain hidden and rejected; cross-topic and
  Mission references are stripped from reads and FTS5 search; out-of-scope records and refs return uniform refusals;
  `replace_ai_only` preserves human-created placements; and structured `stderr` audit logs omit secrets and record
  bodies. Always run third-party local clients in **MCP-only mode** (no shell or filesystem tools), because OS-level
  shell access sits outside any MCP server boundary.
- **Workspaces share one sign-in in a browser:** the wall between workspaces is kept by the app, for its screens, search and
  assistants. All of them have one address, so one sign-in opens all of them in that browser. For work next to pages or
  extensions that you don't trust, use a browser profile of its own.
- **Private `/mcp/external` Streamable HTTP & revocable Bearer tokens:** Instead of passing database encryption keys
  to external stdio subprocesses, connect clients to `POST /mcp/external` on the local ThoughtKnot server using
  per-client `tk_ext_...` Bearer tokens minted via `src/external-token-cli.mjs` (`mint`, `list`, `revoke`) or the
  host-session + CSRF routes under `/api/host/external-tokens`. Token files (`<configDir>/external-mcp-tokens.json`,
  mode `0600`) store only SHA-256 digests and validated `external-research` scope configs (default TTL `30` days,
  `1..365` or explicit `null`), hot-reloading automatically on file changes. Requests enforce `403` on cross-origin
  `Origin` (no CORS), `401` on missing/invalid/expired/revoked tokens, `512 KB` body and `20`-item batch caps, sliding
  rate limits (`120`/min per token, `20` auth failures/min per IP), `405` on `GET`, `204` on `DELETE`, and strict
  `research`-only store/coordinator isolation even when Tier 1 `private/` is unlocked. For stdio-only clients, use
  `src/mcp-http-bridge.mjs --url <https://...|http://127.0.0.1:...> --token-env <ENV_VAR> [--ca <pem>]` (refuses
  non-loopback `http://` and plaintext `--token` CLI flags).
