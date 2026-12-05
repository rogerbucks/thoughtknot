// The parse check: refuses, before every commit, a staged JavaScript or TypeScript file that does not parse.
// A truncated index-rules.ts once landed on main because nothing local looked at it.
// No requirement says this exactly; the nearest is personal_content_refused, the other check the pre-commit hook runs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findParseError } from '../scripts/check-parse.mjs';
import { path } from './repository/repo.js';

const good = 'export const answer = (n: number): number => {\n  return n + 1;\n};\n';
const truncated = 'export const answer = (n: number): number => {\n  return n + 1;\n';

describe('what the check refuses', () => {
  test('a truncated TypeScript file is refused, with its line', () => {
    const problem = findParseError('rules.ts', truncated);
    assert.ok(problem, 'a problem is found');
    assert.equal(problem.line, 3);
    assert.ok(problem.message.length > 0);
  });

  test('a broken JavaScript file is refused, with its line', () => {
    const problem = findParseError('a.mjs', 'const a = 1;\nconst b = ;\n');
    assert.equal(problem?.line, 2);
  });

  test('a good file of each kind passes', () => {
    assert.equal(findParseError('rules.ts', good), null);
    assert.equal(findParseError('a.js', 'export const a = 1;\n'), null);
    assert.equal(findParseError('view.tsx', 'export const v = () => <div />;\n'), null);
  });

  test('a declaration file is left to the type check', () => {
    assert.equal(findParseError('types.d.ts', 'export const NOTE: string;\n'), null);
  });

  test('a file of another kind is not parsed', () => {
    assert.equal(findParseError('notes.md', 'const a = ;'), null);
  });
});

describe('the hook', () => {
  const git = (cwd, ...args) =>
    spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd,
      encoding: 'utf8',
    });

  function scratchRepo() {
    const dir = mkdtempSync(join(tmpdir(), 'thoughtknot-parse-'));
    git(dir, 'init', '-q');
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, '.githooks'));
    for (const f of ['scripts/check-classification.mjs', 'scripts/check-parse.mjs', '.githooks/pre-commit'])
      copyFileSync(path(f), join(dir, f));
    chmodSync(join(dir, '.githooks/pre-commit'), 0o755);
    symlinkSync(path('node_modules'), join(dir, 'node_modules'));
    writeFileSync(join(dir, '.git/info/exclude'), 'node_modules\n');
    git(dir, 'config', 'core.hooksPath', '.githooks');
    return dir;
  }

  test('a staged file that does not parse stops the commit and is named', (t) => {
    const dir = scratchRepo();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'rules.ts'), truncated);
    git(dir, 'add', 'rules.ts');
    const r = git(dir, 'commit', '-q', '-m', 'add rules');
    assert.notEqual(r.status, 0, 'the commit is refused');
    assert.match(r.stderr, /rules\.ts:3/);
    assert.equal(git(dir, 'rev-parse', '--verify', '-q', 'HEAD').status, 1, 'nothing was committed');
  });

  test('a staged file that parses is committed', (t) => {
    const dir = scratchRepo();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'rules.ts'), good);
    git(dir, 'add', 'rules.ts');
    const r = git(dir, 'commit', '-q', '-m', 'add rules');
    assert.equal(r.status, 0, r.stderr);
  });

  test('the staged content is checked, not the working copy', (t) => {
    const dir = scratchRepo();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'rules.ts'), truncated);
    git(dir, 'add', 'rules.ts');
    writeFileSync(join(dir, 'rules.ts'), good);
    assert.notEqual(git(dir, 'commit', '-q', '-m', 'add rules').status, 0);
  });
});
