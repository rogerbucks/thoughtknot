# Libraries for other programs

This note sets out section 79 of [the editor requirements](../../requirements/editor-requirements.md), released as wave
16a (workstream LB1). It plans ThoughtKnot as libraries that third parties reuse in their own code. It plans only; no
library code changes here.

## What was decided, 5 Dec 2026

- **Build ThoughtKnot as libraries** that other programs reuse in their own code. A new section, released now (Q-43).
- **Ship three packages** (layout B below):
  - `@thoughtknot/graph-spec`, the graph format in JavaScript, with no dependencies and versioned with the spec;
  - `graph_spec`, the graph format in Python;
  - `@thoughtknot/core`, with boundary, sync and web as subpaths: `@thoughtknot/core/boundary`, `/sync` and `/web`.
- **Automerge is an optional peer dependency** of core, used only by `/sync`.
- **Publishing stays Roger's call.** Each package keeps `"private": true` until he decides (reuse_publish_owner).

## The libraries today

### The graph format in JavaScript (`packages/graph-spec`)

- **Public surface:** `.` (the reader, checker and layout), `./src/graph-layout.js` and `./problem-codes.json`.
- **Ready to reuse:** plain JavaScript, with declarations in `src/graph-spec.d.ts`. It has no dependencies.
- **Imports from hosts:** none.
- **Gaps:**
  - `./src/graph-layout.js` puts a source path in the public interface. A plain name, such as `./layout`, is better.
  - There is no `files` list, so a pack would carry the tests too.
  - There is no licence file or changelog in the package folder.

### The graph format in Python (`python/graph_spec`)

- **Public surface:** the flat modules of `src/` (`graph_spec`, `graph_rules`, `graph_svg` and others) and the
  `graphspec` package. Each flat module sets its own `__all__`; the `graphspec` package's top level sets none.
- **Ready to reuse:** a wheel builds with hatchling, and `py.typed` marks it typed. The engine is an optional extra.
- **Imports from hosts:** none.
- **Gaps:**
  - The public interface is spread over several top-level modules. Those names may clash in an outside project.
  - One stated `__all__`, in one package, is still to come (reuse_public_surface).

### The core (`packages/core`)

- **Public surface:** `.` (`src/index.ts`), `./display/*` and `./hosts/*`.
- **Imports from hosts:** none. It imports only `@thoughtknot/graph-spec` and itself. Host names appear only in its words.
- **Gaps:**
  - It exports raw TypeScript. An outside project cannot run it without a build step of its own.
  - It ships no built JavaScript and no declarations.
  - `./display/*` and `./hosts/*` are wildcards, so every file under them is public by accident.
  - About 30 files use the browser's page objects. Those need a browser or must sit behind a subpath.

### Sync (`packages/sync`) and the boundary (`packages/boundary`)

- **Public surface:** sync exports `.`, `./sharing` and `./remote`. The boundary exports `.`.
- **Imports from hosts:** none. Both import core and graph-spec. Sync also imports `@automerge/automerge` 3.5.0.
- **Gaps:** raw TypeScript, as in core. Sync makes automerge a hard dependency for everyone.

### The web view (`packages/web`)

- **Public surface:** `.`, which gives `buildSite` and `CONTENT_POLICY`.
- **Imports from hosts:** none. It imports only the boundary.
- **Gaps:**
  - It builds a whole static site. It gives no part that drops into a page someone else owns (reuse_web_embed).
  - Raw TypeScript, as in core.

### Gaps shared by all

- **One version for all,** 0.10.0, set by the release. No package has its own changelog.
- **No package carries its licence file.** The licence, MPL-2.0, is named only in the metadata.
- **No test packs a library** and uses it from an outside project.

## The three layouts weighed

- **(A) Six packages, as today.** Each part is its own package.
  - For: fine-grained; an outside user takes only what they need.
  - Against: six versions, six changelogs and five internal dependency pins to keep in step.
- **(B) Three packages. Decided.** graph-spec and Python stay apart; boundary, sync and web become subpaths of core.
  - For: the graph format keeps its own pace, tied to the spec. One version covers the code that already moves together.
  - For: automerge stays optional, needed only by `/sync`.
  - Against: core's version moves when any subpath changes.
- **(C) Two packages.** graph-spec folds into core as `@thoughtknot/core/graph-spec`, beside the Python library.
  - For: the fewest packages.
  - Against: the format could no longer be versioned with the spec. A user of the format alone would pull in all of core.

## Versions and what may change

- **Semantic versioning** for each package (reuse_versioned).
- **graph-spec carries the spec version** it implements (spec_versioned, spec_version_released).
- **Breaking changes come only in a major version** (reuse_change_policy, lib_public_api).
- **A deprecation is announced at least one minor version** before the thing is removed.
- **Only the stated public interface is held to this.** Anything not listed may change at any time (reuse_public_surface).
- **Each subpath counts as public interface** (reuse_subpaths).

## The order to build them in

1. **graph-spec in JavaScript.** It is nearly ready: name the layout export, add `files`, a licence and a changelog.
2. **graph_spec in Python.** Gather the public interface into one package with one `__all__`, then test the wheel.
3. **Core, built.** Emit JavaScript and declarations, and replace the wildcards with a stated list.
4. **`/boundary` into core.** It is small and depends only on core and graph-spec.
5. **`/sync` into core,** with automerge as an optional peer dependency.
6. **`/web` into core,** with a part that embeds in another page.

Through every step, the shared tests come first: the host-free import check and the pack-and-install test.

## Swift

Roger added a Swift library on 5 Dec 2026, as a fourth library (swift_library_exists).

- **Where:** `swift/GraphSpec`, a Swift package with no outside dependencies, for macOS 13 and iOS 16
  (swift_no_deps_platforms).
- **Built first:** the plain graph, refusals with the JavaScript library's codes, and the process core and its runs.
- **Held to the shared cases:** its tests read `packages/graph-spec/test/process-core-cases.json` directly. A case naming a
  function not ported fails the run (swift_shared_cases, swift_unported_fails).
- **Checked with the others:** `npm run test:swift`, the pre-push gate and a macOS CI job (swift_checks_wired).

What is left, in order:

1. **The guards.** Port the guard expression language. Until then an expression is refused with the code `GS01`.
2. **The reachability query,** in all three languages together, so the shared cases cover it.
3. **A pinnable release** (swift_pinnable_release), which stays planned.

## Requirements this extends

- **lib_public_api** and **spec_library_api:** the declared interface, now for every library.
- **plugin_interface:** the plug-in interface stays part of core's public interface.
- **lib_github_release** and Q-02: releases stay on GitHub. A registry is Roger's call.
- **developer_site** (workstream D3): the guides for outside developers are shown there.
