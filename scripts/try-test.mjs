#!/usr/bin/env node
// Opens a chosen version of `main` as a test copy, with sample notes (#3423).
// Everything it writes is in ~/.thoughtknot-test: its own vault, settings, key and copies of the code. The app runs with
// that folder as its home, so no setting on this computer can point it at the real vault.
//   npm run try -- ship-1        the version of Ship 1, the same one that PROD gets
//   npm run try                  the newest version of main
//   npm run try -- <version>     another version of main
//   npm run try -- --fresh       new sample notes; the notes from before are kept beside them
//   npm run try -- --plugin      also show it in the Antigravity app, as "ThoughtKnot TEST" (#3423)
//   npm run try -- --stop        stop the test copy, and take it out of the Antigravity app
//   npm run try -- ship-2 --beside   a second copy next to the first, which keeps running. All it writes is in
//                                ~/.thoughtknot-test-beside. Stop it with --beside --stop
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportCommit } from './plugin-formats.mjs';
import { findShip, shipNumber } from './ships.mjs';

const REPO = path.resolve(import.meta.dirname, '..');
const SERVE = path.join(import.meta.dirname, 'try-test-serve.mjs');
const KEEP_VERSIONS = 3;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const git = (repo, args) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function parseTryArgs(argv) {
  const opts = { version: '', fresh: false, plugin: false, beside: false, stop: false, open: true };
  for (const arg of argv) {
    if (arg === '--fresh') opts.fresh = true;
    else if (arg === '--plugin') opts.plugin = true;
    else if (arg === '--beside') opts.beside = true;
    else if (arg === '--stop') opts.stop = true;
    else if (arg === '--no-open') opts.open = false;
    else if (arg.startsWith('-') || opts.version) throw new Error(`Unknown option: ${arg}`);
    else opts.version = arg;
  }
  if (opts.beside && opts.plugin)
    throw new Error('Antigravity has room for one test copy, so --beside is only a page.');
  return opts;
}

/** The full id of a ship's version, or of another one. It has to be on `main`, because a test copy runs the code it is given. */
export function findVersion(repo, version) {
  if (shipNumber(version)) return findShip(repo, version).commit;
  git(repo, ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
  if (!version) return git(repo, ['rev-parse', 'origin/main']);
  let commit;
  try {
    commit = git(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${version}^{commit}`]);
    git(repo, ['merge-base', '--is-ancestor', commit, 'origin/main']);
  } catch {
    throw new Error(`"${version}" is not a ship or a version of main.`);
  }
  return commit;
}

/** Makes the test folder, and refuses one that is, or holds, a link to somewhere else. */
export function prepareHome(testHome) {
  fs.mkdirSync(testHome, { recursive: true, mode: 0o700 });
  for (const name of ['', 'vault', 'config', 'home', 'bin', 'key', 'versions']) {
    const at = path.join(testHome, name);
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`${at} is a link to another place, so the test copy will not use it.`);
    }
  }
  for (const name of ['config', 'home', 'bin', 'versions'])
    fs.mkdirSync(path.join(testHome, name), { recursive: true });
  const key = path.join(testHome, 'key');
  if (!fs.existsSync(key)) fs.writeFileSync(key, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  // Stands in for the Mac's own command, so the test copy cannot read or change a key in the Keychain.
  fs.writeFileSync(path.join(testHome, 'bin', 'security'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
}

/** A version from before this command would sign Roger out of the real app, and would not say TEST. */
export function assertKnowsTest(dir) {
  const guards = path.join(dir, 'packages/thoughtknot/src/http-guards.mjs');
  if (!fs.readFileSync(guards, 'utf8').includes('tk_sid_test')) {
    throw new Error('This version is from before the test copy, so it cannot be opened as one.');
  }
}

/** All that the app gets from here, so a vault, key or address set in this Terminal does not reach it. */
export function testEnv(testHome, port) {
  return {
    PATH: `${path.join(testHome, 'bin')}:${process.env.PATH}`,
    LANG: process.env.LANG || 'en_AU.UTF-8',
    HOME: path.join(testHome, 'home'),
    // The page and the plugin have to find the same workspaces.
    THOUGHTKNOT_CONFIG_DIR: path.join(testHome, 'config'),
    THOUGHTKNOT_TEST_COPY: '1',
    THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
    THOUGHTKNOT_PORT: String(port),
  };
}

/** Calls `take` with each file and folder of the workspaces (#3553) that is in the settings folder of the test copy. */
export function takeWorkspaces(testHome, take) {
  const config = path.join(testHome, 'config');
  const names = fs.existsSync(config) ? fs.readdirSync(config) : [];
  for (const name of names)
    if (/^(?:space|app-key|app\.key|plugin-connection)/.test(name)) take(path.join(config, name), name);
}

/** Antigravity shows every plugin in this folder: https://antigravity.google/docs/plugins/ */
const pluginAt = (home) => path.join(home, '.gemini', 'config', 'plugins', 'thoughtknot-test');

/** Whether the test plugin is in Antigravity. Anything else with its name is not ours. */
function hasPlugin(home) {
  const at = pluginAt(home);
  const file = path.join(at, 'plugin.json');
  const isFolder = Boolean(fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory());
  return isFolder && fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('try-test.mjs');
}

function assertCanAddPlugin(home) {
  if (!fs.existsSync(path.join(home, '.gemini'))) throw new Error('Antigravity is not set up on this computer.');
  const at = pluginAt(home);
  if (fs.lstatSync(at, { throwIfNoEntry: false }) && !hasPlugin(home)) {
    throw new Error(`${at} was not made by this command, so it was left as it is.`);
  }
}

/** Puts this version in Antigravity, on the test vault. It gets nothing from the settings that Antigravity runs with. */
export function writePlugin(home, testHome, versionDir, port) {
  assertCanAddPlugin(home);
  const at = pluginAt(home);
  fs.mkdirSync(at, { recursive: true });
  const env = { ...testEnv(testHome, port), THOUGHTKNOT_VAULT_ROOT: path.join(testHome, 'vault') };
  const start = 'key=$(cat "$1") && shift && exec /usr/bin/env -i "THOUGHTKNOT_RESEARCH_KEY=$key" "$@"';
  const args = [
    ...['-c', start, '_', path.join(testHome, 'key')],
    ...Object.entries(env).map(([name, value]) => `${name}=${value}`),
    ...[process.execPath, path.join(versionDir, 'packages/thoughtknot/src/mcp-server.mjs'), '--plugin'],
  ];
  const plugin = {
    name: 'thoughtknot-test',
    displayName: 'ThoughtKnot TEST',
    version: JSON.parse(fs.readFileSync(path.join(versionDir, 'packages/thoughtknot/package.json'), 'utf8')).version,
    description: 'TEST copy of ThoughtKnot with sample notes, never the real vault. Made by scripts/try-test.mjs.',
  };
  const save = (name, data) => fs.writeFileSync(path.join(at, name), `${JSON.stringify(data, null, 2)}\n`);
  // The one that says whose folder this is comes first, so that a run that is cut off can be done again.
  save('plugin.json', plugin);
  save('mcp_config.json', { mcpServers: { 'thoughtknot-test': { command: '/bin/sh', args } } });
  return at;
}

export function removePlugin(home) {
  const isThere = hasPlugin(home);
  if (isThere) fs.rmSync(pluginAt(home), { recursive: true });
  return isThere;
}

function prepareVersion(repo, testHome, commit) {
  const versions = path.join(testHome, 'versions');
  const dir = path.join(versions, commit.slice(0, 12));
  if (!fs.existsSync(dir)) {
    const part = `${dir}.part`;
    fs.rmSync(part, { recursive: true, force: true });
    exportCommit(repo, commit, part);
    assertKnowsTest(part);
    execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: part, stdio: 'inherit' });
    const { version } = JSON.parse(fs.readFileSync(path.join(part, 'packages/thoughtknot/package.json'), 'utf8'));
    fs.writeFileSync(path.join(part, 'release.json'), JSON.stringify({ version, commit, tag: 'test copy' }));
    fs.renameSync(part, dir);
  }
  const now = new Date();
  fs.utimesSync(dir, now, now);
  const old = fs
    .readdirSync(versions)
    .map((name) => path.join(versions, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .slice(KEEP_VERSIONS);
  for (const at of old) fs.rmSync(at, { recursive: true, force: true });
  return dir;
}

/** The app says which ship it is. The same version may have been opened before by its commit, or under another number. */
function nameShip(versionDir, number) {
  const file = path.join(versionDir, 'release.json');
  if (!number || !fs.existsSync(file)) return;
  const release = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...release, ship: Number(number) }));
}

/** Stops the test copy that is running, if any. The number in the file may belong to another program by now. */
export async function stopTest(testHome) {
  const file = path.join(testHome, 'running.pid');
  const pid = Number(fs.existsSync(file) && fs.readFileSync(file, 'utf8'));
  const isOurs = () => {
    try {
      const command = execFileSync('ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
      return command.includes('try-test-serve.mjs') && command.includes(`${testHome} `);
    } catch {
      return false;
    }
  };
  const wasRunning = pid > 0 && isOurs();
  if (wasRunning) {
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 100 && isOurs(); i += 1) await pause(100);
    if (isOurs()) throw new Error(`The test copy (process ${pid}) did not stop.`);
  }
  fs.rmSync(file, { force: true });
  return wasRunning;
}

/** Starts the version, and waits until its own page answers. */
export async function start(versionDir, testHome, port) {
  const log = path.join(testHome, 'server.log');
  const out = fs.openSync(log, 'w', 0o600);
  const child = spawn(process.execPath, [SERVE, versionDir, testHome, String(port)], {
    cwd: testHome,
    env: testEnv(testHome, port),
    detached: true,
    stdio: ['ignore', out, out],
  });
  fs.closeSync(out);
  let ended = false;
  child.on('exit', () => (ended = true));
  child.on('error', () => (ended = true));
  fs.writeFileSync(path.join(testHome, 'running.pid'), String(child.pid ?? ''));
  for (let i = 0; i < 300 && !ended; i += 1) {
    // Its own words, because another program could be what answers on this port.
    if (fs.readFileSync(log, 'utf8').includes('TEST copy ready')) {
      child.unref();
      return;
    }
    await pause(100);
  }
  await stopTest(testHome);
  const said = fs.readFileSync(log, 'utf8');
  const why = /newer ThoughtKnot|schema_too_new/.test(said)
    ? 'A newer version has already updated the test notes. Add --fresh to start with new sample notes.'
    : /EADDRINUSE/.test(said)
      ? `Another program uses port ${port}.`
      : `Details are in ${log}.`;
  throw new Error(`The test copy did not start. ${why}`);
}

export async function runTry(argv, given = {}) {
  const { home = os.homedir(), repo = REPO, prepare = prepareVersion } = given;
  const opts = parseTryArgs(argv);
  const userHome = fs.realpathSync(home);
  const testHome = path.join(userHome, opts.beside ? '.thoughtknot-test-beside' : '.thoughtknot-test');
  const port = (given.port ?? 8788) + (opts.beside ? 1 : 0);
  const stopWith = `npm run try -- ${opts.beside ? '--beside ' : ''}--stop`;
  if (opts.stop) {
    const stopped = await stopTest(testHome);
    if (opts.beside)
      return { stopped, text: `🟠 TEST: the second copy ${stopped ? 'has stopped' : 'was not running'}.` };
    const text = stopped ? '🟠 TEST has stopped. Your test notes are kept.' : '🟠 TEST was not running.';
    const wasPlugin = removePlugin(userHome);
    return {
      stopped,
      text: wasPlugin
        ? `${text}\nIt is out of Antigravity too. Turn the daily ThoughtKnot plugin on again, and restart Antigravity.`
        : text,
    };
  }
  if (opts.plugin) assertCanAddPlugin(userHome);
  const commit = findVersion(repo, opts.version);
  prepareHome(testHome);
  const versionDir = prepare(repo, testHome, commit);
  nameShip(versionDir, shipNumber(opts.version));
  await stopTest(testHome);
  const vault = path.join(testHome, 'vault');
  let kept = '';
  if (opts.fresh && fs.existsSync(vault)) {
    kept = `${vault}-before-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.renameSync(vault, kept);
    // The other workspaces belong with the notes from before, and so does the list that names them.
    takeWorkspaces(testHome, (from, name) => {
      const to = path.join(kept, 'other-workspaces');
      fs.mkdirSync(to, { recursive: true, mode: 0o700 });
      fs.renameSync(from, path.join(to, name));
    });
  }
  await start(versionDir, testHome, port);
  // One that is there already moves along, so that the page and Antigravity always run the same version.
  const plugin =
    opts.plugin || (!opts.beside && hasPlugin(userHome)) ? writePlugin(userHome, testHome, versionDir, port) : '';
  // A browser shares its sign-in between the ports of one name, so the second copy has a name of its own. It can also have
  // been told by the real app to open "localhost" only with a certificate, which a test copy has not.
  const url = `http://${opts.beside ? 'localhost' : '127.0.0.1'}:${port}/`;
  if (opts.open && process.platform === 'darwin') execFileSync('open', [url]);
  const text = [
    `🟠 TEST is running version ${commit.slice(0, 9)}.`,
    `Page:        ${url}`,
    `App page:    ${url}app`,
    '             For the sample notes there: press the pencil, then "All Notes & Containers".',
    'Access code: test',
    `Writes to:   ${vault} (sample notes, never your real vault)`,
    ...(kept ? [`Notes from before: ${kept}`] : []),
    ...(plugin
      ? [
          'Antigravity: 1. Turn off the daily ThoughtKnot plugin, or an assistant could write to your real vault.',
          '             2. Restart Antigravity, and use "ThoughtKnot TEST" (the same sample notes).',
        ]
      : []),
    ...(opts.beside ? ['The first test copy was left alone.'] : []),
    `Stop it with: ${stopWith}`,
  ].join('\n');
  return { commit, url, vault, kept, plugin, text };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(`\n${(await runTry(process.argv.slice(2))).text}`);
  } catch (err) {
    console.error(`\n🟠 TEST: ${err.message}`);
    process.exitCode = 1;
  }
}
