#!/usr/bin/env node
// Runs the Swift libraries' tests (swift/GraphSpec and swift/ThoughtKnotCore), as `npm run test:ai:py` runs the Python
// library's. Quiet on a pass: one summary line for each library. On a failure it prints the whole output. A missing
// Swift toolchain is a failure with a plain message, never a quiet skip. Each library's tests read its shared cases
// directly: packages/graph-spec/test for GraphSpec, packages/research/tests/fixtures for ThoughtKnotCore.
//
// Usage: node scripts/swift-run.mjs        (npm run test:swift; under scripts/run-ceiling.mjs, as the other tests are)
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The Swift libraries, each a package of its own with no outside dependency. */
export const SWIFT_PACKAGES = ['GraphSpec', 'ThoughtKnotCore'];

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
  for (const name of SWIFT_PACKAGES) {
    const dir = join(ROOT, 'swift', name);
    const run = spawnSync('swift', ['test', '--package-path', dir], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const output = `${run.stdout}${run.stderr}`;
    const summary = summaryOf(output);
    if (run.status === 0 && summary && !/ 0 tests,/.test(summary)) {
      process.stdout.write(`${name}: ${summary}\n`);
      continue;
    }
    process.stderr.write(output);
    process.stderr.write(`${name}: swift test failed${summary ? `: ${summary}` : ' or ran no tests'}\n`);
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
