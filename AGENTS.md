# Guide for AI sessions

ThoughtKnot lives in `packages/thoughtknot/` (local-first Node 24 PWA + MCP App). Legacy packages (`core`, `research`,
`graph-spec`, `python`, `swift`, `requirements/`) were archived at git tag `archive/pre-studio-streamline`.

Read [docs/agents/ROLES.md](docs/agents/ROLES.md) and [docs/agents/HANDBOOK.md](docs/agents/HANDBOOK.md) for tool roles,
model selection, safe coding invariants, and PR workflow.

**Before you ship anything to Roger**, follow [docs/agents/SHIPPING.md](docs/agents/SHIPPING.md): a fixed version, ten
reviewers, 🟠 TEST first, and 🟢 PROD only on Roger's OK.

## Tests and checks

- `npm run test:ai` runs the full suite quietly; `npm test` runs it verbosely. Both are capped by
  `scripts/run-ceiling.mjs` — never run bare `node --test`.
- `npm run lint` runs ESLint (`--max-warnings 0`), and `npm run format:check` runs Prettier.
- On a CI failure, read only the failed job's log: `gh run view <id> --log-failed`.

## App UI

The Antigravity MCP App (`packages/thoughtknot/web/mcp-shell.html`, `mcp-app.js`, `src/mcp-html.mjs`) is the main testbed.
Every UI change must update the Antigravity app in the same PR — never land browser-only (`web/index.html`) UI
changes. In the browser, the main page (`/`) is the one front door, and the `/app` screens fold into it over time: see #3349,
section 8, before you add a screen to only one of them.

Put a new function together from the parts that exist, or extend a part for everyone. Never build a one-off screen without
Roger's yes. Answer the three questions in the [screen standard](docs/design/ui-standard.md), section 2g, in the issue first.

Every new or changed screen follows the [screen standard](docs/design/ui-standard.md): its principles, accessibility, text size
and shared parts. A review of a screen checks the principles too. What each ship holds, and what still waits for Roger, is
in the [roadmap](docs/design/roadmap.md).

## Board card

Keep the issue's card on the project board current. Add a label, and `project-status.yml` moves the card and removes the
label:

- `assessing`: as soon as you pick up the issue, before you read the code.
- `awaiting-feedback`: when a question for Roger holds the issue up. Ask the question too, because the label does not.
- `in-progress`: when Roger has answered and work resumes. Opening a pull request that says `Closes #N` or `Part of #N`
  also does this.

`gh api -X POST repos/{owner}/{repo}/issues/N/labels -f 'labels[]=assessing'`

## Wiki

Edit the `wiki/` folder, never the wiki on GitHub. It is published from `main` within six hours of a merge, or at once
by running the Wiki workflow. A page that is not in the folder is removed from the wiki.

## Pull requests

Work in a sibling git worktree (never edit the primary checkout directly). Merge commits only, never squash. Sign off
commits as Roger (`--trailer "Signed-off-by: Roger Bucks <264575592+rogerbucks@users.noreply.github.com>"`), never as an
AI, and never add `Co-Authored-By:` AI trailers. Link the Project issue (`Requirements: #N` and `Closes #N` or
`Part of #N`), add your `agent:` label, and mark the PR ready when done — Auto-merge merges it once CI is green, so never
merge directly. A gated PR (touching release, workflow, or guard paths in `scripts/review-gate.mjs`, or carrying the
`gemini-review` or legacy `claude-review` label) also waits for automated Gemini review (`gemini-review.yml`) to pass.

No `claude.ai/code/session_` link or `Claude-Session:` trailer anywhere in a commit or PR body.

## Guards

A guard or hook that refuses a command means stop and ask the owner. Never reach the same result by another tool,
wording, or route. The one exception: when the refusal itself says how to do it allowably, do exactly that and say so.
