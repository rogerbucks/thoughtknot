// proves: security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ExternalMcpTokenStore } from '../src/external-mcp-tokens.mjs';
import { createStudioServer } from '../src/server.mjs';
import { hasOkay } from '../src/space-access.mjs';
import { dropAsk, noteAsk, readAsks } from '../src/space-asks.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { createVirtualP256Authenticator } from './fake-passkey.mjs';

const ACCESS_CODE = crypto.randomUUID();
const ROUTE = '/api/host/assistants';
const proof = { secret: ACCESS_CODE };

/** The app with the first workspace and Client A, signed in. */
async function start(t, { onConfig = () => {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-assistants-'));
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  onConfig(configDir);
  const { server } = createStudioServer({
    vaultRoot: path.join(home, 'vault'),
    configDir,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: app,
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
  const ask = async (url, body, csrf = token, method = body ? 'POST' : 'GET') => {
    const res = await fetch(base + url, {
      method,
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
  await signIn();
  const { spaces } = (await ask('/api/host/spaces')).json;
  const { code } = (await ask('/api/host/spaces', { name: 'Client A' })).json;
  /** What an outside assistant gets for one call. */
  const call = async (secret, name, args) => {
    const res = await fetch(`${base}/mcp/external`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const { result } = res.status === 200 ? await res.json() : {};
    return { status: res.status, isError: result?.isError === true, text: result?.content?.[0]?.text ?? '' };
  };
  return { app, base, ask, signIn, call, first: spaces[0].code, a: code };
}

const one = (res, id) => res.json.assistants.find((each) => each.id === id);

test('giving an assistant more asks who it is again, and taking away does not', async (t) => {
  const { ask, a, first } = await start(t);
  const all = await ask(ROUTE);
  const plugin = all.json.assistants.find(({ kind }) => kind === 'plugin');
  assert.deepEqual([plugin.name, plugin.spaces, plugin.level], ['Antigravity', [first], 'trusted']);
  assert.doesNotMatch(JSON.stringify(all.json), /secret|hash/i);
  const at = `${ROUTE}/${plugin.id}`;

  const bare = await ask(`${at}/give`, { code: a });
  assert.deepEqual([bare.status, bare.json.code], [403, 'ask_again']);
  assert.equal((await ask(`${at}/give`, { code: a, proof: { secret: 'wrong' } })).json.code, 'ask_again');
  assert.deepEqual(one(await ask(ROUTE), plugin.id).spaces, [first]);
  assert.deepEqual(one(await ask(`${at}/give`, { code: a, proof }), plugin.id).spaces, [first, a]);

  assert.equal((await ask(`${at}/jobs`, { answers: { finance: 'yes' } })).json.code, 'ask_again');
  assert.equal((await ask(`${at}/jobs`, { answers: { finance: 'yes' }, proof })).status, 200);
  const less = one(await ask(`${at}/jobs`, { answers: { finance: 'no' } }), plugin.id);
  assert.deepEqual(less.jobs.finance, { now: 'no', most: 'yes' });
  assert.equal((await ask(`${at}/jobs`, { answers: { private: 'yes' }, proof })).status, 400);

  assert.deepEqual(one(await ask(`${at}/take`, { code: a }), plugin.id).spaces, [first]);
  assert.equal(one(await ask(`${at}/off`, {}), plugin.id).isOn, false);
  assert.equal((await ask(`${at}/on`, {})).json.code, 'ask_again');
  assert.equal((await ask(`${at}/level`, { level: 'untrusted' })).status, 428, 'it has no topics to be limited to');
  assert.equal((await ask(`${at}/remove`, {})).status, 428, 'nothing on the screen would bring it back');
  const open = all.json.assistants.find(({ kind }) => kind === 'open');
  assert.equal((await ask(`${ROUTE}/${open.id}/remove`, {})).status, 428);
});

test('an outside assistant is made for one workspace, and only the user lets a stranger in', async (t) => {
  const { ask, call, a } = await start(t);
  const { topics } = (await ask(`${ROUTE}/topics/${a}`)).json;
  assert.ok(topics.length > 0);
  const about = { name: 'Helper', code: a, topics: [topics[0].id], days: 7 };
  const refused = await ask(ROUTE, { ...about, proof });
  assert.match(refused.json.error, /does not accept/);
  assert.equal(
    (await ask(ROUTE)).json.assistants.some(({ name }) => name === 'Helper'),
    false,
  );

  const made = await ask(ROUTE, { ...about, isAccepted: true, proof });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.match(made.json.secret, /^tk_con_/);
  assert.deepEqual(one(made, made.json.id).spaces, [a]);
  assert.ok(made.json.accepts[a].includes('untrusted'));
  assert.doesNotMatch(JSON.stringify((await ask(ROUTE)).json), new RegExp(made.json.secret));
  assert.equal((await call(made.json.secret, 'thoughtknot_search', { query: 'x' })).isError, false);
  // Its topics are of this workspace, so it never goes to another one.
  const { code: other } = (await ask('/api/host/spaces', { name: 'Client B' })).json;
  await ask(`${ROUTE}/${made.json.id}/take`, { code: a });
  assert.equal((await ask(`${ROUTE}/${made.json.id}/give`, { code: other, proof })).status, 428);
  assert.equal((await call(made.json.secret, 'thoughtknot_search', { query: 'x' })).isError, true);

  const next = await ask(ROUTE, { ...about, name: 'Second', isAccepted: true, proof });
  const stopped = await ask(`${ROUTE}/strangers/stop`, { code: a });
  assert.deepEqual([stopped.json.accepts[a], one(stopped, next.json.id).spaces], [['trusted', 'secure'], []]);
  assert.equal((await call(next.json.secret, 'thoughtknot_search', { query: 'x' })).isError, true);
});

test('what needs an OK makes one card, and the OK is for that work, for an hour', async (t) => {
  const { app, ask, call, first } = await start(t);
  const { topics } = (await ask(`${ROUTE}/topics/${first}`)).json;
  const made = await ask(ROUTE, { name: 'Helper', code: first, topics: [topics[0].id], proof });
  const { id, secret } = made.json;
  const write = () => call(secret, 'thoughtknot_propose_note', { title: 'Heron', topic: topics[0].id });
  assert.match((await write()).text, /needs the user's OK/);
  await write();
  const { asks } = (await ask(ROUTE)).json;
  assert.deepEqual(
    asks.map(({ at: _at, ...rest }) => rest),
    [{ id, code: first, jobs: ['write'] }],
  );
  const at = `${ROUTE}/${id}`;
  assert.equal((await ask(`${at}/allow`, { code: first, jobs: ['write', 'finance'], proof })).status, 409);
  assert.equal((await ask(`${at}/allow`, { code: first, jobs: ['write'] })).json.code, 'ask_again');
  assert.match((await write()).text, /needs the user's OK/);
  const allowed = await ask(`${at}/allow`, { code: first, jobs: ['write'], proof });
  assert.deepEqual(allowed.json.asks, []);
  const done = await write();
  assert.equal(done.isError, false, done.text);
  assert.equal(fs.readdirSync(path.join(app.configDir, 'space-asks')).length, 0);
  // Any "no" ends the OK too, so it is not there again when the "no" is taken back.
  const allow = () => ask(`${at}/allow`, { code: first, jobs: ['write'], proof });
  await ask(`${at}/off`, {});
  await ask(`${at}/on`, { proof });
  assert.match((await write()).text, /needs the user's OK/);
  await allow();
  await ask(`${at}/jobs`, { answers: { write: 'no' } });
  await ask(`${at}/jobs`, { answers: { write: 'ask' }, proof });
  assert.match((await write()).text, /needs the user's OK/);
  assert.deepEqual((await ask(`${at}/refuse`, { code: first })).json.asks, []);
});

test('the passkey answers one question once, and one that was just added does not count', async (t) => {
  const { base, ask, signIn, a } = await start(t);
  const device = createVirtualP256Authenticator();
  const sign = ({ options }) => device.assert({ challenge: options.challenge, origin: base, rpId: 'localhost' });
  const wanted = await ask('/api/host/passkeys/register/options', { proof: { secret: ACCESS_CODE } });
  const response = device.register({ challenge: wanted.json.options.challenge, origin: base, rpId: 'localhost' });
  const added = await ask('/api/host/passkeys/register/verify', { challengeId: wanted.json.challengeId, response });
  assert.equal(added.status, 200, JSON.stringify(added.json));

  const [{ id }] = (await ask(ROUTE)).json.assistants.filter(({ kind }) => kind === 'plugin');
  const question = async (body) => (await ask(`${ROUTE}/${id}/give`, { ...body, isQuestion: true })).json.again;
  const answer = async (body) => {
    const again = await question(body);
    return { challengeId: again.challengeId, response: sign(again) };
  };
  const give = (body, given) => ask(`${ROUTE}/${id}/give`, { ...body, proof: given });
  assert.match((await give({ code: a }, await answer({ code: a }))).json.error, /passkey is new/);
  await signIn();
  const other = await answer({ code: a, isAccepted: true });
  assert.equal((await give({ code: a }, other)).json.code, 'ask_again', 'it was for something else');
  const good = await answer({ code: a });
  assert.equal((await give({ code: a }, good)).status, 200);
  await ask(`${ROUTE}/${id}/take`, { code: a });
  assert.equal((await give({ code: a }, good)).json.code, 'ask_again', 'and it was used');
  assert.equal((await ask(`${ROUTE}/${id}/take`, { code: a, isQuestion: true })).json.isNeeded, false);
});

test('a card says nothing of its own, and an OK never lasts longer than it should', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-asks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [id, code] = ['con-aaaaaaaaaaaa', 'bbbbbbbbbbbb'];
  const list = { connections: [{ id, isOn: true, spaces: [code] }] };
  const now = Date.now();
  noteAsk(dir, { id: '../../up', code, jobs: ['write'] }, now);
  assert.equal(fs.existsSync(path.join(dir, 'space-asks')), false);
  noteAsk(dir, { id, code, jobs: ['write'] }, now);
  noteAsk(dir, { id, code, jobs: ['upkeep'] }, now + 1);
  assert.deepEqual(readAsks(dir, list, now + 2)[0].jobs, ['write', 'upkeep']);
  assert.deepEqual(readAsks(dir, list, now + 61 * 60_000), []);
  noteAsk(dir, { id, code, jobs: ['write'] }, now);
  assert.deepEqual(readAsks(dir, { connections: [] }, now), []);
  dropAsk(dir, id, code);
  const okay = (minutes) => ({
    okays: [{ code, jobs: ['write'], until: new Date(now + minutes * 60_000).toISOString() }],
  });
  assert.deepEqual(
    [59, -1, 61].map((minutes) => hasOkay(okay(minutes), code, 'write', now)),
    [true, false, false],
  );
  assert.equal(hasOkay(okay(5), code, 'finance', now), false);
});

test('the user is asked once about each outside assistant from before that can suggest notes', async (t) => {
  const secrets = {};
  const { ask, call, first, a } = await start(t, {
    onConfig(configDir) {
      const tokens = new ExternalMcpTokenStore({ configDir });
      for (const [clientId, allowPropose] of Object.entries({ kept: true, asks: true, gone: true, reads: false })) {
        const about = { clientId, topics: ['workspace-main'], allowPropose };
        secrets[clientId] = tokens.mintToken(about).token;
      }
    },
  });
  const asksIn = async (code) => (await ask('/api/host/spaces')).json.spaces.find((space) => space.code === code).asks;
  const { fromBefore } = (await ask(ROUTE)).json;
  const said = (view) => Object.fromEntries(view.tokens.map(({ name, answer }) => [name, answer]));
  assert.deepEqual(said(fromBefore), { kept: null, asks: null, gone: null }, 'one that only reads is not asked about');
  assert.deepEqual([await asksIn(first), await asksIn(a)], [3, 0]);

  const say = (name, answer) =>
    ask(`${ROUTE}/before/say`, { token: fromBefore.tokens.find((one) => one.name === name).id, answer });
  const suggest = async (name) =>
    call(secrets[name], 'thoughtknot_propose_note', { name: 'Water', body: 'Beans', topic: 'workspace-main' });
  assert.equal((await say('kept', 'yes')).status, 400);
  await say('kept', 'keep');
  await say('asks', 'ask');
  const { json } = await say('gone', 'off');
  assert.deepEqual(said(json.fromBefore), { kept: 'keep', asks: 'ask' });
  assert.equal(await asksIn(first), 0);
  assert.equal((await say('asks', 'keep')).json.code, 'precondition', 'that would give it more');

  assert.match((await suggest('kept')).text, /not checked/);
  assert.match((await suggest('asks')).text, /OK/);
  assert.equal((await suggest('gone')).status, 401);

  // An OK is for the one on the card, not for all of them.
  await say('kept', 'ask');
  await suggest('kept');
  const { asks, assistants } = (await ask(ROUTE)).json;
  assert.deepEqual(asks.map(({ name }) => name).sort(), ['asks', 'kept']);
  const { mark, id } = asks.find(({ name }) => name === 'kept');
  assert.equal(assistants.find((each) => each.id === id).kind, 'outside');
  const allow = (more) => ask(`${ROUTE}/${id}/allow`, { code: first, jobs: ['write'], ...more, proof });
  assert.equal((await allow({})).status, 409);
  assert.equal((await allow({ mark })).json.asks.length, 1);
  assert.match((await suggest('kept')).text, /not checked/);
  assert.match((await suggest('asks')).text, /OK/);

  const minted = await ask('/api/host/external-tokens', { clientId: 'New', topics: ['workspace-main'] });
  assert.equal(minted.status, 428, 'only the screen that asks who the user is makes a new one');
});

test('a topic marked as Finance is marked for all, unmarking asks who it is, and only the user sees the history', async (t) => {
  // History opens in the first workspace only, for now.
  const { ask, call, first: a } = await start(t);
  const { csrf } = (await ask(`/s/${a}/api/status`)).json;
  const money = `/s/${a}/api/zones/research/collections/topics/money`;
  const added = await ask(money, { id: 'money', title: 'Money' }, csrf, 'PUT');
  assert.ok(added.status < 300, JSON.stringify(added.json));
  const about = { name: 'Helper', code: a, level: 'trusted', topics: ['money'], proof };
  const made = await ask(ROUTE, about);
  assert.equal(one(made, made.json.id).isFinanceOpen, true, 'a trusted one is asked about once');
  const { id, secret } = made.json;
  const answered = await ask(`${ROUTE}/${id}/jobs`, { answers: { finance: 'ask' } });
  assert.equal(answered.status, 200, 'where it starts needs no passkey');
  assert.equal(one(answered, id).isFinanceOpen, undefined);

  const at = `${ROUTE}/finance-topics/${a}`;
  const isMarked = async () => (await ask(`${ROUTE}/topics/${a}`)).json.topics.find((x) => x.id === 'money').isFinance;
  assert.equal((await ask(at, { topics: ['workspace-main'] })).status, 400);
  assert.equal((await ask(at, { topics: ['money'] })).status, 200);
  assert.equal(await isMarked(), true);
  assert.equal((await ask(at, { topics: [], isQuestion: true })).json.isNeeded, true);
  assert.equal((await ask(at, { topics: [] })).json.code, 'ask_again');
  assert.equal(await isMarked(), true);
  assert.equal((await ask(at, { topics: [], proof })).status, 200);
  assert.equal(await isMarked(), false);

  const seen = JSON.stringify((await ask(`/s/${a}/api/core/research/history`)).json);
  assert.match(seen, /Finance topic: Money/);
  assert.match(seen, /Helper: can use this workspace/);
  for (const path of ['/history', '/revisions?limit=500']) {
    const { text } = await call(secret, 'thoughtknot_core_request', { method: 'GET', path });
    assert.doesNotMatch(text, /Finance topic|can use this workspace/, path);
  }
});

test('ending a key from before is written in the history', async (t) => {
  const { ask, first } = await start(t, {
    onConfig(configDir) {
      const about = { clientId: 'old', topics: ['workspace-main'], allowPropose: true };
      new ExternalMcpTokenStore({ configDir }).mintToken(about);
    },
  });
  const [{ id }] = (await ask(ROUTE)).json.fromBefore.tokens;
  assert.equal((await ask(`${ROUTE}/before/say`, { token: id, answer: 'off' })).status, 200);
  const seen = JSON.stringify((await ask(`/s/${first}/api/core/research/history`)).json);
  assert.match(seen, /old: can use this workspace/);
});
