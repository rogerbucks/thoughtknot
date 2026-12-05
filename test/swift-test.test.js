// The Swift library's check (scripts/swift-test.mjs) fails plainly without a toolchain and reads swift test's summary.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingToolchain, summaryOf } from '../scripts/swift-test.mjs';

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
    assert.equal(scripts['test:swift'], 'node scripts/run-ceiling.mjs node scripts/swift-test.mjs');
  });

  test('CI runs the Swift library on macOS, held to the shared cases', () => {
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const job = ci.split('\n  swift:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
    assert.match(job, /runs-on: macos-latest/);
    assert.match(job, /swift test --package-path swift\/GraphSpec/);
    assert.match(job, /process-core-cases/);
  });
});
