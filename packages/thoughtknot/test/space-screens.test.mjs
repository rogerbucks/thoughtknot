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

const ACCESS_CODE = crypto.randomUUID();
const ROUTE = '/api/host/spaces';

async function start(t, { isOn = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-screens-'));
  const configDir = path.join(home, 'config');
  const keyStore = new FileAppKey({ filePath: path.join(configDir, 'app.key') });
  const app = { configDir, spacesRoot: path.join(home, 'spaces'), keyStore };
  const vaultRoot = path.join(home, 'vault');
  const { server } = createStudioServer({
    vaultRoot,
    configDir,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: isOn ? app : null,
  });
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
  const signIn = async () => {
    const res = await ask('/api/auth/login', { secret: ACCESS_CODE });
    cookie = res.cookie.split(';')[0];
    token = res.json.csrf;
  };
  return { app, vaultRoot, ask, signIn };
}

test('the user makes, names and archives workspaces, and nobody without a sign-in sees them', async (t) => {
  const { app, ask, signIn } = await start(t);
  assert.equal((await ask(ROUTE)).json.code, 'auth');
  await signIn();
  const { spaces } = (await ask(ROUTE)).json;
  assert.deepEqual(
    spaces.map(({ name, isFirst, state }) => [name, isFirst, state]),
    [['My notes', true, 'ready']],
  );
  assert.equal((await ask(ROUTE, { name: 'Client A' }, 'wrong')).json.code, 'auth');

  const made = await ask(ROUTE, { name: 'Client A' });
  assert.equal(made.status, 201);
  const { code } = made.json;
  const one = (res) => res.json.spaces.find((space) => space.code === code);
  assert.deepEqual([one(made).holds, one(made).backup], [['research'], null]);
  assert.equal((await ask(ROUTE, { name: 'client a' })).json.code, 'already_exists');

  const at = `${ROUTE}/${code}`;
  const looks = await ask(`${at}/look`, { name: 'Client B', colour: 'teal', symbol: 'leaf' });
  assert.deepEqual([one(looks).name, one(looks).colour, one(looks).symbol], ['Client B', 'teal', 'leaf']);
  assert.equal((await ask(`${at}/look`, { name: 'My notes' })).json.code, 'already_exists');
  assert.equal((await ask(`${at}/look`, { colour: 'url(x)' })).json.code, 'schema');
  assert.equal((await ask(`${at}/look`, { name: 'Client B' })).status, 200, 'its own name is not taken');
  assert.doesNotMatch(fs.readFileSync(path.join(app.configDir, 'spaces.json'), 'utf8'), /Client|My notes/);

  const archived = await ask(`${at}/archive`, {});
  assert.equal(one(archived).state, 'archived', JSON.stringify(archived.json));
  assert.equal((await ask(`/s/${code}/api/core/research/nodes`)).status, 503);
  assert.equal(one(await ask(`${at}/reopen`, {})).state, 'ready');
  assert.equal((await ask(`/s/${code}/api/core/research/nodes`)).status, 200);

  for (const url of [`${at}/delete`, `${at}/look/more`, `${ROUTE}/aaaaaaaaaaaa/look`, `${at}/constructor`]) {
    assert.equal((await ask(url, {})).status, 404, url);
  }
});

test('a backup is picked from a list and put back while the workspace is open', async (t) => {
  const { app, vaultRoot, ask, signIn } = await start(t);
  await signIn();
  const { code } = (await ask(ROUTE, { name: 'Client A' })).json;
  const notes = async () => (await ask(`/s/${code}/api/core/research/nodes`)).json;
  const empty = await notes();
  const [done] = backUpSpaces(app, { firstRoot: vaultRoot, backupRoot: path.join(vaultRoot, 'backups') });
  assert.equal(done.ok, true, done.reason);

  const { csrf } = (await ask(`/s/${code}/api/status`)).json;
  const note = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Heron' };
  assert.equal((await ask(`/s/${code}/api/core/research/nodes`, note, csrf)).status, 201);
  const { research } = (await ask(`${ROUTE}/${code}/backups`)).json;
  assert.equal(research.length, 1);
  assert.equal((await ask(`${ROUTE}/${code}/restore`, { research: '../elsewhere' })).status, 404);
  const back = await ask(`${ROUTE}/${code}/restore`, { research: research[0].id });
  assert.deepEqual([back.status, back.json.hasOldFolder], [200, true], JSON.stringify(back.json));
  assert.deepEqual(await notes(), empty);
});

test('a backup from before "after I check" does not turn that off again', async (t) => {
  const { app, vaultRoot, ask, signIn } = await start(t);
  await signIn();
  const at = `${ROUTE}/${(await ask(ROUTE, { name: 'Garden', kind: 'personal' })).json.code}`;
  backUpSpaces(app, { firstRoot: vaultRoot, backupRoot: path.join(vaultRoot, 'backups') });
  await ask(`${at}/workflow`, { workflow: 'check' });
  const { research } = (await ask(`${at}/backups`)).json;
  assert.equal((await ask(`${at}/restore`, { research: research[0].id })).status, 200);
  assert.equal((await ask(`${at}/workflow`)).json.workflow, 'check');
});

test('while workspaces are switched off, the screen hears so and can change nothing', async (t) => {
  const { ask, signIn } = await start(t, { isOn: false });
  await signIn();
  assert.deepEqual((await ask(ROUTE)).json, { isOn: false, spaces: [] });
  assert.equal((await ask(ROUTE, { name: 'Client A' })).status, 404);
});

test('a workspace for a client starts with "after I check", and only the signed-in user changes that', async (t) => {
  const { ask, signIn } = await start(t);
  await signIn();
  const flow = async (code) => (await ask(`${ROUTE}/${code}/workflow`)).json.workflow;
  const first = (await ask(ROUTE)).json.spaces[0].code;
  const client = (await ask(ROUTE, { name: 'Client A' })).json.code;
  const own = (await ask(ROUTE, { name: 'Garden', kind: 'personal' })).json.code;
  assert.deepEqual([await flow(first), await flow(client), await flow(own)], ['straight', 'check', 'straight']);
  assert.equal((await ask(`${ROUTE}/${first}/workflow`, { workflow: 'check' })).status, 200);
  const straight = (more) => ask(`${ROUTE}/${client}/workflow`, { workflow: 'straight', ...more });
  assert.deepEqual((await straight({ isQuestion: true })).json, { again: null, isNeeded: true });
  assert.equal((await straight()).json.code, 'ask_again', 'it lets more by unseen');
  assert.equal((await straight({ proof: { secret: ACCESS_CODE } })).status, 200);
  assert.deepEqual([await flow(first), await flow(client), await flow(own)], ['check', 'straight', 'straight']);
  // History puts a setting back without asking who it is, so it can make this one stricter and not less strict.
  const putBack = async (code) => {
    const at = `/s/${code}/api/core/research/history`;
    const { csrf } = (await ask(`/s/${code}/api/status`)).json;
    const [{ step }] = (await ask(at)).json.changes;
    return ask(`${at}/setting`, { step }, csrf);
  };
  assert.equal((await putBack(first)).json.code, 'precondition');
  assert.equal((await putBack(client)).status, 200);
  assert.deepEqual([await flow(first), await flow(client)], ['check', 'check']);
  assert.equal((await ask(`${ROUTE}/${own}/workflow`, { workflow: 'formal' })).json.code, 'schema');
  assert.equal((await ask(`${ROUTE}/${own}/workflow`, { workflow: 'check' }, 'wrong')).json.code, 'auth');
  assert.equal((await ask(`/s/${own}${ROUTE}/${own}/workflow`)).status, 404, 'not from inside a workspace');
});
