# ThoughtKnot

ThoughtKnot turns what you know into a map you can see, change and share. You write things and the links between them
as plain text, and it draws them. You can edit a graph by typing or by dragging the drawing.

A new app for the Mac is being built now, and an iPhone app follows. The earlier editors are retired. They were an
Obsidian plugin, a VS Code extension, a Claude Code editor, a Copilot Cowork skill and a desktop and phone app.

<!-- readme:status -->
**Status: in development.** It is built in ten slices. Slices 1 to 9 are done, and slice 10 is in progress.
<!-- /readme:status -->

## Mission

**One place to plan and think with AI, whichever AI is doing the work.** This is where ThoughtKnot is heading. The
first part is built: mission screens in the research app, with Claude. Other AIs come next.

You talk to an AI to shape a plan or a mission. Then you work through the likely scenarios and the decisions together,
in pieces small enough to manage.

- **Any model, now or later.** It works across different AI models and what each does best, in the cloud or on your own
  machine. It works through a subscription or a pay-as-you-go API. A new model can take over without losing the mission.
- **One question at a time.** Each question comes alone, with enough detail to understand it and dig in.
- **Zoom out, zoom in.** From any question you can step up to the bigger picture, or down to the detail, and back.
- **You decide.** An AI asks, suggests and explains. Only you change the plan.

## At a glance

| You want to | Go to |
|---|---|
| Know what it sends, and when | [Privacy and network use](#privacy-and-network-use) |
| Build it or change it | [Developing](#developing) and [CONTRIBUTING.md](CONTRIBUTING.md) |
| See how it fits together | [How the packages fit](#how-the-packages-fit) |

## What is here

- `packages/research`: the research app. The new Mac app shows its screens.
- `swift/`: the Mac, iPhone and iPad apps, and their Swift library.
- `packages/graph-spec`: the graph format library in plain JavaScript. It reads graphs, checks their rules and answers
  questions about them. It is one file with no dependencies, so a web page or Node can load it.
- `python/graph_spec`: the same library in Python. It also draws with Graphviz and runs extra checks with Grafeo. Its
  answers are tested against the JavaScript library on every shared case.
- Each release carries both libraries as one archive, `graph-spec-libraries-<version>.tar.gz`. `SHA256SUMS` lists every
  file in the release with its SHA-256.
- `manifest.json` and `versions.json` hold the version and its history.

## How the packages fit

Each layer uses only the one below it. No app here uses the core today, so it is kept as a library.

```
  core                 packages/core          host-free: reading, drawing, edits, undo
                            |
  format      packages/graph-spec   <=>   python/graph_spec
              (JavaScript)   held to the same answers   (Python)
```

- `packages/graph-spec`: the graph format. It reads GQL blocks and runs the spec's rules, with no dependencies. Guide:
  [packages/graph-spec/GUIDE.md](packages/graph-spec/GUIDE.md).
- `python/graph_spec`: the same format in Python, function for function. It adds the Graphviz drawing and the Grafeo
  checks. Shared tests hold the two to the same answers. Guide: [python/graph_spec/GUIDE.md](python/graph_spec/GUIDE.md).
- `packages/core`: the editor core, on top of graph-spec. It works out what to draw, the problems and their fixes, zoom,
  edits and undo. It uses no Obsidian, editor or Node module, so it runs on a phone too. Guide:
  [packages/core/GUIDE.md](packages/core/GUIDE.md).
- `packages/research`: the research app, a single-file Claude artifact. It keeps research workspaces, boards, pages
  and the research whiteboard standard. Guide: [packages/research/GUIDE.md](packages/research/GUIDE.md).
- `packages/studio`: the local-first visual thinking, mission and research studio (Node 24 PWA and Tier 2 MCP App).
  Guide: [packages/studio/GUIDE.md](packages/studio/GUIDE.md).

## Privacy and network use

The short version for every app is the [privacy page](https://thoughtknot.app/privacy.html). It says what is kept, where, for how long, and how to delete it.

The research app keeps its data in the store it runs on: Claude for the web app, and the device for the Mac app. The
Mac app is still being built. When Claude helps in it, the words Claude needs go to Claude. No code here sends your notes to a server of ours, as there is none.

## Developing

You need Node 24 or later. [CONTRIBUTING.md](CONTRIBUTING.md) says how the code is written and how each rule is
checked.

```sh
npm ci
git config core.hooksPath .githooks
npm test
npm run typecheck
npm run lint
npm run build
```

The second line turns on the pre-commit check. It refuses any staged file that looks confidential or personal:

- a classification other than Public in a note's frontmatter, or a note's uuid line;
- a path into a home folder;
- a personal email address, a phone number or a card number.

CI runs the same check over every file, so a commit that skipped the hook is still caught.

It also turns on the pre-push check, `scripts/pre-push.mjs`. Before anything is pushed it runs the build, the lint, the
type check and the tests the change reaches. A clean tree whose same checks already passed on this machine is not
checked again; `THOUGHTKNOT_PRE_PUSH_AGAIN=1 git push` checks it anyway.

In an emergency, skip the check with `git push --no-verify`. From a tool that cannot pass the flag, use
`THOUGHTKNOT_SKIP_PRE_PUSH=1 git push`. CI still checks the pull request.

A fresh clone needs only these steps. CI runs them exactly as written here, in a fresh clone:

- on every merge to main;
- before every release;
- on every pull request that changes them or what they install.

So setting up never depends on a maintainer's machine.

Only collaborators can open pull requests and issues for now, and each pull request's conversation is locked when it
opens. Ideas and questions are welcome in [GitHub Discussions](https://github.com/rogerbucks/thoughtknot/discussions).
[CONTRIBUTING.md](CONTRIBUTING.md) says how to ask to join.

### The Python library

The Python library has its own pinned setup (uv, Python 3.14):

```sh
cd python/graph_spec
uv sync --locked
uv run --locked python -m unittest discover -s tests
```

A host that uses the Python library sets three values after importing it: `graph_spec.CLASSIFICATION_NOTE`,
`graph_spec.OWNER_ENGINE` and `graph_spec.WRITTEN_BY`. The defaults name no machine or person. No classification note is
read until one is set.

### Supply chain

- **Exact pins.** Every dependency is pinned to an exact version. The lockfile is committed, and installs use `npm ci`.
- **No install scripts.** `.npmrc` sets `ignore-scripts=true`.
- **Verified.** CI runs `npm audit signatures` before every build.
- **Slow to adopt, quick to patch.** Dependabot proposes version updates each week, after a seven-day wait. Security
  updates come at once.
- **Pinned actions.** Every GitHub Action is pinned to a full commit hash. CI runs with read-only permissions. The few jobs that
  write, and why, are in the table "Who may write what" in CONTRIBUTING.md.
- **Built by CI.** Releases are built from a version tag, with no `v` in front. Each has `SHA256SUMS` for every file.
  Once the repository is public, each also gets a build provenance attestation. GitHub keeps those only for public
  repositories owned by a person.
- **Fit to be public, checked every time.** `scripts/public-readiness.mjs` runs in CI and before every release. It
  checks every branch and tag for secrets and for anything confidential or personal. It checks that every commit comes
  from a no-reply address. It also sets up a fresh clone from the steps above alone.
- **GitHub settings checked too.** The same script (`--settings`) checks the repository's settings. Collaborators only
  may open pull requests and issues. Every action is pinned and the token is read-only. A fork's workflows run only once
  approved. Secret scanning with push protection, Dependabot alerts and fixes, and CodeQL are on.
- **Dependencies reviewed, advisories re-read.** Each pull request's dependency changes are checked against published
- **No test framework.** Tests use the runner built into Node.

## Versions

ThoughtKnot uses [semantic versions](https://semver.org), with one catch before 1.0.0. Then a step in the leftmost
part that is not 0 may change or remove what the library exports. So 0.7 to 0.8 may break your code. A patch step, such
as 0.8.0 to 0.8.1, never does. Each release's notes have a "Library changes" section. It lists what was added, changed
or removed.

## Licence

Mozilla Public License 2.0 (MPL-2.0). See [LICENSE](LICENSE).

- Anyone may use, fork and change the code.
- A changed file stays under the same licence, so its changes stay open.
- The code may still sit inside a larger work under other terms.
- Releases before this change stay MIT.

The graph spec's own text is under CC-BY-4.0, so anyone may build on the format if they credit it. See
[LICENSE-SPEC.md](LICENSE-SPEC.md) for the files it covers.

What the apps bundle from others is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), which ships with
every release.
