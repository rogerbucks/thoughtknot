// proves: security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import {
  withConnectionOn,
  withJobs,
  withLevel,
  withLevelsOf,
  withNewConnection,
  withSpaceGiven,
  withSpaceTaken,
  withoutConnection,
} from '../src/space-access.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { listPath, requireSpaceList } from '../src/space-list.mjs';
import { changeAccess, createSpace } from '../src/spaces.mjs';

const KEY = crypto.randomBytes(32).toString('hex');
const NOTE = { name: 'A thought', topic: 'workspace-main' };
const SCOPE = { topics: ['workspace-main'], allowPropose: true };

/** One settings folder, where the app can be started with workspaces off and then on. */
function makeHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-callers-'));
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  let running = null;
  const stop = async () => {
    if (!running) return;
    const { server } = running;
    running = null;
    server.close();
    await once(server, 'close');
  };
  t.after(async () => {
    await stop();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const start = async ({ isOn }) => {
    await stop();
    const spaces = isOn ? app : null;
    const vaultRoot = path.join(home, 'vault');
    running = createStudioServer({ vaultRoot, configDir, researchKeyHex: KEY, dbPollMs: 0, spaces });
    running.server.listen(0, '127.0.0.1');
    await once(running.server, 'listening');
    const url = `http://localhost:${running.server.address().port}/mcp/external`;
    const send = async (token, body) => {
      const headers = { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) };
      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    };
    const ask = (token, method, params = {}) => send(token, { jsonrpc: '2.0', id: 1, method, params });
    const call = (token, name, args = {}) => ask(token, 'tools/call', { name, arguments: args });
    return { ...running, send, ask, call };
  };
  return { app, start };
}

const firstOf = (app) => requireSpaceList(app).spaces.find((one) => one.first).code;
const lineOf = (app, kind) => requireSpaceList(app).connections.find((one) => one.kind === kind);

test('a token from before the update works as it did, also when there are more workspaces', async (t) => {
  const { app, start } = makeHome(t);
  const before = await start({ isOn: false });
  const { token } = before.externalTokens.mintToken({ clientId: 'helper', ...SCOPE });
  const { token: takenBack, record } = before.externalTokens.mintToken({ clientId: 'gone', ...SCOPE });
  before.externalTokens.revokeToken(record.id);
  assert.match((await before.call(token, 'thoughtknot_propose_note', NOTE)).text, /not checked/);
  const asked = [
    ['initialize', { clientInfo: { name: 'x' } }],
    ['ping'],
    ['tools/list'],
    ['resources/list'],
    ['tools/call', { name: 'thoughtknot_search', arguments: { query: 'thought' } }],
    ['tools/call', { name: 'thoughtknot_list', arguments: { collection: 'items' } }],
    ['tools/call', { name: 'thoughtknot_list_types' }],
    ['tools/call', { name: 'thoughtknot_list', arguments: { collection: 'plans' } }],
  ];
  const answers = async (app) => {
    const all = [];
    for (const [method, params] of asked) all.push(await app.ask(token, method, params));
    return all;
  };
  const old = await answers(before);
  assert.match(old[4].text, /A thought/);

  const after = await start({ isOn: true });
  createSpace({ ...app, name: 'Client A', kind: 'client' });
  // What is new: each answer says that finance is left out, and a search doesn't say how rare a word is in all notes.
  const SAID = `,{"type":"text","text":"Finance isn't included."}`;
  const now = await answers(after);
  assert.deepEqual(
    now.map((one) => one.text.includes(SAID)),
    asked.map(([method]) => method === 'tools/call'),
  );
  assert.deepEqual(
    now.map((one) => ({ ...one, text: one.text.replace(SAID, '') })),
    old.map((one) => ({ ...one, text: one.text.replace(/,"rank":[-\d.e]+/g, '') })),
  );
  const saved = await after.call(token, 'thoughtknot_propose_note', { ...NOTE, name: 'A second one' });
  assert.match(saved.text, /not checked/);
  assert.doesNotMatch(saved.text, /isError":true/);
  assert.equal((await after.call(takenBack, 'thoughtknot_list_types')).status, 401);
});

test('a token that is made or changed after the update has to ask before it writes', async (t) => {
  const { app, start } = makeHome(t);
  const before = await start({ isOn: false });
  const { token: changed, record } = before.externalTokens.mintToken({ clientId: 'changed', ...SCOPE });
  const { token: same } = before.externalTokens.mintToken({ clientId: 'same', ...SCOPE });
  const { externalTokens, call } = await start({ isOn: true });
  const { token: fresh } = externalTokens.mintToken({ clientId: 'fresh', ...SCOPE });
  const file = JSON.parse(fs.readFileSync(externalTokens.filePath, 'utf8'));
  file.tokens.find((one) => one.id === record.id).scopeConfig.topics.push('another-topic');
  fs.writeFileSync(externalTokens.filePath, JSON.stringify(file));
  for (const token of [fresh, changed]) {
    assert.match((await call(token, 'thoughtknot_propose_note', NOTE)).text, /needs the user's OK/);
    assert.doesNotMatch((await call(token, 'thoughtknot_list', { collection: 'items' })).text, /isError":true/);
  }
  assert.doesNotMatch((await call(same, 'thoughtknot_propose_note', NOTE)).text, /isError":true/);
  // What the user set since then comes first.
  const { id } = lineOf(app, 'outside');
  for (const [write, says] of [
    ['ask', /needs the user's OK/],
    ['no', /can't do that/],
  ]) {
    changeAccess(app, (list) => withJobs(list, id, { write }));
    assert.match((await call(same, 'thoughtknot_propose_note', NOTE)).text, says);
  }
  changeAccess(app, (list) => withJobs(list, id, {}));
  changeAccess(app, (list) => withLevelsOf(list, firstOf(app), list.spaces[0].levels, { write: 'ask' }));
  assert.match((await call(same, 'thoughtknot_propose_note', NOTE)).text, /needs the user's OK/);
  assert.throws(() => changeAccess(app, (list) => withLevel(list, id, 'trusted')), /stay untrusted/);
  changeAccess(app, (list) => withConnectionOn(list, id, false));
  assert.equal((await call(same, 'thoughtknot_list_types')).status, 401);
});

test('a new token reads its own workspace and nothing else, until it is taken back or over', async (t) => {
  const { app, start } = makeHome(t);
  const { store, spaces, call, send } = await start({ isOn: true });
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const write = (at, title) =>
    at.save({ zone: 'research', collection: 'items', id: `n-${title}`, record: { title, topic: 'workspace-main' } });
  write(store, 'pelican');
  await spaces.run(code, (parts) => write(parts.store, 'heron'));
  const make = (more) => {
    let made;
    changeAccess(app, (list) => {
      made = withNewConnection(list, { kind: 'token', name: 'Helper', scope: SCOPE, ...more });
      return made.list;
    });
    return { token: made.secret, id: made.connection.id };
  };
  const { token, id } = make();
  const find = async (secret, query) => (await call(secret, 'thoughtknot_search', { query })).text;
  assert.doesNotMatch(await find(token, 'heron'), /n-heron/, 'it has no workspace yet');
  assert.throws(() => changeAccess(app, (list) => withSpaceGiven(list, id, code)), /does not accept/);
  changeAccess(app, (list) => withLevelsOf(list, code, ['trusted', 'untrusted']));
  changeAccess(app, (list) => withSpaceGiven(list, id, code));
  assert.match(await find(token, 'heron'), /n-heron/);
  assert.doesNotMatch(await find(token, 'pelican'), /n-pelican/);
  assert.match((await call(token, 'thoughtknot_propose_note', NOTE)).text, /needs the user's OK/);
  assert.match((await call(token, 'thoughtknot_get', { collection: 'contracts', id: 'x' })).text, /can't do that/);

  // Its workspace is closed and opened again, and the tools don't keep the closed one.
  spaces.closeAfterMs = 0;
  await new Promise((resolve) => setTimeout(resolve, 5));
  spaces.look();
  assert.equal(spaces.open.size, 0);
  assert.match(await find(token, 'heron'), /n-heron/);

  const { token: short, id: shortId } = make({ ttlDays: 1 });
  changeAccess(app, (list) => withSpaceGiven(list, shortId, code));
  assert.match(await find(short, 'heron'), /n-heron/);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 24 * 60 * 60 * 1000 });
  assert.equal((await call(short, 'thoughtknot_list_types')).status, 401);
  assert.equal((await call(token, 'thoughtknot_list_types')).status, 200);
  t.mock.timers.reset();

  changeAccess(app, (list) => withSpaceTaken(list, id, code));
  assert.doesNotMatch(await find(token, 'heron'), /n-heron/);
  changeAccess(app, (list) => withoutConnection(list, id));
  assert.equal((await call(token, 'thoughtknot_list_types')).status, 401);
  const { token: plugin } = make({ kind: 'plugin', level: 'trusted' });
  for (const secret of [plugin, null, `tk_con_${'0'.repeat(48)}`]) {
    assert.equal((await send(secret, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
  }
});

test('a token needs its topics, and with a damaged list no token gets anything', async (t) => {
  const { app, start } = makeHome(t);
  const { externalTokens, call } = await start({ isOn: true });
  const list = requireSpaceList(app);
  assert.throws(() => withNewConnection(list, { kind: 'token', name: 'Helper' }), /--topics/);
  const blocked = { ...SCOPE, collections: ['contracts'] };
  assert.throws(() => withNewConnection(list, { kind: 'token', name: 'Helper', scope: blocked }), /hard-blocked/);
  const { token } = externalTokens.mintToken({ clientId: 'helper', ...SCOPE });
  assert.equal((await call(token, 'thoughtknot_list_types')).status, 200);
  fs.writeFileSync(listPath(app.configDir), '{}');
  const { status, text } = await call(token, 'thoughtknot_list_types');
  assert.equal(status, 503);
  assert.doesNotMatch(text, /list|workspace|damaged/i);
});
