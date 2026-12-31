// proves: storage_contract
// Undo and redo from the change log: everything goes back as it was, nothing changed since is lost, and an assistant
// can only step through its own changes (#3359).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { listInkStrokes, listPlacements } from '../src/core-repo-crud.mjs';
import { promoteNodeToContainer } from '../src/core-constraints.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { writeVaultEdge } from '../src/sqlite-vault-links.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const TABLES = [
  'nodes',
  'edges',
  'placements',
  'spans',
  'ink_strokes',
  'timeline_tracks',
  'timeline_cues',
  'view_overrides',
  'node_tags',
];
const MAC = 'device-of-the-mac';
const PHONE = 'device-of-the-phone';

/** The real routes on a throwaway vault. `mac` and `phone` are two devices of the user, `ai` is an assistant. */
function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-undo-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const dbPath = path.join(dir, 'research.sqlite');
  const fx = { db: openResearchDb({ dbPath, keyProvider }), dir };
  fx.repo = new CoreRepository(fx.db);
  const coordinator = {
    get researchDb() {
      return fx.db;
    },
    get researchRepo() {
      return fx.repo;
    },
  };
  t.after(() => {
    fx.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const send = async (method, at, body) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { method, headers: { 'content-type': 'application/json' } });
    const out = { text: '' };
    const res = { writeHead: (code) => ((out.status = code), res), write: (c) => (out.text += c), end };
    function end(chunk) {
      if (chunk) out.text += chunk;
    }
    const url = new URL(`/api/core/research${at}`, 'http://127.0.0.1');
    assert.ok(await handleCoreRoutes({ req, res, method, pathname: url.pathname, url, coordinator }), at);
    return JSON.parse(out.text);
  };
  const mark = (at, by, step) => `${at}${at.includes('?') ? '&' : '?'}by=${by}${step ? `&step=${step}` : ''}`;
  const device = (by) => ({
    get: (at) => send('GET', mark(at, by)),
    post: (at, body, step) => send('POST', mark(at, by, step), body),
    patch: (at, rev, patch, step) => send('PATCH', mark(at, by, step), { expected_rev: rev, patch }),
    del: (at, step) => send('DELETE', mark(at, by, step)),
    /** Undoes or redoes whatever is next. */
    async go(kind, more = {}) {
      const next = (await send('GET', mark('/steps', by)))[kind];
      assert.ok(next, `nothing to ${kind}`);
      return send('POST', mark(`/steps/${kind}`, by), { step: next.step, ...more });
    },
  });
  const ai = async (method, at, body) => {
    const out = await dispatchMcpCoreRequest(1, { method, path: at, body }, { coordinator });
    return out.result.structuredContent;
  };
  const reopen = () => {
    fx.db.close();
    fx.db = openResearchDb({ dbPath, keyProvider });
    fx.repo = new CoreRepository(fx.db);
  };
  /** Everything that shows, without versions and times of saving. */
  const showing = () =>
    Object.fromEntries(
      TABLES.map((table) => {
        const rows = fx.db.db.prepare(`SELECT * FROM ${table}`).all();
        const plain = ({ rev: _r, updated_at: _u, updated_by_kind: _b, ...row }) => row;
        const live = rows.filter((r) => !r.deleted_at).map(plain);
        // A list of tags is written again, so when each was added is not kept.
        if (table !== 'node_tags') return [table, live];
        const seen = live.filter((r) => fx.repo.getNode(r.node_id));
        return [table, seen.map((r) => `${r.node_id} ${r.tag}`).sort()];
      }),
    );
  for (const id of ['garden', 'jobs', 'shed'])
    fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' });
  for (const id of ['gate', 'seeds', 'diary'])
    fx.repo.createNode({
      id,
      role: 'element',
      kind: 'note',
      title: id,
      topic: 'garden',
      content_json: { text: `About ${id}`, colour: 'green' },
    });
  for (const [i, [parent_id, child_id]] of [
    ['garden', 'jobs'],
    ['garden', 'diary'],
    ['jobs', 'gate'],
    ['jobs', 'seeds'],
  ].entries())
    fx.repo.createPlacement({ id: `${parent_id}-${child_id}`, parent_id, child_id, order_idx: i });
  const node = (id) => fx.repo.getNode(id, { includeDeleted: true });
  const inside = (id) => listPlacements(fx.db, { parentId: id }).map((p) => p.child_id);
  return Object.assign(fx, { mac: device(MAC), phone: device(PHONE), ai, reopen, showing, node, inside });
}

const stroke = { seq: 1, min_x: 0, min_y: 0, max_x: 1, max_y: 1, path_json: [[0, 0]], color: '#111111', width: 2 };

/** One of every change that the note screen can make, each as one step. */
const CHANGES = {
  'a new title': (fx) => fx.mac.patch('/nodes/gate', fx.node('gate').rev, { title: 'Front gate' }),
  'new words': (fx) => fx.mac.patch('/nodes/gate', fx.node('gate').rev, { content_json: { text: 'Oil it' } }),
  'an archived note': (fx) => fx.mac.patch('/nodes/gate', fx.node('gate').rev, { lifecycle_status: 'archived' }),
  'a tag': (fx) => fx.mac.post('/nodes/gate/tags', { tags: ['iron'] }),
  'a place moved': (fx) => fx.mac.patch('/placements/jobs-gate', 1, { x: 40, y: 60 }),
  'an item taken out': (fx) => fx.mac.del('/placements/jobs-gate'),
  'an item put in': (fx) => fx.mac.post('/placements', { parent_id: 'shed', child_id: 'gate' }),
  'a link': (fx) => fx.mac.post('/edges', { from_id: 'gate', to_id: 'seeds', kind: 'related' }),
  'a drawing': (fx) => fx.mac.post('/ink/annotate', { target_id: 'gate', strokes: [stroke] }),
  'a saved view': (fx) =>
    fx.mac.post('/view-overrides', { target_container_id: 'jobs', name: 'Mine', layout_mode: 'grid' }),
  'a deleted note that holds others': (fx) => fx.mac.del('/nodes/jobs'),
  'a timeline': (fx) => fx.mac.post('/timelines', { container_id: 'jobs', name: 'Tour' }),
  'items put in a group': (fx) =>
    fx.mac.post('/groups', { parent_id: 'jobs', places: ['jobs-seeds', 'jobs-gate'].map((id) => ({ id, rev: 1 })) }),
  'a note made a group': (fx) => fx.mac.post('/groups/convert', { id: 'gate', to: 'group', expected_rev: 1 }),
  'a group taken apart': (fx) => fx.mac.del('/nodes/steps'),
  'several requests that are one action': async (fx) => {
    const { node } = await fx.mac.post(
      '/nodes',
      { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' },
      'one-action-1',
    );
    await fx.mac.post(`/nodes/${node.id}/tags`, { tags: ['iron'] }, 'one-action-1');
    await fx.mac.post('/placements', { parent_id: 'jobs', child_id: node.id, order_idx: 9 }, 'one-action-1');
  },
};

for (const [what, change] of Object.entries(CHANGES)) {
  test(`undo and redo ${what}, twice over`, async (t) => {
    const fx = start(t);
    if (what === 'a group taken apart') {
      const group = { id: 'steps', role: 'container', kind: 'section', title: 'steps', topic: 'garden' };
      fx.repo.createNode(group);
      fx.repo.createPlacement({ parent_id: 'jobs', child_id: 'steps', order_idx: 2.5 });
      fx.repo.createPlacement({ parent_id: 'steps', child_id: 'shed', order_idx: 0 });
      fx.repo.createPlacement({ parent_id: 'steps', child_id: 'diary', order_idx: 1 });
    }
    const before = fx.showing();
    await change(fx);
    const after = fx.showing();
    assert.notDeepEqual(after, before);
    assert.equal((await fx.mac.get('/steps')).redo, null);
    for (let i = 0; i < 2; i += 1) {
      assert.equal((await fx.mac.go('undo')).status, 'done');
      assert.deepEqual(fx.showing(), before);
      assert.equal((await fx.mac.get('/steps')).undo, null, 'one action is one step');
      assert.equal((await fx.mac.go('redo')).status, 'done');
      const again = fx.showing();
      // What moved up from a deleted note gets places that are made afresh.
      const fresh = (all) => ({
        ...all,
        placements: all.placements.map((p) => [p.parent_id, p.child_id, p.order_idx]),
      });
      assert.deepEqual(fresh(again), fresh(after));
    }
  });
}

test('undo steps back through changes in order, still works after a restart, and a new change ends redo', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/gate', 1, { title: 'One' });
  await fx.mac.patch('/nodes/gate', 2, { title: 'Two' });
  await fx.mac.del('/nodes/seeds');
  fx.reopen();
  const said = [];
  for (let i = 0; i < 3; i += 1) said.push((await fx.mac.go('undo')).label);
  assert.deepEqual(said, ['Deleted "seeds"', 'Renamed "One" to "Two"', 'Renamed "gate" to "One"']);
  assert.equal(fx.node('gate').title, 'gate');
  assert.equal(fx.node('seeds').deleted_at, null);
  await fx.mac.go('redo');
  assert.equal(fx.node('gate').title, 'One');
  await fx.mac.patch('/nodes/diary', 1, { title: 'Log' });
  assert.equal((await fx.mac.get('/steps')).redo, null);
  assert.equal((await fx.mac.go('undo')).label, 'Renamed "diary" to "Log"');
  assert.equal((await fx.mac.go('undo')).label, 'Renamed "gate" to "One"');
});

test('undo leaves alone what another device or an assistant did, and each of those has its own', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/gate', 1, { title: 'Mine' });
  await fx.phone.patch('/nodes/seeds', 1, { title: 'From the phone' });
  await fx.ai('PATCH', '/nodes/diary?by=window-of-an-assistant', { expected_rev: 1, patch: { title: 'From a tool' } });
  await fx.mac.go('undo');
  assert.equal((await fx.mac.get('/steps')).undo, null);
  assert.deepEqual([fx.node('seeds').title, fx.node('diary').title], ['From the phone', 'From a tool']);
  const { changes } = await fx.mac.get('/steps/changes');
  assert.deepEqual(
    changes.slice(0, 3).map((c) => [c.label, c.by, c.undone]),
    [
      ['Renamed "diary" to "From a tool"', 'ai', false],
      ['Renamed "seeds" to "From the phone"', 'elsewhere', false],
      ['Renamed "gate" to "Mine"', 'here', true],
    ],
  );
  for (const c of changes.slice(0, 2)) await fx.mac.post('/steps/undo', { step: c.step });
  assert.deepEqual([fx.node('seeds').title, fx.node('diary').title], ['seeds', 'diary']);
  await assert.rejects(fx.mac.post('/steps/undo', { step: changes[0].step }), { code: 'conflict' });
});

test('changes to other parts of the same note are kept', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/gate', 1, { content_json: { text: 'Oil it', colour: 'green' } });
  await fx.phone.patch('/nodes/gate', 2, { content_json: { text: 'Oil it', colour: 'red' }, title: 'Front gate' });
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(JSON.parse(fx.node('gate').content_json), { text: 'About gate', colour: 'red' });
  assert.equal(fx.node('gate').title, 'Front gate');
});

test('when the same words changed since, both versions are shown and nothing is written until one is picked', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/gate', 1, { content_json: { text: 'Mine' } });
  await fx.phone.patch('/nodes/gate', 2, { content_json: { text: 'From the phone' } });
  const asked = await fx.mac.go('undo');
  assert.equal(asked.status, 'changed');
  assert.deepEqual(asked.parts, [
    { title: 'gate', part: 'content_json.text', was: 'About gate', now: 'From the phone' },
  ]);
  assert.equal(fx.node('gate').rev, 3);
  // The words changed again while the question was open, so it is asked again.
  await fx.phone.patch('/nodes/gate', 3, { content_json: { text: 'Later still' } });
  const again = await fx.mac.go('undo', { pick: 'earlier', seen: asked.seen });
  assert.deepEqual([again.status, again.parts[0].now], ['changed', 'Later still']);
  assert.equal((await fx.mac.go('undo', { pick: 'earlier', seen: again.seen })).status, 'done');
  assert.equal(JSON.parse(fx.node('gate').content_json).text, 'About gate');
  await fx.mac.go('redo');
  assert.equal(JSON.parse(fx.node('gate').content_json).text, 'Later still');
});

test('keeping what is there now takes the change off the list', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/seeds', 1, { title: 'Earlier' });
  await fx.mac.patch('/nodes/gate', 1, { title: 'Mine' });
  await fx.phone.patch('/nodes/gate', 2, { title: 'From the phone' });
  const { seen } = await fx.mac.go('undo');
  assert.equal((await fx.mac.go('undo', { pick: 'now', seen })).status, 'kept');
  assert.equal(fx.node('gate').title, 'From the phone');
  assert.equal((await fx.mac.go('undo')).label, 'Renamed "seeds" to "Earlier"');
});

test('a check comes back when the words do, and not when something else changed', async (t) => {
  const fx = start(t);
  const check = async () => {
    const { nodes } = await fx.mac.get('/nodes?fingerprints=true');
    const items = nodes.filter((n) => n.id === 'gate').map(({ id, fingerprint }) => ({ id, fingerprint }));
    return fx.mac.post('/checks', { note_id: 'jobs', items });
  };
  await check();
  const when = fx.node('gate').verified_at;
  await fx.mac.patch('/nodes/gate', 2, { content_json: { text: 'Oil it' } });
  await fx.mac.patch('/nodes/gate', 3, { content_json: { text: 'Oil it twice' } });
  assert.equal(fx.node('gate').trust_status, 'not checked');
  await fx.mac.go('undo');
  assert.equal(fx.node('gate').trust_status, 'not checked');
  await fx.mac.go('undo');
  assert.deepEqual([fx.node('gate').trust_status, fx.node('gate').verified_at], ['official', when]);
  assert.deepEqual((await fx.mac.get('/checks?note_id=jobs')).ids, ['gate'], 'it is still the tick on that note');
  assert.equal((await fx.mac.go('undo')).label, 'Checked "jobs"');
  assert.deepEqual([fx.node('gate').trust_status, fx.node('gate').verified_at], ['not checked', null]);
  await fx.mac.go('redo');
  await fx.mac.patch('/nodes/gate', fx.node('gate').rev, { content_json: { text: 'Paint it' } });
  await fx.phone.patch('/nodes/gate', fx.node('gate').rev, { title: 'Front gate' });
  const out = await fx.mac.go('undo');
  assert.deepEqual([out.status, out.unchecked, fx.node('gate').trust_status], ['done', 1, 'not checked']);
});

test('taking a check off can be undone, with its first date', async (t) => {
  const fx = start(t);
  const { nodes } = await fx.mac.get('/nodes?fingerprints=true');
  const items = nodes
    .filter((n) => ['gate', 'seeds'].includes(n.id))
    .map(({ id, fingerprint }) => ({ id, fingerprint }));
  await fx.mac.post('/checks', { note_id: 'jobs', items });
  const when = fx.node('gate').verified_at;
  await fx.mac.post('/checks/off', { note_id: 'jobs' });
  assert.equal((await fx.mac.go('undo')).label, 'Took the check off "jobs"');
  assert.deepEqual([fx.node('gate').verified_at, fx.node('seeds').trust_status], [when, 'official']);
  assert.deepEqual((await fx.mac.get('/checks?note_id=jobs')).ids.sort(), ['gate', 'seeds']);
});

test('undoing a note that was added puts it in the Bin, and undoing a Put back does too', async (t) => {
  const fx = start(t);
  await fx.mac.post('/nodes', { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' });
  await fx.phone.patch('/nodes/hinge', 1, { title: 'Hinge, brass' });
  await fx.phone.go('undo');
  await fx.phone.go('redo');
  const { seen } = await fx.mac.go('undo');
  await fx.mac.go('undo', { pick: 'earlier', seen });
  assert.deepEqual(
    listBin(fx.db).items.map((i) => i.title),
    ['Hinge, brass'],
  );
  await fx.mac.post('/bin/put-back', { id: 'hinge' });
  assert.equal((await fx.mac.go('undo')).label, 'Put back "Hinge, brass"');
  assert.ok(fx.node('hinge').deleted_at);
});

test('what can no longer be undone says why, and the next Undo goes on to the one before', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/diary', 1, { title: 'Log' });
  await fx.mac.patch('/nodes/gate', 1, { title: 'Front gate' });
  await fx.phone.del('/nodes/gate');
  const out = await fx.mac.go('undo');
  assert.deepEqual([out.status, out.why], ['stuck', '"Front gate" is no longer there.']);
  assert.equal((await fx.mac.go('undo')).label, 'Renamed "diary" to "Log"');
});

test('emptying the bin takes the deletion off the list', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/diary', 1, { title: 'Log' });
  await fx.mac.del('/nodes/jobs');
  emptyBin(fx.db, { asAt: listBin(fx.db).as_at, zoneDir: fx.dir, blobsDir: fx.dir });
  assert.equal((await fx.mac.get('/steps')).undo.label, 'Renamed "diary" to "Log"');
  assert.deepEqual(
    (await fx.mac.get('/steps/changes')).changes.filter((c) => c.can && c.label.includes('Deleted')),
    [],
  );
});

test('an item goes back only where it can: not into a note that is now inside it', async (t) => {
  const fx = start(t);
  await fx.mac.del('/placements/garden-jobs');
  await fx.phone.post('/placements', { parent_id: 'jobs', child_id: 'garden' });
  const out = await fx.mac.go('undo');
  assert.deepEqual([out.status, fx.inside('garden')], ['stuck', ['diary']]);
});

test('rubbing out one line of a drawing can be undone', async (t) => {
  const fx = start(t);
  const drawn = await fx.mac.post('/ink/annotate', { target_id: 'gate', strokes: [stroke, { ...stroke, seq: 2 }] });
  await fx.mac.patch(`/ink-strokes/${drawn.stroke_ids[1]}`, 1, { color: '#222222' });
  await fx.mac.del(`/ink-strokes/${drawn.stroke_ids[0]}`);
  assert.equal(listInkStrokes(fx.db).length, 1);
  assert.equal((await fx.mac.go('undo')).label, 'Rubbed out ink on "gate"');
  await fx.mac.go('undo');
  assert.deepEqual(
    listInkStrokes(fx.db).map((s) => s.color),
    ['#111111', '#111111'],
  );
});

test('an assistant’s window steps through its own changes, never the user’s, and learns nothing of the bin', async (t) => {
  const fx = start(t);
  const by = 'by=window-of-an-assistant';
  await fx.mac.patch('/nodes/seeds', 1, { title: 'By hand' });
  const { step: mine } = (await fx.mac.get('/steps')).undo;
  await fx.ai('PATCH', `/nodes/gate?${by}`, { expected_rev: 1, patch: { title: 'By a tool' } });
  await fx.ai('DELETE', `/placements/jobs-gate?${by}`);
  const next = async () => (await fx.ai('GET', `/steps?${by}`)).data;
  assert.equal((await next()).undo.label, 'Took out "By a tool"');
  await fx.ai('POST', `/steps/undo?${by}`, { step: (await next()).undo.step });
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  assert.equal(listPlacements(fx.db, { childId: 'gate' })[0].created_by_kind, 'human', 'it is the same place');
  assert.equal((await next()).redo.label, 'Took out "By a tool"');
  assert.equal((await fx.ai('POST', `/steps/undo?${by}`, { step: mine })).code, 'forbidden');
  assert.equal((await fx.ai('GET', '/steps/changes')).code, 'forbidden');
  await fx.ai('DELETE', `/nodes/diary?${by}`);
  assert.equal((await next()).undo.label, 'Renamed "gate" to "By a tool"', 'a deletion is not on its list');
  const gone = fx.db.db.prepare("SELECT tx_id FROM revisions WHERE tx_id LIKE 'delete/diary/%' LIMIT 1").get().tx_id;
  assert.equal((await fx.ai('POST', `/steps/undo?${by}`, { step: gone })).code, 'forbidden');
  await fx.mac.del('/nodes/gate');
  assert.deepEqual(await next(), { undo: null, redo: null, made: null });
  await fx.mac.go('undo');
  await fx.mac.go('redo');
  await fx.mac.del('/placements/jobs-seeds');
  await fx.mac.go('undo');
  const log = JSON.stringify(await fx.ai('GET', '/revisions?limit=2000'));
  assert.doesNotMatch(log, /delete\/|putback\/|deleted_at/, 'the log it reads does not name what was removed');
  assert.equal((await fx.ai('POST', `/steps/undo?${by}`, { step: 'nonsense' })).code, 'forbidden');
});

test('a failure half way changes nothing', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/nodes/gate', 1, { title: 'Front gate' }, 'one-action-2');
  await fx.mac.del('/placements/jobs-seeds', 'one-action-2');
  await fx.phone.patch('/nodes/gate', 2, { title: 'From the phone' });
  const before = fx.showing();
  assert.equal((await fx.mac.go('undo')).status, 'changed');
  assert.deepEqual(fx.showing(), before);
});

const next = async (fx) => (await fx.mac.get('/steps')).undo?.label ?? null;
const titleTo = (fx, who, id, title) => fx[who].patch(`/nodes/${id}`, fx.node(id).rev, { title });
const check = async (fx, id) => {
  const { nodes } = await fx.mac.get('/nodes?fingerprints=true');
  const { fingerprint } = nodes.find((n) => n.id === id);
  await fx.mac.post('/checks', { note_id: id, items: [{ id, fingerprint }] });
};

test('tidying the change log never folds in what someone else did, and leaves alone what Undo can reach', async (t) => {
  const fx = start(t);
  await fx.phone.patch('/nodes/gate', 1, { content_json: { text: 'By the phone' } });
  await titleTo(fx, 'mac', 'gate', 'One');
  await titleTo(fx, 'mac', 'gate', 'Two');
  const olderThanIso = '2999-01-01T00:00:00.000Z';
  assert.equal(fx.repo.compactRevisions({ olderThanIso }).deletedRows, 0);
  assert.equal(fx.repo.compactRevisions({ olderThanIso, keepNewest: 0 }).deletedRows, 1, 'only the two by the Mac');
  await fx.mac.go('undo');
  assert.deepEqual([fx.node('gate').title, JSON.parse(fx.node('gate').content_json).text], ['gate', 'By the phone']);
});

test('a change that the user undid somewhere else is passed over, here and in an assistant’s window', async (t) => {
  const fx = start(t);
  await titleTo(fx, 'mac', 'diary', 'First');
  await titleTo(fx, 'mac', 'gate', 'Second');
  const { step } = (await fx.mac.get('/steps')).undo;
  await fx.phone.post('/steps/undo', { step });
  assert.equal(await next(fx), 'Renamed "diary" to "First"');
  await fx.phone.post('/steps/redo', { step });
  assert.equal(await next(fx), 'Renamed "gate" to "Second"');
  assert.equal((await fx.mac.go('undo')).status, 'done');

  const by = '?by=window-of-a-tool';
  await fx.ai('PATCH', `/nodes/seeds${by}`, { expected_rev: 1, patch: { title: 'By a tool' } });
  await fx.phone.post('/steps/undo', { step: (await fx.ai('GET', `/steps${by}`)).data.undo.step });
  const { data } = await fx.ai('GET', `/steps${by}`);
  assert.deepEqual([data.undo, data.redo], [null, null]);
});

test('a change that arrives after its action was undone can be undone too', async (t) => {
  const fx = start(t);
  const add = (id) =>
    fx.mac.post('/nodes', { id, role: 'element', kind: 'note', title: id, topic: 'garden' }, 'add-both-1');
  await add('n1');
  assert.equal((await fx.mac.get('/steps?step=add-both-1')).made, 'step/add-both-1');
  await fx.mac.go('undo');
  assert.equal((await fx.mac.get('/steps?step=add-both-1')).made, null);
  await add('n2');
  await fx.mac.go('undo');
  assert.ok(fx.node('n2').deleted_at);
});

test('a check never comes back over words that an older way of saving changed', async (t) => {
  const fx = start(t);
  const link = { id: 'rel', from: 'gate', to: 'seeds', kind: 'supports' };
  const save = (why, more, by) =>
    writeVaultEdge({ studioDb: fx.db, id: 'rel', checked: { ...link, why, ...more }, ...by });
  save('Checked words', { trust_status: 'official' }, { source: 'host', confirmedByHost: true });
  const edge = () => fx.db.db.prepare("SELECT * FROM edges WHERE id = 'rel'").get();
  assert.equal(edge().trust_status, 'official');
  await fx.mac.patch('/edges/rel', 1, { anchor_space: 'element' });
  save('Words by a tool', {}, { source: 'mcp', confirmedByHost: false });
  await fx.mac.go('undo');
  assert.notEqual(edge().trust_status, 'official');
});

test('undoing a Put back and then the deletion before it brings the note back', async (t) => {
  const fx = start(t);
  const before = fx.showing();
  await fx.mac.del('/nodes/jobs');
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  for (const deleted of [true, false]) {
    assert.equal((await fx.mac.go('undo')).status, 'done');
    assert.equal(Boolean(fx.node('jobs').deleted_at), deleted);
  }
  assert.deepEqual(fx.showing(), before);
});

test('undoing a Put back keeps what was moved before it, and the Undo after that takes the move back', async (t) => {
  const fx = start(t);
  await fx.mac.del('/nodes/jobs');
  const deleted = fx.showing();
  const place = (id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
  await fx.mac.patch(`/placements/${place('gate').id}`, place('gate').rev, { x: 340, y: 60, w: 420 });
  await fx.mac.patch(`/placements/${place('seeds').id}`, place('seeds').rev, { order_idx: -1, col_span: 3 });
  const moved = fx.showing();
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(fx.showing(), moved);
  for (const kind of ['undo', 'undo']) assert.equal((await fx.mac.go(kind)).status, 'done');
  assert.deepEqual(fx.showing(), deleted);
  for (const kind of ['redo', 'redo']) assert.equal((await fx.mac.go(kind)).status, 'done');
  assert.deepEqual(fx.showing(), moved);
});

test('what a Put back left out stays where it is once all of it is undone, and Undo says so', async (t) => {
  const fx = start(t);
  await fx.mac.del('/nodes/jobs');
  const place = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'seeds');
  await fx.mac.del(`/placements/${place.id}`);
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  assert.deepEqual(fx.inside('jobs'), ['gate']);
  assert.equal((await fx.mac.go('undo')).stayed, 0);
  assert.equal((await fx.mac.go('undo')).stayed, 0);
  const { status, stayed } = await fx.mac.go('undo');
  assert.deepEqual([status, stayed, fx.inside('jobs')], ['done', 1, ['gate']]);
  assert.ok(fx.inside('garden').includes('seeds'));
});

test('what another device takes elsewhere stays there when the deletion is undone, and Undo says so', async (t) => {
  const fx = start(t);
  await fx.mac.del('/nodes/jobs');
  const place = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'seeds');
  await fx.phone.del(`/placements/${place.id}`);
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  await fx.mac.go('undo');
  const { status, stayed } = await fx.mac.go('undo');
  assert.deepEqual([status, stayed, fx.inside('jobs')], ['done', 1, ['gate']]);
});

test('each Undo of a second deletion and its Put back leads to the places from before', async (t) => {
  const fx = start(t);
  const seen = [];
  const did = async (what) => (await what, seen.push(fx.showing()));
  const place = (id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
  await did(null);
  await did(fx.mac.del('/nodes/jobs'));
  await did(fx.mac.patch(`/placements/${place('gate').id}`, place('gate').rev, { x: 340, y: 60 }));
  for (const _ of [1, 2]) {
    await did(fx.mac.post('/bin/put-back', { id: 'jobs' }));
    await did(fx.mac.del('/nodes/jobs'));
  }
  const all = [...seen];
  for (const at of [5, 4, 3, 2, 1, 0]) {
    assert.equal((await fx.mac.go('undo')).status, 'done', `to ${at}`);
    // A place that a deletion makes has an id of its own.
    const plain = ({ placements }) => placements.map(({ id: _, ...one }) => JSON.stringify(one)).sort();
    assert.deepEqual(plain(fx.showing()), plain(all[at]), `to ${at}`);
  }
});

test('an item that is put in while the note is back leaves the order of the others alone', async (t) => {
  const fx = start(t);
  await fx.mac.del('/nodes/jobs');
  const place = (id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
  await fx.mac.patch(`/placements/${place('seeds').id}`, place('seeds').rev, { order_idx: -1 });
  assert.deepEqual(fx.inside('garden'), ['seeds', 'gate', 'diary']);
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  await fx.phone.post('/placements', { parent_id: 'jobs', child_id: 'shed', order_idx: 9 });
  const { seen, status } = await fx.mac.go('undo');
  assert.equal(status, 'changed', 'it asks first, because the other device added something');
  await fx.mac.go('undo', { pick: 'earlier', seen });
  assert.deepEqual(fx.inside('garden').filter((id) => id !== 'shed'), ['seeds', 'gate', 'diary']); // prettier-ignore
});

test('a move after two nested deletions is there again when both are done again', async (t) => {
  const fx = start(t);
  await fx.mac.post('/placements', { parent_id: 'jobs', child_id: 'shed' });
  await fx.mac.post('/placements', { parent_id: 'shed', child_id: 'diary' });
  await fx.mac.del('/placements/garden-diary');
  await fx.mac.del('/nodes/shed');
  await fx.mac.del('/nodes/jobs');
  const place = () => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'diary');
  const unmoved = fx.showing();
  await fx.mac.patch(`/placements/${place().id}`, place().rev, { x: 88, y: 88 });
  const moved = fx.showing();
  await fx.mac.post('/bin/put-back', { id: 'jobs' });
  await fx.mac.post('/bin/put-back', { id: 'shed' });
  for (const kind of ['undo', 'undo']) assert.equal((await fx.mac.go(kind)).status, 'done');
  assert.deepEqual(fx.showing(), moved);
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(fx.showing(), unmoved);
});

test('deleting again keeps what another device changed while the note was back', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/placements/garden-jobs', 1, { x: 10, y: 20 });
  await fx.mac.patch('/placements/jobs-gate', 1, { x: 5, y: 5 });
  await fx.mac.del('/nodes/jobs');
  await fx.mac.go('undo');
  const rev = (id) => listPlacements(fx.db, {}).find((p) => p.id === id).rev;
  await fx.phone.patch('/placements/garden-jobs', rev('garden-jobs'), { x: 900, y: 900, order_idx: 9 });
  await fx.phone.patch('/placements/jobs-gate', rev('jobs-gate'), { w: 420 });
  await fx.mac.go('redo');
  const { x, y, w, order_idx: at } = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'gate');
  assert.deepEqual([x, y, w, at], [905, 905, 420, 9]);
});

test('undoing a tag leaves the user’s check alone, as adding it did', async (t) => {
  const fx = start(t);
  await check(fx, 'gate');
  await fx.mac.post('/nodes/gate/tags', { tags: ['iron'] });
  await fx.mac.go('undo');
  assert.deepEqual([fx.node('gate').trust_status, fx.repo.getNodeTags?.('gate') ?? []], ['official', []]);
  await titleTo(fx, 'mac', 'seeds', 'Seed list');
  await check(fx, 'seeds');
  const { changes } = await fx.mac.get('/steps/changes');
  const { step } = changes.find((c) => c.label === 'Renamed "seeds" to "Seed list"');
  assert.equal((await fx.mac.post('/steps/undo', { step })).unchecked, 1, 'a check that goes is said');
});

test('what was done after a deletion is done again too, on the places the deletion made', async (t) => {
  const fx = start(t);
  await fx.mac.del('/nodes/jobs');
  const place = (id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
  await fx.mac.del(`/placements/${place('gate').id}`);
  await fx.mac.patch(`/placements/${place('seeds').id}`, place('seeds').rev, { col_span: 3 });
  const after = fx.showing();
  for (const kind of ['undo', 'undo', 'undo', 'redo', 'redo', 'redo']) {
    assert.equal((await fx.mac.go(kind)).status, 'done', kind);
  }
  assert.deepEqual(fx.showing(), after);
});

test('an effect comes back only while its timeline is there, and leaves the log with it', async (t) => {
  const fx = start(t);
  await titleTo(fx, 'mac', 'diary', 'First');
  fx.repo.createTimelineTrack({ id: 'tour', container_id: 'jobs', name: 'Tour' });
  const cue = {
    id: 'c1',
    track_id: 'tour',
    target_node_id: 'diary',
    props_json: { fx: { v: 1, id: 'fx', name: 'zucchini' } },
  };
  fx.repo.createTimelineCue(cue);
  await fx.mac.del('/timeline-cues/c1');
  const { step } = (await fx.mac.get('/steps')).undo;
  await fx.mac.del('/nodes/jobs');
  assert.match((await fx.mac.post('/steps/undo', { step })).why, /timeline is no longer there/);
  emptyBin(fx.db, { asAt: listBin(fx.db).as_at, zoneDir: fx.dir, blobsDir: fx.dir });
  const log = fx.db.db.prepare("SELECT count(*) AS n FROM revisions WHERE diff_json LIKE '%zucchini%'").get();
  assert.equal(log.n, 0);
  assert.equal(await next(fx), 'Renamed "diary" to "First"');
});

test('a note that an assistant made able to hold items stays that way while it holds some', async (t) => {
  const fx = start(t);
  const ctx = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core', txId: 'made-a-holder' };
  promoteNodeToContainer(fx.db, fx.repo, 'gate', {}, ctx);
  fx.repo.createPlacement({ parent_id: 'gate', child_id: 'diary' });
  await fx.mac.post('/steps/undo', { step: 'made-a-holder' });
  assert.equal(fx.node('gate').role, 'container');
  assert.deepEqual(fx.inside('gate'), ['diary']);
});

test('the two versions always show what differs: far into long words, in pictures and in tags', async (t) => {
  const fx = start(t);
  const long = 'word '.repeat(300);
  const image = (n) => ({ blocks: [{ type: 'image', url: `https://a.example/${n}.png` }] });
  const write = (who, id, content_json) => fx[who].patch(`/nodes/${id}`, fx.node(id).rev, { content_json });
  for (const [id, was, mine, now] of [
    ['gate', { text: `${long}one` }, { text: `${long}two` }, { text: `${long}three` }],
    ['seeds', image(1), image(2), image(3)],
  ]) {
    await write('phone', id, was);
    await write('mac', id, mine);
    await write('phone', id, now);
    const { status, parts } = await fx.mac.go('undo');
    assert.equal(status, 'changed');
    const [last, first] = id === 'gate' ? ['three', 'one'] : ['3.png', '1.png'];
    assert.ok(parts[0].now.endsWith(last) && parts[0].was.endsWith(first), JSON.stringify(parts[0]));
    await fx.mac.go('undo', { pick: 'now' });
  }
  await fx.mac.post('/nodes/diary/tags', { tags: ['iron'] });
  await fx.phone.post('/nodes/diary/tags', { tags: ['steel'] });
  const [tags] = (await fx.mac.go('undo')).parts;
  assert.deepEqual([tags.part, tags.was, tags.now], ['properties_json.tags', '', 'iron\nsteel']);
});

test('a change picked from further back stays on offer when a later one is in its way', async (t) => {
  const fx = start(t);
  await fx.mac.patch('/placements/jobs-gate', 1, { col_span: 2 });
  const { step } = (await fx.mac.get('/steps')).undo;
  await fx.mac.del('/nodes/jobs');
  assert.equal((await fx.mac.post('/steps/undo', { step })).why, '"gate" is no longer in "jobs".');
  await fx.mac.go('undo');
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.equal(listPlacements(fx.db, { parentId: 'jobs' })[0].col_span, 1);
});

test('a field of the user’s own goes back whatever it is called', async (t) => {
  const fx = start(t);
  const write = (who, fields) => fx[who].patch('/nodes/gate', fx.node('gate').rev, { content_json: { fields } });
  await write('mac', { rev: 'A', note: 1 });
  await write('mac', { rev: 'B', note: 1 });
  await write('phone', { rev: 'B', note: 2 });
  await fx.mac.go('undo');
  assert.deepEqual(JSON.parse(fx.node('gate').content_json).fields, { rev: 'A', note: 2 });
});

test('an assistant is not told the names of devices or of other windows', async (t) => {
  const fx = start(t);
  await titleTo(fx, 'mac', 'gate', 'Mine');
  await fx.ai('PATCH', '/nodes/seeds?by=window-of-a-tool', { expected_rev: 1, patch: { title: 'Theirs' } });
  const { data } = await fx.ai('GET', '/revisions?limit=2000');
  assert.ok(data.revisions.length > 0);
  assert.doesNotMatch(JSON.stringify(data), new RegExp(`${MAC}|window-of-a-tool`));
});

test('a save that changed nothing is not something to undo', async (t) => {
  const fx = start(t);
  await titleTo(fx, 'mac', 'diary', 'First');
  await fx.mac.patch('/nodes/gate', 1, { lifecycle_status: 'active' });
  assert.equal(await next(fx), 'Renamed "diary" to "First"');
});

test('undoing a note that was added asks first when something was written in it since', async (t) => {
  const fx = start(t);
  const words = { content_json: { text: 'Two screws' } };
  await fx.mac.post(
    '/nodes',
    { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' },
    'one-action-2',
  );
  await fx.mac.post('/nodes/hinge/tags', { tags: ['iron'] }, 'one-action-2');
  // The older editor saves without naming the device, so its words are not next under the keys.
  await fx.repo.updateNode('hinge', fx.node('hinge').rev, words, { actorKind: 'human', actorId: 'human/older-editor' });
  const asked = await fx.mac.go('undo');
  assert.equal(asked.status, 'changed');
  assert.deepEqual(asked.parts, [
    { title: 'Hinge', part: 'content_json.text', was: 'Not there yet', now: 'Two screws' },
  ]);
  assert.equal(fx.node('hinge').deleted_at, null);
  assert.equal((await fx.mac.go('undo', { pick: 'earlier', seen: asked.seen })).status, 'done');
  assert.ok(fx.node('hinge').deleted_at);
  // It is the same once it is back: only what was written after that is asked about.
  await fx.mac.go('redo');
  await fx.phone.patch('/nodes/hinge', fx.node('hinge').rev, { title: 'Brass hinge' });
  assert.deepEqual((await fx.mac.go('undo')).parts, [
    { title: 'Brass hinge', part: 'title', was: 'Not there yet', now: 'Brass hinge' },
  ]);
  await fx.phone.go('undo');
  assert.equal((await fx.mac.go('undo')).status, 'done', 'nothing is asked once the change is taken back');
});

test('an assistant can’t undo a note that it added once the user has changed it', async (t) => {
  const fx = start(t);
  const by = 'by=window-of-an-assistant';
  const made = { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' };
  await fx.ai('POST', `/nodes?${by}`, made);
  const { step } = (await fx.ai('GET', `/steps?${by}`)).data.undo;
  await fx.mac.patch('/nodes/hinge', 1, { title: 'Brass hinge' });
  const said = (await fx.ai('POST', `/steps/undo?${by}`, { step })).data;
  assert.equal(said.status, 'stuck');
  assert.equal(fx.node('hinge').deleted_at, null);
});

test('an assistant can undo its own add, and is told that only the user can bring it back', async (t) => {
  const fx = start(t);
  const by = 'by=window-of-an-assistant';
  const steps = async () => (await fx.ai('GET', `/steps?${by}`)).data;
  await fx.ai('POST', `/nodes?${by}`, { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' });
  await fx.ai('PATCH', `/nodes/hinge?${by}`, { expected_rev: 1, patch: { title: 'Brass hinge' } });
  const undo = async () => (await fx.ai('POST', `/steps/undo?${by}`, { step: (await steps()).undo.step })).data;
  assert.equal((await undo()).can_return, true);
  assert.equal((await undo()).can_return, false);
  assert.ok(fx.node('hinge').deleted_at);
  assert.doesNotMatch(JSON.stringify((await steps()).redo), /Added/);
});

test('an assistant can’t undo an add that the user has drawn on, linked or placed, nor write over their words', async (t) => {
  const fx = start(t);
  const by = 'by=window-of-an-assistant';
  const undo = async (more) => {
    const { step } = (await fx.ai('GET', `/steps?${by}`)).data.undo;
    return (await fx.ai('POST', `/steps/undo?${by}`, { step, ...more })).data;
  };
  const uses = {
    drawn: (id) => fx.mac.post('/ink/annotate', { target_id: id, strokes: [stroke] }),
    linked: (id) => fx.mac.post('/edges', { from_id: 'gate', to_id: id, kind: 'related' }),
    placed: (id) => fx.mac.post('/placements', { parent_id: 'shed', child_id: id }),
  };
  for (const [id, use] of Object.entries(uses)) {
    await fx.ai('POST', `/nodes?${by}`, { id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    await use(id);
    assert.equal((await undo()).status, 'stuck', id);
    assert.equal(fx.node(id).deleted_at, null);
  }
  await fx.ai('PATCH', `/nodes/seeds?${by}`, { expected_rev: 1, patch: { title: 'By a tool' } });
  await fx.mac.patch('/nodes/seeds', 2, { title: 'By hand' });
  assert.equal((await undo({ pick: 'earlier' })).status, 'stuck');
  assert.equal(fx.node('seeds').title, 'By hand');
  await fx.ai('PATCH', `/nodes/diary?${by}`, { expected_rev: 1, patch: { title: 'By a tool' } });
  const { nodes } = await fx.mac.get('/nodes?fingerprints=true');
  const items = nodes.filter((n) => n.id === 'diary').map(({ id, fingerprint }) => ({ id, fingerprint }));
  await fx.mac.post('/checks', { note_id: 'garden', items });
  assert.equal(fx.node('diary').trust_status, 'official');
  assert.equal((await undo()).status, 'stuck');
  assert.deepEqual([fx.node('diary').title, fx.node('diary').trust_status], ['By a tool', 'official']);
});

test('undoing an add names what was put on the item since, and asks nothing once that is undone', async (t) => {
  const fx = start(t);
  await fx.mac.post('/nodes', { id: 'hinge', role: 'element', kind: 'note', title: 'Hinge', topic: 'garden' });
  await fx.phone.post('/ink/annotate', { target_id: 'hinge', strokes: [stroke] });
  await fx.phone.post('/edges', { from_id: 'gate', to_id: 'hinge', kind: 'related' });
  const { status, parts } = await fx.mac.go('undo');
  assert.equal(status, 'changed');
  assert.deepEqual(parts, [{ title: 'Hinge', part: 'added_since', was: 'Not there yet', now: 'a drawing, a link' }]);
  await fx.phone.go('undo');
  await fx.phone.go('undo');
  assert.equal((await fx.mac.go('undo')).status, 'done');
});

test('a line that was rubbed out and brought back is part of its drawing, and one drawn later is not', async (t) => {
  const fx = start(t);
  const { stroke_ids: lines } = await fx.mac.post('/ink/annotate', {
    target_id: 'gate',
    strokes: [stroke, { ...stroke, seq: 2 }],
  });
  const [{ ink_node_id }] = listInkStrokes(fx.db);
  await fx.mac.del(`/ink-strokes/${lines[0]}`);
  await fx.mac.go('undo');
  const { step } = (await fx.mac.get('/steps')).undo;
  await fx.phone.post('/ink-strokes', { strokes: [{ ...stroke, ink_node_id, seq: 3 }] });
  const asked = await fx.mac.post('/steps/undo', { step });
  assert.deepEqual([asked.status, asked.parts?.[0].now], ['changed', 'a line']);
  await fx.phone.go('undo');
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.equal(listInkStrokes(fx.db).length, 0);
});

/** Two windows on the settings of one note. The first one zooms, which makes the row that holds all the settings. */
async function zoomFirst(t, owner_id = 'app:options', first = { zoom: { wide: 2 } }) {
  const fx = start(t);
  const rows = () => fx.db.db.prepare('SELECT * FROM view_overrides WHERE deleted_at IS NULL').all();
  const options = () => rows().map((row) => JSON.parse(row.deltas_json));
  const make = (who, set) =>
    who.post('/view-overrides', {
      ...{ target_container_id: 'jobs', owner_id, persistence: 'saved' },
      deltas_json: { v: 1, ...set },
    });
  const change = (who, set) => {
    const [row] = rows();
    const deltas_json = { ...JSON.parse(row.deltas_json), ...set };
    return who.patch(`/view-overrides/${row.id}`, row.rev, { deltas_json });
  };
  await make(fx.mac, first);
  return { fx, options, make, change };
}
const byName = [{ field: 'name' }];

test('undo of the first setting of a note leaves what another window set since (#3464)', async (t) => {
  const { fx, options, change } = await zoomFirst(t);
  await change(fx.phone, { sort: byName, zoom: { wide: 2, phone: 1 } });
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await fx.mac.go('undo')).status, 'done');
    assert.deepEqual(options(), [{ v: 1, sort: byName, zoom: { phone: 1 } }]);
    assert.equal((await fx.mac.go('redo')).status, 'done');
    assert.deepEqual(options(), [{ v: 1, sort: byName, zoom: { phone: 1, wide: 2 } }]);
  }
});

test('undo of a first setting that was changed since asks which one to keep (#3464)', async (t) => {
  const { fx, options, change } = await zoomFirst(t);
  await change(fx.phone, { zoom: { wide: 3 } });
  const asked = await fx.mac.go('undo');
  assert.deepEqual([asked.status, asked.parts.length, asked.parts[0].now], ['changed', 1, '3']);
  assert.deepEqual(options(), [{ v: 1, zoom: { wide: 3 } }]);
  assert.equal((await fx.mac.go('undo', { pick: 'earlier', seen: asked.seen })).status, 'done');
  assert.ok(options().every((one) => one.zoom === undefined));
});

test('a first setting that was undone and done again still leaves the others (#3464)', async (t) => {
  const { fx, options, change } = await zoomFirst(t);
  await fx.mac.go('undo');
  assert.deepEqual(options(), []);
  await fx.mac.go('redo');
  await change(fx.phone, { sort: byName });
  await fx.mac.go('undo');
  assert.deepEqual(options(), [{ v: 1, sort: byName }]);
  await fx.phone.go('undo');
  assert.deepEqual(options(), [{ v: 1 }]);
});

for (const owner of ['app:options', 'app:timeline']) {
  test(`redo of a first setting joins what another window set since, ${owner} (#3464)`, async (t) => {
    const { fx, options, make } = await zoomFirst(t, owner);
    await fx.mac.go('undo');
    await make(fx.phone, { sort: byName, zoom: { wide: 3 } });
    // The setting made last stays, and there is nothing else to bring back.
    assert.equal((await fx.mac.go('redo')).status, 'stuck');
    assert.deepEqual(options(), [{ v: 1, sort: byName, zoom: { wide: 3 } }]);

    const other = await zoomFirst(t, owner);
    await other.fx.mac.go('undo');
    await other.make(other.fx.phone, { sort: byName, zoom: { phone: 1 } });
    assert.equal((await other.fx.mac.go('redo')).status, 'done');
    assert.deepEqual(other.options(), [{ v: 1, sort: byName, zoom: { phone: 1, wide: 2 } }]);
    await other.fx.mac.go('undo');
    assert.deepEqual(other.options(), [{ v: 1, sort: byName, zoom: { phone: 1 } }]);
  });
}

test('settings with parts keep what each window chose, and one choice is never split (#3464)', async (t) => {
  const mine = {
    widths: { a: 100 },
    links: { isOff: true },
    measures: { hill: 'a' },
    group: { field: 'a', part: 'year' },
  };
  const theirs = { widths: { b: 200 }, links: { unwanted: ['x'] }, measures: { items: ['x'] }, group: { field: 'b' } };
  const { fx, options, make } = await zoomFirst(t, 'app:options', mine);
  await fx.mac.go('undo');
  await make(fx.phone, theirs);
  assert.equal((await fx.mac.go('redo')).status, 'done');
  const both = {
    widths: { a: 100, b: 200 },
    links: { isOff: true, unwanted: ['x'] },
    measures: { hill: 'a', items: ['x'] },
  };
  assert.deepEqual(options(), [{ v: 1, ...both, group: { field: 'b' } }]);
});

test('undo of a first width leaves the widths that another window set since (#3464)', async (t) => {
  const { fx, options, change } = await zoomFirst(t, 'app:options', { widths: { a: 100 } });
  await change(fx.phone, { widths: { a: 100, b: 200 } });
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(options(), [{ v: 1, widths: { b: 200 } }]);
});

test('settings that were taken off go again with redo, also what was set in between (#3464)', async (t) => {
  const { fx, options, change } = await zoomFirst(t, 'app:timeline');
  const [{ id }] = fx.db.db.prepare('SELECT id FROM view_overrides').all();
  await fx.mac.del(`/view-overrides/${id}`);
  await fx.mac.go('undo');
  await change(fx.phone, { starts: 'press' });
  await fx.mac.go('redo');
  assert.deepEqual(options(), []);
});

test('a grouping is one choice, so one that was changed since is asked about, and not split (#3464)', async (t) => {
  const grouped = start(t);
  const rows = () => grouped.db.db.prepare('SELECT * FROM view_overrides WHERE deleted_at IS NULL').all();
  await grouped.mac.post('/view-overrides', {
    ...{ target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' },
    deltas_json: { v: 1, group: { field: 'due', part: null }, lanes: null },
  });
  const [row] = rows();
  const deltas_json = { v: 1, group: { field: 'due', part: 'week' }, lanes: null };
  await grouped.phone.patch(`/view-overrides/${row.id}`, row.rev, { deltas_json });
  assert.equal((await grouped.mac.go('undo')).status, 'changed');
  assert.deepEqual(JSON.parse(rows()[0].deltas_json).group, { field: 'due', part: 'week' });
  await grouped.phone.go('undo');
  assert.equal((await grouped.mac.go('undo')).status, 'done');
  assert.deepEqual(rows(), [], 'a setting that says nothing does not keep the row');
});

test('of two rows of settings, the one that was written last wins when it comes back (#3464)', async (t) => {
  const { fx, options, make } = await zoomFirst(t, 'app:timeline');
  await make(fx.mac, { zoom: { wide: 5 } });
  const newest = fx.db.db.prepare('SELECT id FROM view_overrides ORDER BY rowid DESC LIMIT 1').get();
  await fx.mac.del(`/view-overrides/${newest.id}`);
  assert.deepEqual(options(), [{ v: 1, zoom: { wide: 2 } }]);
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(options(), [{ v: 1, zoom: { wide: 5 } }]);
});

test('an older row of settings that comes back does not win from what was set after it (#3752)', async (t) => {
  const { fx, options, make } = await zoomFirst(t, 'app:timeline', { zoom: { wide: 2, phone: 1 } });
  const oldest = fx.db.db.prepare('SELECT id FROM view_overrides').get();
  await make(fx.mac, { zoom: { wide: 5 } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await fx.mac.del(`/view-overrides/${oldest.id}`);
  assert.equal((await fx.mac.go('undo')).status, 'done');
  assert.deepEqual(options(), [{ v: 1, zoom: { wide: 5, phone: 1 } }]);
});
