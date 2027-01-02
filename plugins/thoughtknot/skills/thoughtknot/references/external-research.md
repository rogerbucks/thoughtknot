# External-Research Scope Profile & Plugin Runtime Modes

## Fail-closed `external-research` scope profile

For third-party or non-trusted local stdio MCP clients, launch with `--profile external-research --topics <id1,id2>` (see `src/mcp-scope.mjs`).

### Supported flags

- `--profile trusted | external-research`
- `--topics <ids>` (required in `external-research`)
- `--collections <ids>` (narrow only)
- `--read-only` (default ON in `external-research`)
- `--allow-propose` (mutually exclusive with `--read-only`)
- `--allow-create-topics` (requires `--allow-propose`; forbidden with `--read-only` or outside `external-research`)
- `--topic-prefix <prefix>` (required with and only allowed with `--allow-create-topics`; must match `/^[a-z0-9][a-z0-9_-]{1,31}-$/`)
- `--vault <path>`, `--expect-vault-id <id>`, `--client-id <label>`

### Isolation & enforcement rules

- **Zero ambient secrets:** Never loads `~/.config/thoughtknot/thoughtknot.json`, `AppSettingsStore`, remote SQLCipher Mission adapters, Keychain secrets, or `private.sqlite` (pass `THOUGHTKNOT_RESEARCH_KEY` explicitly for encrypted `research.sqlite`).
- **Hard-blocked stores:** Blocks all 16 live Mission stores plus `sources`, `files`, `journal`, `recipes`, `feeds`, `provenance`, and `page_presets` even if listed in `--collections`.
- **Tool allowlist:** Exposes only `thoughtknot_list_types`, `thoughtknot_list`, `thoughtknot_get`, and `thoughtknot_search` by default. With `--allow-propose`, adds topic-scoped `thoughtknot_propose_note`, `thoughtknot_propose_connector`, `thoughtknot_propose_record`, `thoughtknot_propose_container`, and `thoughtknot_propose_placements` — all forced to `trust_status: "not checked"`, `created_by_kind: "ai"`, and optional `--client-id` provenance.
- **Prefixed topic creation:** Creating/updating `topics` requires `--allow-create-topics` and a prefixed ID starting with `--topic-prefix` (omitted container topic IDs are auto-prefixed). Out-of-scope parent/child refs and blocked collections return uniform refusals, and `mode: "replace_ai_only"` preserves human-created placements.
- **Uniform denials & audit:** Hides and rejects all other tools (`thoughtknot_propose_page`, `thoughtknot_compose_page`, app, backup, core, derived, mission, intake, reference, watcher tools) and `resources/*`. Returns uniform `not_found` refusals for out-of-scope records, strips cross-topic/Mission references, includes live prefixed topics in FTS5 search, emits structured `stderr` audit metadata (never secrets or bodies), and requires running third-party clients in **MCP-only mode** (no arbitrary shell or filesystem tools).

### Private Streamable HTTP endpoint & stdio bridge

To keep SQLCipher keys isolated inside the local ThoughtKnot server daemon, use `POST /mcp/external` with per-client revocable Bearer tokens:

- Token CLI: `src/external-token-cli.mjs mint|list|revoke` (`<configDir>/external-mcp-tokens.json` mode `0600`, SHA-256 digests only, live hot-reload) and host-session + CSRF routes under `/api/host/external-tokens`.
- HTTP protections: `403` on cross-origin `Origin` (no CORS), `401` on invalid/expired/revoked tokens, `research`-only store/coordinator isolation even when Tier 1 `private/` is unlocked, `405` on `GET`, `204` on `DELETE`, and sliding rate limits.
- Stdio-only clients: connect via `src/mcp-http-bridge.mjs --url <https://...|http://127.0.0.1:...> --token-env <ENV_VAR> [--ca <pem>]` (refuses non-loopback `http://` and `--token` on argv).

## Released daily plugin vs. `--dev` mode

- **Daily plugin (`plugins/thoughtknot/`):** Runs `src/mcp-server.mjs` with hot-reload **OFF** by default and reports the real `packages/thoughtknot/package.json` version (plus optional `release.json` metadata) in `SERVER_INFO`, `collectStudioSnapshot().runtime`, `GET /api/status`, and the UI version badge.
- **Release management:** Manage immutable release snapshots with `npm run plugin:install -- --ship <number>`, `npm run plugin:status`, and 1-step `npm run plugin:rollback` (`scripts/plugin-release.mjs`). On macOS, install and rollback also restart the web, backup, and watcher jobs on that release.
- **Dev plugin (`plugins/thoughtknot-dev/`, `disabled: true` by default):** Launches `src/mcp-server.mjs --dev` with hot-reload **ON** and defaults to a disposable temp vault while ignoring ambient config, remote SQLCipher, and Keychain lookups. `--dev` cannot be combined with `--profile external-research`.
