// SEC-39 (the minimatch advisory GHSA-3924-r96c-gp9w): an override pinned to one version kept the flawed copy in.
// The old override pinned minimatch to 11.0.9, which the advisory names. Overrides are ranges now, and a guard says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exactOverrides } from '../scripts/override-pins.mjs';

test('an override pinned to one version is found, a range is not', () => {
  assert.deepEqual(exactOverrides({ overrides: { 'minimatch@>=7.0.0 <11.0.8': '11.0.9' } }), [
    'minimatch@>=7.0.0 <11.0.8: 11.0.9',
  ]);
  assert.deepEqual(exactOverrides({ overrides: { minimatch: '^11.0.22', semver: '>=7.8.6' } }), []);
  assert.deepEqual(exactOverrides({ overrides: { a: { b: '1.2.3' } } }), ['b: 1.2.3']);
  assert.deepEqual(exactOverrides({ overrides: { moment: '2.31.0' } }), []);
  assert.deepEqual(exactOverrides({}), []);
});

test('package.json pins no override to one version', () => {
  assert.deepEqual(exactOverrides(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))), []);
});

test('package.json holds minimatch above the advisory range (>=11.0.6 <=11.0.9)', () => {
  const o = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).overrides;
  assert.ok(Object.values(o).includes('^11.0.22'), 'the minimatch override takes 11.0.22 or later');
});
