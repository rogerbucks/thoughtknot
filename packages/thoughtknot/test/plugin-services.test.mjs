// Tests for #3318: a release install or rollback moves the Mac's launchd jobs and restarts them.
// launchctl, plutil, ps and lsof are stand-ins here, so nothing real is ever restarted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { managesServices, runInstall, runRollback } from '../../../scripts/plugin-release.mjs';
import { JOBS, inspectServices, launchdContext, moveServices } from '../../../scripts/plugin-services.mjs';

const [WEB, BACKUP, WATCHERS] = JOBS;
const DEV = '/work/checkout';

/** A pretend Mac: plists are JSON files, and a web service from a folder in `broken` never starts listening. */
function fakeMac(t, { off = [], busy = [], broken = [], webArgs, backupArgs, onCall = () => {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-services-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const agentsDir = path.join(tmp, 'LaunchAgents');
  fs.mkdirSync(agentsDir);
  const file = (job) => path.join(agentsDir, `${job.label}.plist`);
  const loaded = new Map();
  const calls = [];
  const load = (job) => loaded.set(job.label, JSON.parse(fs.readFileSync(file(job), 'utf8')).ProgramArguments);
  for (const job of JOBS) {
    const args = (job === WEB && webArgs) ||
      (job === BACKUP && backupArgs) || ['node', `${DEV}/${job.script}`, '--keep', '30'];
    const plist = { ProgramArguments: args, EnvironmentVariables: { SECRET: 'kept' } };
    fs.writeFileSync(file(job), JSON.stringify(plist), { mode: 0o600 });
    if (!off.includes(job)) load(job);
  }
  const fail = () => {
    throw new Error('exit 1');
  };
  const byLabel = (target) => JOBS.find((job) => target.endsWith(job.label));
  const launchctl = ([verb, target, plist]) => {
    const job = byLabel(plist ? path.basename(plist, '.plist') : target);
    if (verb !== 'print') calls.push(`${verb} ${job.name}`);
    onCall(verb, job);
    if (verb === 'bootstrap') return loaded.has(job.label) ? fail() : (load(job), '');
    if (!loaded.has(job.label)) return fail();
    if (verb === 'bootout') loaded.delete(job.label);
    const running = job === WEB || busy.includes(job);
    return verb === 'print' && running ? `\tstate = running\n\tpid = ${JOBS.indexOf(job) + 100}\n` : '';
  };
  const plutil = (args) => {
    const plist = JSON.parse(fs.readFileSync(args.at(-1), 'utf8'));
    if (args[0] === '-extract') return JSON.stringify(plist[args[1]]);
    fs.writeFileSync(args.at(-1), JSON.stringify({ ...plist, [args[1]]: JSON.parse(args[3]) }));
    return '';
  };
  const webCommand = () => loaded.get(WEB.label).join(' ');
  const lsof = () => (broken.some((folder) => webCommand().includes(`${folder}/`)) ? fail() : 'node LISTEN');
  // Without -ww, macOS cuts the command to 79 columns when nothing is a terminal.
  const ps = (args) => (args.includes('-ww') ? webCommand() : webCommand().slice(0, 79));
  const tools = { launchctl, plutil, ps, lsof };
  const ctx = launchdContext({ agentsDir, domain: 'gui/501', run: (cmd, args) => tools[cmd](args), sleep: () => {} });
  const release = (id) => {
    // As long as a real release folder, so a shortened `ps` line cannot show all of it.
    const dir = path.join(tmp, 'plugin-releases', 'releases', '0.10.0-20261230T135534Z-f049da102', id);
    for (const job of JOBS) {
      fs.mkdirSync(path.dirname(path.join(dir, job.script)), { recursive: true });
      fs.writeFileSync(path.join(dir, job.script), '');
    }
    return dir;
  };
  return { tmp, ctx, file, loaded, calls, release };
}

test('moveServices points every job at the release, restarts it, and keeps its other settings', (t) => {
  const mac = fakeMac(t);
  const dir = mac.release('v2');
  const { services: report } = moveServices(dir, mac.ctx);
  assert.deepEqual(
    report.map((r) => [r.name, r.result, r.from]),
    JOBS.map((job) => [job.name, 'restarted', DEV]),
  );
  for (const job of JOBS) {
    assert.deepEqual(mac.loaded.get(job.label), ['node', `${dir}/${job.script}`, '--keep', '30']);
    const plist = JSON.parse(fs.readFileSync(mac.file(job), 'utf8'));
    assert.deepEqual(plist.EnvironmentVariables, { SECRET: 'kept' });
    assert.equal(fs.statSync(mac.file(job)).mode & 0o777, 0o600);
  }
  assert.ok(inspectServices(mac.ctx).every((s) => s.on && s.runsFrom === dir));
  assert.deepEqual(mac.calls.slice(0, 2), ['bootout web', 'bootstrap web']);
  assert.equal(fs.readdirSync(mac.ctx.agentsDir).length, JOBS.length, 'no temporary files left behind');
});

test('moveServices finds the script inside a shell command', (t) => {
  const mac = fakeMac(t, { webArgs: ['/bin/sh', '-c', `PATH=/opt/bin:$PATH exec node "${DEV}/${WEB.script}"`] });
  const dir = mac.release('v2');
  moveServices(dir, mac.ctx);
  assert.equal(mac.loaded.get(WEB.label)[2], `PATH=/opt/bin:$PATH exec node "${dir}/${WEB.script}"`);
});

test('moveServices puts the old release back when the web service does not come up', (t) => {
  const mac = fakeMac(t);
  const dir = mac.release('bad');
  const before = JOBS.map((job) => fs.readFileSync(mac.file(job), 'utf8'));
  const ctx = { ...mac.ctx };
  ctx.tryRun = (cmd, args) =>
    cmd === 'lsof' && mac.loaded.get(WEB.label)[1].startsWith(dir) ? null : mac.ctx.tryRun(cmd, args);
  assert.throws(() => moveServices(dir, ctx), /did not come up on the new release\. The old release is back/);
  assert.deepEqual(
    JOBS.map((job) => fs.readFileSync(mac.file(job), 'utf8')),
    before,
  );
  assert.equal(mac.loaded.get(WEB.label)[1], `${DEV}/${WEB.script}`);
});

test('moveServices says so when the old release does not come back either', (t) => {
  const mac = fakeMac(t, { broken: [DEV, 'bad'] });
  assert.throws(() => moveServices(mac.release('bad'), mac.ctx), /also failed for com\.thoughtknot\.studio-pwa/);
});

test('moveServices never stops a running backup, and leaves a job that is off alone', (t) => {
  const busy = fakeMac(t, { busy: [BACKUP] });
  assert.throws(() => moveServices(busy.release('v2'), busy.ctx), /backup is still running, so try again/);
  assert.deepEqual(busy.calls, []);

  const mac = fakeMac(t, { off: [WATCHERS] });
  const { services: report } = moveServices(mac.release('v2'), mac.ctx);
  assert.equal(report.find((r) => r.name === 'watchers').result, 'off');
  assert.equal(mac.loaded.has(WATCHERS.label), false);
});

test('moveServices never stops a backup that started while the web service was restarting', (t) => {
  const busy = [];
  let started = false;
  const onCall = (verb, job) => {
    if (verb === 'bootstrap' && job === WEB && !started) busy.push(BACKUP);
    if (busy.length) started = true;
  };
  const mac = fakeMac(t, { busy, onCall });
  assert.throws(() => moveServices(mac.release('v2'), mac.ctx), /backup is still running/);
  assert.equal(mac.calls.includes('bootout backup'), false);
  assert.equal(mac.loaded.get(WEB.label)[1], `${DEV}/${WEB.script}`);
});

test('the vault is backed up while the web service is stopped, and nothing moves if that fails', (t) => {
  const mac = fakeMac(t);
  const saved = { snapshots: ['/copies/research-1'], missingFiles: 0 };
  const signalsBefore = process.listenerCount('SIGINT');
  const seen = [];
  const backup = () => {
    const stillOld = fs.readFileSync(mac.file(WEB), 'utf8').includes(DEV);
    seen.push([mac.loaded.has(WEB.label), stillOld]);
    process.kill(process.pid, 'SIGINT');
    return saved;
  };
  assert.equal(moveServices(mac.release('v2'), mac.ctx, backup).backup, saved);
  assert.deepEqual(seen, [[false, true]], 'once, with the web service stopped and its job still on the old release');
  assert.equal(process.listenerCount('SIGINT'), signalsBefore, 'Ctrl-C works as usual again');

  const other = fakeMac(t);
  const failing = () => {
    throw new Error('The vault could not be backed up.');
  };
  assert.throws(
    () => moveServices(other.release('v2'), other.ctx, failing),
    /could not be backed up\. The old release is back/,
  );
  assert.deepEqual(
    [...new Set(other.calls)],
    ['bootout web', 'bootstrap web', 'kickstart web'],
    'only the web service restarted',
  );
  assert.equal(other.loaded.get(WEB.label)[1], `${DEV}/${WEB.script}`);

  const noWeb = fakeMac(t, { off: [WEB] });
  assert.equal(moveServices(noWeb.release('v2'), noWeb.ctx, () => saved).backup, saved);
});

test('a release stays when a job that already moved to it could not be moved back', (t) => {
  const busy = [];
  // The backup moves and starts running, then the watchers are busy, so neither can be touched again.
  const onCall = (verb, job) => {
    if (verb === 'bootstrap' && job === BACKUP) busy.push(BACKUP, WATCHERS);
  };
  const mac = fakeMac(t, { busy, onCall });
  const sourceDir = mac.release('source');
  fs.mkdirSync(path.join(sourceDir, 'plugins', 'thoughtknot'), { recursive: true });
  const releasesDir = path.join(mac.tmp, 'pool');
  const moveTo = (dir) => moveServices(dir, mac.ctx);
  assert.throws(
    () => runInstall({ sourceDir, releasesDir, tag: 'v1', skipNpmInstall: true, moveServices: moveTo }),
    /also failed for com\.thoughtknot\.backup/,
  );
  assert.equal(mac.calls.filter((call) => call === 'bootout backup').length, 1, 'the running backup was not stopped');
  assert.ok(fs.existsSync(mac.loaded.get(BACKUP.label)[1]), 'the running backup still has its release');
  assert.equal(fs.existsSync(path.join(releasesDir, 'current')), false);
});

test('moveServices rewrites a whole path that has a space, and leaves a path it only partly matches', (t) => {
  const spaced = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-spaced-')), 'My Code');
  t.after(() => fs.rmSync(path.dirname(spaced), { recursive: true, force: true }));
  fs.mkdirSync(path.dirname(path.join(spaced, BACKUP.script)), { recursive: true });
  fs.writeFileSync(path.join(spaced, BACKUP.script), '');
  const whole = fakeMac(t, { backupArgs: ['node', `${spaced}/${BACKUP.script}`] });
  const dir = whole.release('v2');
  moveServices(dir, whole.ctx);
  assert.deepEqual(whole.loaded.get(BACKUP.label), ['node', `${dir}/${BACKUP.script}`]);

  for (const folder of ['$HOME/tk', '$HOME"/tk', '~/tk', '/gone/My Code/tk']) {
    const backupArgs = ['/bin/sh', '-c', `exec node "${folder}/${BACKUP.script}"`];
    const mac = fakeMac(t, { backupArgs });
    const { services: report } = moveServices(mac.release('v2'), mac.ctx);
    assert.equal(report.find((r) => r.name === 'backup').result, 'left alone');
    assert.deepEqual(mac.loaded.get(BACKUP.label), backupArgs);
  }
});

test('moveServices refuses a web job it does not recognise, before changing anything', (t) => {
  const mac = fakeMac(t, { webArgs: ['/usr/local/bin/my-wrapper'] });
  assert.throws(() => moveServices(mac.release('v2'), mac.ctx), /does not start .*server\.mjs directly/);
  assert.deepEqual(mac.calls, []);
});

test('only the default releases folder on a Mac drives the real services', () => {
  const releasesDir = path.join(os.homedir(), '.thoughtknot', 'plugin-releases');
  assert.equal(managesServices({ releasesDir }, 'darwin'), true);
  assert.equal(managesServices({ releasesDir, noRestart: true }, 'darwin'), false);
  assert.equal(managesServices({ releasesDir }, 'linux'), false);
  assert.equal(managesServices({ releasesDir: path.join(os.tmpdir(), 'x') }, 'darwin'), false);
});

test('install and rollback switch the services, and keep `current` when that fails', (t) => {
  const mac = fakeMac(t);
  const sourceDir = path.join(mac.tmp, 'repo');
  const releasesDir = path.join(mac.tmp, 'plugin-releases');
  fs.mkdirSync(path.join(sourceDir, 'plugins', 'thoughtknot'), { recursive: true });
  for (const job of JOBS) {
    fs.mkdirSync(path.dirname(path.join(sourceDir, job.script)), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, job.script), '');
  }
  const opts = { sourceDir, releasesDir, skipNpmInstall: true, moveServices: (dir) => moveServices(dir, mac.ctx) };
  const current = () => path.basename(fs.readlinkSync(path.join(releasesDir, 'current')));
  const webRelease = () =>
    path.relative(path.join(releasesDir, 'releases'), mac.loaded.get(WEB.label)[1]).split('/')[0];

  runInstall({ ...opts, tag: 'v1' });
  const second = runInstall({ ...opts, tag: 'v2' });
  assert.equal(second.services[0].result, 'restarted');
  assert.deepEqual([current(), webRelease()], ['v2', 'v2']);
  runRollback(opts);
  assert.deepEqual([current(), webRelease()], ['v1', 'v1']);

  const failing = () => {
    throw new Error('did not come up');
  };
  assert.throws(() => runInstall({ ...opts, tag: 'v3', moveServices: failing }), /did not come up/);
  assert.throws(() => runRollback({ ...opts, moveServices: failing }), /did not come up/);
  assert.equal(current(), 'v1');
  assert.deepEqual(
    fs.readdirSync(path.join(releasesDir, 'releases')).sort(),
    ['v1', 'v2'],
    'the failed release is gone',
  );
});
