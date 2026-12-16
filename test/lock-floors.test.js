// SEC-39 (security_daily, security_release_gate): the lock file holds no copy of a package in a range an
// advisory has hit. scripts/lock-floors.mjs is the rule; this test runs it over the real lock and over fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON } from './repository/repo.js';
import { flawedCopies, FLAWED } from '../scripts/lock-floors.mjs';

const lockOf = (entries) => ({ packages: Object.fromEntries(entries.map(([path, version]) => [path, { version }])) });

test('a semver in the range-parsing range is refused', () => {
  for (const version of ['6.3.1', '7.8.5']) {
    assert.equal(flawedCopies(lockOf([['node_modules/x/node_modules/semver', version]])).length, 1, version);
  }
  for (const version of ['5.7.2', '6.3.2', '7.8.6']) {
    assert.equal(flawedCopies(lockOf([['node_modules/semver', version]])).length, 0, version);
  }
});

test('the real lock holds no flawed copy', () => {
  assert.ok(Object.keys(FLAWED).length > 0);
  assert.deepEqual(flawedCopies(readJSON('package-lock.json')), []);
});
