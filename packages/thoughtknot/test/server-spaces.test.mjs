// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { Refusal } from '../src/schema.mjs';
import { SPACE_ROUTE } from '../src/server-spaces.mjs';
import { NEW_SPACE_TOOLS, NOT_IN_NEW_SPACES } from '../src/space-bundle.mjs';
import { createStudioServer } from '../src/server.mjs';
import { FileAppKey, readSpaceKey } from '../src/space-keys.mjs';
import { backUpSpaces, wasOpened } from '../src/space-backup.mjs';
import { changeSpaceState, listPath, requireSpaceList, runAlone } from '../src/space-list.mjs';
import { CODE_KEY, LIST_SEEN_KEY, spacePaths } from '../src/space-files.mjs';
import { deriveSubkeys } from '../src/key-ring.mjs';
import { openEncryptedSqlite } from '../src/sqlite-engine.mjs';
import { applyMigrations, listMigrations } from '../src/sqlite-migrations.mjs';
import { tryAlone } from '../src/space-locks.mjs';
import { withLevelsOf } from '../src/space-access.mjs';
import { changeAccess, createSpace, openSpace } from '../src/spaces.mjs';

const KEY = crypto.randomBytes(32).toString('hex');
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const SRC = path.join(WEB, '..', 'src');
const ACCESS_CODE = crypto.randomUUID();

/** Starts the web app on a free port and signs in. */
async function start(t, { isOn = true, home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-wall-')) } = {}) {
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  const made = createStudioServer({
    vaultRoot: path.join(home, 'vault'),
    configDir,
    researchKeyHex: KEY,
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: isOn ? app : null,
  });
  const { server, spaces } = made;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let isStopped = false;
  const stop = async () => {
    if (isStopped) return;
    isStopped = true;
    server.close();
    await once(server, 'close');
  };
  t.after(async () => {
    await stop();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  let cookie = '';
  const ask = async (url, { method = 'GET', body, raw, csrf = '' } = {}) => {
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: raw ?? (body && JSON.stringify(body)),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // A page, not an answer of the API.
    }
    return { status: res.status, text, json, headers: res.headers };
  };
  const signedIn = await ask('/api/auth/login', { method: 'POST', body: { secret: ACCESS_CODE } });
  cookie = signedIn.headers.get('set-cookie').split(';')[0];
  /** One workspace as its page sees it: its address and its own token. */
  const page = async (code) => {
    const { csrf } = (await ask(`/s/${code}/api/status`)).json;
    const at = (url, options = {}) => ask(`/s/${code}${url}`, { csrf, ...options });
    const write = (title) =>
      at('/api/core/research/nodes', {
        method: 'POST',
        body: { role: 'element', kind: 'note', topic: 'workspace-main', title },
      });
    const tool = (name, args = {}) => at('/api/thoughtknot/rpc', { method: 'POST', body: { name, arguments: args } });
    return { code, csrf, at, write, tool };
  };
  /** Live updates of one workspace, as they come in. */
  const listen = (code, by = '') =>
    new Promise((resolve) => {
      const seen = { text: '', isEnded: false };
      const req = http.get(`${base}/s/${code}/api/events${by && `?by=${by}`}`, { headers: { cookie } }, (res) => {
        res.on('data', (part) => {
          seen.text += part;
          resolve(seen);
        });
        res.on('close', () => (seen.isEnded = true));
      });
      req.on('error', () => (seen.isEnded = true));
      seen.close = () => req.destroy();
    });
  return { ...made, app, home, ask, page, listen, stop, appCsrf: signedIn.json.csrf, first: spaces?.firstCode };
}

async function until(check, what) {
  for (let left = 250; left > 0; left -= 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(what);
}

test('while it is switched off, the app is as before and knows no workspace address', async (t) => {
  const { ask, appCsrf, app } = await start(t, { isOn: false });
  assert.equal((await ask('/s/abcdefghijkl/api/status')).status, 404);
  const saved = await ask('/api/core/research/nodes', {
    method: 'POST',
    csrf: appCsrf,
    body: { role: 'element', kind: 'note', topic: 'workspace-main', title: 'As before' },
  });
  assert.equal(saved.status, 201);
  assert.equal(fs.existsSync(listPath(app.configDir)), false);
  assert.equal(fs.existsSync(app.spacesRoot), false);
});

test('what is written in one workspace is in no answer of another', async (t) => {
  const { app, page, first } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  const pages = [
    [await page(first), 'mangofirst'],
    [a, 'mangoalpha'],
    [b, 'mangobravo'],
  ];
  const ids = new Map();
  for (const [here, word] of pages) {
    const saved = await here.write(`Secret ${word}`);
    assert.equal(saved.status, 201, saved.text);
    ids.set(word, saved.json.node.id);
  }
  for (const [here, own] of pages) {
    const others = pages.map(([, word]) => word).filter((word) => word !== own);
    const answers = [
      await here.at('/api/status'),
      await here.at('/api/core/research/nodes'),
      await here.at('/api/core/research/search?q=mango'),
      await here.at('/api/zones/research/search?q=mango'),
      await here.at('/api/core/research/revisions'),
      await here.at('/api/host/confirms'),
      await here.tool('thoughtknot_app_snapshot'),
      await here.tool('thoughtknot_search', { query: 'mango' }),
      await here.tool('thoughtknot_core_query', { where: [] }),
      ...(await Promise.all(others.map((word) => here.at(`/api/core/research/nodes/${ids.get(word)}`)))),
    ];
    for (const { text } of answers) for (const word of others) assert.equal(text.includes(word), false, text);
    const finds = answers.filter(({ text }) => text.includes(own)).length;
    assert.ok(finds >= 5, `only ${finds} answers had its own note, so this test looks in the wrong place`);
    for (const word of others) {
      assert.equal((await here.at(`/api/core/research/nodes/${ids.get(word)}`)).status, 404);
    }
  }
});

test("a page's token works in its own workspace only", async (t) => {
  const { app, ask, page, first, appCsrf } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const own = await page(first);
  const body = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Wrong place' };
  for (const [code, csrf] of [
    [a.code, own.csrf],
    [a.code, appCsrf],
    [first, a.csrf],
    [first, appCsrf],
  ]) {
    const res = await ask(`/s/${code}/api/core/research/nodes`, { method: 'POST', csrf, body });
    assert.equal(res.status, 403);
  }
  assert.equal((await a.write('Right place')).status, 201);
});

test('a request that names no workspace is refused, and a wrong code gives one answer', async (t) => {
  const { ask, appCsrf } = await start(t);
  for (const url of ['/api/core/research/nodes', '/api/zones/research/collections/topics', '/api/events']) {
    const res = await ask(url, { csrf: appCsrf });
    assert.deepEqual([res.status, res.json.code], [409, 'reload'], url);
  }
  const lost = [];
  for (const code of ['abcdefghijkl', 'UPPERCASE', 'x', '..%2Fvault', '']) {
    lost.push((await ask(`/s/${code}/api/core/research/nodes`)).text);
  }
  assert.equal(new Set(lost).size, 1, lost.join('\n'));
  for (const url of [
    '/s/abcdefghijkl/api/host/settings',
    '/s/abcdefghijkl/styles.css',
    '/s/abcdefghijkl/mcp/external',
  ]) {
    assert.equal((await ask(url)).status, 404, url);
  }
});

test('without a sign-in every code gives the same answer, and the page is the same', async (t) => {
  const { app, first, server } = await start(t);
  const a = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const get = async (url) => {
    const res = await fetch(`http://localhost:${server.address().port}${url}`);
    return `${res.status} ${await res.text()}`;
  };
  const codes = [first, a.code, 'abcdefghijkl'];
  const api = await Promise.all(codes.map((code) => get(`/s/${code}/api/core/research/nodes`)));
  assert.equal(new Set(api).size, 1);
  assert.match(api[0], /^403/);
  const pages = await Promise.all(codes.map((code) => get(`/s/${code}/app`)));
  assert.equal(new Set(pages).size, 1);
  assert.match(pages[0], /^200/);
});

test('live updates reach only windows on the same workspace', async (t) => {
  const { app, page, listen, first } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const [inA, inFirst] = [await listen(a.code), await listen(first)];
  const record = { name: 'Only here' };
  const saved = await a.at('/api/zones/research/collections/topics/only-here', { method: 'PUT', body: record });
  assert.equal(saved.status, 200, saved.text);
  await until(() => inA.text.includes('only-here'), 'no live update came');
  const own = await page(first);
  await own.at('/api/zones/research/collections/topics/in-first', { method: 'PUT', body: record });
  await until(() => inFirst.text.includes('in-first'), 'no live update came');
  assert.equal(inFirst.text.includes('only-here'), false);
  assert.equal(inA.text.includes('in-first'), false);
});

test('live updates end with the sign-in, and when the first workspace is archived', async (t) => {
  const { app, ask, page, listen, first, appCsrf, spaces } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const inFirst = await listen(first);
  changeSpaceState(app, first, { from: 'ready', to: 'archived' });
  spaces.look();
  await until(() => inFirst.isEnded, 'the first one was still told');
  const inA = await listen(a.code);
  await ask('/api/auth/logout', { method: 'POST', csrf: appCsrf });
  await until(() => inA.isEnded, 'it was still told after signing out');
});

test('an older format is updated for the browser only, once for all that ask', async (t) => {
  const { app, page, spaces } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const root = path.join(app.spacesRoot, code);
  const { research: dbPath } = spacePaths(root);
  for (const end of ['', '-wal', '-shm']) fs.rmSync(dbPath + end, { force: true });
  const masterKey = readSpaceKey(root, code, app.keyStore.find());
  const older = openEncryptedSqlite(dbPath, deriveSubkeys(masterKey, 'tier2_research').dbKeyHex);
  applyMigrations(older, { privacyTier: 'tier2_research', migrations: listMigrations().slice(0, -1) });
  older.prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?)').run(CODE_KEY, code);
  older.close();
  await assert.rejects(
    spaces.run(code, () => {}),
    { code: 'precondition' },
  );
  const [one, two] = await Promise.all([page(code), page(code)]);
  assert.equal((await one.write('One')).status, 201);
  assert.equal((await two.write('Two')).status, 201);
  assert.equal(requireSpaceList(app).spaces.find((one) => one.code === code).state, 'ready');
});

test('without its database the app gives no notes to anybody, and an unknown address is refused', async (t) => {
  const { app, ask, home, stop, first, appCsrf } = await start(t);
  const unknown = await ask('/api/host/something-new', { method: 'POST', csrf: appCsrf });
  assert.deepEqual([unknown.status, unknown.json.error], [404, 'Unknown API route.']);
  await stop();
  const locked = createStudioServer({
    vaultRoot: path.join(home, 'empty'),
    configDir: app.configDir,
    accessSecret: ACCESS_CODE,
    spaces: app,
  });
  t.after(() => locked.server.close());
  assert.equal(locked.coordinator.researchDb, null);
  await assert.rejects(
    locked.spaces.run(first, () => 'notes'),
    { code: 'unavailable' },
  );
  assert.throws(() => locked.spaces.list(), { code: 'unavailable' });
});

test('a fault nobody expected never stops the app, and a mended list needs no new start', async (t) => {
  const before = await start(t);
  await before.stop();
  const file = listPath(before.app.configDir);
  const good = fs.readFileSync(file);
  fs.rmSync(file);
  fs.mkdirSync(file);
  const { ask, spaces } = await start(t, { home: before.home });
  const notes = `/s/${before.first}/api/core/research/nodes`;
  assert.equal((await ask(notes)).status, 503);
  fs.rmdirSync(file);
  fs.writeFileSync(file, '{}');
  spaces._triedAt = 0;
  spaces.look();
  assert.equal((await ask(notes)).json.code, 'needs_repair');
  fs.writeFileSync(file, good);
  spaces.look();
  assert.equal((await ask(notes)).status, 200);
});

test('a copy of everything works at the address of the first workspace', async (t) => {
  const { ask, page, first } = await start(t);
  const own = await page(first);
  const { status, json } = await own.at('/api/core/research/exports/start', { method: 'POST', body: {} });
  assert.equal(status, 201);
  const at = `/api/core/research/exports/${json.id}`;
  const copy = await ask(`/s/${first}${at}`);
  assert.deepEqual([copy.status, copy.headers.get('content-type')], [200, 'application/zip']);
  assert.equal((await own.at(`${at}/state`)).json.state, 'done');
});

test('a new workspace saves a copy of its own notes, and no other address gives it', async (t) => {
  const { app, page, first } = await start(t);
  const [a, b] = ['A', 'B'].map((name) => createSpace({ ...app, name, kind: 'client' }).code);
  const [own, other, main] = [await page(a), await page(b), await page(first)];
  await own.write('Heron');
  await other.write('Pelican');
  const { status, json } = await own.at('/api/core/research/exports/start', { method: 'POST', body: {} });
  assert.equal(status, 201);
  const at = `/api/core/research/exports/${json.id}`;
  for (const one of [other, main]) {
    assert.equal((await one.at(at)).status, 404);
    assert.notEqual((await one.at(`${at}/state`)).json.state, 'done');
  }
  const copy = await own.at(at);
  assert.deepEqual([copy.status, copy.headers.get('content-type')], [200, 'application/zip']);
  assert.equal((await own.at(`${at}/state`)).json.state, 'done');
});

test('a reminder on the Mac is turned on in each workspace by itself', async (t) => {
  const { app, page, first } = await start(t);
  const own = await page(createSpace({ ...app, name: 'A', kind: 'client' }).code);
  const at = '/api/core/research/reminders';
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', real));
  Object.defineProperty(process, 'platform', { ...real, value: 'darwin' });
  assert.equal((await own.at(at)).json.is_mac, true);
  const { json } = await own.at(at, { method: 'POST', body: { settings: { isOn: true, onMac: true } } });
  Object.defineProperty(process, 'platform', real);
  assert.equal(json.settings.onMac, true);
  assert.equal((await (await page(first)).at(at)).json.settings.onMac, false);
});

test('what a new workspace has no part for yet is refused, and it says so', async (t) => {
  const { app, page } = await start(t);
  const code = createSpace({ ...app, name: 'Mine', kind: 'client' }).code;
  const mine = await page(code);
  for (const [method, url] of [
    ['GET', '/api/core/private/nodes'],
    ['GET', '/api/zones/private/collections/topics'],
    ['POST', '/api/host/vault/init'],
    ['POST', '/api/host/vault/recover'],
    ['POST', '/api/host/import'],
    ['POST', '/api/zones/research/intake/run'],
    ['GET', '/api/zones/private/watchers'],
    ['GET', '/api/sqlcipher/capabilities'],
  ]) {
    assert.equal((await mine.at(url, { method, body: method === 'POST' ? {} : undefined })).status, 503, url);
  }
  for (const name of NOT_IN_NEW_SPACES) {
    assert.equal((await mine.tool(name)).status, 503, name);
  }
  const names = THOUGHTKNOT_TOOLS.map((tool) => tool.name).sort();
  assert.deepEqual([...NEW_SPACE_TOOLS, ...NOT_IN_NEW_SPACES].sort(), names, 'every tool is on one of the two lists');
  assert.equal(fs.existsSync(path.join(app.spacesRoot, code, 'private')), false);
});

test('a file is kept in its own workspace, locked with its own key, and in its backup', async (t) => {
  const { app, page, home } = await start(t);
  const mine = await page(createSpace({ ...app, name: 'Mine', kind: 'client' }).code);
  const other = await page(createSpace({ ...app, name: 'Other', kind: 'client' }).code);
  const words = 'mangosteen in a file';
  const sent = await mine.at('/api/core/research/files?topic=workspace-main', { method: 'POST', raw: words });
  assert.equal(sent.status, 201, sent.text);
  const at = `/api/core/research/files/${sent.json.node.id}`;
  assert.equal((await mine.at(at)).text, words);
  assert.equal((await other.at(at)).status, 404);
  const root = spacePaths(path.join(app.spacesRoot, mine.code)).root;
  const { original } = JSON.parse(sent.json.node.representations);
  const stored = fs.readFileSync(path.join(root, 'research', original), 'utf8');
  assert.doesNotMatch(stored, /mangosteen/);
  const [done] = backUpSpaces(app, { firstRoot: path.join(home, 'vault'), backupRoot: path.join(home, 'backups') });
  assert.deepEqual([done.ok, done.missingFiles], [true, 0]);
  const kept = fs.readdirSync(path.join(home, 'backups'), { recursive: true }).map(String);
  assert.ok(kept.some((one) => one.endsWith(original)));
});

test('one that another program needs alone is let go, and opens again after', async (t) => {
  const { app, page, listen, spaces } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const a = await page(code);
  await a.write('Before');
  const live = await listen(code);
  assert.equal(tryAlone(app.configDir, code), null);
  let during = null;
  await runAlone(app, code, { during: 'updating', waitMs: 5000 }, async () => {
    during = await a.at('/api/core/research/nodes');
  });
  assert.equal(during.status, 503);
  await until(() => live.isEnded, 'the live updates went on');
  assert.match((await a.at('/api/core/research/nodes')).text, /Before/);

  changeSpaceState(app, code, { from: 'ready', to: 'archived' });
  assert.equal((await a.write('Too late')).status, 503);
  spaces.look();
  tryAlone(app.configDir, code)();
});

test('what a stopped job left shut opens again after a while, without a new start of the app', async (t) => {
  const { app, page, first, spaces } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  for (const one of [first, code]) changeSpaceState(app, one, { from: 'ready', to: 'updating' });
  const [mine, client] = [await page(first), await page(code)];
  spaces.look();
  assert.equal((await client.at('/api/core/research/nodes')).status, 503, 'it may only just have started');
  assert.equal(spaces.busySince.size, 2);
  for (const one of spaces.busySince.keys()) spaces.busySince.set(one, 0);
  spaces.look();
  for (const one of [mine, client]) assert.equal((await one.at('/api/core/research/nodes')).status, 200);
  assert.equal(tryAlone(app.configDir, first), null, 'the first one is still held');

  // The first one is open here, so the check looks at it as it is.
  changeSpaceState(app, first, { from: 'ready', to: 'repair' });
  assert.equal(spaces.isFirstOn(), false);
  await spaces.check(first);
  assert.equal(spaces.isFirstOn(), true);
});

test('a Keychain that is busy for a moment closes nothing, and a fault in one step of closing leaves no hold', async (t) => {
  const { app, page, listen, spaces } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  await page(code);
  const live = await listen(code);
  const busy = t.mock.method(spaces, 'list', () => {
    throw new Refusal('unavailable', 'busy');
  });
  spaces.look();
  assert.deepEqual([...spaces.open.keys()], [code]);
  assert.equal(live.isEnded, false);
  busy.mock.restore();

  t.mock.method(spaces.open.get(code).parts.store, 'lockPrivate', () => {
    throw new Error('a fault');
  });
  changeSpaceState(app, code, { from: 'ready', to: 'archived' });
  spaces.look();
  await until(() => live.isEnded, 'the live updates went on');
  const release = tryAlone(app.configDir, code);
  assert.ok(release);
  release();
});

test('what runs by itself is quiet when the list can not be read', async (t) => {
  const { app, spaces } = await start(t);
  fs.writeFileSync(listPath(app.configDir), '{}');
  assert.equal(spaces.isFirstOn(), false);
  spaces.remind();
  spaces.look();
});

test('one that nobody uses is closed, and one with an open window is not', async (t) => {
  const { app, page, listen, spaces } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  await listen(b.code);
  spaces.closeAfterMs = 0;
  spaces.look();
  assert.deepEqual([...spaces.open.keys()], [b.code]);
  assert.equal((await a.write('Open again')).status, 201);
});

test('with a damaged list the app starts, and no notes are shown or made', async (t) => {
  const before = await start(t);
  const { code } = createSpace({ ...before.app, name: 'Client A', kind: 'client' });
  await before.stop();
  fs.writeFileSync(listPath(before.app.configDir), '{}');
  const { ask, home } = await start(t, { home: before.home });
  for (const at of [before.first, code]) {
    const res = await ask(`/s/${at}/api/core/research/nodes`);
    assert.deepEqual([res.status, res.json.code], [503, 'needs_repair']);
  }
  assert.equal((await ask('/api/status')).status, 200);
  assert.equal(fs.readFileSync(listPath(path.join(home, 'config')), 'utf8'), '{}');
});

test('a list from an older copy of the settings is refused while the app runs', async (t) => {
  const { app, ask, spaces, page, first } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const a = await page(code);
  assert.equal((await a.write('One')).status, 201);
  const older = fs.readFileSync(listPath(app.configDir));
  // Nothing is asked in between, so this shows that the change itself told the first database.
  changeAccess(spaces.app, (list) => withLevelsOf(list, code, ['secure']));
  fs.writeFileSync(listPath(app.configDir), older);
  for (const here of [code, first]) {
    const res = await ask(`/s/${here}/api/core/research/nodes`);
    assert.deepEqual([res.status, res.json.code], [503, 'needs_repair']);
  }
});

test('one that could not be told about a newer list learns it when the browser opens it', async (t) => {
  const { app, page } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const seenIn = (change) => {
    const space = openSpace({ ...app, code });
    if (change) space.db.writeImmediate(change);
    const seen = Number(space.db.meta()[LIST_SEEN_KEY]);
    space.close();
    return seen;
  };
  seenIn((raw) => raw.prepare('UPDATE vault_meta SET value = ? WHERE key = ?').run('1', LIST_SEEN_KEY));
  await (await page(code)).at('/api/core/research/nodes');
  assert.equal(seenIn(), requireSpaceList(app).number);
});

test('an address from before opens the first workspace, and links from a new one name it', async (t) => {
  const { app, ask, page, first } = await start(t);
  for (const [from, to] of [
    ['/app?note=abc&at=def', `/s/${first}/app?note=abc&at=def`],
    ['/', `/s/${first}/`],
    ['/app/', `/s/${first}/app`],
    ['/index.html?x=1', `/s/${first}/?x=1`],
  ]) {
    const res = await ask(from);
    assert.deepEqual([res.status, res.headers.get('location')], [302, to]);
    assert.equal((await ask(to)).status, 200, to);
  }
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  assert.deepEqual((await a.at('/api/status')).json.space, { isFirst: false, isPrivateOnly: false });
  assert.deepEqual((await (await page(first)).at('/api/status')).json.space, { isFirst: true, isPrivateOnly: false });
  const { id } = (await a.write('Linked')).json.node;
  const link = (await a.tool('thoughtknot_link', { note: id })).text;
  assert.match(link, new RegExp(`/s/${a.code}/app\\?note=${id}`));
});

/** web/space-address.js on a page with this address. */
function addressOn(pathname, answer = {}, oks = []) {
  const asked = [];
  const code = fs.readFileSync(path.join(WEB, 'space-address.js'), 'utf8');
  const fetchOnPage = async (url) => {
    asked.push(url);
    return { ok: oks.shift() ?? true, json: async () => ({ csrf: `token of ${url}`, ...answer }) };
  };
  const world = vm.createContext({ location: { pathname }, fetch: fetchOnPage });
  vm.runInContext(code, world);
  return { space: world.__TK_SPACE__, asked };
}

test('a page sends requests for notes to its own workspace, and each with the right token', async () => {
  const { space, asked } = addressOn('/s/abcdefghijkl/app', { space: { isFirst: false } });
  assert.equal(
    space.at('/api/core/research/nodes?x=/api/ai/chat'),
    '/s/abcdefghijkl/api/core/research/nodes?x=/api/ai/chat',
  );
  assert.equal(space.at('/api/events'), '/s/abcdefghijkl/api/events');
  assert.equal(space.at('/api/status'), '/s/abcdefghijkl/api/status');
  assert.equal(space.at('/api/auth/logout'), '/api/auth/logout');
  assert.equal(await space.token('/api/zones/research/search'), 'token of /s/abcdefghijkl/api/status');
  assert.equal(await space.token('/api/host/settings'), 'token of /api/status');
  await space.token('/api/thoughtknot/rpc');
  assert.equal(asked.length, 2, 'each is asked for once');
  space.signedIn('new');
  assert.equal(await space.token('/api/host/settings'), 'new');
  assert.equal(space.page('/app'), '/s/abcdefghijkl/app');
  assert.equal(space.key('kept'), 'kept@abcdefghijkl');

  const first = addressOn('/s/abcdefghijkl/app', { space: { isFirst: true } }).space;
  await first.token('/api/events');
  assert.equal(first.page('/app'), '/app');
});

test('requests that start together wait for one answer, and a new sign-in does not wait for the old one (#4004)', async () => {
  for (const page of ['/app', '/s/abcdefghijkl/app']) {
    const { space, asked } = addressOn(page);
    const given = await Promise.all(Array.from({ length: 30 }, () => space.token('/api/core/research/nodes')));
    assert.equal(asked.length, 1, page);
    assert.deepEqual([...new Set(given)], [`token of ${asked[0]}`]);
  }

  const { space } = addressOn('/app');
  const before = space.token('/api/events');
  space.signedIn('new');
  assert.equal(await space.token('/api/events'), 'new');
  await before;
});

test('after an answer that failed, the next request asks again', async () => {
  const { space, asked } = addressOn('/app', {}, [false]);
  assert.deepEqual(await Promise.all([space.token('/api/events'), space.token('/api/events')]), ['', '']);
  assert.equal(await space.token('/api/events'), 'token of /api/status');
  assert.equal(asked.length, 2);
});

test('a page without a workspace in its address works as before', async () => {
  const { space, asked } = addressOn('/app');
  assert.equal(space.at('/api/core/research/nodes'), '/api/core/research/nodes');
  assert.equal(await space.token('/api/core/research/nodes'), 'token of /api/status');
  assert.deepEqual(asked, ['/api/status']);
  assert.deepEqual([space.page('/app'), space.key('kept')], ['/app', 'kept']);
});

test('the page and the server agree on what belongs to a workspace, and no screen asks past the rule', () => {
  const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');
  assert.ok(read('space-address.js').includes(String(SPACE_ROUTE)));
  // These may ask by themselves: the rule itself, and signing in, which is for the whole app.
  const may = new Set(['space-address.js', 'passkey-client.js', 'sw.js', 'app.js', 'note-picture.js']);
  for (const file of fs.readdirSync(WEB).filter((name) => /\.(js|html)$/.test(name) && !may.has(name))) {
    assert.doesNotMatch(read(file), /\bfetch\(|new EventSource\(|sendBeacon\(/, file);
  }
  assert.equal(read('app.js').match(/\bfetch\(|new EventSource\(/g).length, 2);
  assert.equal(read('app.js').match(/(?:\bfetch|new EventSource)\(space\.at\(/g).length, 2);
});

test('a new workspace uses the mail settings of the app, and its tools are not told the names in them', async (t) => {
  const { app, page, first, appSettings } = await start(t);
  appSettings.updateSettings({ fastmailMailbox: 'Mango mail', watcherAllowedEmails: ['me@example.com'] });
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const snapshot = async (here) => (await here.tool('thoughtknot_app_snapshot')).text;
  assert.match(await snapshot(await page(first)), /Mango mail/);
  assert.doesNotMatch(await snapshot(a), /Mango mail|me@example|api\.fastmail/);

  const saved = await a.at('/api/zones/research/watchers/feed', {
    method: 'PUT',
    body: { name: 'Mango feed', source: { adapter: 'fastmail', mailbox: 'Alerts' }, enabled: true },
  });
  assert.equal(saved.status, 200, saved.text);
  assert.match((await a.at('/api/zones/research/watchers')).text, /Mango feed/);
  assert.doesNotMatch((await (await page(first)).at('/api/zones/research/watchers')).text, /Mango feed/);
  const run = await a.at('/api/zones/research/watchers/feed/run', { method: 'POST' });
  assert.match(run.text, /token/i, 'no key is set in Settings');
});

test('a problem at the start that passes does not need a new start of the app', async (t) => {
  const before = await start(t);
  await before.stop();
  const alone = tryAlone(before.app.configDir, before.first);
  const { ask, spaces } = await start(t, { home: before.home });
  const notes = `/s/${before.first}/api/core/research/nodes`;
  assert.equal((await ask(notes)).status, 503);
  alone();
  spaces._triedAt = 0;
  spaces.look();
  assert.equal((await ask(notes)).status, 200);
  assert.equal(tryAlone(before.app.configDir, before.first), null, 'it is held now');
});

test('a broken list is not read again for each request, and a passing fault is', async (t) => {
  const { app, spaces } = await start(t);
  let asked = 0;
  let answer = () => null;
  spaces.reader.app = { ...app, keyStore: { find: () => ((asked += 1), answer()) } };
  const tryList = (code) => {
    spaces.reader.seen = spaces.reader.seen?.err ? spaces.reader.seen : null;
    assert.throws(() => spaces.list(), { code });
  };
  tryList('needs_repair');
  tryList('needs_repair');
  assert.equal(asked, 1, 'a missing app key is remembered');
  spaces.reader.seen.at = 0;
  answer = () => {
    throw new Refusal('unavailable', 'The Keychain is locked.');
  };
  tryList('unavailable');
  tryList('unavailable');
  assert.equal(asked, 2, 'it was asked again after a while, and a locked Keychain not for each request');
  spaces.reader.seen.at = Date.now() - 2000;
  answer = () => app.keyStore.find();
  assert.equal(spaces.list().spaces.length, 1);
});

const PASSPHRASE = crypto.randomUUID();

/** A workspace with private notes, unlocked, with one note in them. */
async function withPrivate({ app, page }, name, word) {
  const { code } = createSpace({ ...app, name, kind: 'personal' });
  const here = await page(code);
  const unlock = (passphrase = PASSPHRASE) =>
    here.at('/api/host/vault/unlock', { method: 'POST', body: { passphrase } });
  const read = () => here.at('/api/core/private/nodes');
  const made = await here.at('/api/host/vault/init', { method: 'POST', body: { passphrase: PASSPHRASE } });
  assert.equal(made.status, 200, made.text);
  const body = { role: 'element', kind: 'note', topic: 'workspace-main', title: word };
  assert.equal((await here.at('/api/core/private/nodes', { method: 'POST', body })).status, 201);
  return {
    ...here,
    unlock,
    read,
    recoveryKey: made.json.recoveryKey,
    files: spacePaths(path.join(app.spacesRoot, code)),
  };
}

test('private notes are open in one workspace at a time, and a wrong passphrase locks nothing', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  assert.equal((await a.read()).status, 403, 'making the second locked the first');
  assert.match((await b.read()).text, /mangobravo/);

  assert.notEqual((await a.unlock('not the right words at all')).status, 200);
  assert.equal((await b.read()).status, 200);
  assert.equal((await a.unlock()).status, 200);
  assert.match((await a.read()).text, /mangoalpha/);
  assert.equal((await b.read()).status, 403);

  const own = await on.page(on.first);
  const init = { method: 'POST', body: { passphrase: PASSPHRASE } };
  assert.equal((await own.at('/api/host/vault/init', init)).status, 200);
  assert.equal((await a.read()).status, 403, 'the first workspace counts too');

  await a.unlock();
  assert.equal((await own.at('/api/core/private/nodes')).status, 403);
  on.spaces.closeAfterMs = 0;
  on.spaces.look();
  assert.deepEqual([...on.spaces.open.keys()], [a.code], 'unlocked notes keep it open');
  // Windows that still listen are ended, and locking the notes has news for them.
  const windows = [await on.listen(on.first), await on.listen(a.code), await on.listen(b.code)];
  await on.ask('/api/auth/logout', { method: 'POST' });
  await until(() => windows.every((one) => one.isEnded), 'a window was still told');
  on.spaces.look();
  assert.equal(on.spaces.open.size, 0, 'signing out locks every workspace');
});

test('windows with open private notes save first, and one that does not answer is named once', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  assert.deepEqual(on.spaces.openPrivateCodes(), [b.code]);
  const seen = await on.listen(b.code);
  const saved = (page, id, by) => page.at('/api/host/vault/saved', { method: 'POST', body: { id, by } });
  const idNow = async (from = 0) => {
    const found = () => /"save-now","id":"([^"]+)"/.exec(seen.text.slice(from))?.[1];
    await until(found, 'the window was not asked');
    return found();
  };
  let isDone = false;
  const opening = a.unlock().finally(() => (isDone = true));
  const id = await idNow();
  assert.equal((await b.read()).status, 200, 'it is still open meanwhile');
  await saved(a, id, 'window');
  assert.equal(isDone, false, 'another workspace can not say it');
  await saved(b, id, 'window');
  assert.equal((await opening).status, 200);
  assert.equal((await b.read()).status, 403);

  // This one does not answer.
  const other = await on.listen(a.code);
  on.spaces.saveFirst.waitMs = 50;
  const refused = await b.unlock();
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /press the button again/);
  assert.doesNotMatch(refused.text, /Mine/);
  assert.equal((await a.read()).status, 200);
  assert.ok(other.text.includes('save-now'));
  assert.equal((await b.unlock()).status, 200);
  assert.equal((await a.read()).status, 403);
});

test('a window that goes away without an answer has not saved, and no other one answers for it', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  const [one, two] = [await on.listen(b.code, 'one'), await on.listen(b.code, 'two')];
  on.spaces.saveFirst.waitMs = 400;
  const opening = a.unlock();
  await until(() => /save-now/.test(one.text), 'the window was not asked');
  const id = /"save-now","id":"([^"]+)"/.exec(one.text)[1];
  const saved = (by) => b.at('/api/host/vault/saved', { method: 'POST', body: { id, by } });
  await saved('one');
  await saved('somebody');
  two.close();
  assert.equal((await opening).status, 409);
  assert.equal((await b.read()).status, 200);
  // The second press goes on, and the window that is still there is asked once more.
  const from = one.text.length;
  assert.equal((await a.unlock()).status, 200);
  assert.match(one.text.slice(from), /save-now/);
});

test('a window that has just lost its connection counts, also while another one is there and answers', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  const [one, two] = [await on.listen(b.code, 'one'), await on.listen(b.code, 'two')];
  on.spaces.saveFirst.waitMs = 400;
  two.close();
  await until(() => two.isEnded, 'it is gone');
  await delay(50);
  const opening = a.unlock();
  await until(() => /save-now/.test(one.text), 'the window was not asked');
  const id = /"save-now","id":"([^"]+)"/.exec(one.text)[1];
  await b.at('/api/host/vault/saved', { method: 'POST', body: { id, by: 'one' } });
  assert.equal((await opening).status, 409);
  assert.equal((await b.read()).status, 200);
});

test('a workspace opens its private notes with the recovery key, also without its key file', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  const newPassphrase = crypto.randomUUID();
  const recover = (recoveryKey) =>
    a.at('/api/host/vault/recover', { method: 'POST', body: { recoveryKey, newPassphrase } });
  fs.rmSync(path.join(a.files.root, 'private', '.vault-key.json'));
  assert.equal((await recover(b.recoveryKey)).json.code, 'wrong_key');
  assert.equal((await b.read()).status, 200, 'a wrong key locks nothing');
  assert.equal((await recover(a.recoveryKey)).status, 200);
  assert.match((await a.read()).text, /mangoalpha/);
  assert.equal((await b.read()).status, 403);
  assert.equal((await a.unlock(newPassphrase)).status, 200);

  const keyFile = path.join(b.files.root, 'private', '.vault-key.json');
  const before = fs.readFileSync(keyFile, 'utf8');
  fs.rmSync(b.files.private);
  const body = { recoveryKey: b.recoveryKey, newPassphrase };
  const refused = await b.at('/api/host/vault/recover', { method: 'POST', body });
  assert.equal(refused.json.code, 'needs_repair');
  assert.equal(fs.readFileSync(keyFile, 'utf8'), before, 'the old passphrase still belongs to it');
});

test('the newest copy of private notes is opened soon after they are unlocked', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  assert.equal((await a.at('/api/host/vault/lock', { method: 'POST' })).status, 200);
  const backupRoot = path.join(on.home, 'backups');
  const [done] = backUpSpaces(on.app, { firstRoot: path.join(on.home, 'vault'), backupRoot });
  assert.equal(done.ok, true, done.reason);
  const copy = done.snapshots.find((dir) => path.basename(dir).startsWith('private-'));
  assert.equal(wasOpened(copy), null);
  assert.equal((await a.unlock()).status, 200);
  await until(() => wasOpened(copy), 'the copy was not opened');
});

test('private notes that are missing or from another workspace are not opened, and none are made', async (t) => {
  const on = await start(t);
  const a = await withPrivate(on, 'Mine', 'mangoalpha');
  const b = await withPrivate(on, 'Other', 'mangobravo');
  await a.unlock();
  const lock = (here) => here.at('/api/host/vault/lock', { method: 'POST' });
  await lock(a);
  const key = (here) => path.join(here.files.root, 'private', '.vault-key.json');
  const isShut = async (here) => {
    const res = await here.unlock();
    assert.deepEqual([res.status, res.json.code], [503, 'needs_repair']);
    assert.equal((await here.read()).status, 403);
  };
  fs.copyFileSync(a.files.private, b.files.private);
  fs.copyFileSync(key(a), key(b));
  await isShut(b);

  const firstRoot = path.join(on.home, 'vault');
  fs.mkdirSync(path.join(firstRoot, 'private'), { recursive: true });
  fs.copyFileSync(a.files.private, path.join(firstRoot, 'private.sqlite'));
  fs.copyFileSync(key(a), path.join(firstRoot, 'private', '.vault-key.json'));
  const own = await on.page(on.first);
  const unlock = () => own.at('/api/host/vault/unlock', { method: 'POST', body: { passphrase: PASSPHRASE } });
  await isShut({ ...own, unlock, read: () => own.at('/api/core/private/nodes') });
  fs.rmSync(a.files.private);
  await isShut(a);
  assert.equal(fs.existsSync(a.files.private), false);
});

test('files in a new workspace are encrypted, and no tool answers with words of another', async (t) => {
  const { app, page } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  // A search says its own word back, so what must not be in an answer is another word of the same note.
  const { id } = (await a.write('Secret mangoalpha pearbravo')).json.node;
  const body = { title: 'Page mangoalpha', url: 'https://example.com/mangoalpha', text: 'Words mangoalpha' };
  const kept = await a.at('/api/zones/research/references/capture', { method: 'POST', body });
  assert.equal(kept.status, 201, kept.text);

  const p = await withPrivate({ app, page }, 'Mine', 'mangoalpha');
  const inPrivate = await p.at('/api/zones/private/references/capture', { method: 'POST', body });
  assert.equal(inPrivate.status, 201, inPrivate.text);
  assert.equal((await p.at('/api/core/private/files/a')).json.code, 'not_found');
  assert.ok(fs.readdirSync(path.join(p.files.root, 'private'), { recursive: true }).length > 1);

  const files = fs.readdirSync(app.spacesRoot, { recursive: true }).map((file) => path.join(app.spacesRoot, file));
  assert.ok(
    files.some((file) => file.endsWith('.sealed.json')),
    'the text of the page is a file',
  );
  for (const file of files.filter((one) => fs.statSync(one).isFile())) {
    assert.equal(fs.readFileSync(file).includes('mangoalpha'), false, file);
  }
  const args = {
    id,
    note: id,
    query: 'mangoalpha',
    where: [],
    path: `/nodes/${id}`,
  };
  for (const name of NEW_SPACE_TOOLS) {
    for (const more of [{}, { collection: 'items' }, { query: 'kind:note limit:20', grammar: 'kv_v1' }]) {
      const { text } = await b.tool(name, { ...args, ...more });
      assert.doesNotMatch(text, /pearbravo/, name);
    }
  }
  for (const name of ['search', 'core_request', 'core_query']) {
    const query = name === 'core_query' ? 'kind:note limit:20' : args.query;
    const { text } = await a.tool(`thoughtknot_${name}`, { ...args, query, grammar: 'kv_v1' });
    assert.match(text, /pearbravo/, `the same call in its own workspace finds it: ${name}`);
  }
});

/** Every address of the core API, read from the code, so that a new one is in the test by itself. */
function coreRoutes(id) {
  const files = fs.readdirSync(SRC).filter((name) => /^server-core.*-routes\.mjs$/.test(name));
  const code = files.map((name) => fs.readFileSync(path.join(SRC, name), 'utf8')).join('\n');
  // Every text that looks like an address, whichever way the code compares it.
  const plain = [...code.matchAll(/['"`](\/[a-z][a-z/-]*)['"`]/g)]
    .map((m) => m[1])
    .filter((one) => !one.startsWith('/api/'));
  const withId = [...code.matchAll(/\/\^(\\\/[a-z].*?)\$\/\.?/g)]
    .map((m) => m[1].replaceAll('\\/', '/'))
    .filter((route) => !route.startsWith('/api/'))
    .flatMap((route) => {
      const [, base, ends] = /^(.*?)(?:\(((?:\/[a-z-]+\|?)+)\)\?)?$/.exec(route);
      return ['', ...(ends ? ends.split('|') : [])].map((end) => base.replace(/\(\[.*?\](?:\+|\{.*?\})\)/g, id) + end);
    });
  const all = [...new Set([...plain, ...withId])];
  for (const route of all) assert.match(route, /^\/[\w/-]+$/, `the test can't read this address: ${route}`);
  return all;
}

test('no address of the core API answers with words of another workspace, or changes it', async (t) => {
  const { app, page, first } = await start(t);
  const a = await page(first);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  const { node } = (await a.write('Secret mangoalpha pearbravo')).json;
  const { id } = node;
  const before = (await a.at(`/api/core/research/nodes/${id}`)).text;
  const routes = coreRoutes(id);
  assert.ok(routes.length > 40, `only ${routes.length} addresses found`);
  const body = {
    id,
    node_id: id,
    target_id: id,
    src_id: id,
    dst_id: id,
    ids: [id],
    q: 'mangoalpha',
    query: 'mangoalpha',
  };
  Object.assign(body, { table: 'nodes', expected_rev: node.rev, title: 'Changed by B' });
  const urlOf = (route) => `/api/core/research${route}`;
  const asked = `?id=${id}&q=mangoalpha&node_id=${id}`;
  const own = await Promise.all(routes.map((route) => a.at(urlOf(route) + asked)));
  assert.ok(own.filter(({ text }) => text.includes('pearbravo')).length > 3, 'the same calls find it in its own');
  let answered = 0;
  for (const route of routes) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const url = urlOf(route) + (method === 'GET' ? asked : '');
      const res = await b.at(url, method === 'GET' ? {} : { method, body });
      assert.doesNotMatch(res.text, /pearbravo/, `${method} ${route}`);
      if (res.status < 300) answered += 1;
    }
  }
  assert.ok(answered > 20, `only ${answered} calls got as far as an answer`);
  assert.equal((await a.at(`/api/core/research/nodes/${id}`)).text, before);
});
