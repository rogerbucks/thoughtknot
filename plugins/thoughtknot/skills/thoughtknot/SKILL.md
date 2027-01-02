---
name: thoughtknot
description: Tier 2 ThoughtKnot playbook for MCP/tk-cli data ops, type/view extension recipes, privacy/trust/size invariants, and smoke/backup checks.
---

# ThoughtKnot

Local-first Tier 2 research and planning workspace (Node 24+, SQLCipher 4, native browser ES modules, zero build step). All MCP tools and `tk-cli.mjs` operate strictly on `zone = "research"` (Tier 2); `private/` is refused in code.

## Lazy References (read on demand)

- [references/mcp-tools.md](references/mcp-tools.md) — full parameters/returns for all 26 AI tools + 10 app-only tools, canonical model (`Content != Placement != Layout`), and authoring/versioning workflow.
- [references/external-research.md](references/external-research.md) — fail-closed `external-research` scope flags, HTTP endpoint (`POST /mcp/external`), `mcp-http-bridge.mjs`, and daily vs. `--dev` plugin modes.
- [references/extending.md](references/extending.md) — recipes for adding a data type (`type-registry-defs.mjs`) or top-level view (`view-registry.mjs`, `mcp-html.mjs`, Antigravity MCP App parity).

## Fast CLI & Hot-Tool Quick-Reference

Single-turn Tier 2 access without loading full MCP schemas: `node packages/thoughtknot/src/tk-cli.mjs <cmd> [--in <code>] [--fields a,b] [--json] [--summarize]` (uses assistant connection without secret, `not checked` writes only, `notices` in `--json`, optional local/Tailscale `OmlxClient` at `OMLX_BASE_URL` via `--summarize` / `--review-diff`):

- `thoughtknot_workspaces` (`tk-cli spaces`): list assigned workspaces (`--in` codes).
- `thoughtknot_search` (`tk-cli search <query>`): **req** `query`; **opt** `collection`, `goalId`, `limit` (1–50), `pieces`, `--fields`.
- `thoughtknot_list` (`tk-cli list <collection>`): **req** `collection`; **opt** `topic`, `limit` (1–200, default 50), `offset` (default 0), `--fields`.
- `thoughtknot_get` (`tk-cli get <collection> <id>`): **req** `collection`, `id`; **opt** `--fields`.
- `thoughtknot_propose_note` (`tk-cli propose-note --name <t>`): **req** `name`; **opt** `id`, `topic`, `note`, `goal_ids[]`, `properties{}`, `spans[]`, `parent_id`, `order_idx`, `x`, `y`, `why`, `job`, `started_from`.
- `thoughtknot_propose_record` (`tk-cli propose-record --collection <c>`): **req** `collection` + (`record{}` or `records[]` max 50); **opt** `id`, `topic`, `reason`, `why`, `job`, `started_from`.
- `thoughtknot_intake_run` (`tk-cli intake-run`): **opt** `collection` (`items|entities|sources`), `ocrMode` (`none|mock|omlx`), `topic`, `goalId`.
- `thoughtknot_link` (`tk-cli link --note <id>`): **req** `note`; **opt** `words` (max 2000 chars) **or** `at` (mutually exclusive).

### All 26 AI-callable MCP tools

- **Read & Query:** `open_thoughtknot`, `thoughtknot_list_types`, `thoughtknot_list`, `thoughtknot_get`, `thoughtknot_core_query`, `thoughtknot_link`, `thoughtknot_search`, `thoughtknot_get_derived`, `thoughtknot_search_lists`
- **Author & Organize (`not checked`):** `thoughtknot_make_table`, `thoughtknot_compose_page`, `thoughtknot_propose_page`, `thoughtknot_propose_container`, `thoughtknot_propose_placements`, `thoughtknot_propose_note`, `thoughtknot_propose_connector`, `thoughtknot_propose_record`
- **Planning & References:** `thoughtknot_draft_mission`, `thoughtknot_workback_plan`, `thoughtknot_workback_propose_steps`, `thoughtknot_intake_run`, `thoughtknot_capture_reference`, `thoughtknot_cite_reference`
- **Watchers:** `thoughtknot_list_watchers`, `thoughtknot_save_watcher`, `thoughtknot_run_watcher`

## Hard Invariants

- **Tier 1 isolation (`tier1_local`):** `private/` and `private.sqlite` stay local on disk (`mode 0600`), unlocked only in RAM, zeroizing WAL/SHM on exit. Never load or expose Tier 1 in MCP or cloud tools.
- **Human-only trust gate:** Every AI write stays `trust_status: "not checked"` with `created_by_kind: "ai"`. Only a human Confirm in the local host UI promotes to `official`.
- **Watcher authoring gate:** `thoughtknot_save_watcher` blocks AI edits to `enabled: true`, `allowed_hosts`, `email_to`, `macos_notify`, `trust_level`, `working_ttl_days`, and mailbox rules; alert email is restricted to owned Fastmail addresses or `watcherAllowedEmails`.
- **Size & extension touchpoints:** Files under `packages/thoughtknot/src/` `<= 385` lines, functions `<= 100` lines. Extend data types in `type-registry-defs.mjs` and views across `view-registry.mjs`, `mcp-html.mjs`, `mcp-shell.html`, `mcp-app.js`, and `mcp-stage2-bundle.mjs` (never `web/index.html` alone).
- **Security & hygiene:** Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `window.prompt(`; strict CSP (`frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`, `form-action 'self'`). Zero legacy branding, home paths, or PII.
- **Git & PR rules:** Sibling git worktree, signed-off commits (`git commit -s`), merge-commit PRs only (never squash or direct merge).

## Verification Commands

```sh
npm run check:fast
npm run test:ai
npm run lint && npm run format:check
node scripts/check-classification.mjs --all && node scripts/check-data-guard.mjs --all && node scripts/notices.mjs --check
npm run db:rehearsal --workspace packages/thoughtknot
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --backup-dir /path/to/backups --json
node packages/thoughtknot/src/backup-cli.mjs verify --from /path/to/backups/research-<stamp> --json
npm run test:ui-smoke --workspace packages/thoughtknot
node packages/thoughtknot/scripts/ui-smoke-check.mjs --live https://localhost:8787
```
