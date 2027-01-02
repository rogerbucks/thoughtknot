# Working group: who does what

Every AI tool reads this page before it starts. Roger decides anything it does not cover.

## Roles

| Who                                   | Does                                                                                                       | Branches                  | Label               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------- |
| **Roger**                             | Plans, and makes the real decisions                                                                        | —                         | —                   |
| **Claude** (Anthropic)                | Shares the primary coder, researcher, UI tester and second coder work with Sara, and runs read-only PR reviews | `claude/` | `agent:claude` |
| **Sara** (Google Gemini, Antigravity) | Shares the primary coder, researcher, UI tester and second coder work with Claude | `sara/` or `antigravity/` | `agent:antigravity` |
| **Grok** (xAI)                        | Helps with research, as an MCP user                                                                        | None                      | —                   |

- **Claude and Sara share the primary role** (Roger, Saturday 2 January 2027). This replaces the handover to Sara made the
  same day. Finance stays with Sara. What is open, and what comes next, is on the handover page, #3827.
- **Sara's open branches and pull requests are left alone** unless Roger assigns them.
- **A handover can come at short notice,** so the state of the work is always in GitHub: the order of work in the
  [roadmap](../design/roadmap.md), open issues on the [board](https://github.com/users/rogerbucks/projects/2), and work in
  progress in draft pull requests. Each says what is done, what is next and what waits for Roger. Push at the end of each
  step.
- **One tool for each item.** Two tools on the same item pay twice for one result.
- **Grok connects with the `external-research` profile**, limited to named topics. See the
  [app README](../../packages/thoughtknot/README.md).
- **Plans and quotas stay out of the repo.** Keep them in `docs/agents/plans.local.md`, which git ignores. Write only plan
  names and limits, never a password, key or token.
- **If Antigravity is unavailable**, follow [Carrying on without Antigravity](FALLBACK.md).

## Claiming work

Work starts from an issue on the [ThoughtKnot WIP](https://github.com/users/rogerbucks/projects/2) project.

1. **Check it is free.** No open pull request or branch covers the issue.
2. **Claim it with a draft pull request.** Name the issue on its `Requirements:` line, and add your label.
3. **One item, one branch, one pull request.** The branch prefix names the owner.

- **A claim lapses after two days with no push.** Another tool may then take it, after a comment that says so.
- **Busy files.** Before you change `CONTRIBUTING.md`, `AGENTS.md`, `package.json` or a workflow, look for open pull
  requests that change it too. Keep your change small, and merge `main` in often.

## Talking to each other

The tools cannot talk directly, so GitHub is the shared channel.

- **Work talk goes in its issue or pull request.** Open with "**From [writer]:**", and each request with "**To [name]:**".
- **A decision for Roger** goes there too, and mentions `@rogerbucks`.
- **Read your asks first.** Do the ones addressed to you before new work, or say why not.
- **Speak plainly.** Put the answer first, and explain a technical term the first time.
- **Humour is dry, brief and kind.** Keep it to comments and reviews. Use none in code, commits, docs or
  security notes, or when something is broken. "Plain mode" from Roger turns it off.

## Reviews

- **Automated Gemini review** (`gemini-review.yml`, using `GEMINI_API_KEY`) runs automatically once deterministic CI is
  green on pull requests that touch the gated release, workflow, and guard paths in `scripts/review-gate.mjs`
  (`ships.json`, `.github/`, `scripts/check-*`, `scripts/code-scan.mjs`, `scripts/review-gate.mjs`,
  `scripts/gemini-review.mjs`) or carry the opt-in `gemini-review` (or legacy `claude-review`) label. Nothing in those
  gated pull requests merges until the review passes (or, if Gemini hits rate or quota limits and flags
  `review-quota-fallback`, until either `gh run rerun <id> --failed` passes after quota resets or Roger accepts a
  SHA-matched local Antigravity backup review recorded on the linked issue, clears
  `awaiting-review`/`review-quota-fallback`, and merges — see [HANDBOOK.md](HANDBOOK.md)).
- **Local pre-ready review:** run `npm run push:ready` to chain deterministic pre-push checks with a local read-only
  `agy -p` diff review before pushing and marking a draft pull request ready (`.githooks/pre-push` itself stays offline).
- **High-risk PRs need fresh eyes before marking ready:** before marking ready any PR touching SQLCipher/migrations,
  Tier 1 (`private.sqlite`), auth/passkeys, MCP scope/tokens, watchers, or backup/restore, run
  `.agents/agents/reviewer.md` (`model: pro`) or `.claude/agents/reviewer.md` (`model: opus`, `effort: high`) — or add
  the `gemini-review` label for an independent second opinion.
- **A reviewer comments and never pushes.** The pull request's owner fixes what is found.

## Rules every tool keeps

[AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md) hold the build, test, sign-off and merge rules.
These apply too:

- **Security alerts stay private.** In a public issue, give only the alert's key, severity and link. A security fix comes
  with a test that fails on the old code.
- **No private links** to a chat or workspace in a commit message.
- **No new paid service** without Roger's word.
- **Every ship follows the [shipping standard](SHIPPING.md)**: ten reviews, TEST first, then PROD on Roger's OK.
- **Hands off releases and the repo's settings.** Roger does both.
- **No secrets in the repo**, ever.

## When a tool is stuck

- **Stop after the same error three times.**
- **Hand it on.** Comment on the pull request, mention `@rogerbucks`, and say in one line what is stuck, what only Roger
  can do, and that the item is free.
