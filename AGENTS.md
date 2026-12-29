# Guide for AI sessions

ThoughtKnot lives in `packages/thoughtknot/` (local-first Node 24 PWA + MCP App). Legacy packages (`core`, `research`,
`graph-spec`, `python`, `swift`, `requirements/`) were archived at git tag `archive/pre-studio-streamline`.

## Tests and checks

- `npm run test:ai` runs the full suite quietly; `npm test` runs it verbosely. Both are capped by
  `scripts/run-ceiling.mjs` — never run bare `node --test`.
- `npm run lint` runs ESLint (`--max-warnings 0`), and `npm run format:check` runs Prettier.
- On a CI failure, read only the failed job's log: `gh run view <id> --log-failed`.

## App UI

The Antigravity MCP App (`packages/thoughtknot/web/mcp-shell.html`, `mcp-app.js`, `src/mcp-html.mjs`) is the main testbed.
Every UI change must update the Antigravity app in the same PR — never land browser-only (`web/index.html`) UI
changes (target: one shared UI, see #3161).

## Pull requests

Merge commits only, never squash. Sign off commits as Roger (`git commit -s`), never as an AI. Add your `agent:` label
and mark the PR ready when done — Auto-merge merges it once CI is green, so never merge directly.

No `claude.ai/code/session_` link or `Claude-Session:` trailer anywhere in a commit or PR body.

## Guards

A guard or hook that refuses a command means stop and ask the owner. Never reach the same result by another tool,
wording, or route. The one exception: when the refusal itself says how to do it allowably, do exactly that and say so.
