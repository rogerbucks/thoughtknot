// proves: storage_contract
// Tests the health check after an install (#3536): a version that does not work never stays, and the vault is as it was.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { checkInstalled } from '../../../scripts/plugin-check.mjs';
import { formatSummary, runInstall, runRollback } from '../../../scripts/plugin-release.mjs';
import { JOBS, moveServices } from '../../../scripts/plugin-services.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { checkRelease } from '../src/release-check.mjs';
import { createStudioServer } from '../src/server.mjs';
import { generateLocalTlsCert } from '../src/tls-setup.mjs';
import { DEV, fakeMac } from './fake-launchd.mjs';

const KEY = 'd4'.repeat(32);
const [WEB] = JOBS;
const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const keyProvider = new EnvKeyProvider({ keyHex: KEY });

async function listen(t, server) {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  return `127.0.0.1:${server.address().port}`;
}

async function openApp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-release-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultRoot = path.join(dir, 'vault');
  const configDir = path.join(dir, 'config');
  const app = createStudioServer({ vaultRoot, configDir, researchKeyHex: KEY, accessSecret: 'x' });
  return { ...app, vaultRoot, at: await listen(t, app.server) };
}

const printOf = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && !one.name.endsWith('-shm'))
    .map((one) => path.join(one.parentPath, one.name))
    .map((file) => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]);

test('a version that works passes, and the check changes nothing', async (t) => {
  const { vaultRoot, at } = await openApp(t);
  const before = printOf(vaultRoot);
  assert.deepEqual(await checkRelease({ vaultRoot, at, keyProvider }), {
    ok: true,
    why: '',
    tested: ['web', 'vault'],
  });
  assert.deepEqual(printOf(vaultRoot), before);
});

test('it finds an app that does not answer or has no page', async (t) => {
  const { vaultRoot } = await openApp(t);
  const why = async (answer) => {
    const at = await listen(t, http.createServer(answer));
    return (await checkRelease({ vaultRoot, at, keyProvider })).why;
  };
  assert.match(await why((req) => req.socket.destroy()), /does not answer/);
  assert.match(await why((req, res) => res.writeHead(500).end()), /as it should/);
  const noPage = (req, res) => res.end(req.url === '/api/health' ? '{"ok":true}' : 'gone');
  assert.match(await why(noPage), /page of the app/);
});

test('an app with a certificate of its own counts as up, and the certificate is never trusted', async (t) => {
  const tlsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-release-tls-'));
  t.after(() => fs.rmSync(tlsDir, { recursive: true, force: true }));
  const { certPath, keyPath } = generateLocalTlsCert({ tlsDir, mode: 'openssl' });
  const asked = [];
  const options = { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
  const at = await listen(
    t,
    https.createServer(options, (req, res) => (asked.push(req.url), res.end())),
  );
  assert.deepEqual(await checkRelease({ at }), { ok: true, why: '', tested: ['web'] });
  assert.deepEqual(asked, []);
});

test('it finds a vault that does not open, is damaged or was not updated', async (t) => {
  const { vaultRoot, at, coordinator } = await openApp(t);
  const why = async (more) => (await checkRelease({ vaultRoot, at, keyProvider, ...more })).why;
  assert.match(await why({ keyProvider: new EnvKeyProvider({ keyHex: 'e5'.repeat(32) }) }), /can’t open your vault/);
  const { db } = coordinator.researchDb;
  const setFormat = db.prepare("UPDATE vault_meta SET value = ? WHERE key = 'schema_version'");
  const now = db.prepare("SELECT value FROM vault_meta WHERE key = 'schema_version'").pluck().get();
  setFormat.run('1');
  assert.match(await why(), /not updated/);
  setFormat.run(now);
  assert.equal(await why(), '');
  const empty = await checkRelease({ vaultRoot: path.join(vaultRoot, 'none'), at });
  assert.deepEqual(empty, { ok: true, why: '', tested: ['web'] }, 'a new Mac has no notes yet');
  db.pragma('wal_checkpoint(TRUNCATE)');
  coordinator.researchDb.close();
  const file = path.join(vaultRoot, 'research.sqlite');
  const bytes = fs.readFileSync(file);
  bytes.fill(7, Math.floor(bytes.length / 2));
  fs.writeFileSync(file, bytes);
  assert.match(await why(), /can’t (?:be read|open)/);
});

/** A release folder with a check that prints this. */
function withCheck(dir, printed) {
  const file = path.join(dir, 'packages', 'thoughtknot', 'src', 'release-check.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `console.log(${JSON.stringify(printed)})`);
  return dir;
}

test('the installer runs the real check of a release, as a program of its own', async (t) => {
  const { vaultRoot, at } = await openApp(t);
  // Not in this process, which has to answer as the server meanwhile.
  const code = `import { checkInstalled } from ${JSON.stringify(new URL('../../../scripts/plugin-check.mjs', import.meta.url).href)};
    try { console.log(JSON.stringify(checkInstalled(${JSON.stringify(REPO)}, ${JSON.stringify({ vaultRoot, at })}))); }
    catch (err) { console.log(err.message); }`;
  const run = async (key) => {
    const env = { ...process.env, THOUGHTKNOT_RESEARCH_KEY: key };
    return (await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { env })).stdout.trim();
  };
  assert.equal(await run(KEY), '["web","vault"]');
  assert.match(await run('e5'.repeat(32)), /did not pass its health check\. It can’t open your vault/);
});

test('the check of a release that breaks or says nothing counts as failed', (t) => {
  const { release } = fakeMac(t);
  assert.equal(checkInstalled(release('older')), null, 'an older release has none');
  assert.deepEqual(checkInstalled(withCheck(release('good'), '{"ok":true,"tested":["web"]}')), ['web']);
  assert.throws(() => checkInstalled(withCheck(release('bad'), '{"ok":false,"why":"Broken."}')), /check\. Broken\./);
  assert.throws(() => checkInstalled(withCheck(release('silent'), '')), /could not run/);
});

test('the other jobs never move to a release that fails its check', (t) => {
  const mac = fakeMac(t);
  const check = () => {
    throw new Error('It failed.');
  };
  assert.throws(
    () => moveServices(mac.release('v2'), mac.ctx, undefined, { check }),
    /It failed\. The old release is back/,
  );
  for (const job of JOBS) assert.equal(mac.loaded.get(job.label)[1], `${DEV}/${job.script}`);
  assert.ok(!mac.calls.includes('bootout backup'));
});

test('it never goes back to a version that can’t open the vault, and stops instead', (t) => {
  const mac = fakeMac(t);
  const opts = {
    check: () => {
      throw new Error('It failed.');
    },
    canGoBack: (folder) => folder !== DEV,
  };
  const backup = () => ({ snapshots: ['/copies/research-1'] });
  assert.throws(
    () => moveServices(mac.release('v2'), mac.ctx, backup, opts),
    (err) =>
      err.stopped.length === 3 &&
      /may have updated the vault.*ThoughtKnot is stopped.*backup is in \/copies\/research-1.*Going back/.test(
        err.message,
      ),
  );
  assert.equal(mac.loaded.size, 0, 'no job may run from the version that can’t open the vault');

  // The next version starts them again. If that one fails too, they stay off.
  const wake = JOBS.map((job) => job.label);
  const next = { ...opts, wake, canGoBack: () => true };
  assert.throws(() => moveServices(mac.release('v3'), mac.ctx, backup, next), /still off/);
  assert.equal(mac.loaded.size, 0);
  moveServices(mac.release('v4'), mac.ctx, backup, { wake });
  assert.equal(mac.loaded.size, 3);
  assert.match(mac.loaded.get(WEB.label)[1], /v4/);

  const early = fakeMac(t);
  const noBackup = () => {
    throw new Error('No room.');
  };
  assert.throws(
    () => moveServices(early.release('v2'), early.ctx, noBackup, opts),
    /No room\. The old release is back/,
  );
});

test('an install that fails its check leaves the version before, and going back is checked too', (t) => {
  const mac = fakeMac(t);
  const releasesDir = path.join(mac.tmp, 'pool');
  const source = (name, printed) => {
    const dir = withCheck(path.join(mac.tmp, name), printed);
    for (const job of JOBS) fs.writeFileSync(path.join(dir, job.script), '');
    fs.mkdirSync(path.join(dir, 'plugins', 'thoughtknot'), { recursive: true });
    return dir;
  };
  const install = (tag, printed) =>
    runInstall({
      sourceDir: source(tag, printed),
      releasesDir,
      tag,
      ctx: mac.ctx,
      skipNpmInstall: true,
      noBackup: true,
      home: mac.tmp,
    });
  const good = '{"ok":true,"tested":["web","vault"]}';
  const now = () => path.basename(fs.realpathSync(path.join(releasesDir, 'current')));
  assert.match(formatSummary(install('v1', good)), /Installed v1/);
  assert.throws(
    () => install('v2', '{"ok":false,"why":"It is broken."}'),
    /It is broken\. The old release is back and running/,
  );
  assert.equal(now(), 'v1');
  assert.match(mac.loaded.get(WEB.label)[1], /\/v1\//);
  assert.equal(fs.existsSync(path.join(releasesDir, 'releases', 'v2')), false);

  install('v3', good);
  withCheck(path.join(releasesDir, 'releases', 'v1'), '{"ok":false,"why":"It is broken."}');
  assert.throws(() => runRollback({ releasesDir, ctx: mac.ctx, noBackup: true, home: mac.tmp }), /It is broken/);
  assert.equal(now(), 'v3');
});

test('it asks the server where it listens, and an address that lsof shows', (t) => {
  const mac = fakeMac(t);
  const asked = [];
  for (const [shown, expected] of [
    ['TCP *:8787 (LISTEN)', '127.0.0.1:8787'],
    ['TCP 100.64.0.1:8787 (LISTEN)', '100.64.0.1:8787'],
    ['TCP [::1]:8787 (LISTEN)', '[::1]:8787'],
  ]) {
    const { tryRun } = mac.ctx;
    const ctx = { ...mac.ctx, tryRun: (cmd, args) => (cmd === 'lsof' ? `node 1 me ${shown}` : tryRun(cmd, args)) };
    moveServices(mac.release(`v${asked.length}`), ctx, undefined, { check: (at) => asked.push(at) });
    assert.equal(asked.at(-1), expected);
  }
});

test('jobs that run from a folder that could not go back stop the install first', (t) => {
  const mac = fakeMac(t);
  const releasesDir = path.join(mac.tmp, 'pool');
  const addFormat = (dir, name) => {
    const folder = path.join(dir, 'packages', 'thoughtknot', 'src', 'migrations');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, name), '');
  };
  const running = mac.release('running');
  addFormat(running, '001_init.sql');
  moveServices(running, mac.ctx);
  const sourceDir = withCheck(path.join(mac.tmp, 'next'), '{"ok":false,"why":"It is broken."}');
  for (const job of JOBS) fs.writeFileSync(path.join(sourceDir, job.script), '');
  addFormat(sourceDir, '001_init.sql');
  addFormat(sourceDir, '002_more.sql');
  fs.mkdirSync(path.join(sourceDir, 'plugins', 'thoughtknot'), { recursive: true });
  const opts = { sourceDir, releasesDir, tag: 'v1', ctx: mac.ctx, skipNpmInstall: true, noBackup: true, home: mac.tmp };
  assert.throws(() => runInstall(opts), /could not open the vault after this update\. Nothing was installed/);
  assert.equal(mac.loaded.size, 3);
  assert.throws(
    () => runInstall({ ...opts, noWayBack: true }),
    /It is broken\..*ThoughtKnot is stopped.*no earlier release/,
  );
  assert.equal(mac.loaded.size, 0);

  withCheck(sourceDir, '{"ok":true,"tested":["web"]}');
  runInstall({ ...opts, tag: 'v2' });
  assert.equal(mac.loaded.size, 3, 'the next version starts what was stopped');
  assert.match(mac.loaded.get(WEB.label)[1], /\/v2\//);
  assert.equal(fs.existsSync(path.join(releasesDir, 'stopped-jobs.json')), false);
});
