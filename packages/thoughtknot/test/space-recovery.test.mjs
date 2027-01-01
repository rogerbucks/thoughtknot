// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { sha256File } from '../src/backup-restore.mjs';
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import { bringWorkspaces, showWorkspacesKey } from '../src/recovery-key.mjs';
import { createStudioServer } from '../src/server.mjs';
import { backUpSpaces, keyInside } from '../src/space-backup.mjs';
import { spacePaths, spaceRoot } from '../src/space-files.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { listPath, requireSpaceList, saveLook } from '../src/space-list.mjs';
import { withListLock } from '../src/space-locks.mjs';
import { isKeySaved, readAppKey, sayAppKey, wrapAgain } from '../src/space-recovery.mjs';
import { openSpace } from '../src/spaces.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { createVirtualP256Authenticator } from './fake-passkey.mjs';

const ACCESS_CODE = crypto.randomUUID();
const ROUTE = '/api/host/spaces';

/** One Mac: the app, signed in, with a way to stop it. */
async function mac(t, home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-key-')), keyHex = crypto.randomBytes(32)) {
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const configDir = path.join(home, 'config');
  const vaultRoot = path.join(home, 'vault');
  const filePath = path.join(configDir, 'app.key');
  const app = { configDir, spacesRoot: path.join(home, 'spaces'), keyStore: new FileAppKey({ filePath }) };
  const { server } = createStudioServer({
    vaultRoot,
    configDir,
    researchKeyHex: keyHex.toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: app,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let isOpen = true;
  const stop = async () => {
    if (!isOpen) return;
    isOpen = false;
    server.close();
    await once(server, 'close');
  };
  t.after(stop);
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
  await signIn();
  const write = async (code, title) => {
    const { csrf } = (await ask(`/s/${code}/api/status`)).json;
    const body = { role: 'element', kind: 'note', topic: 'workspace-main', title };
    return ask(`/s/${code}/api/core/research/nodes`, body, csrf);
  };
  const list = async () => (await ask(ROUTE)).json;
  return { home, keyHex, app, filePath, vaultRoot, base, ask, signIn, stop, write, list };
}

const make = async ({ ask }, name) => (await ask(ROUTE, { name })).json.code;
const titlesIn = (app, code) => {
  const space = openSpace({ ...app, code, readonly: true });
  try {
    return space.db.db
      .prepare("SELECT title FROM nodes WHERE kind = 'note'")
      .all()
      .map((row) => row.title);
  } finally {
    space.close();
  }
};
const terminalWith = (...answers) => {
  const shown = [];
  const next = (prompt) => {
    shown.push(prompt);
    const answer = answers.shift();
    return typeof answer === 'function' ? answer(shown.join('')) : (answer ?? '');
  };
  return { shown, write: (text) => shown.push(text), ask: next };
};

test('the key is read back however it is typed, and a slip or the other key is noticed', () => {
  const key = crypto.randomBytes(32);
  const said = sayAppKey(key);
  assert.match(said, /^W(-[0-9A-F]{8}){8}-[0-9A-F]{4}$/);
  assert.deepEqual(readAppKey(` ${said.toLowerCase().replaceAll('-', ' ')}\n`), key);
  const slip = said.replace(/.(?=-[0-9A-F]{4}$)/, (one) => (one === '0' ? '1' : '0'));
  assert.throws(() => readAppKey(slip), /not right/);
  assert.throws(() => readAppKey(key.toString('hex')), /of your first notes/);
  for (const bad of ['', null, said.slice(0, -5)]) assert.throws(() => readAppKey(bad), /not the whole key/);
});

test('only a passkey shows it, and it counts as saved once a part of it was typed back', async (t) => {
  const { ask, signIn, base, list, app } = await mac(t);
  const show = (body) => ask(`${ROUTE}/key`, body);
  assert.equal((await show({ isQuestion: true })).json.again, null);
  const refused = await show({ proof: { secret: ACCESS_CODE } });
  assert.deepEqual([refused.status, refused.json.code], [403, 'ask_again']);

  const device = createVirtualP256Authenticator();
  const about = { origin: base, rpId: 'localhost' };
  const wanted = (await ask('/api/host/passkeys/register/options', { proof: { secret: ACCESS_CODE } })).json;
  const response = device.register({ challenge: wanted.options.challenge, ...about });
  await ask('/api/host/passkeys/register/verify', { challengeId: wanted.challengeId, response });
  const now = Date.now;
  let laterMs = 1000;
  t.mock.method(Date, 'now', () => now.call(Date) + laterMs);
  const answer = async () => {
    await signIn();
    const { again } = (await show({ isQuestion: true })).json;
    return {
      challengeId: again.challengeId,
      response: device.assert({ challenge: again.options.challenge, ...about }),
    };
  };
  const young = await show({ proof: await answer() });
  assert.deepEqual([young.status, young.json.code], [403, 'ask_again'], 'the code was enough to add this passkey');
  assert.match(young.json.error, /less than a day old.*recovery-key/);
  laterMs += 24 * 60 * 60 * 1000;
  const proof = await answer();
  assert.equal((await ask(`${ROUTE}/key/saved`, { text: 'ABCDEF01' })).json.code, 'precondition');
  const { key, part } = (await show({ proof })).json;
  assert.deepEqual(readAppKey(key), app.keyStore.find());
  assert.equal((await show({ proof })).json.code, 'ask_again', 'one answer shows it once');

  assert.equal((await list()).isKeySaved, false);
  assert.match((await ask(`${ROUTE}/key/saved`, { text: 'nothing' })).json.error, /not the same/);
  const saved = await ask(`${ROUTE}/key/saved`, { text: key.split('-')[part].toLowerCase() });
  assert.deepEqual([saved.status, saved.json.isKeySaved], [200, true]);
});

test('a key that is gone from this Mac comes back when it is typed, and no other key is taken', async (t) => {
  const { ask, write, app, filePath, ...one } = await mac(t);
  const a = await make({ ask }, 'Client A');
  await write(a, 'heron');
  const typed = sayAppKey(app.keyStore.find());
  await one.stop();
  fs.rmSync(filePath);

  const again = await mac(t, one.home, one.keyHex);
  const { fault, spaces } = await again.list();
  assert.deepEqual([fault.part, spaces], ['app-key', []]);
  assert.equal((await again.ask(`/s/${a}/api/status`)).json.code, 'needs_repair');
  const other = await again.ask(`${ROUTE}/mend`, { key: sayAppKey(crypto.randomBytes(32)) });
  assert.match(other.json.error, /None of your workspaces/);
  assert.equal(fs.existsSync(filePath), false);
  const mended = await again.ask(`${ROUTE}/mend`, { key: typed });
  assert.deepEqual(
    mended.json.spaces.map(({ name, state }) => [name, state]),
    [
      ['My notes', 'ready'],
      ['Client A', 'ready'],
    ],
  );
  assert.deepEqual(titlesIn(app, a), ['heron']);
});

test('with a new key the first notes work at once, and the others when the old key is found', async (t) => {
  const { ask, write, app, filePath, ...one } = await mac(t);
  const a = await make({ ask }, 'Client A');
  await write(a, 'heron');
  const typed = sayAppKey(app.keyStore.find());
  await one.stop();
  fs.rmSync(filePath);

  const { ask: askNow, write: writeNow } = await mac(t, one.home, one.keyHex);
  assert.equal((await askNow(`${ROUTE}/mend`, {})).json.code, 'needs_repair', 'a new key needs the word of the user');
  const { spaces } = (await askNow(`${ROUTE}/mend`, { isNewKey: true })).json;
  const [first, waiting] = spaces;
  assert.deepEqual([first.state, waiting.state, waiting.name, waiting.needsKey], ['ready', 'repair', null, true]);
  assert.equal((await writeNow(first.code, 'pelican')).status, 201);
  assert.equal((await askNow(`${ROUTE}/mend`, {})).json.code, 'precondition', 'a good list is never made again');

  const wrong = await askNow(`${ROUTE}/mend`, { key: sayAppKey(crypto.randomBytes(32)) });
  assert.match(wrong.json.error, /opens none/);
  const mended = (await askNow(`${ROUTE}/mend`, { key: typed })).json.spaces[1];
  assert.deepEqual([mended.name, mended.state, mended.needsKey], ['Client A', 'ready', false]);
  assert.deepEqual(titlesIn(app, a), ['heron']);
  assert.notEqual(sayAppKey(app.keyStore.find()), typed);
});

test('a stop while a key is wrapped again can be done over', async (t) => {
  const { ask, write, app, filePath, ...one } = await mac(t);
  const a = await make({ ask }, 'Client A');
  await write(a, 'heron');
  const oldKey = app.keyStore.find();
  await one.stop();
  fs.rmSync(filePath);
  const { ask: askNow } = await mac(t, one.home, one.keyHex);
  await askNow(`${ROUTE}/mend`, { isNewKey: true });
  const stopAfterName = (name) => {
    withListLock(app.configDir, () => saveLook(app, a, { name }));
    throw new Error('stopped');
  };
  const root = spaceRoot(app.spacesRoot, a);
  assert.throws(() => wrapAgain(root, a, oldKey, app.keyStore.find(), stopAfterName), /stopped/);
  const [, mended] = (await askNow(`${ROUTE}/mend`, { key: sayAppKey(oldKey) })).json.spaces;
  assert.deepEqual([mended.name, mended.state], ['Client A', 'ready']);
  assert.deepEqual(titlesIn(app, a), ['heron']);
});

test('one damaged workspace does not keep the others waiting for their key', async (t) => {
  const { ask, app, filePath, ...one } = await mac(t);
  const [a, b] = [await make({ ask }, 'Client A'), await make({ ask }, 'Client B')];
  const typed = sayAppKey(app.keyStore.find());
  await one.stop();
  fs.rmSync(filePath);
  const { ask: askNow } = await mac(t, one.home, one.keyHex);
  await askNow(`${ROUTE}/mend`, { isNewKey: true });
  const { about } = spacePaths(spaceRoot(app.spacesRoot, a));
  const said = JSON.parse(fs.readFileSync(about, 'utf8'));
  fs.writeFileSync(about, JSON.stringify({ ...said, name: 'damaged' }));
  const { spaces } = (await askNow(`${ROUTE}/mend`, { key: typed })).json;
  const stateOf = (code) => spaces.find((space) => space.code === code).state;
  assert.deepEqual([stateOf(a), stateOf(b)], ['repair', 'ready']);
});

test('a key that fits is taken also when the workspace then fails its check', async (t) => {
  const { ask, write, app, filePath, ...one } = await mac(t);
  const a = await make({ ask }, 'Client A');
  await write(a, 'heron');
  const typed = sayAppKey(app.keyStore.find());
  await one.stop();
  fs.rmSync(filePath);
  const { ask: askNow } = await mac(t, one.home, one.keyHex);
  await askNow(`${ROUTE}/mend`, { isNewKey: true });
  fs.writeFileSync(spacePaths(spaceRoot(app.spacesRoot, a)).research, 'damaged');
  const mended = await askNow(`${ROUTE}/mend`, { key: typed });
  assert.equal(mended.status, 200);
  const [, waiting] = mended.json.spaces;
  assert.deepEqual([waiting.name, waiting.state, waiting.needsKey], ['Client A', 'repair', false]);
});

test('an app key in a file is there whole or not at all, and never replaced', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-app-key-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new FileAppKey({ filePath: path.join(dir, 'app.key') });
  const write = t.mock.method(fs, 'writeFileSync', () => {
    throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
  });
  assert.throws(() => store.add(crypto.randomBytes(32)), /no space/);
  write.mock.restore();
  assert.equal(store.find(), null);
  const key = crypto.randomBytes(32);
  store.add(key);
  assert.throws(() => store.add(crypto.randomBytes(32)), /EEXIST/);
  assert.deepEqual(store.find(), key);
  assert.deepEqual(fs.readdirSync(dir), ['app.key']);
});

test('a workspace that was brought but could not be listed can be brought again', async (t) => {
  const old = await mac(t);
  const a = await make(old, 'Client A');
  await old.write(a, 'heron');
  const backupRoot = path.join(old.home, 'backups');
  backUpSpaces(old.app, { firstRoot: old.vaultRoot, backupRoot });
  const fresh = await mac(t);
  const key = sayAppKey(old.app.keyStore.find());
  const bring = () => bringWorkspaces({ app: fresh.app, backupRoot, terminal: terminalWith(key) });
  const rename = fs.renameSync;
  const broken = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === listPath(fresh.app.configDir)) throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    return rename(from, to);
  });
  assert.throws(bring);
  assert.equal(fs.existsSync(spaceRoot(fresh.app.spacesRoot, a)), false);
  broken.mock.restore();
  bring();
  assert.deepEqual(titlesIn(fresh.app, a), ['heron']);
});

test('a damaged list is made again from the screen, and no assistant keeps anything', async (t) => {
  const { ask, list, app } = await mac(t);
  await make({ ask }, 'Client A');
  fs.writeFileSync(listPath(app.configDir), 'damaged');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const broken = await ask(ROUTE);
  assert.equal(broken.json.fault?.part, 'list', JSON.stringify(broken.json));
  const { spaces } = (await ask(`${ROUTE}/mend`, {})).json;
  assert.deepEqual(
    spaces.map(({ name }) => name),
    ['My notes', 'Client A'],
  );
  assert.ok(requireSpaceList(app).connections.every((one) => !one.isOn || one.spaces.length === 0));
  assert.equal((await list()).fault, undefined);
});

test('another Mac gets the workspaces from their backups and the key, under a name that is free', async (t) => {
  const old = await mac(t);
  const [a, b] = [await make(old, 'Client A'), await make(old, 'Client B')];
  await old.write(a, 'heron');
  await old.write(b, 'ibis');
  const backupRoot = path.join(old.home, 'backups');
  backUpSpaces(old.app, { firstRoot: old.vaultRoot, backupRoot });
  let said = '';
  const screen = terminalWith('SHOW', (shown) => {
    said = shown.match(/W(-[0-9A-F]{8}){8}-[0-9A-F]{4}/)[0];
    return said.split('-')[Number(shown.match(/type part (\d)/)[1])];
  });
  assert.match(showWorkspacesKey({ app: old.app, terminal: screen }), /^Saved/);
  assert.equal(isKeySaved(old.app, requireSpaceList(old.app)), true);
  // One of the copies of B is damaged, and that must not stop A.
  const dirB = path.join(backupRoot, 'spaces', b);
  for (const name of fs.readdirSync(dirB)) fs.writeFileSync(path.join(dirB, name, 'research.sqlite'), 'nothing');

  const fresh = await mac(t);
  await make(fresh, 'client a');
  const bring = (key) => bringWorkspaces({ app: fresh.app, backupRoot, terminal: terminalWith(key) });
  assert.throws(() => bring(sayAppKey(crypto.randomBytes(32))), /0 of 2/);
  assert.throws(
    () => bring(said),
    (err) => /1 of 2/.test(err.message) && err.message.includes(b) && !err.message.includes(a),
  );
  const found = (await fresh.list()).spaces.map(({ name, code, state }) => [name, code === a, state]);
  assert.deepEqual(found.at(-1), ['Client A (2)', true, 'ready']);
  assert.equal(found.length, 3);
  assert.deepEqual(titlesIn(fresh.app, a), ['heron']);
  assert.equal((await fresh.write(a, 'crane')).status, 201);
  const [done] = backUpSpaces(fresh.app, {
    firstRoot: fresh.vaultRoot,
    backupRoot: path.join(fresh.home, 'backups'),
  }).filter(({ code }) => code === a);
  assert.equal(done.ok, true);
  assert.equal(fs.existsSync(spacePaths(spaceRoot(fresh.app.spacesRoot, b)).key), false);
  assert.throws(() => bring(said), /it is here already/);
});

test('another Mac gets a workspace with only private notes, and its name once those are open', async (t) => {
  const old = await mac(t);
  const passphrase = crypto.randomUUID();
  const within = async (on, code) => {
    const { csrf } = (await on.ask(`/s/${code}/api/status`)).json;
    return (url, body) => on.ask(`/s/${code}${url}`, body, csrf);
  };
  const { code } = (await old.ask(ROUTE, { name: 'Mangosteen matters', kind: 'private', passphrase })).json;
  const there = await within(old, code);
  const note = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Figs' };
  assert.equal((await there('/api/core/private/nodes', note)).status, 201);
  await there('/api/host/vault/lock', {});
  const backupRoot = path.join(old.home, 'backups');
  backUpSpaces(old.app, { firstRoot: old.vaultRoot, backupRoot });
  const key = sayAppKey(old.app.keyStore.find());

  const fresh = await mac(t);
  await make(fresh, 'Client A');
  assert.match(bringWorkspaces({ app: fresh.app, backupRoot, terminal: terminalWith(key) }), /1/);
  const viewOf = async () => (await fresh.list()).spaces.find((one) => one.code === code);
  assert.deepEqual([(await viewOf()).name, (await viewOf()).isPrivateOnly], [null, true]);
  const here = await within(fresh, code);
  assert.equal((await here('/api/host/vault/unlock', { passphrase })).status, 200);
  assert.equal((await viewOf()).name, 'Mangosteen matters');
  assert.match(JSON.stringify((await here('/api/core/private/nodes')).json), /Figs/);
});

test('another Mac gets the older copy of a workspace when the newest is broken, and is told when it was made', async (t) => {
  const old = await mac(t);
  const a = await make(old, 'Client A');
  const backupRoot = path.join(old.home, 'backups');
  const backUp = (day) =>
    backUpSpaces(old.app, { firstRoot: old.vaultRoot, backupRoot, now: new Date(Date.UTC(2027, 0, day)) });
  await old.write(a, 'heron');
  backUp(1);
  const dir = path.join(backupRoot, 'spaces', a);
  const [older] = fs.readdirSync(dir);
  await old.write(a, 'ibis');
  backUp(2);
  const newest = fs.readdirSync(dir).find((name) => name !== older);
  fs.writeFileSync(path.join(dir, newest, 'research.sqlite'), 'nothing');

  const fresh = await mac(t);
  await make(fresh, 'Client B');
  const key = sayAppKey(old.app.keyStore.find());
  const said = bringWorkspaces({ app: fresh.app, backupRoot, terminal: terminalWith(key) });
  assert.match(said, /newest copy of its research notes did not pass the check\. The one from 2027-01-01 00:00 UTC/);
  assert.deepEqual(titlesIn(fresh.app, a), ['heron']);
});

test('a newest copy in a newer format stops the workspace, and no older copy takes its place', async (t) => {
  const old = await mac(t);
  const a = await make(old, 'Client A');
  const backupRoot = path.join(old.home, 'backups');
  const backUp = (day) =>
    backUpSpaces(old.app, { firstRoot: old.vaultRoot, backupRoot, now: new Date(Date.UTC(2027, 0, day)) });
  await old.write(a, 'heron');
  backUp(1);
  const dir = path.join(backupRoot, 'spaces', a);
  const [older] = fs.readdirSync(dir);
  await old.write(a, 'ibis');
  backUp(2);
  const newest = path.join(
    dir,
    fs.readdirSync(dir).find((name) => name !== older),
  );
  // As a newer ThoughtKnot on the other Mac would have left it.
  const file = path.join(newest, 'research.sqlite');
  const db = openResearchDb({ dbPath: file, keyProvider: keyInside(newest, old.app), isAsItIs: true });
  // Newer than this one knows, and not safe for it to open.
  db.writeImmediate((raw) => {
    const set = raw.prepare('INSERT OR REPLACE INTO vault_meta (key, value) VALUES (?, ?)');
    set.run('schema_version', '999');
    set.run('oldest_reader_version', '999');
  });
  db.close();
  const manifestPath = path.join(newest, 'backup-manifest.json');
  const { manifest_sha256: _was, ...body } = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  body.db_sha256 = sha256File(file);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...body, manifest_sha256: sha256Canonical(body) }));

  const fresh = await mac(t);
  await make(fresh, 'Client B');
  const key = sayAppKey(old.app.keyStore.find());
  assert.throws(
    () => bringWorkspaces({ app: fresh.app, backupRoot, terminal: terminalWith(key) }),
    /0 of 1[^]*newer ThoughtKnot/,
  );
  assert.equal(fs.existsSync(spaceRoot(fresh.app.spacesRoot, a)), false);
});
