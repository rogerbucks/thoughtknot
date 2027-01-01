# Working group: who does what

Every AI tool reads this page before it starts. Roger decides anything it does not cover.

## Roles

| Who                                   | Does                                                                                                       | Branches                  | Label               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------- |
| **Roger**                             | Plans, and makes the real decisions                                                                        | —                         | —                   |
| **Claude** (Anthropic)                | Primary coder. Builds features and fixes, drives each pull request to green, and runs read-only PR reviews | `claude/`                 | `agent:claude`      |
| **Sara** (Google Gemini, Antigravity) | Researcher, MCP App UI tester, and secondary coder. Gives independent second opinions when asked           | `sara/` or `antigravity/` | `agent:antigravity` |
| **Grok** (xAI)                        | Helps with research, as an MCP user                                                                        | None                      | —                   |

- **Claude hands over to Sara on Saturday 2 January 2027 at 12 noon, Brisbane time,** once Ship 3 is cut, or sooner if
  Claude's usage runs low. From then on Sara is primary coder and builds from Ship 4 on. Claude is secondary coder, and
  still gets Ship 2 to PROD, finishes what is half-built for Ship 3, and runs the safety and privacy reviews.
- **The handover can come at short notice,** so the state of the work is always in GitHub: the order of work in the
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

- **Claude's review** runs on each pull request that changes more than docs, when it is ready
  (`claude-review.yml`). It is advice, except in the risky areas listed in `scripts/review-gate.mjs`, where it runs
  again on each push and nothing merges until it passes.
- **High-risk PRs need fresh eyes before marking ready:** before marking ready any PR touching SQLCipher/migrations,
  Tier 1 (`private.sqlite`), auth/passkeys, MCP scope/tokens, watchers, or backup/restore, run
  `.claude/agents/reviewer.md` (`model: opus`, `effort: high`) — or ask Antigravity for an independent second opinion.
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
