// Tests that a release install always leaves a release that can open the vault (#3422).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { canOpenAfter, formatsIn } from '../../../scripts/plugin-formats.mjs';
import { formatVaultMove, runInstall, runRollback } from '../../../scripts/plugin-release.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const SRC = 'packages/thoughtknot/src';

/** A repository with one commit for each version of the app, and the last one checked out. */
function history(t, versions) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-formats-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repo = path.join(tmp, 'repo');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), text);
  };
  put('plugins/thoughtknot/plugin.json', '{}');
  git('init', '-q');
  const commits = {};
  for (const [name, { files = {}, knowsMark = true }] of Object.entries(versions)) {
    put('name.txt', name);
    put('packages/thoughtknot/package.json', JSON.stringify({ version: '1.0.0', name }));
    put(`${SRC}/sqlite-migrations.mjs`, knowsMark ? "const KEY = 'oldest_reader_version';" : '');
    for (const [file, text] of Object.entries(files)) put(`${SRC}/migrations/${file}`, text);
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', name);
    commits[name] = git('rev-parse', 'HEAD');
  }
  const releasesDir = path.join(tmp, 'pool');
  const moves = [];
  const install = (name, tag = name, fail = '', more = {}) => {
    git('checkout', '-q', commits[name]);
    const opts = { sourceDir: repo, releasesDir, tag, skipNpmInstall: true };
    const moveServices = (dir) => {
      moves.push(which(dir));
      if (which(dir) === fail) throw Object.assign(new Error('A job would not start.'), { releaseStarted: true });
      return { services: [], backup: null };
    };
    return runInstall({ ...opts, moveServices, ...more });
  };
  const which = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'packages/thoughtknot/package.json'), 'utf8')).name;
  const link = (name) => which(fs.realpathSync(path.join(releasesDir, name)));
  const rollback = (extra) =>
    runRollback({
      ...extra,
      releasesDir,
      moveServices: (dir) => (moves.push(which(dir)), { services: [], backup: null }),
    });
  return { install, rollback, link, moves, releasesDir };
}

const FIRST = { '001_init.sql': '-- start' };
const ADDS = { '002_more.sql': '-- oldest_reader: 1\nCREATE TABLE more (id TEXT);' };
const CHANGES = { '002_more.sql': 'ALTER TABLE x;' };

test('a version that can open the updated vault goes in first, and going back then lands on it', (t) => {
  const h = history(t, {
    old: { files: FIRST, knowsMark: false },
    careful: { files: {} },
    'last before': { files: {} },
    updated: { files: ADDS },
    newest: { files: {} },
  });
  h.install('old');
  const result = h.install('newest');
  assert.deepEqual(h.moves, ['old', 'last before', 'newest']);
  assert.deepEqual([h.link('current'), h.link('previous')], ['newest', 'last before']);
  assert.match(formatVaultMove(result), /To keep a way back, 1\.0\.0-.* was installed first/);
  h.rollback();
  assert.equal(h.link('current'), 'last before');
});

test('nothing extra is installed when the current release can open the updated vault', (t) => {
  const h = history(t, { careful: { files: FIRST }, updated: { files: ADDS } });
  h.install('careful');
  assert.equal(h.install('updated').step, undefined);
  assert.deepEqual(h.moves, ['careful', 'updated']);
});

test('an update with no way back is refused, and so is going back to a release that cannot open the vault', (t) => {
  const h = history(t, { careful: { files: FIRST }, changed: { files: CHANGES } });
  h.install('careful');
  assert.throws(() => h.install('changed'), /no version in between can go back.*Nothing was installed/);
  assert.deepEqual([h.link('current'), h.moves], ['careful', ['careful']]);

  // A failure before any job starts the new release leaves the vault, and so the record of its format, as it was.
  const busy = () => {
    throw new Error('Still running.');
  };
  assert.throws(() => h.install('changed', 'x', '', { noWayBack: true, moveServices: busy }), /Still running/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.releasesDir, 'vault-formats.json'), 'utf8')).latest, 1);

  // As on a Mac where an earlier installer had already put the new release in.
  const release = path.join(h.releasesDir, 'releases', 'changed');
  fs.cpSync(fs.realpathSync(path.join(h.releasesDir, 'current')), release, { recursive: true });
  fs.writeFileSync(path.join(release, SRC, 'migrations', '002_more.sql'), CHANGES['002_more.sql']);
  fs.renameSync(path.join(h.releasesDir, 'current'), path.join(h.releasesDir, 'previous'));
  fs.symlinkSync(release, path.join(h.releasesDir, 'current'));
  assert.throws(h.rollback, /cannot open the vault since a newer release updated it, so nothing was changed/);
  assert.deepEqual(h.moves, ['careful']);
  h.rollback({ vaultRestored: true });
  assert.equal(h.link('current'), 'careful');
});

test('when the new release fails after the version in between, going further back is refused', (t) => {
  const h = history(t, {
    old: { files: FIRST, knowsMark: false },
    between: {},
    updated: { files: ADDS },
  });
  h.install('old');
  assert.throws(() => h.install('updated', 'old'), /already exists/);
  assert.deepEqual(h.moves, ['old']);
  assert.throws(() => h.install('updated', 'updated', 'updated'), /way back, .* was installed first\. Then: A job/);
  assert.deepEqual([h.link('current'), h.link('previous')], ['between', 'old']);
  assert.throws(h.rollback, /old cannot open the vault/);
  h.install('updated');
  h.rollback();
  assert.equal(h.link('current'), 'between');
});

test('a failure after the jobs moved keeps the record of the new format', (t) => {
  const h = history(t, { careful: { files: FIRST }, updated: { files: ADDS } });
  h.install('careful');
  const rename = fs.renameSync;
  const failing = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === path.join(h.releasesDir, 'current')) throw new Error('disk full');
    return rename(from, to);
  });
  assert.throws(() => h.install('updated'), /disk full/);
  failing.mock.restore();
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.releasesDir, 'vault-formats.json'), 'utf8')).latest, 2);
});

test('the real app is read correctly', () => {
  const real = formatsIn(REPO_ROOT);
  assert.equal(real.readsMark, true);
  assert.equal(real.migrations.length, real.latest);
  assert.equal(real.migrations.find(({ version }) => version === 7).oldest, 6);
  const six = { ...real, latest: 6, migrations: real.migrations.filter(({ version }) => version <= 6) };
  const seven = { ...real, latest: 7, migrations: real.migrations.filter(({ version }) => version <= 7) };
  assert.equal(canOpenAfter(six, seven), true);
  assert.equal(canOpenAfter({ ...six, readsMark: false }, seven), false);
});
