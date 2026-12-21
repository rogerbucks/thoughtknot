// What CI runs for a change: scripts/ci-plan.mjs and scripts/ci-scope.mjs. A pull request runs only what its change reaches.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  GUARDS,
  PARTIAL_EVENTS,
  RESEARCH,
  SHARDS,
  ciPlan,
  docReaders,
  labelsFrom,
  summary,
} from '../scripts/ci-plan.mjs';
import {
  BROWSER,
  HOT_PATHS,
  appTests,
  isApp,
  needsCodeScan,
  needsPerf,
  packageOf,
  researchScenarios,
} from '../scripts/ci-scope.mjs';
import { COVERAGE_PACKAGES } from '../scripts/quality-spec.mjs';
import { read } from './repository/repo.js';

const tracked = [
  'packages/core/src/zoom.ts',
  'packages/core/test/zoom.test.js',
  'packages/core/test/links.test.js',
  'python/graph_spec/src/graph_spec/zoom.py',
  'python/graph_spec/tests/test_zoom.py',
  'scripts/plain-docs.mjs',
  'test/plain-docs.test.js',
  'test/conventions.test.js',
  'wiki/Home.md',
  'CONTRIBUTING.md',
  'package.json',
];
const texts = { 'packages/core/test/links.test.js': "read('wiki/Home.md')" };
const pr = (changed, more = {}) =>
  ciPlan({
    event: 'pull_request',
    changed,
    tracked,
    reach: () => [],
    read: (f) => texts[f] ?? '',
    ...more,
  });

describe('ci-plan', () => {
  test('a run of everything, a release and a pull request labelled ci:full run everything', () => {
    for (const [event, labels] of [
      ['workflow_dispatch', []],
      ['release', []],
      ['pull_request', ['agent:claude', 'ci:full']],
    ]) {
      const plan = pr(['packages/core/src/zoom.ts'], { event, labels });
      assert.equal(plan.tier, 'full', `${event} ${labels}`);
      assert.equal(plan.shards, SHARDS);
      assert.equal(plan.python, true);
    }
  });

  test('a merge to main runs only what its change reaches, as a pull request does', () => {
    const plan = pr(['packages/core/src/zoom.ts'], { event: 'push', reach: () => ['packages/core/test/zoom.test.js'] });
    assert.equal(plan.tier, 'subset');
    assert.ok(plan.files.includes('packages/core/test/zoom.test.js'));
    assert.deepEqual(PARTIAL_EVENTS, ['pull_request', 'push']);
  });

  test('a pull request ready for review runs only what its change reaches too', () => {
    for (const isDraft of [false, undefined]) {
      const plan = pr(['packages/core/src/zoom.ts'], { draft: isDraft, labels: ['agent:claude'] });
      assert.equal(plan.tier, 'subset', `draft=${isDraft}`);
      assert.deepEqual(plan.files, ['packages/core/test/zoom.test.js', 'test/plain-docs.test.js']);
    }
  });

  test('a pull request runs only the tests its change reaches, on as few machines as they need', () => {
    const plan = pr(['packages/core/src/zoom.ts']);
    assert.equal(plan.tier, 'subset');
    assert.deepEqual(plan.files, ['packages/core/test/zoom.test.js', 'test/plain-docs.test.js']);
    assert.equal(plan.shards, 1);
  });

  test('a partial run also runs the guards that read the whole repository, which no import reaches', () => {
    const plan = pr(['packages/core/src/zoom.ts'], { tracked: [...tracked, ...GUARDS] });
    assert.deepEqual(plan.files, [...GUARDS, 'packages/core/test/zoom.test.js'].sort());
    assert.deepEqual(pr(['python/graph_spec/src/graph_spec/zoom.py'], { tracked: [...tracked, ...GUARDS] }).files, []);
    for (const guard of GUARDS) assert.ok(read(guard), `${guard} is a test file here`);
  });

  test('a pull request that changes something shared runs everything, and says which file made it so', () => {
    const plan = pr(['packages/core/src/zoom.ts', 'package.json']);
    assert.equal(plan.tier, 'full');
    assert.match(plan.reason, /package\.json is shared/);
  });

  test('a doc runs the repository tests and every test that names it or its folder, not the whole suite', () => {
    const plan = pr(['wiki/Home.md']);
    assert.equal(plan.tier, 'subset');
    assert.deepEqual(plan.files, [
      'packages/core/test/links.test.js',
      'test/conventions.test.js',
      'test/plain-docs.test.js',
    ]);
    assert.equal(plan.python, false, 'nothing the Python tests read changed');
  });

  test('a doc that is gone, or a pull request with no change found, runs everything', () => {
    assert.equal(pr(['docs/Gone.md']).tier, 'full');
    assert.equal(pr([]).tier, 'full');
  });

  test('the Python jobs run for a change to the Python library, the packages or the scripts', () => {
    assert.equal(pr(['python/graph_spec/src/graph_spec/zoom.py']).python, true);
    assert.equal(pr(['packages/core/src/zoom.ts']).python, true);
    assert.equal(pr(['scripts/plain-docs.mjs']).python, true);
  });

  test('a change only to the research app runs neither the Python jobs nor the coverage shards', () => {
    const board = 'packages/research/src/js/20-board.js';
    const app = 'packages/research/test/app.test.js';
    const more = { tracked: [...tracked, board, app], reach: () => [app] };
    assert.equal(pr([board], more).tier, 'subset');
    assert.equal(pr([board], more).python, false);
    assert.equal(pr([board, 'packages/core/src/zoom.ts'], more).python, true);
    assert.ok(
      !Object.values(COVERAGE_PACKAGES)
        .flat()
        .some((f) => f.startsWith(RESEARCH)),
      'no figure measures it',
    );
    const ci = read('.github/workflows/ci.yml');
    const filters = ci.match(/git diff --name-only "\$BASE" HEAD \|[^;]*quality\/baseline\)'/g) ?? [];
    assert.equal(filters.length, 3, 'the plan, the coverage shards and the coverage gate');
    for (const f of filters) assert.match(f, /grep -v '\^packages\/research\/' \| grep -qE/, f);
  });

  test('a subset with only Python tests needs none of the suite machines', () => {
    const plan = pr(['python/graph_spec/src/graph_spec/zoom.py']);
    assert.equal(plan.tier, 'subset');
    assert.deepEqual(plan.files, []);
    assert.equal(plan.shards, 0);
  });

  test('a big subset is spread over at most the six machines of the whole suite', () => {
    const many = Array.from({ length: 400 }, (_, i) => `packages/core/test/t${i}.test.js`);
    const plan = ciPlan({
      event: 'pull_request',
      changed: many,
      tracked: many,
      reach: () => [],
      read: () => '',
    });
    assert.equal(plan.files.length, 400);
    assert.equal(plan.shards, SHARDS);
  });

  test('a test file whose name the shell would read as more than a name runs everything', () => {
    const odd = ['packages/core/test/a b.test.js', 'packages/core/test/$(x).test.js', 'packages/core/test/*.test.js'];
    for (const f of odd) {
      const plan = ciPlan({
        event: 'pull_request',
        changed: [f],
        tracked: [f],
        reach: () => [],
        read: () => '',
      });
      assert.equal(plan.tier, 'full', f);
    }
  });

  test('the labels come from a JSON list, and anything else is no label', () => {
    assert.deepEqual(labelsFrom('["agent:claude","ci:full"]'), ['agent:claude', 'ci:full']);
    for (const text of [undefined, '', 'null', '{}', 'ci:full']) assert.deepEqual(labelsFrom(text), [], String(text));
  });

  test('docReaders finds the tests by name, and every repository test', () => {
    assert.deepEqual(
      docReaders('wiki/Home.md', tracked, (f) => texts[f] ?? ''),
      ['packages/core/test/links.test.js', 'test/plain-docs.test.js', 'test/conventions.test.js'],
    );
  });

  test('the summary says when a run is partial, and how to get the full one', () => {
    assert.match(summary(pr(['wiki/Home.md'])), /partial run[\s\S]*ci:full[\s\S]*nightly runs everything/);
    assert.match(summary(pr([])), /everything runs/);
  });

  test('a change to an app that no test reaches runs its own tests and the repository checks, not the whole suite', () => {
    const page = 'packages/web/src/shell.js';
    const own = 'packages/web/test/page.test.js';
    const more = {
      tracked: [...tracked, page, own, 'packages/web/package.json', 'packages/core/package.json'],
      read: (f) => (f.endsWith('package.json') ? `{"name":"@x/${f.split('/')[1]}"}` : ''),
    };
    const plan = pr([page], more);
    assert.equal(plan.tier, 'subset', plan.reason);
    assert.deepEqual(plan.files, [own, 'test/conventions.test.js', 'test/plain-docs.test.js']);
    assert.ok(!plan.files.includes('packages/core/test/zoom.test.js'), 'another app’s tests stay out');
    const used = {
      ...more,
      read: (f) => (f === 'packages/core/package.json' ? '{"dependencies":{"@x/web":"*"}}' : more.read(f)),
    };
    assert.equal(pr([page], used).tier, 'full', 'a package another one uses is shared, as before');
  });

  test('a doc in an app runs that app’s tests, not every test that names its first folder', () => {
    const doc = 'packages/web/GUIDE.md';
    const more = {
      tracked: [...tracked, doc, 'packages/web/test/page.test.js', 'packages/web/package.json'],
      read: (f) =>
        f === 'packages/web/package.json' ? '{"name":"@x/web"}' : f.endsWith('.test.js') ? 'packages/' : '',
    };
    const plan = pr(['packages/web/spec/01-purpose.md'], more);
    assert.equal(plan.tier, 'subset', plan.reason);
    assert.deepEqual(plan.files, [
      'packages/web/test/page.test.js',
      'test/conventions.test.js',
      'test/plain-docs.test.js',
    ]);
  });

  test('a repository test that drives a browser runs for a doc only when it names the doc', () => {
    const chrome = 'test/chrome.test.js';
    const more = { tracked: [...tracked, chrome], read: (f) => (f === chrome ? 'launchChrome()' : (texts[f] ?? '')) };
    assert.ok(!pr(['wiki/Home.md'], more).files.includes(chrome));
    const naming = { ...more, read: (f) => (f === chrome ? "launchChrome(); read('wiki/Home.md')" : (texts[f] ?? '')) };
    assert.ok(pr(['wiki/Home.md'], naming).files.includes(chrome));
  });

  test('the plan says whether the code scan, the performance checks and which research scenarios run', () => {
    const docs = pr(['wiki/Home.md']);
    assert.equal(docs.codescan, false, 'a doc alone adds no security problem');
    assert.equal(docs.perf, false, 'no hot path changed');
    assert.deepEqual(docs.scenarios, []);
    assert.equal(pr(['packages/core/src/zoom.ts']).codescan, true);
    const everything = pr(['packages/core/src/zoom.ts'], { event: 'workflow_dispatch' });
    assert.equal(everything.codescan, true);
    assert.equal(everything.perf, true);
    assert.match(summary(docs), /Code scan: skipped[\s\S]*Performance checks: skipped[\s\S]*Research scenarios: all/);
  });

  test('CI skips the code scan only when the plan says so, and hands the suite the scenarios', () => {
    const ci = read('.github/workflows/ci.yml');
    const scan = ci.split('\n  code-scan:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(scan, /needs: plan/);
    assert.match(scan, /!cancelled\(\) && needs\.plan\.outputs\.codescan != 'false'/, 'runs when the plan failed');
    const plan = ci.split('\n  plan:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    for (const key of ['codescan', 'perf', 'scenarios'])
      assert.match(plan, new RegExp(`${key}: \\$\\{\\{ steps\\.plan\\.outputs\\.${key} \\}\\}`), key);
    const suite = ci.split('\n  suite:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(
      suite,
      /RESEARCH_SCENARIOS: \$\{\{ needs\.plan\.outputs\.tier == 'subset' && needs\.plan\.outputs\.scenarios/,
    );
  });

  test('the performance counts run when the plan says so, the test check needs them, and a release waits on them', () => {
    const ci = read('.github/workflows/ci.yml');
    const job = (text, name) => text.split(`\n  ${name}:\n`)[1].split(/\n {2}[\w-]+:\n/)[0];
    const perf = job(ci, 'perf');
    assert.match(perf, /needs: plan/);
    assert.match(perf, /!cancelled\(\) && needs\.plan\.outputs\.perf != 'false'/, 'runs when the plan failed');
    assert.match(perf, /app: \[research\]/, 'one part per app, so the test check stands for them');
    assert.match(perf, /node "packages\/\$APP\/perf\/run\.cjs"/);
    assert.match(job(ci, 'test'), /"\$PERF" != success \] && \[ "\$PERF" != skipped/);
    for (const f of ['release.yml', 'release-check.yml'])
      assert.match(job(read(`.github/workflows/${f}`), 'perf'), /node packages\/research\/perf\/run\.cjs/, f);
    assert.match(job(read('.github/workflows/release.yml'), 'release'), /needs: \[[^\]]*\bperf\b/);
  });

  test('CI runs the plan first, and every job that can skip runs when the plan fails', () => {
    const ci = read('.github/workflows/ci.yml');
    assert.match(ci, /types: \[opened, synchronize, reopened, ready_for_review\]/);
    assert.match(ci, /\n {2}plan:\n/);
    for (const job of ['suite', 'python', 'python-no-engine']) {
      const body = ci.split(`\n  ${job}:\n`)[1].split(/\n {2}[\w-]+:\n/)[0];
      assert.match(body, /needs: plan/, job);
      assert.match(body, /!cancelled\(\)/, `${job} still runs when the plan failed`);
    }
    // The whole suite runs once. Where the coverage shards run it, the partial run is skipped. The `test` check then
    // stands on the shards. The plan says which, from the same files the shards read.
    const suite = ci.split('\n  suite:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(suite, /needs\.plan\.outputs\.coverage != 'true'/, 'no partial run beside the coverage shards');
    const gate = ci.split('\n  test:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(gate, /needs: \[plan, suite, coverage-shard, perf\]/);
    assert.match(gate, /test "\$RESULT" = skipped && test "\$SHARES" = success/);
    const reads = (job) => /grep -qE '(\^\(packages\/[^']*)'/.exec(job)?.[1];
    const plan = ci.split('\n  plan:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    const shard = ci.split('\n  coverage-shard:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.ok(reads(plan), 'the plan reads the files that make coverage run');
    assert.equal(reads(plan), reads(shard), 'the plan and the coverage shards read the same files');
    // a file list is data: it reaches the shell through the environment, never spliced into the command
    assert.doesNotMatch(ci, /run:.*\$\{\{\s*needs\.plan\.outputs\.tests/);
    // the jobs that keep the repository safe never wait on the plan
    for (const job of ['lint', 'tests-first', 'public-readiness']) {
      const body = ci.split(`\n  ${job}:\n`)[1].split(/\n {2}[\w-]+:\n/)[0];
      assert.doesNotMatch(body, /needs:/, job);
    }
  });
});

const appFiles = {
  'packages/a/package.json': '{"name":"@x/a"}',
  'packages/a/src/main.js': '',
  'packages/a/test/main.test.js': '',
  'packages/b/package.json': '{"name":"@x/b","dependencies":{"@x/c":"*"}}',
  'packages/b/src/use.ts': "import { c } from '../../c/src/c.js';",
  'packages/c/package.json': '{"name":"@x/c"}',
  'packages/c/src/c.js': '',
  'test/policy.test.js': "read('README.md')",
  'test/chrome.test.js': 'const page = await launchChrome();',
  'test/wcag.test.js': "import './repository/wcag-a.js'; launchChrome();",
  'test/repository/wcag-a.js': "build('packages/a/')",
};
const appTracked = Object.keys(appFiles);
const appRead = (f) => appFiles[f] ?? '';
const appReach = (f) => (f === 'test/repository/wcag-a.js' ? ['test/wcag.test.js'] : []);

// How far a change to one app reaches, and which slow checks a change needs: scripts/ci-scope.mjs.
describe('ci-scope', () => {
  test('an app is a package that no other package lists or names', () => {
    assert.equal(isApp('packages/a/', appTracked, appRead), true);
    assert.equal(isApp('packages/c/', appTracked, appRead), false, 'b lists c as a dependency');
    assert.equal(isApp('packages/b/', appTracked, appRead), true);
    assert.equal(isApp('packages/gone/', appTracked, appRead), false, 'no package.json, so not known to be an app');
    assert.equal(packageOf('packages/a/src/main.js'), 'packages/a/');
    assert.equal(packageOf('test/policy.test.js'), null);
  });

  test('a change to an app runs its tests, the quick repository tests, and the browser tests that name it', () => {
    assert.deepEqual(appTests('packages/a/', appTracked, appRead, appReach).sort(), [
      'packages/a/test/main.test.js',
      'test/policy.test.js',
      'test/wcag.test.js',
    ]);
    assert.ok(BROWSER.test(appFiles['test/chrome.test.js']));
  });

  test('the code scan runs for code and workflows, not for docs or pictures', () => {
    assert.equal(needsCodeScan(['README.md', 'docs/a.png', 'packages/a/spec/01.md']), false);
    for (const f of ['packages/a/src/main.js', 'python/x.py', '.github/workflows/ci.yml', 'packages/a/tests/s.cjs'])
      assert.equal(needsCodeScan([f]), true, f);
  });

  test('the performance checks run only for a hot path', () => {
    assert.ok(Array.isArray(HOT_PATHS));
    assert.equal(needsPerf(['packages/a/src/main.js'], [/^packages\/core\/src\/layout/]), false);
    assert.equal(needsPerf(['packages/core/src/layout.ts'], [/^packages\/core\/src\/layout/]), true);
    assert.equal(needsPerf(['packages/research/src/js/20-board.js']), true, 'the board is a hot path');
    assert.equal(needsPerf(['packages/research/src/js/44a-tags.js']), false, 'a feature module is not');
    assert.equal(needsPerf(['packages/research/perf/baseline.json']), true);
  });

  test('a change to scenario files alone names its research scenarios; any other change to the app runs them all', () => {
    const r = 'packages/research/';
    const have = [`${r}tests/expected/tags.txt`, `${r}tests/expected/reader.txt`, `${r}tests/pw.cjs`];
    const only = [`${r}tests/tags.cjs`, `${r}tests/expected/tags.txt`, `${r}spec/09-tests/reader.md`, 'README.md'];
    assert.deepEqual(researchScenarios(only, have), ['reader', 'tags']);
    assert.deepEqual(researchScenarios([`${r}tests/tags.cjs`, `${r}src/js/44a-tags.js`], have), []);
    assert.deepEqual(researchScenarios([`${r}tests/pw.cjs`], have), [], 'the shared helper reaches every scenario');
    assert.deepEqual(researchScenarios(['README.md'], have), []);
  });
});
