// proves: security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import {
  findConnection,
  hasOkay,
  requireSpaceFor,
  spacesFor,
  withConnectionOn,
  withJobs,
  withLevel,
  withLevelsOf,
  withNewConnection,
  withOkay,
  withSpaceGiven,
  withSpaceTaken,
  withoutConnection,
} from '../src/space-access.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { changeSpaceState, listPath, readSpaceList } from '../src/space-list.mjs';
import { rebuildSpaceList } from '../src/space-rebuild.mjs';
import { adoptFirstSpace, changeAccess, createSpace, openSpace } from '../src/spaces.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

const findOne = (all, id) => all.find((one) => one.id === id);

/** The first workspace, one for client A and one for client B. */
function three(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-access-'));
  const configDir = path.join(home, 'config');
  const firstKeys = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
  const keyStore = new FileAppKey({ filePath: path.join(configDir, 'app.key') });
  const app = { configDir, spacesRoot: path.join(home, 'spaces'), keyStore, firstKeys };
  const vaultRoot = path.join(home, 'vault');
  const db = openResearchDb({ dbPath: path.join(vaultRoot, 'research.sqlite'), keyProvider: firstKeys });
  t.after(() => {
    db.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const start = () => adoptFirstSpace({ ...app, vaultRoot, db });
  const first = start().code;
  const [a, b] = ['A', 'B'].map((name) => createSpace({ ...app, name, kind: 'client' }).code);
  const list = () => readSpaceList(app);
  const change = (fn) => changeAccess(app, fn);
  /** Adds a connection, saves it, and returns its id and its secret. */
  const connect = (about, ...codes) => {
    let made;
    change((now) => {
      made = withNewConnection(now, { scope: { topics: ['workspace-main'] }, ...about });
      return codes.reduce((all, code) => withSpaceGiven(all, made.connection.id, code), made.list);
    });
    return { id: made.connection.id, secret: made.secret };
  };
  const has = (secret) => {
    const found = findConnection(list(), secret);
    return found && spacesFor(list(), found).map((entry) => entry.code);
  };
  return { app, vaultRoot, db, start, first, a, b, list, change, connect, has };
}

test('at the update, an assistant without a secret has the first workspace and never another', (t) => {
  const { app, first, a, list, change, has } = three(t);
  assert.deepEqual(has(null), [first]);
  const { id } = findConnection(list(), null);
  assert.throws(() => change((now) => withSpaceGiven(now, id, a)), { code: 'precondition' });

  changeSpaceState(app, first, { from: 'ready', to: 'archived' });
  changeSpaceState(app, first, { from: 'archived', to: 'ready' });
  assert.deepEqual(has(null), [], 'no assistant comes back with the notes');
});

test('a connection is known by its secret, has only what it was given, and loses it at once', (t) => {
  const { app, a, b, list, change, connect, has } = three(t);
  const { id, secret } = connect({ kind: 'plugin', name: 'Antigravity', level: 'trusted' }, a);
  assert.deepEqual(has(secret), [a]);
  assert.equal(fs.readFileSync(listPath(app.configDir), 'utf8').includes(secret), false, 'only a hash is kept');
  for (const wrong of ['', 'tk_con_', secret.slice(0, -1), `${secret}0`, secret.toUpperCase(), 7, undefined, {}]) {
    assert.equal(has(wrong), null, String(wrong));
  }

  const one = findConnection(list(), secret);
  const answers = [b, 'nosuchcode12', undefined, '__proto__'].map((code) => {
    try {
      return requireSpaceFor(list(), one, code);
    } catch (err) {
      return `${err.code} ${err.message}`;
    }
  });
  assert.equal(new Set(answers).size, 1, 'one that it was not given and one that is not there are the same');
  assert.match(answers[0], /^not_found/);

  change((now) => withSpaceTaken(now, id, a));
  assert.deepEqual(has(secret), []);
  change((now) => withConnectionOn(withSpaceGiven(now, id, b), id, false));
  assert.equal(has(secret), null);
  change((now) => withoutConnection(now, id));
  assert.equal(has(secret), null);
  assert.throws(() => change((now) => withoutConnection(now, id)), { code: 'not_found' });
});

test('the workspace has to accept how far a connection is trusted, whichever of the two changes', (t) => {
  const { a, b, first, change, connect, has } = three(t);
  const { id, secret } = connect({ kind: 'token', name: 'Grok' });
  assert.throws(() => change((now) => withSpaceGiven(now, id, a)), { code: 'precondition' }, 'it starts as untrusted');
  change((now) => withSpaceGiven(now, id, first));
  assert.deepEqual(has(secret), [first], 'the first one takes who it took before');
  assert.throws(() => change((now) => withSpaceGiven(withLevel(now, id, 'trusted'), id, b)), /one workspace/);

  change((now) => withSpaceGiven(withLevel(withSpaceTaken(now, id, first), id, 'trusted'), id, a));
  assert.deepEqual(has(secret), [a]);
  change((now) => withLevelsOf(now, a, ['secure']));
  assert.deepEqual(has(secret), []);
  change((now) => withLevelsOf(now, a, ['secure', 'trusted']));
  assert.deepEqual(has(secret), [], 'it does not come back by itself');
  change((now) => withJobs(withSpaceGiven(now, id, a), id, { upkeep: 'yes', write: 'yes' }));
  assert.deepEqual(has(secret), [a]);
  change((now) => withLevel(now, id, 'untrusted'));
  assert.deepEqual(has(secret), []);
  assert.throws(() => change((now) => withJobs(now, id, { write: 'yes' })), { code: 'precondition' });
  const { connections } = change((now) => withLevel(now, id, 'trusted'));
  assert.deepEqual(connections.find((one) => one.id === id).jobs, {}, 'nor does what it could do');
  assert.deepEqual(has(secret), []);
  for (const level of ['', 'Trusted', 'all', null, undefined]) {
    assert.throws(() => change((now) => withLevel(now, id, level)), { code: 'schema' });
    assert.throws(() => change((now) => withLevelsOf(now, a, [level])), { code: 'schema' });
  }
});

test('one from outside is never secure, and a setting that is not known is refused', (t) => {
  const { a, list, change, connect } = three(t);
  const { id } = connect({ kind: 'plugin', name: 'Claude', level: 'trusted' }, a);
  assert.throws(() => change((now) => withLevel(now, id, 'secure')), { code: 'schema' });
  for (const jobs of [null, [], { cooking: 'yes' }, { finance: 'maybe' }]) {
    assert.throws(() => change((now) => withJobs(now, id, jobs)), { code: 'schema' });
    if (jobs) assert.throws(() => change((now) => withLevelsOf(now, a, ['trusted'], jobs)), { code: 'schema' });
  }
  change((now) => withLevelsOf(withJobs(now, id, { finance: 'yes' }), a, ['trusted'], { write: 'no' }));
  assert.deepEqual(findOne(list().connections, id).jobs, { finance: 'yes' });
  change((now) => withLevelsOf(now, a, ['secure', 'trusted']));
  assert.deepEqual(list().spaces.find((one) => one.code === a).jobs, { write: 'no' }, 'they stay when not named');
});

test('one with only private notes, or that is not ready, is given to nobody', (t) => {
  const { app, a, list, connect, has } = three(t);
  const { id, secret } = connect({ kind: 'plugin', name: 'Antigravity', level: 'trusted' }, a);
  const onlyPrivate = { ...list(), spaces: list().spaces.map((s) => ({ ...s, holds: ['private'] })) };
  assert.throws(() => withSpaceGiven(onlyPrivate, id, a), { code: 'precondition' });
  assert.deepEqual(spacesFor(onlyPrivate, findConnection(onlyPrivate, secret)), []);
  changeSpaceState(app, a, { from: 'ready', to: 'archived' });
  assert.deepEqual(has(secret), []);
});

test('an older copy of the list is refused, so access that was taken back stays away', (t) => {
  const { app, vaultRoot, db, start, a, list, change, connect, has } = three(t);
  const { id, secret } = connect({ kind: 'plugin', name: 'Antigravity', level: 'trusted' }, a);
  const older = fs.readFileSync(listPath(app.configDir));
  change((now) => withSpaceTaken(now, id, a));
  const newest = list().number;

  fs.writeFileSync(listPath(app.configDir), older);
  assert.deepEqual(has(secret), [a], 'its seal is good');
  assert.throws(() => openSpace({ ...app, code: a, readonly: true }), { code: 'needs_repair', part: 'list' });

  // Here the first one was put back too, so only the other workspace knows.
  const { list: again } = rebuildSpaceList({ ...app, vaultRoot, db });
  assert.ok(again.number > newest);
  assert.equal(has(secret), null);
  assert.equal(has(null), null);
  start();
  openSpace({ ...app, code: a }).close();
});

test('the first database is told at once, and only when it is the right one', (t) => {
  const { app, vaultRoot, db, a, start } = three(t);
  const older = fs.readFileSync(listPath(app.configDir));
  changeAccess({ ...app, db }, (now) => withLevelsOf(now, a, ['secure']));
  fs.writeFileSync(listPath(app.configDir), older);
  assert.throws(start, { code: 'needs_repair', part: 'list' });
  const { list } = rebuildSpaceList({ ...app, vaultRoot, db });

  const before = db.meta().space_list_seen;
  changeAccess(app, (now) => withLevelsOf(now, a, ['secure']));
  assert.throws(() => adoptFirstSpace({ ...app, vaultRoot: '/elsewhere', db }), { part: 'place' });
  assert.equal(db.meta().space_list_seen, before);
  assert.equal(before, String(list.number));
});

test('a busy database does not undo or stop a change of access', (t) => {
  const { app, db, a, list, change } = three(t);
  const busy = () => {
    throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
  };
  const asBusy = { meta: () => db.meta(), writeImmediate: busy };
  changeAccess({ ...app, db: asBusy }, (now) => withLevelsOf(now, a, ['secure']));
  assert.deepEqual(list().spaces.find((one) => one.code === a).levels, ['secure']);
  change((now) => withLevelsOf(now, a, ['trusted']));
});

test('an OK for one hour ends when the user changes how far they trust the assistant', () => {
  const code = 'aaaaaaaaaaa1';
  const spaces = [{ code, levels: ['trusted', 'untrusted'], state: 'ready', holds: ['research'], jobs: {} }];
  const about = { kind: 'plugin', name: 'Antigravity', level: 'trusted', scope: { topics: ['workspace-main'] } };
  const { list, connection } = withNewConnection({ connections: [], spaces }, about);
  const allowed = withOkay(withSpaceGiven(list, connection.id, code), connection.id, { code, jobs: ['write'] });
  assert.equal(hasOkay(allowed.connections[0], code, 'write'), true);
  assert.equal(hasOkay(withLevel(allowed, connection.id, 'trusted').connections[0], code, 'write'), false);
});
