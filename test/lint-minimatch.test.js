// SEC-26 and SEC-37 (security_daily, security_release_gate): the lint tools carry no minimatch with a known flaw.
// Versions from 7.0.0 to before 11.0.10 have one. Up to 11.0.7 a crafted pattern can slow it. From 11.0.6 to 11.0.9
// a "__proto__" key slips past the shared cache's weighting (GHSA-3924-r96c-gp9w).
// The overrides in package.json lift the tools that used them to 11.0.10. The 3.x copies ESLint itself needs are
// older than the flaw. npm audit in CI and the release check (security-alerts.mjs) are the class rule: they fail on any
// advisory a lock file carries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON } from './repository/repo.js';

/** The [major, minor, patch] of a version. */
const parts = (version) => version.split(/[.-]/).slice(0, 3).map(Number);

/** Whether version a comes before version b. */
const before = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

test('no locked minimatch falls in the range the advisory names', () => {
  const lock = readJSON('package-lock.json');
  const found = Object.entries(lock.packages)
    .filter(([path]) => path.endsWith('node_modules/minimatch'))
    .map(([path, { version }]) => ({ path, version }));
  assert.ok(found.length > 0, 'the lock holds minimatch');
  const flawed = found.filter(({ version }) => !before(version, '7.0.0') && before(version, '11.0.10'));
  assert.deepEqual(flawed, []);
});

test('the override in package.json holds minimatch at the first fixed version', () => {
  const overrides = readJSON('package.json').overrides;
  assert.equal(overrides['minimatch@>=7.0.0 <11.0.10'], '11.0.10');
});
