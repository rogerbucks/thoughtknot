# Guide for ThoughtKnot App

Scoped rules for `packages/thoughtknot`. Root [AGENTS.md](../../AGENTS.md) and [GUIDE.md](GUIDE.md) still apply.

## Commands

- Run tests: `npm test --workspace packages/thoughtknot`
- Check privacy and data-file guard: `node scripts/check-data-guard.mjs --staged`

## Boundaries

- Keep Tier 1 (`private/`) local in RAM. Never send Tier 1 records across `mcp-server.mjs` or cloud tools.
- Stamp every AI proposal `trust_status: "not checked"`. Only a human Confirm action raises it to `official`.
- Keep every file under `src/` within the repo size caps (<=385 lines, functions <=100 lines).
- Treat the Antigravity MCP App (`web/mcp-shell.html`, `web/mcp-app.js`, `src/mcp-html.mjs`) as the main testbed: every
  UI change must update the Antigravity app in the same PR, never `web/index.html` alone (target: one shared UI, see
  #3161).
