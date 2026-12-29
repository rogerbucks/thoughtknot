// Requirement: touched_tests_only (ES§13).
// Likely-to-fail-first order of the tests a change chooses (ES§13, touched_tests_only).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { likelyFirst, testsForChanges } from '../scripts/changed-tests.mjs';

describe('the order the chosen tests run in', () => {
  test('the test files the change edits run first and the rest keep their order', () => {
    const files = ['test/a.test.js', 'test/b.test.js', 'test/c.test.js'];
    assert.deepEqual(likelyFirst(files, ['src/x.ts', 'test/c.test.js']), [
      'test/c.test.js',
      'test/a.test.js',
      'test/b.test.js',
    ]);
  });
  test('the same tests run, whatever the order', () => {
    const files = ['test/a.test.js', 'test/b.test.js'];
    assert.deepEqual([...likelyFirst(files, ['test/b.test.js'])].sort(), files);
    assert.deepEqual(likelyFirst(files, []), files);
  });
  test('studio package changes run studio tests and repository guards instead of the whole suite', () => {
    const tracked = [
      'packages/studio/web/mm-watchers.js',
      'packages/studio/README.md',
      'packages/studio/test/watcher-safety.test.mjs',
      'packages/studio/test/server-e2e.test.mjs',
      'test/code-structure.test.js',
      'test/plain-docs.test.js',
      'test/policy.test.js',
      'test/requirements-drift.test.js',
    ];
    assert.deepEqual(testsForChanges(['packages/studio/web/mm-watchers.js', 'packages/studio/README.md'], tracked), {
      all: false,
      files: [
        'packages/studio/test/server-e2e.test.mjs',
        'packages/studio/test/watcher-safety.test.mjs',
        'test/code-structure.test.js',
        'test/plain-docs.test.js',
        'test/policy.test.js',
        'test/requirements-drift.test.js',
      ],
    });
  });
});
