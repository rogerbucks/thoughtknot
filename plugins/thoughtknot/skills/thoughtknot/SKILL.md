---
name: thoughtknot
description: Playbook for managing Tier 2 research data via ThoughtKnot MCP tools, extending data types or views cleanly, enforcing hard privacy/trust/size invariants, and running repeatable smoke and backup checks.
---

# ThoughtKnot

ThoughtKnot is a local-first Tier 2 research and planning workspace (Node 24+, SQLCipher 4, native browser ES modules, zero build step). Use this skill whenever interacting with ThoughtKnot through MCP or extending its codebase.

## 1. Managing Tier 2 data via MCP

All MCP tools operate strictly on `zone = "research"` (Tier 2). Any attempt to access `private/` is refused in code.

| Goal | Tool | Notes |
| --- | --- | --- |
| Discover collections & fields | `thoughtknot_list_types` | Inspect built-in types, allowed fields, enums, and queryable keys before querying or proposing records. |
| List records in a collection | `thoughtknot_list` | Supports `collection`, optional `topic`, `limit` (1–500), and `offset`. |
| Structured declarative query | `thoughtknot_core_query` | Uses `guard_v1` or `kv_v1` with explicit limit; raw SQL is banned. |
| Full-text search | `thoughtknot_search` | Searches FTS5 across Tier 2 notes, OCR text, links, and goals (`query`, optional `collection`, `goalId`, `limit`). |
| Read derived summaries | `thoughtknot_get_derived` | Fetches computed Mission totals, rollups, and proof metrics without recomputing by hand. |
| Plan backwards from goals | `thoughtknot_workback_plan` | Read-only critical path, readiness, shared prerequisites, conflicts, and reviewable step proposals. |
| Propose a record write | `thoughtknot_propose_record` | Always stamped `trust_status: "not checked"`. Cannot set `official`. |
| Capture a shared reference | `thoughtknot_capture_reference` | Stores PDFs, emails, CSVs, or statements in `sources/` with SHA-256 / `email_message_id` dedupe (`not checked`). |
| Cite a reference | `thoughtknot_cite_reference` | Links a research or planning record to a canonical `sources/` entry (`not checked`). |
| Inspect Watchers | `thoughtknot_list_watchers` | Lists declarative Watchers and built-in starter templates. |
| Save a Watcher | `thoughtknot_save_watcher` | Creates or updates a Watcher; enforces HTTPS host allowlist and defaults `enabled: false`. |
| Run Watchers | `thoughtknot_run_watcher` | Runs one Watcher (`watcherId`) or all due enabled Watchers into `sources/` (`not checked`). |

### Recommended workflow

1. Call `thoughtknot_list_types` to confirm exact collection ids and field shapes.
2. Read existing context with `thoughtknot_search`, `thoughtknot_list`, `thoughtknot_core_query`, `thoughtknot_get_derived`, or `thoughtknot_workback_plan`.
3. Write proposals with `thoughtknot_propose_record`, `thoughtknot_capture_reference`, or `thoughtknot_cite_reference`.
4. Leave trust promotion to a human pressing **Confirm Official** in the local host bar.

## 2. Extending ThoughtKnot (1-file recipes)

### Add a new data type

1. Add one entry to `BUILTIN_TYPES` in `packages/thoughtknot/src/type-registry-defs.mjs` using `mkType(id, label, icon, group, opts, fields)` and field helpers (`txt`, `area`, `num`, `dt`, `sel`, `bool`, `tags`).
2. `src/type-registry.mjs` automatically derives allowlists, search text extraction, queryable keys, and UI metadata from that single definition — no duplicate lists needed.
3. Add or update unit tests covering the new type's validation and CRUD behavior.

### Add a new top-level view

1. Add one entry to `BUILTIN_VIEWS` in `packages/thoughtknot/src/view-registry.mjs` (`id`, `buttonId`, `label`, `icon`, `researchScoped`, `publishable`, `supportsNotes`, `stores`, `group`).
2. Add the renderer module at `packages/thoughtknot/web/mm-<view>.js` (DOM-safe, zero `innerHTML`, scoped to CSS tokens `--tk-*` and `@container mm-shell`).
3. Register its slot in `SCRIPT_SLOTS` inside `packages/thoughtknot/src/mcp-html.mjs` and place the matching `{{MM_<VIEW>_JS}}` script placeholder in `packages/thoughtknot/web/mcp-shell.html`.
4. Update the Antigravity MCP App (`web/mcp-shell.html`, `web/mcp-app.js`, `src/mcp-html.mjs`) in the same PR as any UI change — never update `web/index.html` alone.

### Update docs

Keep `packages/thoughtknot/README.md`, `packages/thoughtknot/GUIDE.md`, and this skill file aligned whenever MCP tool names, collection rules, or CLI flags change.

## 3. Hard invariants

- **Tier 1 isolation:** `private/` and `private.sqlite` stay strictly local in RAM while unlocked and zeroize WAL/SHM sidecars on lock/exit. Never expose Tier 1 records over MCP or cloud tools.
- **Human-only trust gate:** Every AI-created record, relation, citation, or watcher output must stay `trust_status: "not checked"`. Only a human Confirm action in the local host bar promotes a record to `official`.
- **Module and function size caps:** Keep every file under `packages/thoughtknot/src/` at `<= 385` lines and functions at `<= 100` lines.
- **DOM and security hygiene:** Zero `innerHTML`, `outerHTML`, or `insertAdjacentHTML`; zero `window.prompt(`. Keep strict CSP directives (`frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`, `form-action 'self'`).
- **Branding and public safety:** Zero user-visible legacy `"Studio"` copy, zero absolute home-folder paths, zero emails/phones/card numbers, and zero personal data in code, tests, docs, or commits.
- **Tests and PR workflow:** Always run `npm run test:ai` (never bare `node --test`), `npm run lint`, and `npm run format:check`. Work in a sibling git worktree, sign off commits (`git commit -s`), use merge-commit PRs (never squash), and never merge directly or bypass hooks.

## 4. Verification commands

```sh
# Full test suite (capped runner, quiet output)
npm run test:ai

# Lint and formatting checks
npm run lint
npm run format:check

# Privacy, classification, and third-party notice checks
node scripts/check-classification.mjs --all
node scripts/check-data-guard.mjs --all
node scripts/notices.mjs --check

# Disposable migration & round-trip rehearsal on local Tier 2 SQLite (never mutates source DB)
npm run db:rehearsal --workspace packages/thoughtknot

# Dual-tier encrypted SQLCipher backup (research.sqlite + locked private.sqlite ciphertext)
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --json

# Repeatable UI smoke check (ephemeral loopback server by default; zero external deps)
npm run test:ui-smoke --workspace packages/thoughtknot

# Live UI smoke check against a running local/Tailscale URL (pass --ca <pem-path> for local mkcert/self-signed certs)
node packages/thoughtknot/scripts/ui-smoke-check.mjs --live https://localhost:8787
```
