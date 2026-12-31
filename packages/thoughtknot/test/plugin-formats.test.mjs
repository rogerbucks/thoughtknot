// Tests that a release install always leaves a release that can open the vault (#3422).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { canOpenAfter, findStepBetween, formatsIn } from '../../../scripts/plugin-formats.mjs';
import { formatVaultMove, runInstall, runRollback } from '../../../scripts/plugin-release.mjs';
import { sayGoingBack } from '../../../scripts/plugin-spaces.mjs';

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
  for (const [name, { files = {}, knowsMark = true, spacesOn = '' }] of Object.entries(versions)) {
    put('name.txt', name);
    put('packages/thoughtknot/package.json', JSON.stringify({ version: '1.0.0', name }));
    put(`${SRC}/sqlite-migrations.mjs`, knowsMark ? "const KEY = 'oldest_reader_version';" : '');
    put(`${SRC}/space-files.mjs`, spacesOn);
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
  const configDir = path.join(tmp, 'config');
  const putSetting = (file, data) => {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, file), JSON.stringify(data));
  };
  return { install, rollback, link, moves, releasesDir, configDir, put: putSetting };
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

test('the way back is found however many versions came after it, and through merges', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-long-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (args, input) => execFileSync('git', ['-C', repo, ...args], { input, encoding: 'utf8' }).trim();
  git(['init', '-q']);
  const file = (name, text) => `M 100644 inline ${SRC}/${name}\ndata ${text.length}\n${text}\n`;
  let mark = 0;
  const commit = (more = '', branch = 'main') =>
    `commit refs/heads/${branch}\nmark :${++mark}\ncommitter t <t@example.com> ${mark} +0000\ndata 0\n${more}\n`;
  const knows = file('sqlite-migrations.mjs', "const KEY = 'oldest_reader_version';");
  const history = [
    commit(knows + file('migrations/001_init.sql', FIRST['001_init.sql'])),
    commit(),
    // The update is made on a side branch, and comes in with a merge.
    commit(`from :2\n${file('migrations/002_more.sql', ADDS['002_more.sql'])}`, 'side'),
    commit(`merge :3\n${file('migrations/002_more.sql', ADDS['002_more.sql'])}`),
    ...Array.from({ length: 600 }, () => commit()),
  ];
  git(['fast-import', '--quiet'], history.join(''));
  const old = { latest: 1, readsMark: false, migrations: [{ version: 1, oldest: 1 }] };
  const next = { latest: 2, readsMark: true, migrations: [...old.migrations, { version: 2, oldest: 1 }] };
  assert.equal(findStepBetween(repo, old, next, 'main'), git(['rev-parse', 'main~601']));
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

test('going back to a version that does not know workspaces says who can read the first one again', (t) => {
  const knows = (on) => `export const SPACES_ON = ${on};\n`;
  const { install, rollback, link, moves, configDir, put } = history(t, {
    old: { files: FIRST },
    later: { files: FIRST, spacesOn: knows(true) },
    newer: { files: { ...FIRST, ...ADDS }, spacesOn: knows(true) },
    changed: { files: { ...FIRST, ...ADDS, '003_x.sql': 'ALTER TABLE x;' }, spacesOn: knows(true) },
  });
  install('old');
  install('later');
  const first = { code: 'aaaaaaaaaaaa', first: true, state: 'ready', levels: ['trusted', 'untrusted'] };
  const other = { code: 'bbbbbbbbbbbb', first: false, state: 'ready', levels: ['trusted'] };
  const line = (kind, more = {}) => ({ kind, level: 'trusted', isOn: true, spaces: [first.code], ...more });
  const save = (connections, spaces = [first, other]) => put('spaces.json', { spaces, connections });
  const env = { THOUGHTKNOT_CONFIG_DIR: configDir };

  save([line('plugin', { spaces: [other.code] }), line('open'), line('outside', { isOn: false, level: 'untrusted' })]);
  moves.length = 0;
  assert.throws(() => rollback({ env }), /the Antigravity plugin; outside assistants.*--give-access-again/);
  assert.deepEqual([link('current'), moves], ['later', []]);
  const gone = rollback({ env, giveAccessAgain: true });
  assert.equal(link('current'), 'old');
  assert.match(sayGoingBack(gone.spaces), /1 other workspace.*can read your first workspace again: the Antigravity/);

  // One of two plugins lost it.
  install('later', 'later-1');
  save([line('plugin'), line('plugin', { spaces: [] }), line('open'), line('outside', { level: 'untrusted' })]);
  assert.throws(() => rollback({ env }), /again: the Antigravity plugin\./);
  rollback({ env, giveAccessAgain: true });

  // With all of them as before, there is nothing to ask.
  install('later', 'later-2');
  save([line('plugin'), line('open'), line('outside', { level: 'untrusted' })]);
  assert.deepEqual(rollback({ env }).spaces, { mustAsk: [], hidden: 1, tooNew: [] });

  // Both know the list, and the newer one only adds.
  install('later', 'later-3');
  install('newer');
  put('space-backups.json', { [other.code]: { format: 2 } });
  assert.equal(rollback({ env }).spaces, null);

  // The first one was put back to its old format. The other one still has the new one.
  install('changed', 'changed', '', { noWayBack: true });
  put('space-backups.json', { [other.code]: { format: 3 } });
  const { spaces } = rollback({ env, vaultRestored: true });
  assert.match(sayGoingBack(spaces), /too old to open the workspace\(s\) bbbbbbbbbbbb/);
});
