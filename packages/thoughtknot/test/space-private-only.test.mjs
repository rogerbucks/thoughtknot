// proves: security_contract, storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import { backUpSpaces } from '../src/space-backup.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { spacesFor, withSpaceGiven } from '../src/space-access.mjs';
import { rebuildSpaceList } from '../src/space-rebuild.mjs';

const [ACCESS_CODE, PASSPHRASE] = [crypto.randomUUID(), crypto.randomUUID()];
const ROUTE = '/api/host/spaces';
const NAME = 'Mangosteen matters';

async function start(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-private-only-'));
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  const vaultRoot = path.join(home, 'vault');
  const made = createStudioServer({
    vaultRoot,
    configDir,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: app,
  });
  const { server, spaces } = made;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  let [cookie, token] = ['', ''];
  const ask = async (url, body, csrf = token) => {
    const res = await fetch(base + url, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, json: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  const login = await ask('/api/auth/login', { secret: ACCESS_CODE });
  cookie = login.cookie.split(';')[0];
  token = login.json.csrf;
  /** A page on one workspace. */
  const on = async (code) => {
    const { csrf } = (await ask(`/s/${code}/api/status`)).json;
    return (url, body) => ask(`/s/${code}${url}`, body, csrf);
  };
  const viewOf = async (code) => (await ask(ROUTE)).json.spaces.find((one) => one.code === code);
  return { home, app, vaultRoot, spaces, ask, on, viewOf };
}

const make = (ask, more = {}) => ask(ROUTE, { name: NAME, kind: 'private', passphrase: PASSPHRASE, ...more });

/** Every file under a folder that has these words in it. */
function filesWith(dir, words) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => path.join(one.parentPath, one.name))
    .filter((file) => fs.readFileSync(file).includes(words));
}

test('the name of a workspace with only private notes is seen only while they are open', async (t) => {
  const { home, ask, on, viewOf } = await start(t);
  assert.equal((await make(ask, { passphrase: 'short' })).json.code, 'wrong_key');
  assert.equal((await ask(ROUTE)).json.spaces.length, 1, 'nothing was made');

  const made = await make(ask);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const { code, recoveryKey } = made.json;
  assert.ok(recoveryKey);
  assert.deepEqual(
    [(await viewOf(code)).name, (await viewOf(code)).isPrivateOnly, (await viewOf(code)).holds],
    [NAME, true, ['private']],
  );

  const here = await on(code);
  assert.equal((await ask(`${ROUTE}/${code}/look`, { name: 'Durian matters', colour: 'teal' })).status, 200);
  assert.equal((await viewOf(code)).name, 'Durian matters');
  assert.equal((await here('/api/host/vault/lock', {})).status, 200);
  assert.deepEqual([(await viewOf(code)).name, (await viewOf(code)).colour], [null, 'teal']);
  const refused = await ask(`${ROUTE}/${code}/look`, { name: 'Other' });
  assert.match(refused.json.error, /Unlock its private notes first/);
  assert.equal((await ask(`${ROUTE}/${code}/look`, { colour: 'red' })).status, 200, 'its colour is no secret');
  for (const words of [NAME, 'Durian matters']) assert.deepEqual(filesWith(home, words), []);

  assert.equal((await here('/api/host/vault/unlock', { passphrase: PASSPHRASE })).status, 200);
  assert.equal((await viewOf(code)).name, 'Durian matters');
});

test('it takes no research notes, and no assistant can be given it', async (t) => {
  const { ask, on, viewOf, spaces } = await start(t);
  const { code } = (await make(ask)).json;
  const here = await on(code);
  const note = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Figs' };
  assert.equal((await here('/api/core/private/nodes', note)).status, 201);
  assert.match((await here('/api/core/research/nodes', note)).json.error, /only private notes/);
  assert.match((await here('/api/thoughtknot/rpc', { method: 'tools/list' })).json.error, /only private notes/);
  assert.equal((await here('/api/core/research/nodes')).status, 200, 'the page may look, and finds nothing');
  const status = (await here('/api/status')).json;
  assert.equal(status.space.isPrivateOnly, true);
  assert.equal((await viewOf(code)).asks, 0);
  const list = spaces.list();
  const [plugin] = list.connections;
  assert.throws(() => withSpaceGiven(list, plugin.id, code), /never given to an assistant/);
  // Also when the list was changed in some other way.
  assert.ok(!spacesFor(list, { ...plugin, spaces: [code] }).some((one) => one.code === code));
});

test('it comes back from its backup, and when the list is made again', async (t) => {
  const { app, home, vaultRoot, spaces, ask, on, viewOf } = await start(t);
  const { code } = (await make(ask)).json;
  const here = await on(code);
  const note = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Figs' };
  assert.equal((await here('/api/core/private/nodes', note)).status, 201);
  await here('/api/host/vault/lock', {});
  const [done] = backUpSpaces(app, { firstRoot: vaultRoot, backupRoot: path.join(home, 'backups') });
  assert.deepEqual([done.ok, done.snapshots.length], [true, 2], JSON.stringify(done));

  await here('/api/host/vault/unlock', { passphrase: PASSPHRASE });
  assert.equal((await here('/api/core/private/nodes', { ...note, title: 'Later' })).status, 201);
  await here('/api/host/vault/lock', {});
  const { json } = await ask(`${ROUTE}/${code}/backups`);
  const back = await ask(`${ROUTE}/${code}/restore`, { private: json.private[0].id });
  assert.equal(back.status, 200, JSON.stringify(back.json));
  assert.equal((await here('/api/host/vault/unlock', { passphrase: PASSPHRASE })).status, 200);
  const { json: notes } = await here('/api/core/private/nodes');
  assert.match(JSON.stringify(notes), /Figs/);
  assert.doesNotMatch(JSON.stringify(notes), /Later/);
  assert.equal((await viewOf(code)).name, NAME);
  await here('/api/host/vault/lock', {});

  fs.rmSync(path.join(app.configDir, 'spaces.json'));
  const { list } = rebuildSpaceList({ ...app, vaultRoot, db: spaces.first.coordinator.researchDb });
  const again = list.spaces.find((one) => one.code === code);
  assert.deepEqual([again.state, again.holds, again.name], ['ready', ['private'], undefined]);
});

test('one that could not get its private notes is not left behind without a name', async (t) => {
  const { ask, app, spaces } = await start(t);
  const run = spaces.run;
  // Once before the private database is there, and once when only the name could not be saved.
  for (const isLate of [false, true]) {
    const broken = t.mock.method(spaces, 'run', (code, fn, options) =>
      run.call(
        spaces,
        code,
        (parts) => {
          const { keyRing } = parts.store;
          const init = keyRing.initAsync.bind(keyRing);
          t.mock.method(keyRing, 'initAsync', async (words) => {
            if (isLate) await init(words);
            throw new Error('the disk is full');
          });
          return fn(parts);
        },
        options,
      ),
    );
    assert.equal((await make(ask)).status, 500);
    broken.mock.restore();
    assert.equal((await ask(ROUTE)).json.spaces.length, 1);
    assert.deepEqual(fs.readdirSync(app.spacesRoot), []);
    assert.equal(spaces.open.size, 0);
  }
});
