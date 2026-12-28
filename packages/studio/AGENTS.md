# Guide for ThoughtKnot Studio

Scoped rules for `packages/studio`. Root [AGENTS.md](../../AGENTS.md) and [GUIDE.md](GUIDE.md) still apply.

## Commands

- Run Studio tests: `npm test --workspace packages/studio`
- Check privacy and data-file guard: `node scripts/check-data-guard.mjs --staged`

## Boundaries

- Keep Tier 1 (`private/`) local in RAM. Never send Tier 1 records across `mcp-server.mjs` or cloud tools.
- Stamp every AI proposal `trust_status: "not checked"`. Only a human Confirm action raises it to `official`.
- Keep every file under `src/` within the repo size caps (<=390 lines, functions <=100 lines).
