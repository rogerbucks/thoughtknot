// A live search (#3930): a view that shows every record of a kind and fills itself. Pressed in the real screen with the real
// routes behind it, so each test also reads what was kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_TYPES } from '../src/type-registry-defs.mjs';
import { isLive, liveNodes, liveOf, readLive } from '../web/live-search.js';
import { FACTS_OF, factFields, factsIn } from '../web/record-facts.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };

async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const record = (kind, id, content, topic = 'garden') =>
    fx.repo.createNode(
      {
        ...{ id, role: 'element', kind, title: content.title, topic, content_json: { ...content, id } },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      },
      ME,
    );
  record('risks', 'frost', { title: 'Frost', severity: 'high', likelihood: 'low', status: 'open', owner: 'Ann' });
  record('risks', 'slugs', { title: 'Slugs', severity: 'low', status: 'watching' }, 'shed');
  record('goals', 'harvest', { title: 'Harvest', status: 'active', progress: 40, impact: 'high' });
  record('spend_ongoing', 'water', { title: 'Water', monthly: 20 });
  fx.repo.createNode({ id: 'plan', role: 'container', kind: 'note', title: 'plan', topic: 'garden' }, ME);
  fx.repo.createPlacement({ parent_id: 'plan', child_id: 'diary', order_idx: 0 }, ME);
  await fx.ws.load();
  const content = (id) => JSON.parse(fx.repo.getNode(id).content_json);
  return Object.assign(fx, { content });
}

test('the facts of a record are those of the record types, with the same choices, and none is money', () => {
  const KINDS = { text: ['text', 'textarea'], date: ['date'], percent: ['number'] };
  for (const [kind, facts] of Object.entries(FACTS_OF)) {
    const type = BUILTIN_TYPES.find((one) => one.id === kind);
    for (const [key, how] of Object.entries(facts)) {
      const field = type.fields.find((one) => one.key === key);
      assert.ok(field, `${kind} has ${key}`);
      if (Array.isArray(how)) assert.deepEqual(how, field.enum, `${kind}.${key}`);
      else assert.ok(KINDS[how].includes(field.type), `${kind}.${key}`);
      if (how === 'percent') assert.equal(field.unit, '%');
    }
  }
  for (const kind of ['spend_ongoing', 'spend_one_off', 'assets', 'contracts']) assert.ok(!(kind in FACTS_OF), kind);
});

test('a live search is read strictly, and the same search is the same words', () => {
  assert.equal(liveOf(['risks', 'goals']), '*live:goals,risks');
  assert.deepEqual(readLive('*live:risks@garden'), { kinds: ['risks'], topic: 'garden' });
  for (const bad of ['*live:', '*live:assets', '*live:risks,risks', '*live:risks@', '*live:risks@a b', 'risks', null])
    assert.equal(readLive(bad), null, String(bad));
  assert.equal(isLive('jobs'), false);
});

test('a topic that can not be read shows nothing, and never all topics', () => {
  const node = (id, topic) => ({
    ...{ id, topic, role: 'element', kind: 'risks' },
    properties_json: { _legacy_collection: 'risks' },
  });
  const local = { nodes: [node('a', 'x'), node('b', 'y')] };
  assert.deepEqual(liveNodes(local, '*live:risks@gone'), []);
  assert.equal(liveNodes(local, '*live:risks').length, 2);
});

test('a word that is no usual choice is one too, so it can be filtered by and is not lost', () => {
  const node = {
    ...{ id: 'a', role: 'element', kind: 'risks', content_json: '{"status":"Parked","impact":"Much"}' },
    properties_json: '{"_legacy_collection":"risks"}',
  };
  const fields = factFields(['risks', 'goals'], [node]);
  const status = fields.find((one) => one.id === '*fact:status');
  assert.ok(status.choices.some((one) => one.id === 'Parked'));
  assert.deepEqual(factsIn(node), {
    '*fact:kind': 'risks',
    '*fact:status': 'Parked',
    '*fact:impact.text': 'Much',
  });
  assert.equal(new Set(fields.map((one) => one.id)).size, fields.length);
});

test('the server takes no search that it does not know, and no fact that a record does not have', async (t) => {
  const fx = await start(t);
  const view = (from) =>
    fx.api('/api/core/research/view-overrides', {
      method: 'POST',
      body: {
        ...{ target_container_id: 'plan', owner_id: 'app:view', name: 'x', persistence: 'saved' },
        deltas_json: { v: 1, layout: 'table', from },
      },
    });
  for (const from of ['*live:assets', '*live:risks@gone', '*live:risks@plan', '*live:'])
    await assert.rejects(view(from), /not there any more/, from);
  await view('*live:risks@garden');
  const set = (id, values) =>
    fx.api('/api/core/research/fields/values', {
      method: 'POST',
      body: { changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set: values }] },
    });
  await assert.rejects(set('water', { '*fact:monthly': 5 }), /nothing like that/);
  await assert.rejects(set('frost', { '*fact:id': 'x' }), /nothing like that/);
  await assert.rejects(set('gate', { '*fact:status': 'open' }), /nothing like that/);
  await assert.rejects(set('frost', { '*fact:severity': 'dreadful' }), /not one of the choices/);
  await set('harvest', { '*fact:progress': '55%' });
  assert.equal(fx.content('harvest').progress, 55);
});
