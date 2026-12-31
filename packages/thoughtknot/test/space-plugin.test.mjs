// proves: security_contract, storage_contract
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { runIntake } from '../src/intake.mjs';
import { parseMcpCliArgs } from '../src/mcp-scope.mjs';
import { Refusal } from '../src/schema.mjs';
import { createStudioServer } from '../src/server.mjs';
import {
  findConnection,
  withConnectionOn,
  withJobs,
  withSpaceGiven,
  withSpaceTaken,
  withoutConnection,
} from '../src/space-access.mjs';
import { appPlaces, readPluginSecret } from '../src/space-keys.mjs';
import { listPath, requireSpaceList, runAlone } from '../src/space-list.mjs';
import { createPluginHandler } from '../src/space-plugin.mjs';
import { askingBeforeSaves } from '../src/space-recheck.mjs';
import { createSpaceRouter } from '../src/space-router.mjs';
import { changeAccess, createSpace } from '../src/spaces.mjs';

const KEY = crypto.randomBytes(32).toString('hex');
const PROGRAM = path.join(import.meta.dirname, '..', 'src', 'mcp-server.mjs');
const FROM_INSTALL = ['--plugin'];

/** One home folder with the web app and plugins in it. */
function makeHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-plugin-'));
  const vaultRoot = path.join(home, 'vault');
  const env = { THOUGHTKNOT_CONFIG_DIR: path.join(home, 'config') };
  const app = appPlaces({ homeDir: home, env, platform: 'linux' });
  const closers = [];
  t.after(async () => {
    for (const close of closers.reverse()) await close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const web = async ({ isOn }) => {
    const spaces = isOn ? app : null;
    const made = createStudioServer({ vaultRoot, configDir: app.configDir, researchKeyHex: KEY, dbPollMs: 0, spaces });
    made.server.listen(0, '127.0.0.1');
    await once(made.server, 'listening');
    let isStopped = false;
    const stop = async () => {
      if (isStopped) return;
      isStopped = true;
      made.server.close();
      await once(made.server, 'close');
    };
    closers.push(stop);
    return { ...made, stop };
  };
  /** Starts a plugin as `mcp-server.mjs` does, and says hello. */
  const plugin = async (flags = FROM_INSTALL, more = {}) => {
    const scope = parseMcpCliArgs(flags);
    const known = { app, scope, researchKeyHex: KEY, lookEveryMs: 20, configPath: path.join(home, 'none.json') };
    const { handleRequest, close } = createPluginHandler({ ...known, vaultRoot: null, ...more });
    closers.push(close);
    const ask = (method, params = {}) => handleRequest({ jsonrpc: '2.0', id: 1, method, params });
    const call = async (name, args = {}) => {
      const { result, error } = await ask('tools/call', { name, arguments: args });
      const text = error?.message ?? result.content.map((part) => part.text).join('\n');
      return { isError: Boolean(error) || result.isError === true, text, all: JSON.stringify(result) };
    };
    const names = async () => (await ask('tools/list')).result.tools.map((tool) => tool.name);
    await ask('initialize', { clientInfo: { name: 'antigravity' } });
    return { ask, call, names, close };
  };
  return { home, app, vaultRoot, web, plugin };
}

const lineOf = (app, kind) => requireSpaceList(app).connections.find((one) => one.kind === kind);
const change = (app, fn) => changeAccess(app, fn);
const save = (store, title) =>
  store.save({ zone: 'research', collection: 'items', id: `n-${title}`, record: { title, topic: 'workspace-main' } });
/** Finance has to be asked for from then on (#3584), until the "Ask me" cards ask at the update (step 6). */
const allowFinance = (app) => {
  for (const kind of ['plugin', 'open']) {
    const { id } = lineOf(app, kind);
    change(app, (list) => withJobs(list, id, { finance: 'yes' }));
  }
};
async function until(check, what) {
  for (let tries = 0; tries < 200; tries += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(what);
}

test('at the update nothing changes for the plugin, also when it was running already', async (t) => {
  const { app, vaultRoot, web, plugin } = makeHome(t);
  const before = await web({ isOn: false });
  save(before.store, 'pelican');
  await before.stop();
  const running = await plugin(FROM_INSTALL, { vaultRoot });
  const asked = [
    ['initialize', { clientInfo: { name: 'antigravity' } }],
    ['ping'],
    ['tools/list'],
    ['resources/list'],
    ['resources/read', { uri: 'ui://nothing' }],
    ['nothing/such'],
    ['tools/call', { name: 'thoughtknot_search', arguments: { query: 'pelican' } }],
    ['tools/call', { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'n-pelican' } }],
    ['tools/call', { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'n-none' } }],
    ['tools/call', { name: 'thoughtknot_list_types' }],
  ];
  const answers = async ({ ask }) => {
    const all = [];
    for (const [method, params] of asked) all.push(await ask(method, params));
    return all;
  };
  const old = await answers(running);
  assert.match(JSON.stringify(old[6]), /n-pelican/);

  const { store } = await web({ isOn: true });
  createSpace({ ...app, name: 'Client A', kind: 'client' });
  allowFinance(app);
  assert.deepEqual(await answers(running), old, 'the one that was running');
  assert.deepEqual(await answers(await plugin()), old, 'one from the install');
  assert.deepEqual(await answers(await plugin([])), old, 'one that shows no secret');

  const saved = await running.call('thoughtknot_propose_note', { name: 'Heron', topic: 'workspace-main' });
  assert.equal(saved.isError, false, saved.text);
  assert.ok(store.list('research', 'items').some((one) => one.name === 'Heron'));
});

test('with a second workspace the plugin has to say which one, and is told that its tools changed', async (t) => {
  const { app, web, plugin } = makeHome(t);
  const { store, spaces } = await web({ isOn: true });
  save(store, 'pelican');
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  createSpace({ ...app, name: 'Client B', kind: 'client' });
  await spaces.run(code, (parts) => save(parts.store, 'heron'));
  let told = 0;
  const { call, names } = await plugin(FROM_INSTALL, { onToolsChanged: () => (told += 1) });
  assert.ok((await names()).includes('thoughtknot_search'));
  const { id } = lineOf(app, 'plugin');
  assert.equal(told, 0);
  change(app, (list) => withSpaceGiven(list, id, code));
  await until(() => told === 1, 'it was not told');

  assert.equal((await call('thoughtknot_search', { query: 'heron' })).isError, true, 'an older name');
  const { text } = await call('thoughtknot_workspaces');
  assert.ok(text.includes(`Client A: ${code}`) && text.includes('My notes: '));
  assert.doesNotMatch(text, /Client B/);
  const inFirst = { in: spaces.firstCode };
  assert.match((await call('thoughtknot_search_in', { in: code, query: 'heron' })).all, /n-heron/);
  assert.doesNotMatch((await call('thoughtknot_search_in', { in: code, query: 'pelican' })).all, /n-pelican/);
  assert.doesNotMatch((await call('thoughtknot_search_in', { ...inFirst, query: 'heron' })).all, /n-heron/);
  const note = { name: 'Ibis', topic: 'workspace-main' };
  assert.match((await call('thoughtknot_propose_note_in', { in: code, ...note })).text, /^Saved in Client A\./);
  assert.match((await call('thoughtknot_propose_note_in', { ...inFirst, ...note })).text, /^Saved in My notes\./);

  change(app, (list) => withSpaceTaken(list, id, code));
  assert.equal((await call('thoughtknot_search_in', { in: code, query: 'heron' })).isError, true);
  assert.match((await call('thoughtknot_search', { query: 'pelican' })).all, /n-pelican/);
  await until(() => told === 2, 'it was not told');
});

test('a plugin that waits hears of a second workspace, also when there was no list at its start', async (t) => {
  const { app, vaultRoot, web, plugin } = makeHome(t);
  await (await web({ isOn: false })).stop();
  let told = 0;
  const { names } = await plugin(FROM_INSTALL, { vaultRoot, onToolsChanged: () => (told += 1) });
  assert.ok((await names()).includes('thoughtknot_search'));
  await web({ isOn: true });
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  change(app, (list) => withSpaceGiven(list, lineOf(app, 'plugin').id, code));
  await until(() => told > 0, 'it was not told');
});

test('files that wait in the inbox stay there when the workspace is taken back', async (t) => {
  const { vaultRoot, web } = makeHome(t);
  const { store } = await web({ isOn: true });
  const inbox = path.join(vaultRoot, 'research', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  for (const name of ['one.md', 'two.md']) fs.writeFileSync(path.join(inbox, name), `# ${name}\n`);
  const stop = () => {
    throw new Refusal('forbidden', 'It was taken back.');
  };
  await assert.rejects(
    askingBeforeSaves(stop, () => runIntake(store)),
    { code: 'forbidden' },
  );
  assert.deepEqual(fs.readdirSync(inbox).sort(), ['one.md', 'two.md']);
  assert.equal((await runIntake(store)).ingested, 2);
});

test('without its secret, its list or the right folder the plugin gets nothing', async (t) => {
  const { home, app, vaultRoot, web, plugin } = makeHome(t);
  const { store } = await web({ isOn: true });
  save(store, 'pelican');
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const plugged = await plugin();
  const hasNothing = async ({ ask, call }) => {
    assert.equal((await call('thoughtknot_get', { collection: 'items', id: 'n-pelican' })).isError, true);
    const page = await ask('resources/read', { uri: 'ui://thoughtknot' });
    assert.ok(page.error, 'the page has the pass of the window in it');
    return true;
  };
  const get = ({ call }) => call('thoughtknot_get', { collection: 'items', id: 'n-pelican' });
  assert.equal((await get(plugged)).isError, false);

  assert.equal((await get(await plugin(['--vault', vaultRoot]))).isError, false, 'the folder it was given');
  await hasNothing(await plugin(['--vault', path.join(home, 'other')]));
  await hasNothing(await plugin(['--vault', path.join(app.spacesRoot, code)]));

  // Turned off for others, which the plugin from the install doesn't notice.
  const open = await plugin([]);
  change(app, (list) => withConnectionOn(list, lineOf(app, 'open').id, false));
  await hasNothing(open);
  assert.equal((await get(plugged)).isError, false);

  const secretFile = path.join(app.configDir, 'plugin-connection.json');
  const secret = fs.readFileSync(secretFile);
  assert.equal(fs.statSync(secretFile).mode & 0o777, 0o600);
  change(app, (list) => withConnectionOn(list, lineOf(app, 'open').id, true));
  fs.rmSync(secretFile);
  await hasNothing(plugged);
  fs.writeFileSync(secretFile, secret);
  assert.equal((await get(plugged)).isError, false);

  const list = fs.readFileSync(listPath(app.configDir));
  fs.rmSync(listPath(app.configDir));
  await hasNothing(plugged);
  await hasNothing(await plugin(FROM_INSTALL, { vaultRoot }));
  fs.writeFileSync(listPath(app.configDir), list);
  change(app, (now) => withoutConnection(now, lineOf(app, 'plugin').id));
  await hasNothing(plugged);
});

test('the developer copy never opens notes that are in a list', async (t) => {
  const { home, app, vaultRoot, web, plugin } = makeHome(t);
  const { stop } = await web({ isOn: true });
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  await stop();
  const dev = (root) => plugin(FROM_INSTALL, { devMode: true, vaultRoot: root });
  for (const root of [vaultRoot, path.join(app.spacesRoot, code), app.spacesRoot]) {
    await assert.rejects(dev(root), { code: 'forbidden' });
  }
  // Also when nothing but the notes themselves says so.
  const elsewhere = path.join(home, 'copied');
  fs.cpSync(vaultRoot, elsewhere, { recursive: true });
  await assert.rejects(dev(elsewhere), { code: 'forbidden' });
  await dev(path.join(home, 'own'));
});

test('the plugin lets go of a workspace that something else needs alone', async (t) => {
  const { app, web, plugin } = makeHome(t);
  const { store, stop, spaces } = await web({ isOn: true });
  save(store, 'pelican');
  const { firstCode } = spaces;
  await stop();
  const { call } = await plugin();
  const get = () => call('thoughtknot_get', { collection: 'items', id: 'n-pelican' });
  assert.equal((await get()).isError, false);
  await runAlone(app, firstCode, { during: 'restoring', waitMs: 3000 }, async () => {
    assert.equal((await get()).isError, true, 'it is not opened in between');
  });
  assert.equal((await get()).isError, false);
});

test("the window's pass works through the door, and for the plugin only", async (t) => {
  const { app, web, plugin } = makeHome(t);
  await web({ isOn: true });
  const { ask, call } = await plugin();
  const { resources } = (await ask('resources/list')).result;
  const page = (await ask('resources/read', { uri: resources[0].uri })).result.contents[0].text;
  const pass = windowPass(app.configDir);
  assert.ok(page.includes(pass));
  assert.equal((await call('thoughtknot_app_snapshot')).isError, true);
  assert.equal((await call('thoughtknot_app_snapshot', { window_pass: pass })).isError, false);
});

test('a save is stopped when the workspace was taken back while the tool was waiting', async (t) => {
  const { app, web } = makeHome(t);
  const { coordinator, spaces } = await web({ isOn: true });
  const { id } = lineOf(app, 'plugin');
  let isTaken = false;
  const handle = createSpaceRouter({
    readList: () => spaces.list(),
    nameOf: () => 'My notes',
    run: (_entry, fn) =>
      fn({
        canLeaveOut: ['finance'],
        async handleRequest(msg) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (isTaken) change(app, (list) => withJobs(list, id, { finance: 'yes', write: 'no' }));
          coordinator.researchDb.writeImmediate(() => {});
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'saved' }] } };
        },
      }),
  });
  const params = { name: 'thoughtknot_propose_note', arguments: { name: 'x' } };
  const secret = readPluginSecret(app.configDir);
  assert.equal(findConnection(spaces.list(), secret).id, id);
  const send = async () => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, { secret })).result;
  assert.equal((await send()).content[0].text, 'saved');
  isTaken = true;
  assert.equal((await send()).isError, true);
  coordinator.researchDb.writeImmediate(() => {});
});

test('the installed program finds the list and its secret by itself', async (t) => {
  const { home, app, vaultRoot, web } = makeHome(t);
  const { store } = await web({ isOn: true });
  save(store, 'pelican');
  const { id } = lineOf(app, 'open');
  change(app, (list) => withConnectionOn(list, id, false));
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    THOUGHTKNOT_CONFIG_DIR: app.configDir,
    THOUGHTKNOT_VAULT_ROOT: vaultRoot,
    THOUGHTKNOT_RESEARCH_KEY: KEY,
    THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
  };
  const answerOf = async (flags) => {
    const child = spawn(process.execPath, [PROGRAM, ...flags], { env, stdio: ['pipe', 'pipe', 'inherit'] });
    const params = { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'n-pelican' } };
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params })}\n`);
    const [line] = await once(readline.createInterface({ input: child.stdout }), 'line');
    child.stdin.end();
    await once(child, 'exit');
    return JSON.parse(line).result;
  };
  assert.notEqual((await answerOf(FROM_INSTALL)).isError, true);
  assert.equal((await answerOf([])).isError, true, 'without the flag it shows no secret');
});
