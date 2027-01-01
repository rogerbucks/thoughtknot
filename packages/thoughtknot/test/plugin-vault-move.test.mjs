// Tests for #3338: a release install moves the live vault out of Antigravity's scratch folder.
// The Mac is a stand-in, but the vault, its backup and the restore are real.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatVaultMove, runInstall } from '../../../scripts/plugin-release.mjs';
import { JOBS, serviceVault } from '../../../scripts/plugin-services.mjs';
import { moveScratchVault, settleInterruptedMove } from '../../../scripts/plugin-vault-move.mjs';
import { EnvKeyProvider, PrivateKeyRing } from '../src/key-ring.mjs';
import { appPlaces } from '../src/space-keys.mjs';
import { requireSpaceList } from '../src/space-list.mjs';
import { adoptFirstSpace } from '../src/spaces.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { fakeMac } from './fake-launchd.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const [WEB, BACKUP, WATCHERS] = JOBS;

/** Deletes a folder that may hold a vault the move has locked. */
function removeAll(dir) {
  execFileSync('chmod', ['-R', 'u+rwX', dir]);
  fs.rmSync(dir, { recursive: true, force: true });
}

/** A home folder like the real one: vault and start-up script in scratch, and every part naming that vault. */
function scratchHome(
  t,
  {
    scriptLine = '',
    withPrivate = false,
    watcherVault,
    watcherScript,
    backupTo = 'backups',
    setting = {},
    ...macOptions
  } = {},
) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-vault-move-')));
  t.after(() => removeAll(home));
  const from = path.join(home, '.gemini', 'antigravity', 'scratch', 'my-mission');
  const to = path.join(home, '.thoughtknot', 'vault');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  const c = new StudioSqliteCoordinator({ vaultRoot: from, keyProvider });
  c.researchRepo.createNode({ id: 'r1', role: 'element', kind: 'note', title: 'Kept', topic: 'main' });
  c.close();
  if (withPrivate) {
    const keyRing = new PrivateKeyRing(path.join(from, 'private'), { autoLockMs: 0 });
    keyRing.init('vault-move-passphrase-14');
    openPrivateDb({ dbPath: path.join(from, 'private.sqlite'), keyRing, ownerRole: 'server' }).close();
  }
  const put = (file, text, mode = 0o600) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode });
  };
  put(path.join(from, 'research', 'media', 'old.txt'), 'captured');
  put(path.join(from, 'backups', 'research-1', 'copy.txt'), 'an earlier backup');
  put(path.join(from, 'research', 'inbox', 'waiting.txt'), 'not taken in yet');
  for (const zone of ['private', 'research']) fs.mkdirSync(path.join(to, zone), { recursive: true });

  const script = path.join(from, 'backend', 'ops', 'run_web.sh');
  const exec = `exec node ${REPO_ROOT}/${WEB.script}`;
  const text = `#!/bin/bash\n# in ${from}\nexport THOUGHTKNOT_VAULT_ROOT="${from}"\n${scriptLine}\nmkdir -p "\${THOUGHTKNOT_VAULT_ROOT}"\n${exec}\n`;
  put(script, text, 0o750);
  const settings = path.join(home, '.config', 'thoughtknot', 'thoughtknot.json');
  put(settings, JSON.stringify({ vaultRoot: '~/.gemini/antigravity/scratch/my-mission', theme: 'dark', ...setting }));
  const watch = path.join(home, 'watch.sh');
  put(watch, `#!/bin/bash\nexec node ${REPO_ROOT}/${WATCHERS.script} --vault ${from}\n`);
  const watcherArgs = ['node', `${REPO_ROOT}/${WATCHERS.script}`, `--vault=${watcherVault || from}`];
  const mac = fakeMac(t, {
    webArgs: ['/bin/bash', script],
    backupArgs: ['node', `${REPO_ROOT}/${BACKUP.script}`, '--vault', from, '--backup-root', `${from}/${backupTo}`],
    jobArgs: { watchers: watcherScript ? ['/bin/bash', '-l', watch] : watcherArgs },
    plistExtra: { StandardOutPath: `${from}/web.log` },
    ...macOptions,
  });
  const env = { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', THOUGHTKNOT_RESEARCH_KEY: keyHex };
  const backupDir = path.join(home, 'copies');
  const move = () => moveScratchVault(REPO_ROOT, mac.ctx, { home, backupDir, env });
  const titles = (vault) => {
    const db = openResearchDb({ dbPath: path.join(vault, 'research.sqlite'), keyProvider, readonly: true });
    try {
      return db.db
        .prepare('SELECT title FROM nodes WHERE id = ?')
        .all('r1')
        .map((row) => row.title);
    } finally {
      db.close();
    }
  };
  /** Everything a failed or refused move has to leave as it was. */
  const state = () => ({
    settings: fs.readFileSync(settings, 'utf8'),
    script: fs.readFileSync(script, 'utf8'),
    plists: JOBS.map((job) => fs.readFileSync(mac.file(job), 'utf8')),
    running: JSON.stringify([...mac.loaded].sort()),
    modes: ['research.sqlite', 'research', 'research/inbox'].map((rel) => fs.statSync(path.join(from, rel)).mode),
    bin: fs.existsSync(path.join(home, '.thoughtknot', 'bin', 'run_web.sh')),
  });
  return { env, home, from, to, script, settings, mac, move, titles, state };
}

test('the vault, its start-up script and every setting move, and the old vault is kept read-only', (t) => {
  const h = scratchHome(t, { withPrivate: true });
  const result = h.move();
  assert.equal(result.moved, true);
  assert.deepEqual(h.titles(h.to), ['Kept']);
  assert.ok(fs.existsSync(path.join(h.to, 'private.sqlite')));
  assert.ok(fs.existsSync(path.join(h.to, 'private', '.vault-key.json')));
  assert.ok(fs.existsSync(path.join(h.to, 'research', 'media', 'old.txt.sealed.json')), 'a captured file is sealed');
  assert.equal(fs.readFileSync(path.join(h.to, 'research', 'inbox', 'waiting.txt'), 'utf8'), 'not taken in yet');
  assert.ok(fs.existsSync(path.join(h.to, 'backups', 'research-1', 'copy.txt')));
  assert.equal(fs.statSync(path.join(h.from, 'research', 'inbox')).mode & 0o222, 0, 'the old inbox is closed');
  assert.equal(fs.existsSync(path.join(h.home, '.thoughtknot', 'vault-move.json')), false);

  const script = path.join(h.home, '.thoughtknot', 'bin', 'run_web.sh');
  assert.deepEqual(h.mac.loaded.get(WEB.label), ['/bin/bash', script]);
  assert.equal(fs.statSync(script).mode & 0o777, 0o750);
  assert.equal(
    fs.readFileSync(script, 'utf8'),
    fs.readFileSync(h.script, 'utf8').replace(`="${h.from}"`, `="${h.to}"`),
    'only the vault line changed',
  );
  assert.equal(serviceVault(h.mac.ctx), h.to);
  assert.deepEqual(h.mac.loaded.get(BACKUP.label).slice(2), ['--vault', h.to, '--backup-root', `${h.to}/backups`]);
  assert.equal(h.mac.loaded.get(WATCHERS.label)[2], `--vault=${h.to}`);
  const plist = JSON.parse(fs.readFileSync(h.mac.file(WEB), 'utf8'));
  assert.equal(plist.StandardOutPath, path.join(h.home, '.thoughtknot', 'web.log'));
  assert.equal(plist.EnvironmentVariables.SECRET, 'kept');
  assert.deepEqual(JSON.parse(fs.readFileSync(h.settings, 'utf8')), { vaultRoot: h.to, theme: 'dark' });

  if (process.getuid() !== 0) {
    assert.throws(() => fs.writeFileSync(path.join(h.from, 'research', 'inbox', 'late.txt'), 'late'), /EACCES/);
  }
  assert.deepEqual(h.titles(h.from), ['Kept'], 'the old vault still opens');
  assert.equal(fs.statSync(path.join(h.from, 'research.sqlite')).mode & 0o777, 0o400);
  assert.deepEqual(h.mac.calls.filter((call) => call.startsWith('bootstrap')).at(-1), 'bootstrap web');
  assert.equal(h.move(), null, 'nothing to do the next time');
});

test('the list of workspaces moves with the vault, and comes back when the move is undone', (t) => {
  const h = scratchHome(t);
  const app = appPlaces({ homeDir: h.home, env: h.env });
  const keyProvider = new EnvKeyProvider({ keyHex: h.env.THOUGHTKNOT_RESEARCH_KEY });
  const adopt = (vaultRoot) => {
    const db = openResearchDb({ dbPath: path.join(vaultRoot, 'research.sqlite'), keyProvider });
    try {
      return adoptFirstSpace({ ...app, vaultRoot, db });
    } finally {
      db.close();
    }
  };
  const { code } = adopt(h.from);
  const firstRoot = () => requireSpaceList(app).spaces.find((one) => one.first).root;

  // The services don't start with the new folder, after every file has moved.
  const { tryRun } = h.mac.ctx;
  h.mac.ctx.tryRun = (command, args) =>
    args[0] === 'bootstrap' && firstRoot() === h.to ? null : tryRun(command, args);
  assert.throws(h.move, /old set-up is back/);
  assert.equal(firstRoot(), h.from);

  h.mac.ctx.tryRun = tryRun;
  assert.equal(h.move().moved, true);
  assert.equal(firstRoot(), h.to);
  assert.equal(adopt(h.to).code, code);
});

test('nothing stops while another program has the vault open, or when a setting is unclear', (t) => {
  const cases = [
    [{ inUse: () => ['999'] }, /Quit Antigravity/],
    [{ off: [WEB] }, /web service is off/],
    [{ busy: [BACKUP] }, /still running/],
    [{ watcherVault: '/data/other' }, /uses another vault/],
    [{ scriptLine: 'cd "$(dirname "$0")"' }, /depends on the folder/],
    [{ scriptLine: 'cd ../..' }, /depends on the folder/],
    [{ scriptLine: '. "${THOUGHTKNOT_VAULT_ROOT}/backend/.env"' }, /depends on the folder/],
    [{ scriptLine: 'PATH="$HOME/.gemini/antigravity/scratch/bin:$PATH"' }, /depends on the folder/],
    [{ watcherScript: true }, /names the old vault/],
    [{ backupTo: 'mine' }, /does not move with the vault/],
    [{ setting: { tlsCertPath: '~/.gemini/antigravity/scratch/my-mission/cert.pem' } }, /tlsCertPath/],
  ];
  for (const [options, why] of cases) {
    const h = scratchHome(t, options);
    const before = h.state();
    const result = h.move();
    assert.equal(result.moved, false);
    assert.match(result.why, why);
    assert.deepEqual(h.state(), before);
    assert.deepEqual(h.mac.calls, []);
  }
});

test('a new vault folder that already has files is never touched', (t) => {
  const h = scratchHome(t);
  const mine = path.join(h.to, 'research', 'mine.txt');
  fs.writeFileSync(mine, 'mine');
  assert.match(h.move().why, /already has files/);
  assert.equal(fs.readFileSync(mine, 'utf8'), 'mine');
  assert.deepEqual(h.mac.calls, []);
});

test('a failure at any point puts everything back', (t) => {
  // The first check passes, then a program opens the vault while it is being copied.
  let checks = 0;
  const opened = scratchHome(t, { inUse: () => (++checks > 1 ? ['999'] : []) });
  let before = opened.state();
  assert.throws(opened.move, /used the vault during the move.*old set-up is back and running\. Its backup is in/);
  assert.deepEqual(opened.state(), before);
  assert.deepEqual(fs.readdirSync(path.dirname(opened.to)), ['vault'], 'no half-made copy is left');

  const written = scratchHome(t, {
    onCall: (verb, job) => {
      if (verb === 'bootout' && job === WEB) fs.rmSync(path.join(written.from, 'research.sqlite'));
    },
  });
  assert.throws(written.move, /could not be backed up/);

  // The web service starts with the old script only.
  const h = scratchHome(t);
  before = h.state();
  const { tryRun } = h.mac.ctx;
  h.mac.ctx.tryRun = (cmd, args) => {
    const usesNew = h.mac.loaded.get(WEB.label)?.[1].includes(`${path.sep}bin${path.sep}`);
    return cmd === 'lsof' && args[0] !== '-t' && usesNew ? null : tryRun(cmd, args);
  };
  assert.throws(h.move, /did not start with the moved vault\. The old set-up is back.*may hold notes added since/);
  assert.deepEqual(h.state(), before);
  assert.equal(fs.existsSync(h.to), false);
  assert.ok(
    fs.readdirSync(path.dirname(h.to)).some((name) => name.startsWith('vault.failed-')),
    'the copy is kept',
  );
});

test('a move is undone when the app does not pass its health check with the moved vault', (t) => {
  const h = scratchHome(t);
  const before = h.state();
  const { tryRun } = h.mac.ctx;
  // Nothing answers there.
  h.mac.ctx.tryRun = (cmd, args) =>
    cmd === 'lsof' && args[0] !== '-t' ? 'node 1 me TCP 127.0.0.1:9 (LISTEN)' : tryRun(cmd, args);
  assert.throws(h.move, /health check\. The app does not answer\. The old set-up is back/);
  assert.deepEqual(h.state(), before);
});

test('an older vault beside the new folder is reported, because the app would stop at Setup & Repair', (t) => {
  const h = scratchHome(t);
  fs.mkdirSync(path.join(h.home, '.thoughtknot', 'studio-vault'));
  assert.match(h.move().why, /older vault/);
  assert.deepEqual(h.mac.calls, []);
});

test('the next install undoes or finishes a move that a crash stopped', (t) => {
  /** Runs a move that dies when `job` starts or stops, as a power cut would: nothing gets to tidy up. */
  const crashAt = (verb, job, times = 1) => {
    let journal = null;
    let seen = 0;
    const h = scratchHome(t, {
      onCall: (called, on) => {
        if (journal || called !== verb || on !== job || ++seen < times) return;
        const read = (dir) => fs.readFileSync(path.join(dir, '.thoughtknot', 'vault-move.json'));
        journal = read(h.home);
        fs.cpSync(h.home, `${h.home}-crash`, { recursive: true, preserveTimestamps: true });
        h.plists = JOBS.map((each) => fs.readFileSync(h.mac.file(each)));
        h.jobs = new Map(h.mac.loaded);
      },
    });
    h.before = h.state();
    h.move();
    // Back to the moment of the crash.
    removeAll(h.home);
    fs.renameSync(`${h.home}-crash`, h.home);
    JOBS.forEach((each, i) => fs.writeFileSync(h.mac.file(each), h.plists[i]));
    h.mac.loaded.clear();
    for (const [label, args] of h.jobs) h.mac.loaded.set(label, args);
    return h;
  };
  const journal = (h) => path.join(h.home, '.thoughtknot', 'vault-move.json');

  const early = crashAt('bootout', WEB);
  assert.equal(early.mac.loaded.has(BACKUP.label), false, 'the crash left a job stopped');
  settleInterruptedMove(early.mac.ctx, { home: early.home });
  assert.deepEqual(early.state(), early.before);
  assert.equal(fs.existsSync(journal(early)), false);

  const late = crashAt('bootstrap', WEB);
  assert.equal(late.mac.loaded.has(WEB.label), false);
  settleInterruptedMove(late.mac.ctx, { home: late.home });
  assert.equal(serviceVault(late.mac.ctx), late.to);
  assert.equal(late.mac.loaded.size, JOBS.length);
  assert.equal(fs.existsSync(journal(late)), false);

  // The worst moment: the vault has moved, the old one is read-only, and only some settings are written.
  const half = crashAt('bootstrap', WATCHERS);
  const saved = JSON.parse(fs.readFileSync(journal(half), 'utf8'));
  fs.writeFileSync(journal(half), JSON.stringify({ ...saved, settled: false }));
  const original = saved.originals.find(({ file }) => file === half.mac.file(BACKUP));
  fs.writeFileSync(original.file, Buffer.from(original.data, 'base64'));
  assert.throws(() => serviceVault(half.mac.ctx), /unclear/);
  settleInterruptedMove(half.mac.ctx, { home: half.home });
  assert.deepEqual(half.state(), half.before);
  assert.deepEqual(half.titles(half.from), ['Kept']);
  assert.equal(half.move().moved, true, 'and the move works the next time');
});

test('plugin:install moves the vault, and first settles a move that a crash stopped', (t) => {
  // On the first install, a program opens the vault once the move has begun.
  let checks = 0;
  const h = scratchHome(t, { inUse: () => (++checks === 2 ? ['999'] : []) });
  // Just enough of a source folder to install, with the real app code behind it.
  const sourceDir = path.join(h.home, 'source');
  for (const dir of ['packages/thoughtknot', 'plugins/thoughtknot']) {
    fs.cpSync(path.join(REPO_ROOT, dir), path.join(sourceDir, dir), {
      recursive: true,
      filter: (file) => !['node_modules', 'test'].includes(path.basename(file)),
    });
  }
  // Node finds the packages here, above the releases folder, so they need no copy.
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(h.home, 'node_modules'));
  const releasesDir = path.join(h.home, 'pool');
  const common = { sourceDir, releasesDir, skipNpmInstall: true, ctx: h.mac.ctx, home: h.home, env: h.env };
  const install = (tag) => runInstall({ ...common, tag, backupDir: path.join(h.home, 'copies') });

  const journal = path.join(h.home, '.thoughtknot', 'vault-move.json');
  const jobs = JOBS.map((job) => job.name);
  const releaseDir = REPO_ROOT;
  const undone = { to: h.to, staging: `${h.to}.new-1`, stamp: '1', releaseDir, jobs, modes: [], originals: [] };
  fs.writeFileSync(path.join(h.to, 'research', 'late.txt'), 'added after the crash');
  fs.writeFileSync(journal, JSON.stringify({ ...undone, settled: false }));

  const settledFirst = /was undone\. .*vault\.failed-1, and may hold notes.*/.source;
  assert.throws(() => install('v0'), new RegExp(`${settledFirst}the vault did not move\\. Another program`));
  fs.mkdirSync(path.join(h.to, 'research'), { recursive: true });
  fs.rmSync(`${h.to}.failed-1`, { recursive: true });
  fs.writeFileSync(path.join(h.to, 'research', 'late.txt'), 'added after the crash');
  fs.writeFileSync(
    journal,
    JSON.stringify({ ...undone, releaseDir: path.join(releasesDir, 'releases', 'v0'), settled: false }),
  );
  const result = install('v1');
  assert.equal(result.vaultMove.moved, true);
  assert.deepEqual(h.titles(h.to), ['Kept']);
  const report = formatVaultMove(result);
  assert.match(report, /was undone\. The old set-up is back.*vault\.failed-1, and may hold notes.*VAULT MOVED to/);
  assert.equal(fs.existsSync(path.join(`${h.to}.failed-1`, 'research', 'late.txt')), true);
  assert.equal(formatVaultMove(install('v2')), '', 'nothing left to report');
});

test('a version that goes in between does not move the vault, so it moves once', (t) => {
  const h = scratchHome(t);
  const [sourceDir, releasesDir] = [path.join(h.home, 'source'), path.join(h.home, 'pool')];
  const git = (...args) => execFileSync('git', ['-C', sourceDir, ...args], { stdio: 'pipe' });
  const save = () => {
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
  };
  for (const dir of ['packages/thoughtknot', 'plugins/thoughtknot']) {
    fs.cpSync(path.join(REPO_ROOT, dir), path.join(sourceDir, dir), {
      recursive: true,
      filter: (file) => !['node_modules', 'test'].includes(path.basename(file)),
    });
  }
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(h.home, 'node_modules'));
  git('init', '-q');
  save();
  const src = path.join(sourceDir, 'packages/thoughtknot/src');
  const latest = fs.readdirSync(path.join(src, 'migrations')).length;
  const next = `00${latest + 1}_more.sql`;
  fs.writeFileSync(path.join(src, 'migrations', next), `-- oldest_reader: ${latest}\nCREATE TABLE more (id TEXT);`);
  save();
  // The release in use is from before apps knew that mark.
  const old = path.join(releasesDir, 'releases', 'old');
  fs.cpSync(REPO_ROOT, old, {
    recursive: true,
    filter: (file) => !/^(node_modules|test|\.git|\.claude)$/.test(path.basename(file)),
  });
  fs.writeFileSync(path.join(old, 'packages/thoughtknot/src/sqlite-migrations.mjs'), '');
  fs.symlinkSync(old, path.join(releasesDir, 'current'));
  const backupDir = path.join(h.home, 'copies');
  const at = { sourceDir, releasesDir, backupDir, ctx: h.mac.ctx, home: h.home, env: h.env };
  const result = runInstall({ ...at, skipNpmInstall: true });
  assert.equal(result.vaultMove.moved, true);
  assert.match(formatVaultMove(result), /To keep a way back, .* was installed first\. VAULT MOVED to/);
  assert.equal(fs.readdirSync(path.join(releasesDir, 'releases')).length, 3);
  assert.deepEqual(h.titles(h.to), ['Kept']);
});

test('a vault outside the scratch folder stays where it is', (t) => {
  const h = scratchHome(t);
  const other = path.join(h.home, 'elsewhere');
  fs.renameSync(h.from, other);
  const script = path.join(other, 'backend', 'ops', 'run_web.sh');
  fs.writeFileSync(script, fs.readFileSync(script, 'utf8').replaceAll(h.from, other));
  const plist = JSON.parse(fs.readFileSync(h.mac.file(WEB), 'utf8'));
  fs.writeFileSync(h.mac.file(WEB), JSON.stringify({ ...plist, ProgramArguments: ['/bin/bash', script] }));
  const backup = JSON.parse(fs.readFileSync(h.mac.file(BACKUP), 'utf8'));
  fs.writeFileSync(h.mac.file(BACKUP), JSON.stringify(backup).replaceAll(h.from, other));
  assert.equal(h.move(), null);
});
