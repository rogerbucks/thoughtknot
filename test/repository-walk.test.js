// The repository walk the naming and layout checks share (naming_conventions). Builds run beside the tests and
// rename their part files, so an entry can be gone by the time the walk reaches it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { path, walk } from './repository/repo.js';

test('the repository walk lists an entry that is gone by the time it is reached, and does not fail', () => {
  const rel = `test/.walk-${process.pid}`;
  mkdirSync(path(`${rel}/inner`), { recursive: true });
  try {
    writeFileSync(path(`${rel}/inner/kept.txt`), 'kept');
    symlinkSync('gone.js.part', path(`${rel}/main.js.part`));
    assert.deepEqual(walk(rel).sort(), [`${rel}/inner/kept.txt`, `${rel}/main.js.part`]);
  } finally {
    rmSync(path(rel), { recursive: true, force: true });
  }
});
