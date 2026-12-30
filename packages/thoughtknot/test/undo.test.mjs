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
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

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
  await fx.mac.go('undo');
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
  assert.deepEqual(await next(), { undo: null, redo: null });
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
