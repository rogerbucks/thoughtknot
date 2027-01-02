# Security response

How ThoughtKnot spots a security problem and deals with it. Checked against the repository on 1 January 2027.

**One person runs this project.** ThoughtKnot keeps your notes on your own machine and sends nothing home, so nobody
watches users live. We find problems three ways: GitHub's scans, our own reviews and what people tell us.

## In one picture

```
 SPOT ──▶ LOG ───▶ RANK ──▶ CONTAIN ──▶ FIX ───▶ RELEASE ──▶ TELL ──▶ LEARN
 scan     in       by harm  stop the    + test   TEST, then  advisory  note +
 report   private           bleeding             PROD        + credit  new test
```

## 1. Where problems come from

| Source | What it catches | How often | Where it lives |
|---|---|---|---|
| Code scanning (CodeQL) | Unsafe code | Each pull request, and weekly | `.github/workflows/ci.yml`, and GitHub's own setup |
| Dependabot | A package with a published problem, with a fix for it | On publish | GitHub's own setup |
| Dependency review | A pull request that adds a risky package | Each pull request | `.github/workflows/dependency-review.yml` |
| Package signatures | A package that was tampered with | Each pull request | `.github/workflows/ci.yml` |
| Secret scanning | A password or key in the code. A push that holds one is blocked | Each push | GitHub's own setup |
| Claude's review | Ship releases, workflows, and guards (plus pull requests labelled `claude-review`). Waits until CI and the review pass | Each gated pull request | `.github/workflows/claude-review.yml` |
| Ship reviews | Private notes that could leak, and lost data | Before each ship goes to TEST | [Shipping standard](agents/SHIPPING.md) |
| Private report | Anyone who finds a problem | Any time | [Report a vulnerability](https://github.com/rogerbucks/thoughtknot/security/advisories/new) |

No source looks at your notes or your use. That is on purpose.

There is no daily scan of our own, and no check that stops a release while an alert is open. Both were part of an earlier
version of this page. Alerts are in the [Security tab](https://github.com/rogerbucks/thoughtknot/security).

## 2. How serious, and how fast

Roger ranks each problem by the harm it can do, never by who reported it. The clock starts when we first see it.

| Level | Looks like | Look within | Fix out within |
|---|---|---|---|
| **Critical** | A leaked secret. Code runs from a note without a yes. Private notes leave the machine, or reach an AI tool. | 24 hours | 3 days |
| **High** | A way to read or change notes by tricking the person. A published version tampered with. | 2 days | 7 days |
| **Medium** | Needs an unusual setup. Limited damage. | 7 days | Next ship |
| **Low** | Hardening. No known way to use it. | 14 days | 90 days |

Reporters get the longer promises in [SECURITY.md](../SECURITY.md):
7 days to hear back, 14 to hear the rank, 90 for a fix. The table above is what we aim for inside that.

## 3. Who does what

| Step | Who | What |
|---|---|---|
| Spot | The scans, the reviews and the reports | See section 1. |
| Log | Roger | A private advisory on GitHub. The repository is public, so details stay out of issues. |
| Rank | Roger | Picks the level. Claude proposes. |
| Contain | Roger | Needs a person. Revoke a leaked secret first. Go back a version if the newest one carries the problem. |
| Fix | Claude | A test that fails before the fix. The pull request has a plain title, and does not say how to misuse the problem. |
| Release | Roger | TEST first, then PROD on Roger's yes. |
| Tell | Roger | Publish the advisory when the fix is out. Thank the reporter by name unless they decline. |
| Learn | Claude | A short note (section 5) within 7 days. |

**Hard rules**

- A ship that exposes private notes, loses work or has no way back does not go to PROD.
- Never post details of an open problem in a public issue, pull request, discussion or log.
- A fix is not done until its test is merged.

## 4. If it is…

- **Posted in public by mistake:** copy it to a private advisory, then Roger deletes the issue, because an edited issue
  keeps its history. Thank the reporter, and treat the problem as known to all.
- **A leaked secret:** revoke it at its source first. Then clean up. Then log it.
- **A bad release:** go back to the version before, ship a fix, and say so in the advisory.
- **A problem in a library we use:** update it. If no fix exists, report it to its makers, and set a date to look again.
- **A report from outside:** reply within 7 days, rank it within 14, keep the reporter told.

## 5. Post-incident note

Short. Keep it in the advisory.

```
What happened:
When we saw it / when it was fixed:
Who or what found it:
What it could have done:
Which test now stops it:
What would have found it sooner:
```

## 6. Practice runs

Run this once on a made-up problem: spot, rank, fix on a branch, try it in TEST, write the note.
Record each run here.

| Date | What we practised | What we fixed in this page |
|---|---|---|
| _not yet run_ | | |

## 7. Set up once

- Private reports are on (checked 1 January 2027).
- Secret scanning, blocking of pushed secrets, and Dependabot's security fixes are on (checked 1 January 2027).
- Keep GitHub security emails on, for the quickest sight of an alert.
