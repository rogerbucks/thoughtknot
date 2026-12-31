import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { RISKY, isRisky, readVerdict } from '../../../scripts/review-gate.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const finding = (severity, text = 'Breaks: a, b\nand c') => ({ severity, path: 'a.mjs', line: 3, text });
const review = (...findings) => JSON.stringify({ summary: 'Read it all.', findings });

test('only the agreed areas wait for a review, and every entry still names a real file', () => {
  assert.equal(isRisky(['README.md', '.github/SUPPORT.md', 'packages/thoughtknot/web/app.js']), false);
  assert.equal(isRisky(['packages/thoughtknot/test/key-ring.test.mjs']), false);
  assert.equal(isRisky(['README.md', 'packages/thoughtknot/src/passkey-store.mjs']), true);
  assert.equal(isRisky(['packages/thoughtknot/src/vault-store.mjs']), true);
  for (const file of ['swap-files', 'safe-restore', 'practice-restore'])
    assert.equal(isRisky([`packages/thoughtknot/src/${file}.mjs`]), true, 'a restore replaces notes');
  assert.equal(isRisky(['packages/thoughtknot/src/server-core-routes.mjs']), true, 'holds the human or AI check');
  assert.equal(isRisky(['packages/thoughtknot/web/note-screen-edit.js']), true, 'changes the words of a note');
  assert.equal(isRisky(['packages/thoughtknot/web/drawn-words.js']), true, 'places a highlight on the words');
  assert.equal(isRisky(['scripts/review-gate.mjs']), true, 'the list is on the list');
  for (const entry of Object.values(RISKY).flat()) {
    const dir = path.join(ROOT, entry.endsWith('/') ? entry : path.dirname(entry));
    const name = entry.endsWith('/') ? '' : path.basename(entry);
    const found = fs
      .readdirSync(dir)
      .some((f) => (name.endsWith('*') ? f.startsWith(name.slice(0, -1)) : !name || f === name));
    assert.ok(found, `${entry} matches nothing; update the list after a rename`);
  }
});

test('a serious finding or a missing review fails; minor findings pass and are shown', () => {
  assert.equal(readVerdict(review()).ok, true);
  const minor = readVerdict(review(finding('minor')));
  assert.equal(minor.ok, true);
  assert.deepEqual(minor.annotations, ['::warning file=a.mjs,line=3::Breaks: a, b%0Aand c']);
  assert.equal(readVerdict(review(finding('minor'), finding('serious'))).ok, false);
  for (const none of ['', 'not json', '{}', 'null']) assert.equal(readVerdict(none).ok, false);
});

test('the command prints the scope and exits with the verdict', () => {
  const run = (arg, opts) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/review-gate.mjs'), arg], { encoding: 'utf8', ...opts });
  assert.equal(run('scope', { input: 'README.md\n.github/workflows/ci.yml\n' }).stdout.trim(), 'true');
  assert.equal(run('scope', { input: 'README.md\n' }).stdout.trim(), 'false');
  const env = { ...process.env, GITHUB_STEP_SUMMARY: '' };
  assert.equal(run('verdict', { env: { ...env, REVIEW: review() } }).status, 0);
  assert.equal(run('verdict', { env: { ...env, REVIEW: review(finding('serious')) } }).status, 1);
});
