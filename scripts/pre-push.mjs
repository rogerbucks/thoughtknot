#!/usr/bin/env node
// The checks a push runs on the laptop first, so GitHub's runners do less (Roger, 7 Nov 2026). git runs it as the
// pre-push hook (.githooks/pre-push) once `git config core.hooksPath .githooks` is set, as the README says.
//
// It runs what CI's lint and test jobs run, on the change alone. That is the build, the lint, the type check and the
// tests the change reaches (scripts/changed-tests.mjs). On a Mac, a change the desktop app's workflow would build also builds the
// macOS app, unsigned. Pull requests no longer build macOS on GitHub; main and the nightly still do, so CI stays the
// gate for main. A check that fails stops the push.
//
// The macOS build needs Rust and the Tauri tool. Where they are missing it says so, loudly, and does not stop the push:
// main's run builds macOS either way.
//
// In an emergency, skip it: `git push --no-verify`, or THOUGHTKNOT_SKIP_PRE_PUSH=1 for a tool that cannot pass the flag.
//
// Usage: git runs it, with the refs being pushed on stdin.
//        node scripts/pre-push.mjs --list [<path>…]   only print the plan, for these paths or the change since main.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYS } from './desktop-build.mjs';
import { withoutGitHookEnv } from './git-env.mjs';
import { LockWaitTimeout, withLock } from './machine-lock.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ZERO = /^0+$/;

/**
 * A change that reaches everything runs the whole suite once, through scripts/suite-run.mjs (30 Nov 2026). Every file
 * `node --test` runs is run, slowest first, as many at once as the memory budget allows. Before, it ran in CI's six
 * parts one after another, three files at a time. Each part waited on its own slowest file: about 40 minutes for one
 * part on a busy Mac.
 */
export const SUITE_STEP = 'the whole suite';
/**
 * The memory ceiling, in MB, of the whole suite's run. It is the 8192 CI's workflow gives each of its machines. A run
 * over 8 GB is a leak to chase, not a ceiling to raise.
 */
export const SUITE_MEMORY_MB = '8192';
/**
 * Its time ceiling, in minutes: the six parts had 20 each, one after another. It was 90 for the sprint ending 2 Dec
 * 2026, and went back to 60 on that date.
 */
export const SUITE_MINUTES = '60';
/**
 * How many checks run at once in a stage whose checks do not depend on each other. That is the lint and each project
 * of the type check. The lint takes about 2.3 GB, a type check about 0.7 GB.
 */
export const TOGETHER = 4;

/** The paths that wake the desktop app's workflow, read from it, so the two never drift apart. */
export function desktopPaths(workflow = readFileSync(join(ROOT, '.github/workflows/desktop-app.yml'), 'utf8')) {
  const pr = workflow.split(/\n {2}pull_request:\n/)[1] ?? '';
  // the list under the pull request's `paths:`, up to the first line that is not one of its items
  const block = (pr.match(/^ {4}paths:\n((?: {6}- .*\n)+)/m) ?? [])[1] ?? '';
  return [...block.matchAll(/^ {6}- '([^']+)'$/gm)].map((m) => m[1]);
}

/** True when `file` matches the glob `pattern`, as GitHub reads a paths filter: `**` crosses folders, `*` does not. */
export function matches(pattern, file) {
  const re = pattern
    .split('**')
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
    .join('.*');
  return new RegExp(`^${re}$`).test(file);
}

/** The commands of the type check: each `tsc` of package.json's `typecheck`, in its order, as [label, ...command]. */
export function typecheckSteps(
  script = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.typecheck,
) {
  return script.split('&&').map((part) => {
    const [tool, ...args] = part.trim().split(/\s+/);
    // a typecheck that is not plain tsc calls is run whole, as written, never guessed at
    if (tool !== 'tsc' || !args.includes('-p')) throw new Error(`pre-push: cannot read the typecheck script: ${part}`);
    return [`type check: ${args[args.indexOf('-p') + 1]}`, 'node', 'node_modules/typescript/bin/tsc', ...args];
  });
}

/** A file the Swift libraries' tests read: the libraries themselves, and the shared cases they are held to. */
const SWIFT_CASES = [
  'packages/graph-spec/test/process-core-cases.json',
  'packages/research/tests/fixtures/save-cases.json',
  'packages/research/tests/fixtures/backup-cases.json',
  'packages/research/tests/fixtures/bridge-cases.json',
];
const readBySwift = (f) => f.startsWith('swift/') || SWIFT_CASES.includes(f);

/**
 * What the hook runs for a change to `files`, pushed from `platform` (as process.platform names it), measured from
 * `base`. Each step is [label, command, ...args]. `stages` holds them in the order they run. The steps of one stage do
 * not depend on each other, so they run at once, TOGETHER at most. `steps` is every step, in that order. `cargo` says
 * whether Rust and the Tauri tool are installed.
 */
export function prePushPlan({ files, platform, base, cargo, whole = false, paths = desktopPaths(), typecheck }) {
  const stages = [
    [['build', 'npm', 'run', 'build']],
    [['lint', 'npm', 'run', 'lint'], ...typecheckSteps(typecheck)],
    whole
      ? [[SUITE_STEP, 'node', 'scripts/run-ceiling.mjs', 'node', 'scripts/suite-run.mjs']]
      : [['tests the change reaches', 'npm', 'run', 'test:changed', '--', '--base', base]],
  ];
  if (whole && files.some((f) => f.startsWith('python/'))) stages.push([['Python tests', 'npm', 'run', 'test:ai:py']]);
  if (whole && files.some(readBySwift)) stages.push([['Swift tests', 'npm', 'run', 'test:swift']]);
  const warnings = [];
  const desktop = files.some((f) => paths.some((p) => matches(p, f)));
  if (desktop && platform === 'darwin') {
    if (cargo) {
      stages.push(
        [['macOS app: compile', 'node', 'scripts/desktop-build.mjs', 'compile']],
        // the .app alone: a disk image needs Finder scripted, and that waits on a prompt
        [['macOS app: bundle, unsigned', 'node', 'scripts/desktop-build.mjs', 'bundle', 'app']],
      );
    } else {
      warnings.push(
        'The macOS app was not built: Rust or the Tauri tool is missing (`cargo tauri --version`). ' +
          'Main still builds it on GitHub. docs/app-signing.md and the desktop workflow name the versions.',
      );
    }
  }
  return { stages, steps: stages.flat(), warnings };
}

/**
 * The environment of the step `label`. git's hook variables are taken out (scripts/git-env.mjs): GIT_DIR from a
 * worktree's push let a test's `git config` in a folder of its own write to the real .git/config (8 Nov 2026). The
 * hook's own git calls keep them. A local build never signs, whatever keys the shell holds.
 */
export function stepEnv(label, env = process.env) {
  const out = withoutGitHookEnv(env);
  for (const k of Object.values(KEYS).flat()) delete out[k];
  if (label === SUITE_STEP) {
    out.THOUGHTKNOT_TEST_MEMORY_MB = SUITE_MEMORY_MB;
    out.THOUGHTKNOT_TEST_MINUTES = SUITE_MINUTES;
  }
  return out;
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** Where the pushed commits left main, and every file they change. Deleted refs push nothing and are skipped. */
function pushed(stdin) {
  const tips = stdin
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f.length === 4 && !ZERO.test(f[1]))
    .map((f) => f[1]);
  let main = 'origin/main';
  try {
    git('rev-parse', '--verify', '--quiet', main);
  } catch {
    main = 'HEAD';
  }
  const files = new Set();
  let base = main;
  for (const tip of tips) {
    base = git('merge-base', main, tip);
    for (const f of git('diff', '--name-only', base, tip).split('\n').filter(Boolean)) files.add(f);
  }
  return { base, files: [...files], any: tips.length > 0 };
}

function hasCargoTauri() {
  return spawnSync('cargo', ['tauri', '--version'], { stdio: 'ignore' }).status === 0;
}

/** Whether changed-tests.mjs would run the whole suite for this change. */
function reachesEverything(base) {
  const out = spawnSync(process.execPath, ['scripts/changed-tests.mjs', '--list', '--base', base], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return out.status !== 0 || /^whole suite:/m.test(out.stdout);
}

/**
 * Where this push's records are kept: git's common folder, which every worktree of the repository shares, and which is
 * never committed.
 */
const commonDir = () => resolve(ROOT, git('rev-parse', '--git-common-dir'));

/** The machine-wide lock of a whole-suite run, one for every worktree. scripts/post-merge-tests.mjs takes the same one. */
export const suiteLock = () => join(commonDir(), 'thoughtknot-locks', 'whole-suite');

/**
 * The key of a run of `steps` on this checkout, or null when the checkout has changes not committed. It names the
 * committed tree, every step's command, Node's version and the system, so any change to one is a run of its own.
 */
export function passKey({ tree, dirty, steps, node = process.version, platform = process.platform }) {
  if (dirty || !tree) return null;
  const what = JSON.stringify({ tree, steps: steps.map(([, ...cmd]) => cmd), node, platform });
  return createHash('sha256').update(what).digest('hex');
}

/** Runs one step, its output kept back and given out whole when it ends, so steps run at once do not mix. */
function runStep([label, cmd, ...rest], { buffered }) {
  return new Promise((done) => {
    const child = spawn(cmd === 'node' ? process.execPath : cmd, rest, {
      cwd: ROOT,
      stdio: ['ignore', buffered ? 'pipe' : 'inherit', buffered ? 'pipe' : 'inherit'],
      env: stepEnv(label),
    });
    const out = [];
    child.stdout?.on('data', (d) => out.push(d));
    child.stderr?.on('data', (d) => out.push(d));
    child.on('error', (error) => done({ label, status: 1, out: [Buffer.from(`${error.message}\n`)] }));
    child.on('close', (status) => done({ label, status: status ?? 1, out }));
  });
}

/** Runs the steps of one stage, `limit` at once: the labels of those that failed. */
async function runStage(stage, limit = TOGETHER) {
  const buffered = stage.length > 1;
  const failed = [];
  let next = 0;
  const worker = async () => {
    while (next < stage.length) {
      const step = stage[next++];
      if (buffered) console.error(`pre-push: ${step[0]} (with the others of its stage)`);
      else console.error(`pre-push: ${step[0]}`);
      const r = await runStep(step, { buffered });
      if (buffered && r.out.length) process.stderr.write(Buffer.concat(r.out));
      if (r.status !== 0) failed.push(r.label);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, stage.length) }, worker));
  return failed;
}

async function main() {
  if (process.env.THOUGHTKNOT_SKIP_PRE_PUSH === '1') {
    console.error('pre-push: skipped (THOUGHTKNOT_SKIP_PRE_PUSH=1). CI still checks the pull request.');
    return 0;
  }
  const args = process.argv.slice(2);
  const list = args[0] === '--list';
  let change;
  if (list && args.length > 1) change = { base: 'origin/main', files: args.slice(1), any: true };
  else if (list) change = pushed(`x ${git('rev-parse', 'HEAD')} x 0`);
  else change = pushed(readFileSync(0, 'utf8'));
  if (!change.any) return 0;

  const plan = prePushPlan({
    ...change,
    platform: process.platform,
    cargo: hasCargoTauri(),
    whole: reachesEverything(change.base),
  });
  if (list) {
    for (const [label, ...cmd] of plan.steps) console.log(`${label}: ${cmd.join(' ')}`);
    for (const w of plan.warnings) console.log(`warning: ${w}`);
    return 0;
  }
  // the same steps already passed on this very tree, here: nothing in it, nor in them, has changed since
  const key = passKey({
    tree: git('rev-parse', 'HEAD^{tree}'),
    dirty: git('status', '--porcelain', '--untracked-files=normal') !== '',
    steps: plan.steps,
  });
  const passed = key && join(commonDir(), 'thoughtknot-pre-push', 'passed', key);
  if (passed && process.env.THOUGHTKNOT_PRE_PUSH_AGAIN !== '1' && existsSync(passed)) {
    console.error(`pre-push: every check already passed on this tree (${key.slice(0, 12)}), so it is not run again.`);
    for (const w of plan.warnings) console.error(`pre-push: WARNING: ${w}`);
    return 0;
  }
  const lock = suiteLock();
  for (const stage of plan.stages) {
    const heavy = stage.some(([label]) => label === SUITE_STEP);
    const go = () => runStage(stage);
    let failed;
    try {
      failed = heavy ? await withLock(lock, go, { say: (line) => console.error(`pre-push: ${line}`) }) : await go();
    } catch (error) {
      if (!(error instanceof LockWaitTimeout)) throw error;
      // the checks did not run, so nothing is pushed
      console.error(`pre-push: ${error.message} Nothing was pushed.`);
      return 1;
    }
    if (failed.length) {
      console.error(`pre-push: ${failed.join(', ')} failed, so nothing was pushed. Fix it and push again.`);
      return 1;
    }
  }
  for (const w of plan.warnings) console.error(`pre-push: WARNING: ${w}`);
  if (passed) {
    mkdirSync(dirname(passed), { recursive: true });
    writeFileSync(passed, `${new Date().toISOString()}\n`);
  }
  console.error('pre-push: every check passed');
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
