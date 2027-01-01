// proves: storage_contract
// Opening private notes with only the recovery key, and a new passphrase (#3568).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrivateKeyRing } from '../src/key-ring.mjs';
import { recoverPrivateNotes } from '../src/private-recovery.mjs';
import { createStudioServer } from '../src/server.mjs';
import { createRecover, cleanKey, faultIn } from '../web/private-recover.js';
import { makeFakeDoc } from './fake-dom.mjs';

const ACCESS_CODE = crypto.randomUUID();
const OLD = 'the-old-passphrase-14';
const NEW = 'the-new-passphrase-14';
const WRONG = 'ab'.repeat(32);

/** Starts the web app on a free port, signs in, and makes a private note. */
async function start(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-recover-'));
  const { server } = createStudioServer({
    spaces: null,
    vaultRoot: root,
    configDir: path.join(root, '.config'),
    researchKeyHex: 'cd'.repeat(32),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    fs.rmSync(root, { recursive: true, force: true });
  });
  const headers = { 'content-type': 'application/json' };
  const call = async (method, url, body) => {
    const res = await fetch(`http://localhost:${server.address().port}${url}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text, headers: res.headers, json: () => JSON.parse(text) };
  };
  const login = await call('POST', '/api/auth/login', { secret: ACCESS_CODE });
  headers.cookie = login.headers.get('set-cookie').split(';')[0];
  headers['x-thoughtknot-csrf'] = login.json().csrf;
  const app = { call };
  const made = await app.call('POST', '/api/host/vault/init', { passphrase: OLD });
  const { recoveryKey } = made.json();
  const note = { name: 'Made-up private topic', rev: 1 };
  assert.equal((await app.call('PUT', '/api/zones/private/collections/topics/p1', note)).status, 200);
  await app.call('POST', '/api/host/vault/lock', {});
  const keyFile = path.join(root, 'private', '.vault-key.json');
  const recover = (key, newPassphrase = NEW) =>
    app.call('POST', '/api/host/vault/recover', { recoveryKey: key, newPassphrase });
  const read = async () => (await app.call('GET', '/api/zones/private/collections/topics/p1')).json()?.record?.name;
  return { app, keyFile, recover, read, recoveryKey, note, root };
}

const assertNewPassphraseWorks = async ({ app, read, note }) => {
  assert.equal(await read(), note.name);
  await app.call('POST', '/api/host/vault/lock', {});
  assert.notEqual((await app.call('POST', '/api/host/vault/unlock', { passphrase: OLD })).status, 200);
  assert.equal((await app.call('POST', '/api/host/vault/unlock', { passphrase: NEW })).status, 200);
  assert.equal(await read(), note.name);
};

test('a forgotten passphrase is replaced with the recovery key, and the notes open', async (t) => {
  const env = await start(t);
  const before = fs.readFileSync(env.keyFile, 'utf8');
  assert.notEqual((await env.recover(WRONG)).status, 200);
  assert.notEqual((await env.recover(env.recoveryKey, 'too short')).status, 200);
  assert.equal(fs.readFileSync(env.keyFile, 'utf8'), before, 'a wrong key or a short passphrase changes nothing');
  const res = await env.recover(env.recoveryKey);
  assert.equal(res.status, 200);
  assert.equal(res.json().status.unlocked, true);
  assert.ok(!res.body.includes(cleanKey(env.recoveryKey)), 'the key is not sent back');
  assert.equal(fs.statSync(env.keyFile).mode & 0o777, 0o600);
  await assertNewPassphraseWorks(env);
});

test('a second try that is refused leaves the new passphrase of the first one', async (t) => {
  const env = await start(t);
  const [first, second] = await Promise.all([env.recover(env.recoveryKey), env.recover(WRONG)]);
  assert.deepEqual([first.status, second.status], [200, 403]);
  await assertNewPassphraseWorks(env);
});

test('a lost key file is made again, only with the key that opens the notes', async (t) => {
  const env = await start(t);
  fs.rmSync(env.keyFile);
  const refused = await env.recover(WRONG);
  assert.notEqual(refused.status, 200);
  assert.match(refused.body, /does not open your private notes. Nothing was changed/);
  assert.equal(fs.existsSync(env.keyFile), false);
  assert.equal((await env.recover(env.recoveryKey)).status, 200);
  await assertNewPassphraseWorks(env);
});

test('a damaged key file, or one of another vault, is kept beside the new one', async (t) => {
  const env = await start(t);
  const other = new PrivateKeyRing(path.join(env.root, 'other'), { autoLockMs: 0 });
  const foreignKey = other.init('some other passphrase').recoveryKey;
  other.lock();
  for (const bad of ['{ "format": "thoughtknot-se', fs.readFileSync(other.metaPath, 'utf8')]) {
    fs.writeFileSync(env.keyFile, bad);
    // The key of the wrong file fits that file, but not the notes.
    assert.notEqual((await env.recover(foreignKey)).status, 200);
    assert.equal(fs.readFileSync(env.keyFile, 'utf8'), bad);
    assert.equal((await env.recover(env.recoveryKey)).status, 200);
    const kept = fs.readdirSync(path.dirname(env.keyFile)).filter((name) => name.includes('.replaced-'));
    assert.ok(kept.some((name) => fs.readFileSync(path.join(path.dirname(env.keyFile), name), 'utf8') === bad));
    await env.app.call('POST', '/api/host/vault/lock', {});
  }
  assert.equal((await env.app.call('POST', '/api/host/vault/unlock', { passphrase: NEW })).status, 200);
  await assertNewPassphraseWorks(env);
});

test('a wrong passphrase or key is not taken for the end of the sign-in', async (t) => {
  const { app, recover } = await start(t);
  const tries = [
    await app.call('POST', '/api/host/vault/unlock', { passphrase: 'not-the-passphrase-14' }),
    await app.call('POST', '/api/host/vault/unlock', { recoveryKey: WRONG }),
    await recover(WRONG),
  ];
  // Both apps ask for the sign-in again when the code is 'auth'.
  assert.deepEqual(
    tries.map(({ status, json }) => [status, json().code]),
    Array(3).fill([403, 'wrong_key']),
  );
});

test('a database that is empty or in use is no proof for a key', async (t) => {
  const { app, recover, recoveryKey, keyFile, root } = await start(t);
  const dbPath = path.join(root, 'private.sqlite');
  const before = fs.readFileSync(keyFile, 'utf8');
  fs.renameSync(dbPath, `${dbPath}.kept`);
  fs.mkdirSync(dbPath);
  const inUse = await recover(recoveryKey);
  assert.deepEqual([inUse.status, inUse.json().code], [503, 'unavailable']);
  fs.rmdirSync(dbPath);
  fs.writeFileSync(dbPath, '');
  assert.equal((await recover(WRONG)).json().code, 'wrong_key');
  assert.equal(fs.readFileSync(keyFile, 'utf8'), before);
  fs.renameSync(`${dbPath}.kept`, dbPath);
  assert.equal((await recover(recoveryKey)).status, 200);
  assert.equal((await app.call('POST', '/api/host/vault/unlock', { passphrase: NEW })).status, 200);
});

test('after five wrong keys it waits, also for the right one', async (t) => {
  const env = await start(t);
  fs.rmSync(env.keyFile);
  for (let i = 0; i < 5; i += 1) await env.recover(WRONG);
  assert.match((await env.recover(env.recoveryKey)).body, /Too many failed unlock attempts/);
  assert.equal(fs.existsSync(env.keyFile), false);
});

test('an older vault with a sealed file for each note is recovered too', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-recover-old-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const privateRoot = path.join(root, 'private');
  const keyRing = new PrivateKeyRing(privateRoot, { autoLockMs: 0 });
  const { recoveryKey } = keyRing.init(OLD);
  const { sealBuffer } = await import('../src/crypto-vault.mjs');
  const sealed = sealBuffer(Buffer.from('{}'), Buffer.from(cleanKey(recoveryKey), 'hex'), 'items', 'one');
  keyRing.lock();
  fs.mkdirSync(path.join(privateRoot, 'items'));
  fs.writeFileSync(path.join(privateRoot, 'items', 'broken.sealed.json'), '{');
  fs.writeFileSync(path.join(privateRoot, 'items', 'one.sealed.json'), JSON.stringify(sealed));
  fs.rmSync(keyRing.metaPath);
  const store = { keyRing, vaultRoot: root, privateRoot };
  await assert.rejects(recoverPrivateNotes(store, { recoveryKey: WRONG, newPassphrase: NEW }), { code: 'auth' });
  assert.equal((await recoverPrivateNotes(store, { recoveryKey, newPassphrase: NEW })).unlocked, true);
  keyRing.lock();
  assert.equal(keyRing.unlockWithPassphrase(NEW).unlocked, true);
});

test('the window says what is wrong before it asks the server', () => {
  const key = Array(8).fill('0123abcd').join('-');
  assert.equal(faultIn({ key, passphrase: NEW }), null);
  assert.equal(faultIn({ key: key.toUpperCase(), passphrase: NEW }), null);
  assert.equal(faultIn({ key: key.slice(1), passphrase: NEW }), 'badKey');
  assert.equal(faultIn({ key: key.replace('0', 'x'), passphrase: NEW }), 'badKey');
  assert.equal(faultIn({ key, passphrase: 'short' }), 'short');
});

test('the window sends the key and the passphrase, and says it when they are refused', async () => {
  const doc = makeFakeDoc();
  const make = doc.createElement;
  doc.createElement = (tag) => Object.assign(make.call(doc, tag), { showModal() {}, close() {}, focus() {} });
  doc.body = doc.createElement('body');
  const calls = [];
  let answer = async () => {
    throw new Error('Not this key.');
  };
  const api = (url, opts) => (calls.push([url, opts]), answer());
  const events = [];
  const recover = createRecover({ doc, api, onOpened: () => events.push('opened'), tell: (text) => events.push(text) });
  const find = (el, test) => (test(el) ? el : (el.children ?? []).map((c) => find(c, test)).find(Boolean));
  const dialog = recover.open({ isKeyFileLost: true });
  const byId = (id) => find(dialog, (el) => el.id === id);
  const form = find(dialog, (el) => el.tagName === 'FORM');
  const submit = () => form.onsubmit({ preventDefault() {} });
  await submit();
  assert.equal(calls.length, 0, 'nothing is sent without a key');
  byId('tk-recover-key').value = Array(8).fill('0123abcd').join('-');
  byId('tk-recover-pass').value = NEW;
  await submit();
  const body = { recoveryKey: '0123abcd'.repeat(8), newPassphrase: NEW };
  assert.deepEqual(calls, [['/api/host/vault/recover', { method: 'POST', body }]]);
  assert.equal(find(dialog, (el) => el.className === 'form-error').textContent, 'Not this key.');
  assert.deepEqual(events, []);
  answer = async () => ({});
  await submit();
  assert.equal(events[0], 'opened');
  assert.match(events[1], /new passphrase/);
});

test('both apps offer the window, and open it by themselves when the key file is lost', () => {
  for (const [file, called] of [
    ['app.js', 'recover.'],
    ['mcp-app.js', 'recover?.'],
  ]) {
    const source = fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes(`${called}addTo(`), file);
    assert.match(source, /keyMissing\) return void recover\??\.open\(\{ isKeyFileLost: true \}\)/, file);
  }
});
