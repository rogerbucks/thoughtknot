// Requirements: swift_checks_wired and swift_no_deps_platforms (section 79, docs/design/libraries.md).
// The Swift library's check (scripts/swift-run.mjs) fails plainly without a toolchain and reads swift test's summary.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filesOf } from '../scripts/check-requirements.mjs';
import { missingToolchain, summaryOf, SWIFT_PACKAGES } from '../scripts/swift-run.mjs';

describe('the Swift check', () => {
  test('a missing Swift toolchain is a plain failure, never a quiet skip', () => {
    const none = () => ({ error: new Error('ENOENT'), status: null });
    assert.match(missingToolchain(none), /Swift toolchain is not installed/);
    assert.match(
      missingToolchain(() => ({ status: 1 })),
      /Swift toolchain is not installed/,
    );
    assert.equal(
      missingToolchain(() => ({ status: 0 })),
      null,
    );
  });

  test('a run is told in the last summary line, and a run without one has none', () => {
    const out = 'Executed 3 tests, with 0 failures (0 unexpected)\nExecuted 11 tests, with 0 failures (0 unexpected)';
    assert.equal(summaryOf(out), 'swift test: 11 tests, 0 failures');
    assert.equal(summaryOf('Build failed'), null);
  });

  test('npm run test:swift runs it under the ceiling, as the Python tests are', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(scripts['test:swift'], 'node scripts/run-ceiling.mjs node scripts/swift-run.mjs');
  });

  test('CI runs the Swift library on macOS, held to the shared cases', () => {
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const job = ci.split('\n  swift:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(job, /runs-on: macos-latest/);
    assert.match(job, /swift test --package-path swift\/GraphSpec/);
    assert.match(job, /process-core-cases/);
    for (const name of SWIFT_PACKAGES) assert.ok(job.includes(`swift test --package-path swift/${name}\n`), name);
    assert.match(job, /packages\/research\/tests\/fixtures\/\(save\|backup\|bridge\)-cases\\\.json/);
  });

  test('no Swift library has an outside dependency, only the Mac program links the updater, and each builds for macOS and iOS', () => {
    assert.deepEqual(SWIFT_PACKAGES, ['GraphSpec', 'ThoughtKnotCore']);
    for (const name of SWIFT_PACKAGES) {
      const pkg = readFileSync(new URL(`../swift/${name}/Package.swift`, import.meta.url), 'utf8');
      // One dependency in all: the updater of the Mac app, which the owner chose (25 Dec 2026). It is pinned to one
      // version, and only the Mac program links it. Neither library, and nothing on the iPhone or Linux, does.
      const named = pkg.match(/\.package\([^)]*\)/g) ?? [];
      const allowed =
        name === 'ThoughtKnotCore'
          ? ['.package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.11.1")']
          : [];
      assert.deepEqual(named, allowed, name);
      const uses = pkg.match(/\.product\([^)]*\)\)?/g) ?? [];
      const linked =
        name === 'ThoughtKnotCore'
          ? ['.product(name: "Sparkle", package: "Sparkle", condition: .when(platforms: [.macOS]))']
          : [];
      assert.deepEqual(uses, linked, name);
      assert.match(pkg, /platforms: \[[^\]]*\.macOS\([^\]]*\.iOS\(/, name);
    }
  });

  test('the research core reads the save cases the web page is held to, from where they are kept', () => {
    const reads = readFileSync(
      new URL('../swift/ThoughtKnotCore/Tests/ThoughtKnotCoreTests/SharedCases.swift', import.meta.url),
      'utf8',
    );
    const web = readFileSync(new URL('../packages/research/test/save-cases.test.js', import.meta.url), 'utf8');
    assert.match(reads, /packages\/research\/tests\/fixtures\/save-cases\.json/);
    assert.match(web, /\.\.\/tests\/fixtures\/save-cases\.json/);
  });

  test('the research core reads the backup cases the web page is held to, and a change to them runs the Swift tests', () => {
    const at = 'packages/research/tests/fixtures/backup-cases.json';
    const reads = readFileSync(
      new URL('../swift/ThoughtKnotCore/Tests/ThoughtKnotCoreTests/BackupCasesTests.swift', import.meta.url),
      'utf8',
    );
    const web = readFileSync(new URL('../packages/research/test/backup-cases.test.js', import.meta.url), 'utf8');
    assert.ok(reads.includes(at));
    assert.ok(web.includes('../tests/fixtures/backup-cases.json'));
    const changed = readFileSync(new URL('../scripts/changed-tests.mjs', import.meta.url), 'utf8');
    const reach = new RegExp(/SWIFT_READS =\s*\/(.+)\/;/.exec(changed)[1]);
    assert.ok(reach.test(at));
    assert.ok(reach.test('packages/research/tests/fixtures/save-cases.json'));
  });

  test('the research core reads the bridge cases the browser stand-in is held to, and a change to them runs the Swift tests', () => {
    const at = 'packages/research/tests/fixtures/bridge-cases.json';
    const reads = readFileSync(
      new URL('../swift/ThoughtKnotCore/Tests/ThoughtKnotCoreTests/BridgeCasesTests.swift', import.meta.url),
      'utf8',
    );
    const web = readFileSync(new URL('../packages/research/test/bridge-cases.test.js', import.meta.url), 'utf8');
    assert.ok(reads.includes(at));
    assert.ok(web.includes('../tests/fixtures/bridge-cases.json'));
    const changed = readFileSync(new URL('../scripts/changed-tests.mjs', import.meta.url), 'utf8');
    assert.ok(new RegExp(/SWIFT_READS =\s*\/(.+)\/;/.exec(changed)[1]).test(at));
    const prePush = readFileSync(new URL('../scripts/pre-push.mjs', import.meta.url), 'utf8');
    assert.ok(prePush.includes(`'${at}'`));
  });

  test('the pre-push gate runs the Swift tests when the library or the shared cases change', () => {
    const gate = readFileSync(new URL('../scripts/pre-push.mjs', import.meta.url), 'utf8');
    assert.match(gate, /'Swift tests', 'npm', 'run', 'test:swift'/);
  });

  test('a requirement may name a Swift test file as the proof', () => {
    assert.deepEqual(filesOf('swift/GraphSpec/Tests/GraphSpecTests/SharedCasesTests.swift'), [
      'swift/GraphSpec/Tests/GraphSpecTests/SharedCasesTests.swift',
    ]);
  });

  // test_research_app_native_shell proves research_app_native_shell, with the bridge's own tests.
  test('the research app shell is a product of the core package, built in CI for macOS and for the iOS simulator, unsigned', () => {
    const pkg = readFileSync(new URL('../swift/ThoughtKnotCore/Package.swift', import.meta.url), 'utf8');
    assert.match(pkg, /\.library\(name: "ThoughtKnotShell", targets: \["ThoughtKnotShell"\]\)/);
    assert.match(pkg, /\.executableTarget\(\s*name: "ThoughtKnotMac"/);
    const view = readFileSync(
      new URL('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift', import.meta.url),
      'utf8',
    );
    // it must build to nothing where there is no web view, so the Linux run of the core's tests still builds
    assert.match(view, /^#if canImport\(WebKit\) && canImport\(SwiftUI\)$/m);
    assert.match(view, /messageHandlers\.thoughtknot/);
    assert.match(view, /isMainFrame/);
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const job = ci.split('\n  swift:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(job, /xcodebuild -scheme ThoughtKnotShell -destination 'generic\/platform=iOS Simulator'/);
    assert.match(job, /CODE_SIGNING_ALLOWED=NO build/);
    assert.match(job, /working-directory: swift\/ThoughtKnotCore/);
  });
});
