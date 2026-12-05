// Requirements: swift_checks_wired and swift_no_deps_platforms (section 79, docs/design/libraries.md).
// The Swift library's check (scripts/swift-run.mjs) fails plainly without a toolchain and reads swift test's summary.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filesOf } from '../scripts/check-requirements.mjs';
import { missingToolchain, summaryOf } from '../scripts/swift-run.mjs';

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
  });

  test('the Swift package has no outside dependency and builds for macOS and iOS', () => {
    const pkg = readFileSync(new URL('../swift/GraphSpec/Package.swift', import.meta.url), 'utf8');
    assert.doesNotMatch(pkg, /\.package\(/);
    assert.match(pkg, /platforms: \[[^\]]*\.macOS\([^\]]*\.iOS\(/);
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
});
