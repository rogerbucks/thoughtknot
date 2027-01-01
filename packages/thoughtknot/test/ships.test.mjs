// Tests that a ship is one fixed, reviewed version, for the test copy (#3423) and for a release (#3427).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertNamed, runInstall } from '../../../scripts/plugin-release.mjs';
import { findShip, shipNumber } from '../../../scripts/ships.mjs';
import {
  assertKnowsTest,
  findVersion,
  parseTryArgs,
  prepareHome,
  removePlugin,
  runTry,
  start,
  stopTest,
  testEnv,
  takeWorkspaces,
  writePlugin,
} from '../../../scripts/try-test.mjs';

const MIGRATIONS = 'packages/thoughtknot/src/migrations';

/** `origin` is GitHub, and `repo` is the folder on the Mac. */
function project(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ships-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const [origin, repo] = [path.join(tmp, 'origin'), path.join(tmp, 'repo')];
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
  const commit = (files) => {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(origin, rel)), { recursive: true });
      fs.writeFileSync(path.join(origin, rel), typeof text === 'string' ? text : JSON.stringify(text));
    }
    git(origin, 'add', '-A');
    git(origin, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
    return git(origin, 'rev-parse', 'HEAD');
  };
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  const first = commit({
    'packages/thoughtknot/package.json': { version: '1.0.0' },
    'packages/thoughtknot/src/sqlite-migrations.mjs': 'oldest_reader_version',
    'plugins/thoughtknot/plugin.json': '{}',
    [`${MIGRATIONS}/001_init.sql`]: '-- start',
    'word.txt': 'first',
  });
  git(tmp, 'clone', '-q', origin, repo);
  const ships = (list) => commit({ 'ships.json': { ships: list } });
  const releasesDir = path.join(tmp, 'pool');
  const install = (more) => {
    const moveServices = () => ({ services: [], backup: null });
    return runInstall({ sourceDir: repo, releasesDir, skipNpmInstall: true, moveServices, ...more });
  };
  return { tmp, origin, repo, releasesDir, git: (...args) => git(origin, ...args), commit, ships, first, install };
}

test('a ship stays the version that was named, while main moves on', (t) => {
  const p = project(t);
  p.ships({ 1: { commit: p.first, reviewed: p.first } });
  const newest = p.commit({ 'word.txt': 'later', 'packages/thoughtknot/package.json': { version: '2.0.0' } });
  assert.equal(findVersion(p.repo, 'ship-1'), p.first);
  assert.equal(findVersion(p.repo, ''), newest);
  const { release } = p.install({ ship: '1' });
  assert.deepEqual([release.version, release.commit, release.ship], ['1.0.0', p.first.slice(0, 9), 1]);
  assert.throws(() => p.install({ ship: '2' }), /There is no Ship 2 yet/);
});

test('a ship that has not passed its review is not installed, and a new version of it has to pass again', (t) => {
  const p = project(t);
  p.ships({ 1: { commit: p.first } });
  assert.throws(() => p.install({ ship: '1' }), /has not passed its review yet, so nothing was installed/);
  assert.equal(fs.existsSync(p.releasesDir), false);
  assert.equal(p.install({ ship: '1', unreviewed: true }).release.version, '1.0.0');
  const fixed = p.commit({ 'word.txt': 'fixed' });
  p.ships({ 1: { commit: fixed, reviewed: p.first } });
  assert.throws(() => p.install({ ship: '1' }), /not passed its review/);
});

test('a fix comes from the branch of the ship, and cannot bring a vault format that main lacks', (t) => {
  const p = project(t);
  p.git('checkout', '-q', '-b', 'ship/1');
  const fixed = p.commit({ 'word.txt': 'fixed' });
  const own = p.commit({ [`${MIGRATIONS}/002_own.sql`]: '-- the same words under another number' });
  p.git('checkout', '-q', 'main');
  p.commit({
    [`${MIGRATIONS}/002_other.sql`]: '-- other',
    [`${MIGRATIONS}/003_own.sql`]: '-- the same words under another number',
  });
  p.ships({ 1: { commit: fixed, reviewed: fixed } });
  assert.equal(findShip(p.repo, 'Ship 1').commit, fixed);
  p.ships({ 1: { commit: own, reviewed: own } });
  assert.throws(() => findShip(p.repo, '1'), /vault format that main does not have/);

  p.git('checkout', '-q', '-b', 'elsewhere');
  const stray = p.commit({ 'word.txt': 'stray' });
  p.git('checkout', '-q', 'main');
  p.ships({ 1: { commit: stray, reviewed: stray } });
  assert.throws(() => findShip(p.repo, '1'), /not on main or on ship\/1|no full commit/);
  assert.throws(() => findVersion(p.repo, stray), /not a ship or a version of main/);
  assert.throws(() => findVersion(p.repo, '--output=x'), /not a ship or a version of main/);
});

test('an older ship is not installed over a vault that a newer one has updated', (t) => {
  const p = project(t);
  const later = p.commit({ [`${MIGRATIONS}/002_more.sql`]: 'ALTER TABLE x;' });
  p.ships({ 1: { commit: p.first, reviewed: p.first }, 2: { commit: later, reviewed: later } });
  assert.throws(() => (p.install({ ship: '2' }), p.install({ ship: '1' })), /too old to open the vault/);
});

test('the test copy keeps its own key and folder, and refuses a link to another vault', async (t) => {
  const { tmp } = project(t);
  const home = path.join(tmp, 'test-home');
  prepareHome(home);
  const key = fs.readFileSync(path.join(home, 'key'), 'utf8');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(fs.statSync(path.join(home, 'key')).mode & 0o777, 0o600);
  prepareHome(home);
  assert.equal(fs.readFileSync(path.join(home, 'key'), 'utf8'), key);
  // The number of another program is never stopped.
  fs.writeFileSync(path.join(home, 'running.pid'), String(process.pid));
  assert.equal(await stopTest(home), false);
  fs.mkdirSync(path.join(tmp, 'real-vault'));
  fs.symlinkSync(path.join(tmp, 'real-vault'), path.join(home, 'vault'));
  assert.throws(() => prepareHome(home), /is a link to another place/);
});

test('a version without a session and mark of its own is refused, and no Mac key can be reached', (t) => {
  const { tmp } = project(t);
  const guards = path.join(tmp, 'packages/thoughtknot/src/http-guards.mjs');
  fs.mkdirSync(path.dirname(guards), { recursive: true });
  fs.writeFileSync(guards, "export const SESSION_COOKIE = 'tk_sid';");
  assert.throws(() => assertKnowsTest(tmp), /from before the test copy/);
  assertKnowsTest(path.resolve(import.meta.dirname, '..', '..', '..'));
  const home = path.join(tmp, 'keys');
  prepareHome(home);
  const env = testEnv(home, 1);
  assert.throws(() => execFileSync('security', ['find-generic-password'], { env, stdio: 'pipe' }), { status: 1 });
  assert.equal(env.HOME, path.join(home, 'home'));
  assert.equal(env.THOUGHTKNOT_VAULT_ROOT, undefined);
});

test('the real releases folder takes only a named ship, unless told otherwise', () => {
  const releasesDir = path.join(os.homedir(), '.thoughtknot', 'plugin-releases');
  assert.throws(() => assertNamed({ releasesDir }), /Name the ship to install/);
  assertNamed({ releasesDir, ship: '1' });
  assertNamed({ releasesDir, unreviewed: true });
  assert.throws(() => assertNamed({ releasesDir, ship: '1', copyNodeModules: true }), /leave out --copy-node-modules/);
});

test('the test copy opens with sample notes, says TEST, and keeps a session of its own', async (t) => {
  const { tmp } = project(t);
  const home = path.join(tmp, 'run');
  prepareHome(home);
  const root = path.resolve(import.meta.dirname, '..', '..', '..');
  const port = 20_000 + (process.pid % 20_000);
  await start(root, home, port);
  try {
    const at = `http://127.0.0.1:${port}`;
    const headers = { 'content-type': 'application/json' };
    const signIn = await fetch(`${at}/api/auth/login`, { method: 'POST', headers, body: '{"secret":"test"}' });
    const cookie = signIn.headers.get('set-cookie').split(';')[0];
    assert.match(cookie, /^tk_sid_test=/);
    const status = await (await fetch(`${at}/api/status`, { headers: { cookie } })).json();
    assert.equal(status.runtime.mode, 'test');
    assert.equal(status.research.collections.topics, 2);
    assert.equal(fs.existsSync(path.join(home, 'adding-sample-notes')), false);
  } finally {
    assert.equal(await stopTest(home), true);
  }
});

test('the test copy has workspaces of its own, for the page and the plugin, and new sample notes start without them', async (t) => {
  const { tmp } = project(t);
  const mac = path.join(tmp, 'mac');
  const home = path.join(mac, '.thoughtknot-test');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(mac, '.gemini'));
  prepareHome(home);
  const root = path.resolve(import.meta.dirname, '..', '..', '..');
  const port = 20_000 + ((process.pid + 7) % 20_000);
  const listed = () => JSON.parse(fs.readFileSync(path.join(home, 'config', 'spaces.json'), 'utf8')).spaces;
  const signedIn = async () => {
    const at = `http://localhost:${port}`;
    const headers = { 'content-type': 'application/json' };
    const res = await fetch(`${at}/api/auth/login`, { method: 'POST', headers, body: '{"secret":"test"}' });
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const { csrf } = await res.json();
    return { at, headers: { ...headers, cookie, 'x-thoughtknot-csrf': csrf } };
  };
  await start(root, home, port);
  t.after(() => stopTest(home));
  const { at, headers } = await signedIn();
  const body = JSON.stringify({ name: 'Client Heron', kind: 'client' });
  assert.equal((await fetch(`${at}/api/host/spaces`, { method: 'POST', headers, body })).status, 201);
  assert.equal(listed().length, 2);

  const plugin = writePlugin(mac, home, root, port);
  const { command, args } = JSON.parse(fs.readFileSync(path.join(plugin, 'mcp_config.json'), 'utf8')).mcpServers[
    'thoughtknot-test'
  ];
  const messages = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } },
    { id: 2, method: 'tools/call', params: { name: 'thoughtknot_search', arguments: { query: 'the' } } },
  ];
  const input = messages.map((one) => `${JSON.stringify({ jsonrpc: '2.0', ...one })}\n`).join('');
  const said = execFileSync(command, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  assert.match(said, /"id":2,"result"/);
  assert.doesNotMatch(said, /"isError":true|Heron/);

  await stopTest(home);
  const [old] = listed();
  const kept = path.join(home, 'kept');
  fs.renameSync(path.join(home, 'vault'), kept);
  const names = [];
  takeWorkspaces(home, (from, name) => {
    names.push(name);
    fs.renameSync(from, path.join(kept, name));
  });
  for (const name of ['spaces', 'spaces.json', 'app.key', 'plugin-connection.json'])
    assert.ok(names.includes(name), name);
  await start(root, home, port);
  assert.equal(listed().length, 1);
  assert.notEqual(listed()[0].code, old.code);
  assert.equal((await fetch(`${at}/app`, { headers: (await signedIn()).headers })).status, 200);

  // Adding the sample notes stopped part-way: the next start begins again, and so do the workspaces.
  await stopTest(home);
  const [half] = listed();
  fs.writeFileSync(path.join(home, 'adding-sample-notes'), '');
  await start(root, home, port);
  assert.equal(listed().length, 1);
  assert.notEqual(listed()[0].code, half.code);
});

test('the plugin for Antigravity runs on the test vault, whatever Antigravity itself is set to', async (t) => {
  const { tmp } = project(t);
  const root = path.resolve(import.meta.dirname, '..', '..', '..');
  const home = path.join(tmp, 'mac');
  const testHome = path.join(home, '.thoughtknot-test');
  fs.mkdirSync(testHome, { recursive: true });
  prepareHome(testHome);
  assert.throws(() => writePlugin(home, testHome, root, 1), /Antigravity is not set up/);
  fs.mkdirSync(path.join(home, '.gemini'));
  const at = writePlugin(home, testHome, root, 1);
  const { mcpServers } = JSON.parse(fs.readFileSync(path.join(at, 'mcp_config.json'), 'utf8'));
  const { command, args } = mcpServers['thoughtknot-test'];
  assert.equal(args.join(' ').includes(fs.readFileSync(path.join(testHome, 'key'), 'utf8')), false);
  const real = path.join(tmp, 'real-vault');
  const ask = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } },
    { id: 2, method: 'tools/list' },
  ];
  const input = ask.map((one) => `${JSON.stringify({ jsonrpc: '2.0', ...one })}\n`).join('');
  const env = { ...process.env, THOUGHTKNOT_VAULT_ROOT: real, THOUGHTKNOT_DEV: '1' };
  const said = execFileSync(command, args, { input, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  assert.match(said, /"tools":\[/);
  assert.equal(fs.existsSync(real), false);
  assert.equal(fs.existsSync(path.join(testHome, 'vault', 'research.sqlite')), true);

  assert.equal(removePlugin(home), true);
  assert.equal(removePlugin(home), false);
  fs.mkdirSync(at);
  fs.writeFileSync(path.join(at, 'plugin.json'), '{"name":"thoughtknot-test"}');
  assert.equal(removePlugin(home), false);
  assert.equal(fs.existsSync(at), true);
  assert.throws(() => writePlugin(home, testHome, root, 1), /was not made by this command/);
});

test('Antigravity follows the version of the page, and --stop takes it out', async (t) => {
  const p = project(t);
  const newer = p.commit({ 'word.txt': 'newer' });
  const home = path.join(p.tmp, 'mac');
  fs.mkdirSync(home);
  // Each version is this folder under its own name.
  const prepare = (_repo, testHome, commit) => {
    const at = path.join(testHome, 'versions', commit);
    if (!fs.existsSync(at)) fs.symlinkSync(path.resolve(import.meta.dirname, '..', '..', '..'), at);
    return at;
  };
  const port = 40_000 + (process.pid % 20_000);
  const run = (...argv) => runTry([...argv, '--no-open'], { home, repo: p.repo, port, prepare });
  await assert.rejects(run('--plugin'), /Antigravity is not set up/);
  assert.equal(fs.existsSync(path.join(home, '.thoughtknot-test')), false, 'nothing was started');
  fs.mkdirSync(path.join(home, '.gemini'));

  try {
    assert.equal((await run(p.first)).plugin, '');
    const { plugin, text } = await run(p.first, '--plugin');
    assert.match(text, /Turn off the daily ThoughtKnot plugin/);
    const runs = () => fs.readFileSync(path.join(plugin, 'mcp_config.json'), 'utf8');
    assert.match(runs(), new RegExp(p.first));
    await run(newer);
    assert.match(runs(), new RegExp(newer));
    const testHome = path.join(home, '.thoughtknot-test');
    await run(newer, '--fresh');
    const kept = fs.readdirSync(testHome).find((name) => name.startsWith('vault-before-'));
    const aside = fs.readdirSync(path.join(testHome, kept, 'other-workspaces'));
    for (const name of ['spaces.json', 'app.key']) assert.ok(aside.includes(name), name);
    assert.match((await run('--stop')).text, /out of Antigravity too/);
    assert.equal(fs.existsSync(plugin), false);
  } finally {
    await run('--stop');
  }
});

test('a second copy runs beside the first, and neither touches the other', async (t) => {
  const p = project(t);
  const newer = p.commit({ 'word.txt': 'newer' });
  const home = path.join(p.tmp, 'mac');
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
  const prepare = (_repo, testHome, commit) => {
    const at = path.join(testHome, 'versions', commit);
    if (!fs.existsSync(at)) fs.symlinkSync(path.resolve(import.meta.dirname, '..', '..', '..'), at);
    return at;
  };
  const port = 18_000 + (process.pid % 1_000) * 2;
  const run = (...argv) => runTry([...argv, '--no-open'], { home, repo: p.repo, port, prepare });
  const [one, two] = ['.thoughtknot-test', '.thoughtknot-test-beside'].map((name) => path.join(home, name));
  const isUp = async (at) => (await fetch(`http://127.0.0.1:${at}/`).catch(() => null))?.ok ?? false;
  const pidOfFirst = () => fs.readFileSync(path.join(one, 'running.pid'), 'utf8');
  try {
    const { text, plugin } = await run(p.first, '--plugin');
    assert.match(text, new RegExp(`App page:    http://127\\.0\\.0\\.1:${port}/app\\n`));
    const settings = () => fs.readFileSync(path.join(plugin, 'mcp_config.json'), 'utf8');
    const before = [pidOfFirst(), settings(), fs.readFileSync(path.join(one, 'key'), 'utf8')];
    const second = await run(newer, '--beside');
    assert.match(second.text, new RegExp(`http://localhost:${port + 1}/`));
    assert.equal(second.vault, path.join(two, 'vault'));
    assert.deepEqual(fs.readdirSync(path.join(one, 'versions')), [p.first]);
    assert.deepEqual([await isUp(port), await isUp(port + 1)], [true, true]);
    assert.notEqual(fs.readFileSync(path.join(two, 'key'), 'utf8'), before[2]);
    await run('--beside', '--stop');
    assert.deepEqual([await isUp(port), await isUp(port + 1)], [true, false]);
    assert.deepEqual([pidOfFirst(), settings()], before.slice(0, 2));
    await run(newer, '--beside');
    await run('--stop');
    assert.deepEqual([await isUp(port), await isUp(port + 1)], [false, true]);
  } finally {
    await run('--beside', '--stop');
    await run('--stop');
  }
});

test('only the named options and one version are accepted', () => {
  assert.deepEqual(
    [shipNumber('ship-1'), shipNumber('Ship 12'), shipNumber('0661da4'), shipNumber('0')],
    ['1', '12', '', ''],
  );
  assert.equal(parseTryArgs(['ship-1', '--fresh']).fresh, true);
  assert.throws(() => parseTryArgs(['--vault', '/x']), /Unknown option/);
  assert.throws(() => parseTryArgs(['a', 'b']), /Unknown option/);
  assert.throws(() => parseTryArgs(['--beside', '--plugin']), /only a page/);
});
