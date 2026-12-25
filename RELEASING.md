# Releasing

What is done by a person for each release, beyond what CI proves. The automated checks (the suite, the quality ratchet,
the licence and notice checks) are in [CONTRIBUTING.md](CONTRIBUTING.md).

The Obsidian plugin, the VS Code extension and the old desktop and phone app were retired on 25 December 2026. No
release carries them any more. Older releases still hold their files.

## Nightly builds and stable releases

There are two channels.

**Nightly**: `.github/workflows/nightly.yml` builds main each night at 18:00 UTC (4 am in Brisbane). It also builds when
run by hand, if main moved since the last one. It runs the full suite and publishes only if every test passes. It
publishes a GitHub pre-release named for the next patch and the day (`0.6.1-nightly.20261018`, from
`scripts/nightly-version.mjs`), keeping the last seven.

**Wave nightly**: `.github/workflows/wave-nightly.yml` builds a nightly the day a wave ends, so you can test without
waiting for 18:00 UTC (Roger, 23 Oct 2026). To trigger it, the pull request that finishes a wave gets the label
`wave-done` and a line of its own in its body, `Wave: 9`.

When it merges to main, a gate (`scripts/wave-gate.mjs`) reads the board "ThoughtKnot requirements". Every item of that
wave must be Done and proved, or nothing is built. The run fails and lists the open items in its log and summary. The
board lags a merge by minutes, so the gate waits up to 15.

If all is done it calls the nightly above. A second build the same day takes the next letter (`…20261023.b`), so it
sorts as newer. It needs the secret `PROJECT_TOKEN`, as the project mirror does.

For now every release is a private nightly (Roger, 23 Oct 2026).

### What a nightly carries

Each nightly carries the JavaScript library's packages and the archive of both libraries.

The nightly skips the quality ratchet. So it is for those who want the newest work. A pre-release never counts as a release: the build status and the wiki
leave it out.

**Stable**: a bare version tag on main, through `release.yml`, with every check on this page.

Both channels attach the JavaScript library as two packages: `thoughtknot-graph-spec-<version>.tgz` (the reader,
checker and layout) and `thoughtknot-core-<version>.tgz`. They are installed from the release's URL, never from npm.
A stable release's notes open with its changelog, written by `scripts/changelog.mjs`.

## Cutting a release

Roger pushes the tag and publishes the release. Claude can prepare every step before the tag, but cannot push a tag.

1. **Bump the version.** On a new branch from main, run `npm run release:prepare -- X.Y.Z`. It writes the version into
   `manifest.json`, `versions.json`, every `package.json`, `pyproject.toml` and both lockfiles.
   Open a pull request with the change.
2. **Export the settings, then run the dry run.** An admin runs `node scripts/public-readiness.mjs --settings --export`
   with the GitHub CLI. It writes the default branch's whole ruleset and the Pages settings to `.github/settings/`. Then run the
   "Release check (dry run)" workflow on main by hand. It runs every check the release waits on. A failure here costs
   no version number. If the instruction counts fail, see "When the instruction counts fail" below.
3. **Merge the bump.** Merge the latest main into the bump's pull request first, then merge it once CI is green.
4. **Push the tag** on the merge commit, from an up-to-date main:
   `cd ~/Dev/thoughtknot && git checkout main && git pull && git tag X.Y.Z && git push origin X.Y.Z`.
   The release's first job stops in seconds if the commit is not on main, or the tag is not the manifest version.
5. **Publish the draft.** `release.yml` makes a draft release with the assets and the notes. Read the notes, then
   publish it. The nightly fails while a draft has waited more than a day, so a forgotten draft is seen.

A difference between the export and the committed copy was made by hand. Commit it if it was meant (OPS-8).

### When the instruction counts fail

A new runner image or one flaky benchmark can fail the counts (OPS-10). Recover in this order:

1. Run the "Quality baseline" workflow with "count every benchmark" and "spread" ticked.
2. Commit its `metrics.json` as `quality/baseline.json`. It carries `largest_spread`. `quality-check.mjs` refuses a
   tolerance under twice that.
3. Run the dry run again.
4. Only then push the tag.

## Going back

A release is never taken back by rewriting history. A bad release is followed by a patch release with the fix, cut as
above.

- **Still a draft:** delete the draft and keep the tag. The fix takes the next version number.
- **Already published:** mark it as a pre-release on GitHub. Say why in its notes.
- **Never move or reuse a tag.** People rely on a version naming one commit.

## Keys and recovery

Everything a successor would need if Roger could not act. None of the values are written here, only where they live.

| Key or account | What it does | Where it is made | Expires | If it is lost |
| --- | --- | --- | --- | --- |
| `PROJECT_TOKEN` (repository secret) | Lets the project mirror, the build status and the wave gate read and write the "ThoughtKnot requirements" board, and nothing else. A classic token with the `project` scope alone: GitHub's fine-grained tokens cannot reach a project a person owns, so it cannot be narrowed to the one board (SEC-8). Owner: Roger. | Roger's GitHub account, Settings, Developer settings, Personal access tokens (classic), with an expiry date. | 15 Oct 2027. Renew by 1 Oct 2027, with a calendar reminder set two weeks before. The Token watch workflow asks GitHub once a day and opens an issue on the third refusal in a row. | Make a new token with the `project` scope alone, and set it as the secret. The mirror and the build status warn, and do not fail, while it is missing. |
| `CLAUDE_CODE_OAUTH_TOKEN` (repository secret) | Lets Claude review pull requests, run the risk panel, reply in the working group and push the daily security fixes, as Roger's Claude subscription. It reaches no GitHub permission of its own: each job's GitHub token is the workflow's, given only what that job needs. Owner: Roger. | `claude setup-token`, by Roger, on his machine. | A year after it is made. Roger notes the date here when he next makes it, and renews it two weeks before. | Run `claude setup-token` again and set the secret. Each job passes with a notice while it is missing. |
| `SECURITY_ALERTS_TOKEN` (repository secret) | Lets the release and the daily Security workflow read Dependabot and secret scanning alerts, which the workflow's own token may not. The release and the weekly Settings check also read the repository's settings with it (SEC-2). A fine-grained token for this repository alone, read only: "Administration", "Pages", "Dependabot alerts", "Secret scanning alerts" and "Code scanning alerts". Owner: Roger. | Roger's GitHub account, Settings, Developer settings, Fine-grained tokens. | 24 Oct 2027. Renew by 10 Oct 2027, with a calendar reminder set two weeks before. | Make a new one with the same access, and set it as the secret. While it is missing, the security checks name the lists as not read (npm audit and OSV still check the lock files), and the settings check fails. |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` (repository secrets) | Sign the macOS desktop app, and the Mac app of the research app (`mac-app.yml`), with Roger's Developer ID certificate. Only off pull requests (docs/app-signing.md). | Xcode, then Keychain Access, on Roger's Mac, under his Apple Developer membership. | The certificate after 5 years; the membership every year. | Make a new Developer ID certificate and set the three secrets again. The app builds unsigned, with a warning, while any is missing. |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` (repository secrets) | Send each signed macOS app to Apple to be notarised, with an App Store Connect API key, never Roger's Apple ID (LEGAL-4). The private key is the `.p8` file's text. | App Store Connect, Users and Access, Integrations, App Store Connect API. A copy is in his password manager. | When Roger revokes it. | Revoke it, make a new key and set the three secrets. The app is signed but not notarised while one is missing. |
| `SPARKLE_PRIVATE_KEY` (repository secret) | Signs each build of the Mac app for its updater, in the Mac app workflow's signing job alone. An installed app takes only a build signed with it (docs/app-signing.md). Owner: Roger. | Sparkle's `generate_keys`, on Roger's Mac, on 25 Dec 2026. A copy is in his password manager. | Never. Renewed only if it leaks. | Installed apps can never take another update, and everyone installs by hand again. Keep the copy safe. |
| `LINUX_GPG_PRIVATE_KEY`, `LINUX_GPG_PASSPHRASE` (repository secrets) | Sign the Linux `.deb` with a `.asc` file beside it. | `gpg` on Roger's Mac (docs/app-signing.md). A copy is in his password manager. | The date set when it is made. | Make a new key, set both secrets, and publish the new public key. The `.deb` has no signature while one is missing. |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (repository secrets, for later) | Will sign the desktop app's updates, once it has an in-app updater. | `tauri signer generate`, on Roger's Mac. A copy is in his password manager. | Never. | Installed apps can never take another update, and everyone reinstalls by hand. Keep the copy safe. |
| The `rogerbucks` GitHub account | Owns the repository, its ruleset, its Pages site and its releases. It is the only admin. | GitHub. | Never. | Recovery codes and a second factor, kept by Roger. |
| The domains `thoughtknot.app` and `thoughtknot.dev` | The home page on GitHub Pages, and the redirect to it. | Cloudflare, in Roger's account. | Every year on 18 October. | Renew at Cloudflare. Pages reads the domain from the repository's Pages settings. |

Every secret a workflow reads has a row here, with its owner, its scope and when it is renewed. A test
(`test/secrets-recorded.test.js`) fails on one that has none.

**The repository's settings are kept in code.** `node scripts/public-readiness.mjs --settings` compares GitHub's
settings with the wanted ones. The release and the weekly Settings check (`settings-check.yml`) run it, and fail when one
differs. `--settings --apply` sets each one that differs. An admin runs it with the GitHub CLI.

It also holds the default branch's whole ruleset and the Pages settings against the copies in `.github/settings/`.
`--settings --export` writes them. So a rule loosened by hand shows as a difference (OPS-8).

**Anyone can rebuild a release and compare it.** Check out the tag, then run `node scripts/reproducible-build.mjs`: it
builds twice in clean checkouts and prints each asset's SHA-256, to compare with the release's `SHA256SUMS`. The release
runs it too, and stops when two builds differ (SEC-6).

**There is one admin, by choice** (Roger, 19 Oct 2026). Until a second is named, nobody else can publish a release,
change the ruleset or rotate a key. Roger will add a second admin, or move the repository to an organisation with two
owners, once the project has traction.

## Known risks, every release

An expert panel reviewed the project on 19 Oct 2026. Its roles: security, operations, code and tests, architecture and
data, user experience, neurodiversity and data management, workflow and community, the APIs, and AI. What it found is in
`quality/risks.json`, drawn as [RISKS.md](RISKS.md). Each risk carries the owner's decision: fix now, fix later in a
named wave, or accept with a reason.

The release and its dry run run `node scripts/risk-register.mjs --release`. It stops the release while:

- a risk marked **fix now** is still open;
- a **fix later** risk is open past the end of its wave in `requirements/waves.json`;
- an open risk's files changed (it is **stale**) and no one has looked at it for 30 days;
- the version starts a new line (0.7 to 0.8) and the full panel has not looked since the last one.

A stale risk younger than 30 days is a warning in the log, with the day it starts to block. It is cleared by looking
again. Then run `node scripts/risk-register.mjs --reviewed ID`, which stamps today and the commit. A fixed risk gets
`status: done` and its pull request in `done_in`. A new decision is a pull request that edits the register and runs
`--write-report`; `test/risk-register.test.js` holds the page to the register.

### When the panel runs

- **Before every stable release**, after the dry run: the **Risk panel** workflow (`risk-panel.yml`), by hand. It reads
  only what moved since the last stable tag, spends a Claude session only when something did, and writes one issue
  labelled `risk-panel`. The owner turns the issue into register entries. The nightly never needs it.
- **Before a release that starts a new version line** (0.8.0, 0.9.0, 1.0.0): the same workflow with "every role" on.
  All nine roles then read the whole project. Decide its findings, then run `node scripts/risk-register.mjs --full-panel`,
  which records the date, commit and version. Until then the release fails.
- **Never on a schedule**: a timer would spend a Claude session on days nothing moved.

## Security alerts, every release

**No release goes out with an open security alert** (Roger, 20 Oct 2026). The release, its dry run and the nightly each
run `node scripts/security-alerts.mjs`, in a job that installs nothing. It reads five lists:

| List | Read with | Stops a stable release | Stops a nightly |
| --- | --- | --- | --- |
| Code scanning (CodeQL) | The workflow's own token | Any open alert, or the list not read | High or critical |
| Dependabot | `SECURITY_ALERTS_TOKEN`, or the workflow's token | Any open alert | High or critical |
| Secret scanning | `SECURITY_ALERTS_TOKEN` | Any open alert (always critical) | Yes |
| npm audit, over `package-lock.json` | No token | Any advisory | High or critical |
| OSV, over `python/graph_spec/uv.lock` | No token | Any advisory | High or critical |

The only way past an alert is to fix it, or to accept it in `quality/risks.json`. An accepted risk names the alert in
its `alerts` list, with `accepted_by` and `accepted_reason`.

### Each day

The **Security** workflow (`security.yml`) runs at 06:00 UTC. It keeps one issue labelled `security` up to date, and
closes it when nothing is open. The repository is public, so the issue names each alert by key, severity and link
alone. The link opens only for the maintainer.

When an alert is not yet planned, its `fix` job asks Claude to fix it. Claude pushes one branch for each alert, named
`security/...`. It opens no pull request and never touches main. A daily Claude routine opens a draft pull request for
each branch, so CI runs, and drives it to green. Roger approves it as any other.

### Each fix keeps its kind out for good

A fix to a security risk raised from 20 Oct 2026 carries three things:

1. **A test** that fails on the old code and passes on the fix.
2. **A rule** that stops the same kind of problem anywhere: a lint rule, a CodeQL query or a check in `scripts/`.
3. **A risk** in `quality/risks.json`: the alert in `alerts`, and the test and the rule in `prevented_by`.

`node scripts/risk-register.mjs --check` fails a fixed security risk that names no rule, or names a file that is gone.
So deleting a rule stops the release until a person puts it back or replaces it.

### Each change, before it merges

GitHub's code scanning stops a pull request only for a problem the pull request adds. So CI's `code-scan` job runs the
same scan on all the code, and `scripts/code-scan.mjs` fails on any security problem it finds (#849). Its log names
each kind and how many, never the file or the line, as the repository is public.

To see where, run the scan yourself:

1. Download `codeql-bundle-linux64.tar.zst` from the `github/codeql-action` releases, and unpack it.
2. `codeql database create db --language=javascript --source-root .`
3. `codeql database analyze db codeql/javascript-queries:codeql-suites/javascript-code-scanning.qls
   --format=sarif-latest --output=out/javascript.sarif`
4. `node scripts/code-scan.mjs out`, or open the file. Built files such as `main.js` are not in a checkout, so leave
   them out of the folder you scan.

## Accessibility

The spec (§11) says every interface meets WCAG 2.2 Level AA. The research app's own tests check it, on its screens in a
real browser (packages/research/GUIDE.md).

The walk-through by hand covered the retired hosts: Obsidian on a desktop and a phone, and the browser editor. It went
with them. The Mac and iPhone apps get a walk-through of their own before their first stable release.
