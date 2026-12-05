#!/usr/bin/env node
// Runs the Swift library's tests (swift/GraphSpec), as `npm run test:ai:py` runs the Python library's. Quiet on a pass:
// one summary line. On a failure it prints the whole output. A missing Swift toolchain is a failure with a plain
// message, never a quiet skip. The library's tests read the shared cases in packages/graph-spec/test directly.
//
// Usage: node scripts/swift-test.mjs        (npm run test:swift; under scripts/run-ceiling.mjs, as the other tests are)
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE = join(ROOT, 'swift', 'GraphSpec');

/** The line a missing Swift toolchain gives, or null when `swift` runs. */
export function missingToolchain(run = spawnSync) {
  const probe = run('swift', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0)
    return 'swift test could not run: the Swift toolchain is not installed. Install Xcode or the Swift toolchain, then try again.';
  return null;
}

/** The one line a passing run is told in, from swift test's output, or null when it holds no XCTest summary. */
export function summaryOf(output) {
  const all = [...output.matchAll(/Executed (\d+) tests?, with (\d+) failures?/g)];
  const last = all.at(-1);
  return last ? `swift test: ${last[1]} tests, ${last[2]} failures` : null;
}

function main() {
  const missing = missingToolchain();
  if (missing) {
    process.stderr.write(`${missing}\n`);
    return 1;
  }
  const run = spawnSync('swift', ['test', '--package-path', PACKAGE], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const output = `${run.stdout}${run.stderr}`;
  const summary = summaryOf(output);
  if (run.status === 0 && summary && !/ 0 tests,/.test(summary)) {
    process.stdout.write(`${summary}\n`);
    return 0;
  }
  process.stderr.write(output);
  process.stderr.write(`swift test failed${summary ? `: ${summary}` : ' or ran no tests'}\n`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
