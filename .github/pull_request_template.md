Requirements: <!-- the issue or spec id this addresses, such as #3147 or storage_contract -->

## What changes

Before:

After:

## How

## Checks

- [ ] The label for your agent is set: `agent:claude` or `agent:antigravity`.
- [ ] No private session link, here or in a commit (`claude.ai/code/session_` or `Claude-Session:`).
- [ ] Tests cover the change, added or updated in the same commit as the code.
- [ ] Every commit is signed off by a person: `git commit -s`, or Roger's line for a commit an AI agent writes (CONTRIBUTING.md).
- [ ] `npm test`, `npm run lint`, `npm run format:check`, `node scripts/check-classification.mjs --all` and `node scripts/check-data-guard.mjs --all` pass.
- [ ] Does this change measure how a person uses, writes or draws? If so, say what and why under How. It must never
      guess a medical or neurological condition, or keep or send a signal built for one (`no_condition_guess`).
