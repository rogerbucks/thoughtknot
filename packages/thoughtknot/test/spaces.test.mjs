// proves: storage_contract
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { newSpaceCode, spacePaths, spaceRoot } from '../src/space-files.mjs';
import { FileAppKey, KeychainAppKey, createAppKeyStore, findOrMakeAppKey } from '../src/space-keys.mjs';
import {
  changeSpaceState,
  lastGoodPath,
  listPath,
  readSpaceList,
  runAlone,
  settleSpaceStates,
} from '../src/space-list.mjs';
import { clearHalfMadeSpaces } from '../src/space-half-made.mjs';
import { holdSpace, tryAlone, waitUntilAlone } from '../src/space-locks.mjs';
import { rebuildSpaceList } from '../src/space-rebuild.mjs';
import { adoptFirstSpace, createSpace, openSpace, readSpaceNames } from '../src/spaces.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

const FIRST_KEY = crypto.randomBytes(32).toString('hex');
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const repair = (part) => (err) => err.code === 'needs_repair' && err.part === part;

/** Today's app: one folder of notes with its own key, and no list yet. */
function today(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-spaces-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const configDir = path.join(home, 'config');
  const firstKeys = new EnvKeyProvider({ keyHex: FIRST_KEY });
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    vaultRoot: path.join(home, 'vault'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
    firstKeys,
  };
  const withFirst = (fn) => {
    const db = openResearchDb({ dbPath: path.join(app.vaultRoot, 'research.sqlite'), keyProvider: firstKeys });
    try {
      return fn({ ...app, db });
    } finally {
      db.close();
    }
  };
  return { ...app, app, withFirst };
}

/** The first workspace and one for a client. */
function twoSpaces(t) {
  const base = today(t);
  const first = base.withFirst(adoptFirstSpace);
  const client = createSpace({ ...base.app, name: 'Client A', kind: 'client' });
  return { ...base, first, client, clientFiles: spacePaths(spaceRoot(base.spacesRoot, client.code)) };
}

const isNoLock = (name) => name !== '.in-use';

const filesUnder = (dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => !f.startsWith('space-locks')) : [];

test("today's notes become the first workspace: same folder, same key, same files", (t) => {
  const { app, first, withFirst, vaultRoot, configDir } = (() => {
    const base = today(t);
    base.withFirst((ctx) => ctx.db.writeImmediate((raw) => raw.exec('CREATE TABLE mine (word TEXT)')));
    return { ...base, first: base.withFirst(adoptFirstSpace) };
  })();
  assert.equal(first.root, vaultRoot);
  assert.deepEqual(fs.readdirSync(vaultRoot).filter(isNoLock), ['research.sqlite']);
  assert.equal(fs.statSync(listPath(configDir)).mode & 0o777, 0o600);

  assert.deepEqual(withFirst(adoptFirstSpace), first, 'a second start changes nothing');
  const open = openSpace({ ...app, code: first.code });
  assert.equal(open.db.meta().space_code, first.code);
  open.close();
});

test('a stop between the list and the mark is mended by the next start', (t) => {
  const { withFirst } = today(t);
  const first = withFirst(adoptFirstSpace);
  withFirst(({ db }) => db.writeImmediate((raw) => raw.exec("DELETE FROM vault_meta WHERE key = 'space_code'")));
  withFirst(adoptFirstSpace);
  assert.equal(
    withFirst(({ db }) => db.meta().space_code),
    first.code,
  );
});

test('a list that is missing or damaged, or another folder, is never taken for a first start', (t) => {
  const { app, withFirst, configDir, client } = twoSpaces(t);
  assert.throws(() => withFirst((ctx) => adoptFirstSpace({ ...ctx, vaultRoot: '/elsewhere' })), repair('place'));

  const good = fs.readFileSync(listPath(configDir), 'utf8');
  const bad = [
    '',
    '{"spaces":[]}',
    good.replace('"restores": 0', '"restores": "0"'),
    good.replace('spaces-v1', 'spaces-v2'),
    good.replace(client.code, '../../../etc'),
    good.replace('"level": "trusted"', '"level": "all"'),
    good.replace(/"number": \d+/, '"number": "1"'),
    good.replace(/"seal": "../, '"seal": "0'),
  ];
  for (const text of bad) {
    fs.writeFileSync(listPath(configDir), text);
    assert.throws(() => withFirst(adoptFirstSpace), repair('list'));
    assert.throws(() => createSpace({ ...app, name: 'B', kind: 'client' }), repair('list'));
    assert.throws(() => clearHalfMadeSpaces(app), repair('list'));
    assert.equal(fs.readFileSync(listPath(configDir), 'utf8'), text, 'the damaged list is left as it is');
  }
  fs.rmSync(listPath(configDir));
  assert.throws(() => withFirst(adoptFirstSpace), repair('list'));
  assert.throws(() => openSpace({ ...app, code: client.code }), repair('list'));
  assert.equal(fs.existsSync(listPath(configDir)), false);
});

test('a new workspace has its own key, and no file or list shows its name', (t) => {
  const { app, first, client, clientFiles, configDir, spacesRoot, keyStore } = twoSpaces(t);
  const open = openSpace({ ...app, code: client.code });
  assert.equal(open.db.meta().space_code, client.code);
  open.close();

  const wrongKeys = [Buffer.from(FIRST_KEY, 'hex'), keyStore.find()];
  for (const masterKey of wrongKeys) {
    assert.throws(() => openResearchDb({ dbPath: clientFiles.research, masterKey, readonly: true }), { code: 'auth' });
  }
  for (const dir of [configDir, spacesRoot]) {
    for (const file of filesUnder(dir).map((f) => path.join(dir, f))) {
      if (fs.statSync(file).isFile()) assert.equal(fs.readFileSync(file).includes('Client A'), false, file);
    }
  }
  const names = readSpaceNames(readSpaceList(app), keyStore.find());
  assert.deepEqual(
    [...names],
    [
      [first.code, 'My notes'],
      [client.code, 'Client A'],
    ],
  );
  assert.notEqual(client.colour, first.colour);
  assert.notEqual(client.symbol, first.symbol);
  assert.ok(
    readSpaceList(app).connections.every((one) => !one.spaces.includes(client.code)),
    'no assistant has it',
  );
});

test('two workspaces can not have the same name, and a name has to be one', (t) => {
  const { app } = twoSpaces(t);
  for (const name of ['client a', '  Client   A ', 'Ｃlient A']) {
    assert.throws(() => createSpace({ ...app, name, kind: 'client' }), { code: 'already_exists' });
  }
  for (const name of ['', '   ', null, 'x'.repeat(81), 'a\u0007b']) {
    assert.throws(() => createSpace({ ...app, name, kind: 'client' }), { code: 'schema' });
  }
  assert.throws(() => createSpace({ ...app, name: 'B', kind: 'toString' }), { code: 'schema' });
});

test('opening never makes a missing folder, database or key', (t) => {
  const cases = [
    ['folder', (f) => fs.rmSync(f.root, { recursive: true })],
    ['research', (f) => fs.rmSync(f.research)],
    ['research', (f) => fs.writeFileSync(f.research, '')],
    ['research', (f) => fs.writeFileSync(f.research, crypto.randomBytes(8192))],
    ['key', (f) => fs.rmSync(f.key)],
    ['key', (f) => fs.writeFileSync(f.key, '{')],
    ['about', (f) => fs.rmSync(f.about)],
  ];
  for (const [part, spoil] of cases) {
    const { app, client, clientFiles, spacesRoot } = twoSpaces(t);
    spoil(clientFiles);
    const before = filesUnder(spacesRoot);
    assert.throws(() => openSpace({ ...app, code: client.code }), repair(part));
    assert.deepEqual(filesUnder(spacesRoot), before);
    tryAlone(app.configDir, client.code)();
  }
});

test('the first workspace is not made again either', (t) => {
  const { app, first, vaultRoot } = twoSpaces(t);
  fs.rmSync(path.join(vaultRoot, 'research.sqlite'));
  assert.throws(() => openSpace({ ...app, code: first.code }), repair('research'));
  assert.deepEqual(fs.readdirSync(vaultRoot).filter(isNoLock), []);
});

test("another workspace's key, database or folder is refused", (t) => {
  const { app, client, clientFiles, spacesRoot } = twoSpaces(t);
  const other = createSpace({ ...app, name: 'Client B', kind: 'client' });
  const otherFiles = spacePaths(spaceRoot(spacesRoot, other.code));
  const swap = (name, part) => {
    const kept = fs.readFileSync(clientFiles[name]);
    fs.copyFileSync(otherFiles[name], clientFiles[name]);
    assert.throws(() => openSpace({ ...app, code: client.code }), repair(part));
    fs.writeFileSync(clientFiles[name], kept);
  };
  swap('key', 'key');
  swap('research', 'research');
  swap('about', 'code');
  // Also when someone writes the right code in the other key file.
  const forged = { ...JSON.parse(fs.readFileSync(otherFiles.key, 'utf8')), code: client.code };
  fs.writeFileSync(clientFiles.key, JSON.stringify(forged));
  assert.throws(() => openSpace({ ...app, code: client.code }), repair('key'));

  fs.renameSync(clientFiles.root, `${clientFiles.root}-real`);
  fs.symlinkSync(`${clientFiles.root}-real`, clientFiles.root);
  assert.throws(() => openSpace({ ...app, code: client.code }), repair('folder'));
});

test('a missing or different app key is a repair, and never makes a new one', (t) => {
  const { app, client, configDir } = twoSpaces(t);
  const filePath = path.join(configDir, 'app.key');
  fs.rmSync(filePath);
  assert.throws(() => openSpace({ ...app, code: client.code }), repair('app-key'));
  assert.throws(() => createSpace({ ...app, name: 'B', kind: 'client' }), repair('app-key'));
  assert.equal(fs.existsSync(filePath), false);
  fs.writeFileSync(filePath, crypto.randomBytes(32).toString('hex'));
  assert.throws(() => openSpace({ ...app, code: client.code }), repair('app-key'));
  fs.writeFileSync(filePath, 'half a key');
  assert.throws(() => openSpace({ ...app, code: client.code }), { code: 'unavailable' });
});

test('the app key is added to the Keychain without replacing one, and is read back', () => {
  const keychain = (stored, { keeps = true } = {}) => {
    const seen = [];
    const execFileImpl = (_cmd, args, { input } = {}) => {
      if (args[0] !== '-i') {
        if (stored) return stored;
        throw Object.assign(new Error('could not be found'), { status: 44 });
      }
      seen.push(input);
      if (keeps) stored ??= input.match(/[a-f0-9]{64}/)[0];
      return '';
    };
    return { seen, store: new KeychainAppKey({ execFileImpl }) };
  };
  const empty = keychain(null);
  assert.equal(findOrMakeAppKey(empty.store).length, 32);
  assert.equal(empty.seen.length, 1);
  assert.doesNotMatch(empty.seen[0], / -U/);

  const full = keychain(FIRST_KEY);
  assert.equal(findOrMakeAppKey(full.store).toString('hex'), FIRST_KEY);
  assert.equal(full.seen.length, 0);

  assert.throws(() => findOrMakeAppKey(keychain(null, { keeps: false }).store), { code: 'unavailable' });
  const shut = new KeychainAppKey({
    execFileImpl: () => {
      throw Object.assign(new Error('User interaction is not allowed'), { status: 36 });
    },
  });
  assert.throws(() => findOrMakeAppKey(shut), { code: 'unavailable' }, "can't read is not the same as not there");

  const pick = (env, platform) => createAppKeyStore({ configDir: '/c', env, platform }).constructor.name;
  assert.equal(pick({}, 'darwin'), 'KeychainAppKey');
  assert.equal(pick({ THOUGHTKNOT_DISABLE_KEYCHAIN: '1' }, 'darwin'), 'FileAppKey');
});

test('a stop at any moment while making one leaves nothing in the list, and is cleared', (t) => {
  const { app, client, spacesRoot } = twoSpaces(t);
  const listed = readSpaceList(app).spaces.length;
  const { fsyncSync } = fs;
  let stops = 0;
  t.after(() => (fs.fsyncSync = fsyncSync));
  for (let at = 1; ; at += 1) {
    let left = at;
    fs.fsyncSync = (fd) => {
      left -= 1;
      if (left === 0) throw new Error('stopped');
      return fsyncSync(fd);
    };
    let made = null;
    try {
      made = createSpace({ ...app, name: `Try ${at}`, kind: 'client' });
    } catch (err) {
      assert.equal(err.message, 'stopped');
    }
    fs.fsyncSync = fsyncSync;
    if (made) break;
    stops += 1;
    const inList = readSpaceList(app).spaces.map((s) => s.code);
    clearHalfMadeSpaces(app);
    assert.deepEqual(fs.readdirSync(spacesRoot).sort(), inList.filter((c) => c !== inList[0]).sort());
    for (const code of inList.slice(1)) openSpace({ ...app, code }).close();
  }
  assert.ok(stops >= 8, `stopped at ${stops} moments`);
  assert.ok(readSpaceList(app).spaces.length > listed);
  openSpace({ ...app, code: client.code }).close();
});

test('clearing never touches a folder without the mark, or one that is in the list', (t) => {
  const { app, clientFiles, spacesRoot } = twoSpaces(t);
  fs.writeFileSync(clientFiles.beingMade, '{}');
  const unknown = path.join(spacesRoot, newSpaceCode());
  fs.mkdirSync(unknown);
  fs.writeFileSync(path.join(unknown, 'research.sqlite'), 'somebody');
  assert.deepEqual(clearHalfMadeSpaces(app), []);
  assert.ok(fs.existsSync(unknown) && fs.existsSync(clientFiles.research));
  assert.equal(fs.existsSync(clientFiles.beingMade), false, 'a finished one loses the mark');
});

test('one folder that can not be put right does not keep the others shut', (t) => {
  const { app, client, clientFiles } = twoSpaces(t);
  const other = createSpace({ ...app, name: 'Client B', kind: 'client' });
  const left = spaceRoot(app.spacesRoot, newSpaceCode());
  fs.mkdirSync(left);
  fs.writeFileSync(spacePaths(left).beingMade, '');
  // Folders where the app has files, so neither can be taken away or saved over.
  fs.mkdirSync(clientFiles.beingMade);
  const heard = [];
  const onFault = (err) => heard.push(err.code);
  assert.deepEqual(clearHalfMadeSpaces(app, { onFault }), [path.basename(left)]);
  assert.equal(heard.length, 1);

  for (const { code } of [client, other]) changeSpaceState(app, code, { from: 'ready', to: 'updating' });
  fs.rmSync(clientFiles.about);
  fs.mkdirSync(clientFiles.about);
  assert.deepEqual(settleSpaceStates(app, { onFault }), [other.code]);
  assert.equal(heard.length, 2);
  openSpace({ ...app, code: other.code }).close();
});

test('only a workspace that is ready opens, and a wrong code gives one answer', (t) => {
  const { app, client, configDir } = twoSpaces(t);
  const move = (from, to) => changeSpaceState(app, client.code, { from, to });
  move('ready', 'archived');
  assert.throws(() => openSpace({ ...app, code: client.code }), { code: 'unavailable', state: 'archived' });
  assert.throws(() => move('ready', 'updating'), { code: 'conflict' });
  move('archived', 'ready');
  assert.throws(() => move('ready', 'ready'), { code: 'schema' });
  openSpace({ ...app, code: client.code }).close();
  const answers = [newSpaceCode(), '../vault', undefined].map((code) => {
    try {
      openSpace({ ...app, code }).close();
    } catch (err) {
      return `${err.code} ${err.message}`;
    }
    return 'opened';
  });
  assert.equal(new Set(answers).size, 1);
  assert.match(answers[0], /^not_found/);
  assert.equal(readSpaceList(app).spaces.length, 2);
  assert.ok(fs.existsSync(lastGoodPath(configDir)));
});

test('a job that needs the workspace alone waits for holds, and new ones are refused', async (t) => {
  const { app, client } = twoSpaces(t);
  const { code } = client;
  const state = () => readSpaceList(app).spaces[1].state;
  const alone = (options, job) => runAlone(app, code, options, job);

  const open = openSpace({ ...app, code });
  await assert.rejects(
    alone({ during: 'updating', waitMs: 60 }, () => assert.fail('ran while in use')),
    { code: 'unavailable' },
  );
  assert.equal(state(), 'ready', 'it goes back when it could not start');

  const job = alone({ during: 'updating', waitMs: 5000 }, () => 'done');
  assert.throws(() => openSpace({ ...app, code }), { code: 'unavailable' });
  open.close();
  assert.equal(await job, 'done');
  assert.equal(state(), 'ready');

  await assert.rejects(
    alone({ during: 'restoring' }, () => Promise.reject(new Error('half way'))),
    /half way/,
  );
  assert.equal(state(), 'repair');
});

test('a hold ends when its program is killed, and the workspace is as it was before', async (t) => {
  const { app, client, configDir } = twoSpaces(t);
  const { code } = client;
  const script = `import { holdSpace } from ${JSON.stringify(path.join(SRC, 'space-locks.mjs'))};
    holdSpace(${JSON.stringify(configDir)}, ${JSON.stringify(code)});
    globalThis.gc(); console.log('held'); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--expose-gc', '--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => child.kill('SIGKILL'));
  await once(child.stdout, 'data');
  assert.equal(tryAlone(configDir, code), null);
  holdSpace(configDir, code)();

  changeSpaceState(app, code, { from: 'ready', to: 'updating' });
  assert.deepEqual(settleSpaceStates(app), [], 'still running');
  child.kill('SIGKILL');
  (await waitUntilAlone(configDir, code, { waitMs: 5000 }))();
  assert.deepEqual(settleSpaceStates(app), [code]);
  assert.equal(readSpaceList(app).spaces[1].state, 'ready');
});

test('one with an older format is not opened by a program that may not update it', (t) => {
  const { app, client, clientFiles } = twoSpaces(t);
  const setVersion = openSpace({ ...app, code: client.code });
  setVersion.db.writeImmediate((raw) => raw.exec("UPDATE vault_meta SET value = '1' WHERE key = 'schema_version'"));
  setVersion.close();
  const before = fs.readFileSync(clientFiles.research);
  assert.throws(() => openSpace({ ...app, code: client.code }), { code: 'precondition' });
  assert.deepEqual(fs.readFileSync(clientFiles.research), before);
});

test('the list can be made again from the folders, without access for assistants', (t) => {
  const { app, first, client, clientFiles, configDir, spacesRoot, withFirst, keyStore } = twoSpaces(t);
  const lost = createSpace({ ...app, name: 'Lost key', kind: 'personal' });
  assert.throws(() => withFirst(rebuildSpaceList), { code: 'already_exists' });
  changeSpaceState(app, client.code, { from: 'ready', to: 'archived' });
  fs.rmSync(spacePaths(spaceRoot(spacesRoot, lost.code)).key);
  fs.cpSync(clientFiles.root, path.join(spacesRoot, 'copy of a client'), { recursive: true });
  fs.writeFileSync(listPath(configDir), 'damaged');

  const { list, odd } = withFirst(rebuildSpaceList);
  assert.deepEqual(odd, ['copy of a client']);
  assert.ok(list.rebuiltAt);
  const byCode = new Map(list.spaces.map((s) => [s.code, s]));
  assert.equal(byCode.get(first.code).first, true);
  assert.equal(byCode.get(client.code).state, 'archived');
  assert.equal(byCode.get(lost.code).state, 'repair');
  assert.deepEqual(byCode.get(lost.code).holds, ['research', 'private']);
  assert.deepEqual(
    list.connections.map((one) => [one.kind, one.isOn]),
    [
      ['open', false],
      ['outside', false],
      ['plugin', true],
    ],
  );
  assert.deepEqual(list.connections.at(-1).spaces, [], 'the plugin has to be given each one again');
  assert.equal(readSpaceNames(list, keyStore.find()).get(client.code), 'Client A');
  assert.equal(fs.readdirSync(configDir).filter((f) => f.startsWith('spaces.damaged-')).length, 1);
});

test('without the app key the first workspace can work again, and the others wait for the recovery key', (t) => {
  const { app, first, client, clientFiles, configDir, withFirst } = twoSpaces(t);
  const filePath = path.join(configDir, 'app.key');
  const wrapped = fs.readFileSync(clientFiles.key);
  fs.rmSync(filePath);
  assert.throws(() => openSpace({ ...app, code: first.code }), repair('app-key'));
  assert.throws(() => withFirst(rebuildSpaceList), repair('app-key'));
  assert.equal(fs.existsSync(filePath), false);

  const good = fs.readFileSync(listPath(configDir), 'utf8');
  fs.writeFileSync(filePath, crypto.randomBytes(32).toString('hex'));
  assert.throws(() => withFirst(rebuildSpaceList), repair('app-key'));
  assert.equal(fs.readFileSync(listPath(configDir), 'utf8'), good, 'another key never replaces a good list');
  fs.rmSync(filePath);

  const { list } = withFirst((ctx) => rebuildSpaceList({ ...ctx, newAppKey: true }));
  assert.deepEqual(
    list.spaces.map((s) => [s.code, s.state]),
    [
      [first.code, 'ready'],
      [client.code, 'repair'],
    ],
  );
  openSpace({ ...app, code: first.code }).close();
  assert.deepEqual(fs.readFileSync(clientFiles.key), wrapped);
});
