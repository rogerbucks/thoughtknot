// Fewer runner minutes (Roger, 7 Nov 2026): the laptop checks a push first, and pull requests build no macOS or Windows
// app on GitHub. Main, the nightly and a release still build every system, so CI stays the gate for main (ES§13,
// ci_runs_what_changed). Checked here:
// - The pre-push hook runs the build, the lint, the type check and the tests the change reaches.
// - On a Mac, a change the desktop workflow builds also builds the macOS app, unsigned; elsewhere it does not.
// - Without Rust it warns and does not stop the push. Its paths are the desktop workflow's own.
// - The desktop workflow builds Linux alone on a pull request, and every system on main and when the nightly calls it.
// - The phone workflow builds the iOS simulator app off pull requests only.
// - The app builds run only for a change to what they build; a release tag builds every system.
// - A newer push cancels a pull request's older run; a run on main or the nightly is never cancelled.
// - The build status runs for a pull request's checks alone, and skips a CI run that was cancelled.
// - The hook can be skipped in an emergency, and on a change that reaches everything it runs the whole suite once.
// - The lint and each project of the type check run at once, after the build; the type check is package.json's own.
// - A tree whose checks all passed here is not checked again, and any change to it, or to them, is.
// - Its steps get none of git's hook variables, such as GIT_DIR, nor the signing keys.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SUITE_MEMORY_MB,
  SUITE_MINUTES,
  SUITE_STEP,
  desktopPaths,
  matches,
  passKey,
  prePushPlan,
  stepEnv,
  typecheckSteps,
} from '../scripts/pre-push.mjs';
import { ROOT, jobs, read } from './repository/repo.js';

const plan = (files, platform = 'darwin', cargo = true) =>
  prePushPlan({ files, platform, cargo, base: 'abc123' }).steps.map(([label]) => label);

describe('the pre-push hook', () => {
  test('always runs the build, the lint, the type check and the tests the change reaches, from where it left main', () => {
    const { steps, stages } = prePushPlan({ files: ['README.md'], platform: 'linux', cargo: false, base: 'abc123' });
    const checks = typecheckSteps().map(([, ...cmd]) => cmd.join(' '));
    assert.deepEqual(
      steps.map(([, ...cmd]) => cmd.join(' ')),
      ['npm run build', 'npm run lint', ...checks, 'npm run test:changed -- --base abc123'],
    );
    // the build first; the lint and the type check do not depend on each other, so run at once; then the tests
    assert.deepEqual(
      stages.map((stage) => stage.map(([label]) => label)),
      [['build'], ['lint', ...typecheckSteps().map(([label]) => label)], ['tests the change reaches']],
    );
  });

  test('runs each tsc of package.json’s type check, no more and no fewer, and refuses one it cannot read', () => {
    const script = JSON.parse(read('package.json')).scripts.typecheck;
    const steps = typecheckSteps(script);
    assert.deepEqual(
      steps.map(([, , , ...args]) => `tsc ${args.join(' ')}`),
      script.split(' && '),
    );
    assert.ok(steps.every(([, node, tsc]) => node === 'node' && tsc === 'node_modules/typescript/bin/tsc'));
    assert.ok(steps.length >= 10, 'every project');
    assert.throws(() => typecheckSteps('tsc -p a --noEmit && vue-tsc -p b'), /cannot read the typecheck script/);
  });

  test('a change that reaches everything runs the whole suite once, under CI’s memory ceiling', () => {
    const { steps } = prePushPlan({ files: ['package.json'], platform: 'linux', cargo: false, base: 'b', whole: true });
    const suite = steps.filter(([label]) => label === SUITE_STEP);
    assert.equal(suite.length, 1);
    assert.equal(suite[0].slice(1).join(' '), 'node scripts/run-ceiling.mjs node scripts/suite-run.mjs');
    assert.ok(!steps.some(([l]) => l === 'tests the change reaches'));
    assert.equal(SUITE_MEMORY_MB, '8192', 'the ceiling CI gives each of its machines');
    assert.equal(stepEnv(SUITE_STEP, {}).THOUGHTKNOT_TEST_MEMORY_MB, SUITE_MEMORY_MB);
    assert.equal(stepEnv(SUITE_STEP, {}).THOUGHTKNOT_TEST_MINUTES, SUITE_MINUTES);
    const py = prePushPlan({
      files: ['python/graph_spec/x.py'],
      platform: 'linux',
      cargo: false,
      base: 'b',
      whole: true,
    });
    assert.equal(py.steps.at(-1)[0], 'Python tests');
    const swift = prePushPlan({
      files: ['swift/GraphSpec/Package.swift'],
      platform: 'linux',
      cargo: false,
      base: 'b',
      whole: true,
    });
    assert.equal(swift.steps.at(-1)[0], 'Swift tests');
    assert.equal(swift.steps.at(-1).slice(1).join(' '), 'npm run test:swift');
    const cases = prePushPlan({
      files: ['packages/graph-spec/test/process-core-cases.json'],
      platform: 'linux',
      cargo: false,
      base: 'b',
      whole: true,
    });
    assert.equal(cases.steps.at(-1)[0], 'Swift tests', 'the shared cases are read by Swift too');
    const saves = prePushPlan({
      files: ['packages/research/tests/fixtures/save-cases.json'],
      platform: 'linux',
      cargo: false,
      base: 'b',
      whole: true,
    });
    assert.equal(saves.steps.at(-1)[0], 'Swift tests', 'the research save cases are read by Swift too');
    const backups = prePushPlan({
      files: ['packages/research/tests/fixtures/backup-cases.json'],
      platform: 'linux',
      cargo: false,
      base: 'b',
      whole: true,
    });
    assert.equal(backups.steps.at(-1)[0], 'Swift tests', 'the research backup cases are read by Swift too');
  });

  test('keys a passed tree by the tree, every check, Node and the system, and never a checkout with changes', () => {
    const steps = [['build', 'npm', 'run', 'build']];
    const key = passKey({ tree: 't1', dirty: false, steps, node: 'v26', platform: 'darwin' });
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(passKey({ tree: 't1', dirty: false, steps, node: 'v26', platform: 'darwin' }), key);
    for (const other of [
      { tree: 't2', dirty: false, steps, node: 'v26', platform: 'darwin' },
      { tree: 't1', dirty: false, steps: [['build', 'npm', 'run', 'lint']], node: 'v26', platform: 'darwin' },
      { tree: 't1', dirty: false, steps, node: 'v27', platform: 'darwin' },
      { tree: 't1', dirty: false, steps, node: 'v26', platform: 'linux' },
    ])
      assert.notEqual(passKey(other), key, JSON.stringify(other));
    assert.equal(passKey({ tree: 't1', dirty: true, steps }), null, 'a checkout with changes is checked every time');
    assert.match(read('scripts/pre-push.mjs'), /THOUGHTKNOT_PRE_PUSH_AGAIN/, 'and a way to check again on purpose');
  });

  test('is skipped in an emergency with THOUGHTKNOT_SKIP_PRE_PUSH=1, and says so', () => {
    const r = spawnSync(process.execPath, ['scripts/pre-push.mjs'], {
      cwd: ROOT,
      input: '',
      encoding: 'utf8',
      env: { ...process.env, THOUGHTKNOT_SKIP_PRE_PUSH: '1' },
    });
    assert.equal(r.status, 0);
    assert.match(r.stderr, /skipped/);
    assert.match(read('README.md'), /THOUGHTKNOT_SKIP_PRE_PUSH=1 git push/);
    assert.match(read('README.md'), /git push --no-verify/);
  });

  test('builds the macOS app on a Mac when the change is one the desktop workflow builds', () => {
    assert.ok(plan(['packages/app/src/app-start.ts']).includes('macOS app: bundle, unsigned'));
    assert.ok(plan(['packages/core/src/render/render-tilt.ts']).includes('macOS app: compile'));
    // the .app alone: a disk image needs Finder scripted, which waits on a prompt the laptop may never show
    const bundle = prePushPlan({
      files: ['packages/app/src/app-start.ts'],
      platform: 'darwin',
      cargo: true,
      base: 'b',
    }).steps.find(([l]) => l === 'macOS app: bundle, unsigned');
    assert.deepEqual(bundle.slice(1), ['node', 'scripts/desktop-build.mjs', 'bundle', 'app']);
    assert.match(read('scripts/desktop-build.mjs'), /'--bundles', 'app'/);
    assert.ok(!plan(['README.md']).some((l) => l.startsWith('macOS')), 'not for words alone');
    assert.ok(!plan(['packages/app/src/app-start.ts'], 'linux').some((l) => l.startsWith('macOS')), 'not off a Mac');
  });

  test('without Rust it warns, loudly, and does not stop the push', () => {
    const p = prePushPlan({ files: ['packages/app/x.ts'], platform: 'darwin', cargo: false, base: 'b' });
    assert.ok(!p.steps.some(([l]) => l.startsWith('macOS')));
    assert.match(p.warnings.join('\n'), /macOS app was not built/);
  });

  test('reads its paths from the desktop workflow, and matches them as GitHub does', () => {
    const paths = desktopPaths();
    assert.ok(paths.includes('packages/app/**'));
    assert.ok(paths.includes('.github/workflows/desktop-app.yml'));
    assert.ok(matches('packages/core/src/**', 'packages/core/src/a/b.ts'));
    assert.ok(!matches('packages/core/src/**', 'packages/core/test/a.js'));
    assert.ok(matches('scripts/desktop-build.mjs', 'scripts/desktop-build.mjs'));
    assert.ok(!matches('scripts/desktop-build.mjs', 'scripts/desktop-buildXmjs'));
  });

  test('gives its steps no GIT_DIR or other hook variable of git’s, and no signing key', () => {
    const hook = {
      GIT_DIR: '/repo/.git/worktrees/w',
      GIT_INDEX_FILE: 'i',
      GIT_WORK_TREE: 'w',
      GIT_PREFIX: '',
      HOME: 'h',
    };
    const env = stepEnv('tests the change reaches', { ...hook, APPLE_CERTIFICATE: 'c', GIT_EDITOR: 'vi' });
    assert.deepEqual(env, { HOME: 'h', GIT_EDITOR: 'vi' });
    assert.equal(stepEnv(SUITE_STEP, hook).THOUGHTKNOT_TEST_MEMORY_MB, SUITE_MEMORY_MB);
    assert.ok(!('GIT_DIR' in stepEnv(SUITE_STEP, hook)));
  });

  test('is the hook git runs', () => {
    assert.match(read('.githooks/pre-push'), /node scripts\/pre-push\.mjs/);
  });

  test('finds Rust and the Tauri tool where rustup and cargo install them, when they are there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'thoughtknot-hook-'));
    try {
      mkdirSync(join(dir, '.cargo', 'bin'), { recursive: true });
      // the hook up to the line that starts node, then its PATH
      const head = read('.githooks/pre-push').replace(/^exec node .*$/m, 'echo "$PATH"');
      const run = (home) =>
        spawnSync('sh', ['-c', head], { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8' }).stdout.split(
          ':',
        );
      assert.ok(run(dir).includes(join(dir, '.cargo', 'bin')), 'cargo’s own folder, when it is there');
      assert.ok(!run(join(dir, 'none')).includes(join(dir, 'none', '.cargo', 'bin')), 'and not when it is not');
      if (existsSync('/opt/homebrew/opt/rustup/bin')) assert.ok(run(dir).includes('/opt/homebrew/opt/rustup/bin'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('keeps the caller’s own folders first, so an older Node in /usr/local/bin does not shadow a newer one', () => {
    const head = read('.githooks/pre-push').replace(/^exec node .*$/m, 'echo "$PATH"');
    const path = spawnSync('sh', ['-c', head], {
      env: { HOME: tmpdir(), PATH: '/opt/node24/bin:/usr/bin:/bin' },
      encoding: 'utf8',
    })
      .stdout.trim()
      .split(':');
    assert.ok(path.indexOf('/opt/node24/bin') < path.indexOf('/usr/local/bin'), path.join(':'));
  });
});

describe('runner minutes on GitHub', () => {
  const desktop = read('.github/workflows/desktop-app.yml');
  const mobile = read('.github/workflows/mobile-app.yml');
  // a pull request's own run: the nightly, called when a wave's pull request closes, is not one
  const PR_RUN = /contains\(fromJSON\('\["opened","synchronize","reopened"\]'\), github\.event\.action\)/;

  test('a pull request builds the desktop app on Linux alone; main and the nightly build every system', () => {
    const build = jobs(desktop).build.join('\n');
    const os = build.match(/^ {8}os: (.+)$/m)[1];
    assert.match(os, PR_RUN);
    assert.match(os, /fromJSON\('\["ubuntu-24\.04"\]'\)/);
    assert.match(os, /fromJSON\('\["ubuntu-24\.04","macos-latest","windows-latest"\]'\)/);
  });

  test('the iOS simulator app is built off pull requests only', () => {
    const ios = jobs(mobile)['ios-simulator'].join('\n');
    assert.match(ios.match(/^ {4}if: (.+)$/m)[1], new RegExp(`^\\$\\{\\{ !${PR_RUN.source} \\}\\}$`));
  });

  test('the app builds run for a change to what they build, the packages manifest and lock, or their workflow', () => {
    for (const [text, own] of [
      [desktop, '.github/workflows/desktop-app.yml'],
      [mobile, '.github/workflows/mobile-app.yml'],
    ]) {
      for (const key of ['push', 'pull_request']) {
        const paths = text.split(new RegExp(`\\n {2}${key}:\\n`))[1].match(/^ {4}paths:\n((?: {6}- .*\n)+)/m)[1];
        for (const p of ["'packages/app/**'", "'package.json'", "'package-lock.json'", `'${own}'`])
          assert.ok(paths.includes(`- ${p}`), `${own} ${key}: ${p}`);
        assert.doesNotMatch(paths, /docs|wiki|\.md'/, 'words alone build nothing');
      }
      assert.match(text, /^ {4}tags: \['\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+'\]$/m, 'a release tag builds every system');
    }
  });

  test('a newer push cancels a pull request’s older app build, and nothing on main or the nightly is ever cancelled', () => {
    for (const text of [desktop, mobile])
      assert.match(text, /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
    for (const f of ['dependency-review', 'dependabot-merge', 'lock-conversations']) {
      const text = read(`.github/workflows/${f}.yml`);
      assert.match(
        text,
        new RegExp(
          `^ {2}group: ${f}-\\$\\{\\{ github\\.event\\.pull_request\\.number \\|\\| github\\.run_id \\}\\}$`,
          'm',
        ),
      );
      assert.match(text, /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
    }
    assert.match(read('.github/workflows/stuck-prs.yml'), /^ {2}cancel-in-progress: false$/m);
  });

  test('the build status runs for the checks of a pull request alone, and skips a run that was cancelled', () => {
    const update = jobs(read('.github/workflows/build-status.yml')).update.join('\n');
    assert.match(
      update,
      /github\.event_name != 'workflow_run'\n\s+\|\| \(github\.event\.workflow_run\.event == 'pull_request' && github\.event\.workflow_run\.conclusion != 'cancelled'\)/,
    );
  });
});
