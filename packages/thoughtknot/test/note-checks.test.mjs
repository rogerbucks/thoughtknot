// proves: storage_contract
// The tick box: many checks in one entry, only for what was on screen, and only by the user (#3352).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkItems, listChecksOf, restoreChecks, uncheckItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

async function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-checks-'));
  const accessSecret = 'made-up-test-secret-0123456789';
  const srv = createStudioServer({
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    accessSecret,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => srv.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: accessSecret }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const { csrf } = await login.json();
  const call = async (url, { method = 'GET', body, token = csrf } = {}) => {
    const r = await fetch(`${base}/api/core/research${url}`, {
      method,
      headers: { cookie, 'content-type': 'application/json', ...(token ? { 'x-thoughtknot-csrf': token } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const coordinator = srv.store?.coordinator || srv.coordinator;
  const { researchDb: db, researchRepo: repo } = coordinator;
  repo.createNode({ id: 'plan', role: 'container', kind: 'note', title: 'Garden plan', topic: 'garden' });
  for (const id of ['gate', 'seeds', 'bed']) {
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json: { note: id } });
    repo.createPlacement({ id: `p-${id}`, parent_id: 'plan', child_id: id });
  }
  const seen = (...ids) =>
    ids.map((id) => withFingerprint(repo.getNode(id))).map(({ id, fingerprint }) => ({ id, fingerprint }));
  const checked = () => ['plan', 'gate', 'seeds', 'bed'].filter((id) => repo.getNode(id).trust_status === 'official');
  return { call, db, repo, seen, checked, coordinator, store: srv.store };
}

test('one press checks what was seen, in one entry that survives tidying the change log', async (t) => {
  const { db, repo, seen, checked } = await start(t);
  const out = checkItems(db, { noteId: 'plan', items: seen('plan', 'gate', 'seeds') }, {});
  assert.deepEqual(out.checked, ['plan', 'gate', 'seeds']);
  assert.deepEqual(checked(), ['plan', 'gate', 'seeds']);
  assert.equal(repo.listRevisions({ txId: out.entry }).length, 3);
  repo.compactRevisions({ olderThanIso: '2999-01-01T00:00:00.000Z' });
  assert.deepEqual(listChecksOf(db, 'plan').sort(), ['gate', 'plan', 'seeds']);
});

test('an item that changed after it was shown is left alone and named', async (t) => {
  const { db, repo, seen, checked } = await start(t);
  const items = seen('plan', 'gate', 'seeds');
  repo.updateNode('gate', 1, { title: 'Fix the gate today' });
  const out = checkItems(db, { noteId: 'plan', items }, {});
  assert.deepEqual(out.changed, ['gate']);
  assert.deepEqual(checked(), ['plan', 'seeds']);
});

test('taking the tick off removes only the checks it added', async (t) => {
  const { db, repo, seen, checked } = await start(t);
  repo.updateNode('bed', 1, { trust_status: 'working' });
  checkItems(db, { noteId: 'gate', items: seen('gate') }, {});
  checkItems(db, { noteId: 'plan', items: seen('plan', 'gate', 'seeds', 'bed') }, {});
  assert.deepEqual(listChecksOf(db, 'gate'), ['gate']);
  const off = uncheckItems(db, { noteId: 'plan' }, {});
  assert.deepEqual(off.unchecked.sort(), ['bed', 'plan', 'seeds']);
  assert.deepEqual(checked(), ['gate']);
  assert.equal(repo.getNode('bed').trust_status, 'working', 'the label from before the check returns');
});

test('undo gives each check back its own date and owner, unless the item has changed', async (t) => {
  const { db, repo, seen, checked } = await start(t);
  checkItems(db, { noteId: 'plan', items: seen('plan', 'gate', 'seeds') }, {});
  const date = repo.getNode('seeds').verified_at;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const off = uncheckItems(db, { noteId: 'bed', items: seen('plan', 'gate', 'seeds') }, {});
  repo.updateNode('gate', repo.getNode('gate').rev, { title: 'New words' });
  const back = restoreChecks(db, { entry: off.entry }, {});
  assert.deepEqual(back.changed, ['gate']);
  assert.deepEqual(checked(), ['plan', 'seeds']);
  assert.equal(repo.getNode('seeds').verified_at, date);
  assert.deepEqual(listChecksOf(db, 'plan').sort(), ['plan', 'seeds']);
});

test('a later edit takes the check off, and it no longer counts as the tick', async (t) => {
  const { db, repo, seen } = await start(t);
  checkItems(db, { noteId: 'plan', items: seen('plan', 'gate') }, {});
  repo.updateNode('gate', repo.getNode('gate').rev, { content_json: { note: 'other words' } });
  assert.deepEqual(listChecksOf(db, 'plan'), ['plan']);
});

test('bad requests change nothing', async (t) => {
  const { db, checked, seen } = await start(t);
  const refuse = (input, code) => assert.throws(() => checkItems(db, input, {}), { code });
  refuse({ noteId: 'nope', items: seen('gate') }, 'not_found');
  refuse({ noteId: 'plan', items: [] }, 'schema');
  refuse({ noteId: 'plan', items: [{ id: 'gate' }] }, 'schema');
  refuse(
    { noteId: 'plan', items: Array.from({ length: 1001 }, (_, i) => ({ id: `x${i}`, fingerprint: '' })) },
    'oversized',
  );
  assert.throws(() => restoreChecks(db, { entry: 'check/plan/x' }, {}), { code: 'schema' });
  assert.deepEqual(checked(), []);
});

test('the web routes work for the signed-in user, and need the page token', async (t) => {
  const { call, checked } = await start(t);
  const { data } = await call('/nodes?fingerprints=true');
  const items = data.nodes.filter((n) => n.topic === 'garden').map(({ id, fingerprint }) => ({ id, fingerprint }));
  const body = { note_id: 'plan', items };
  assert.equal((await call('/checks', { method: 'POST', body, token: null })).status, 403);
  assert.equal((await call('/checks', { method: 'POST', body })).data.checked.length, 4);
  assert.equal((await call('/checks?note_id=plan')).data.ids.length, 4);
  const off = await call('/checks/off', { method: 'POST', body: { note_id: 'plan', ids: ['gate'] } });
  assert.deepEqual(off.data.unchecked, ['gate']);
  assert.equal(checked().length, 3);
  assert.equal((await call('/checks/restore', { method: 'POST', body: { entry: off.data.entry } })).status, 200);
  assert.equal(checked().length, 4);
  assert.equal((await call('/nodes')).data.nodes[0].fingerprint, undefined);
});

test('an assistant can not check, uncheck, undo or ask who checked', async (t) => {
  const { db, seen, checked, coordinator } = await start(t);
  const items = seen('plan', 'gate');
  checkItems(db, { noteId: 'plan', items: seen('seeds') }, {});
  for (const [method, url, body] of [
    ['POST', '/checks', { note_id: 'plan', items }],
    ['POST', '/checks', { note_id: 'plan', items, actor_kind: 'human', actor_id: 'human' }],
    ['POST', '/checks/off', { note_id: 'plan' }],
    ['POST', '/checks/restore', { entry: 'uncheck/plan/x' }],
    ['GET', '/checks?note_id=plan'],
    ['POST', '/%63hecks', { note_id: 'plan', items }],
  ]) {
    const out = await dispatchMcpCoreRequest(1, { method, path: url, body }, { coordinator });
    assert.equal(out.result.structuredContent.ok, false, `${method} ${url}`);
  }
  const log = await dispatchMcpCoreRequest(1, { method: 'GET', path: '/revisions?limit=2000' }, { coordinator });
  assert.doesNotMatch(JSON.stringify(log), /check\/plan/);
  assert.deepEqual(checked(), ['seeds']);
  for (const act of [checkItems, uncheckItems, restoreChecks]) {
    assert.throws(() => act(db, { noteId: 'plan', items }, { actorKind: 'ai' }), { code: 'forbidden' });
  }
});

test('a tick goes with every copy of a record, so an older save can not remove it', async (t) => {
  const { db, repo, store } = await start(t);
  const save = (record, source = 'host') =>
    store.save({ zone: 'research', collection: 'items', id: 'roses', record, source, confirmedByHost: false });
  const rose = { id: 'roses', kind: 'note', topic: 'garden', name: 'Roses', note: 'Prune', trust_status: 'working' };
  save({ ...rose, status: 'active', rev: 1 });
  const nodeId = db.db.prepare("SELECT id FROM nodes WHERE title = 'Roses'").get().id;
  const item = () => [{ id: nodeId, fingerprint: withFingerprint(repo.getNode(nodeId)).fingerprint }];
  const old = store.get('research', 'items', 'roses');

  checkItems(db, { noteId: nodeId, items: item() }, {});
  const now = store.get('research', 'items', 'roses');
  assert.equal(now.trust_status, 'official');
  assert.equal(now.status, old.status, "the record's own word stays");
  assert.throws(() => save({ ...old, x: 5, rev: old.rev + 1 }), /Stale save/);
  assert.equal(repo.getNode(nodeId).trust_status, 'official');

  save({ ...now, x: 5, rev: now.rev + 1 });
  assert.equal(repo.getNode(nodeId).trust_status, 'official', 'moving a checked item keeps its check');
  uncheckItems(db, { noteId: nodeId }, {});
  const off = store.get('research', 'items', 'roses');
  save({ ...off, x: 9, rev: off.rev + 1 });
  assert.equal(repo.getNode(nodeId).trust_status, 'working');
  assert.equal(store.get('research', 'items', 'roses').trust_status, 'working');
});

test('checks that were taken off can still be put back after the change log is tidied', async (t) => {
  const { db, repo, seen, checked } = await start(t);
  checkItems(db, { noteId: 'plan', items: seen('plan', 'gate') }, {});
  const off = uncheckItems(db, { noteId: 'plan' }, {});
  repo.updateNode('gate', repo.getNode('gate').rev, { title: 'One' });
  repo.updateNode('gate', repo.getNode('gate').rev, { title: 'Two' });
  repo.compactRevisions({ olderThanIso: '2999-01-01T00:00:00.000Z' });
  assert.deepEqual(restoreChecks(db, { entry: off.entry }, {}).changed, ['gate']);
  assert.deepEqual(checked(), ['plan']);
});
