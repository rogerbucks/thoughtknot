// "Draft goals" (#3930): what is offered, what is kept back because no assistant gets it, and what happens when a link fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addFrom, draftsIn, openDraftGoals } from '../web/note-draft-goals.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const CHECKED = { role: 'element', kind: 'note', topic: 'garden', trust_status: 'official' };
const question = (id, content) => ({
  ...{ id, role: 'element', kind: 'questions', title: id, topic: 'garden' },
  content_json: { question: id, ...content },
  properties_json: { _mission_store: 'questions', _legacy_collection: 'questions' },
});

async function openWith(t) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const { repo } = fx;
  // Checked by pressing it and marked before marks were refused. Here both are written straight into the vault.
  const add = ({ trust_status = 'not checked', isMarked = false, ...node }, ...parents) => {
    repo.createNode(node, ME);
    fx.db.db
      .prepare('UPDATE nodes SET trust_status = ?, verified_at = ? WHERE id = ?')
      .run(trust_status, '2027-01-01T00:00:00.000Z', node.id);
    const mark = "UPDATE nodes SET properties_json = json_set(COALESCE(properties_json, '{}'), '$.privacy_tier', 'tier1_private') WHERE id = ?"; // prettier-ignore
    if (isMarked) fx.db.db.prepare(mark).run(node.id);
    for (const parent_id of parents) repo.createPlacement({ parent_id, child_id: node.id }, ME);
  };
  const link = (from_id, to_id, kind) => repo.createEdge({ from_id, to_id, kind }, ME);
  return {
    fx,
    add,
    link,
    offered: () =>
      draftsIn(fx.ws.inner().local)
        .map((one) => one.from.id)
        .sort(),
  };
}

test('a checked note is offered, also in a group, and not when an assistant does not get it', async (t) => {
  const { fx, add, link, offered } = await openWith(t);
  add({ ...CHECKED, id: 'plain', title: 'Plain' }, 'garden');
  add({ id: 'group', role: 'container', kind: 'section', title: 'Group', topic: 'garden' }, 'garden');
  add({ ...CHECKED, id: 'grouped', title: 'Grouped' }, 'group');
  add({ ...CHECKED, id: 'unchecked', title: 'Unchecked', trust_status: 'not checked' }, 'garden');
  add({ ...CHECKED, id: 'marked', title: 'Marked', isMarked: true }, 'garden');
  add({ ...CHECKED, id: 'derived', title: 'Derived' }, 'garden');
  link('derived', 'marked', 'derived_from');
  add({ id: 'shut', role: 'container', kind: 'section', title: 'Shut', topic: 'garden', isMarked: true }, 'garden');
  add({ ...CHECKED, id: 'in-shut', title: 'In shut' }, 'shut');
  add({ ...CHECKED, id: 'in-both', title: 'In both' }, 'shut', 'group');
  add({ id: 'deep', role: 'container', kind: 'section', title: 'Deep', topic: 'garden' }, 'shut');
  add({ ...CHECKED, id: 'in-deep', title: 'In deep' }, 'deep');
  await fx.ws.load();
  assert.deepEqual(offered(), ['grouped', 'in-both', 'plain']);
});

test('a risk is offered for an open question only', async (t) => {
  const { fx, add, offered } = await openWith(t);
  add(question('no-status', {}));
  add(question('open', { status: 'open' }));
  for (const status of ['answered', 'archived', 'deferred']) add(question(status, { status }));
  add(question('has-answer', { status: 'open', answer: 'Yes' }));
  add({ ...question('marked', {}), isMarked: true });
  await fx.ws.load();
  assert.deepEqual(offered(), ['no-status', 'open']);
});

test('pressing Add makes the draft with its link, and it is not offered again', async (t) => {
  const { fx, add, offered } = await openWith(t);
  add({ ...CHECKED, id: 'plain', title: 'Plain' }, 'garden');
  await fx.ws.load();
  const ctx = fx.ws.inner();
  openDraftGoals(ctx, null);
  assert.match(fx.panel('draft-goals'), /Goals.*Plain.*Add 1/s);
  await fx.press('draft-add');
  await untilQuiet();
  await fx.ws.load();
  const made = fx.ws.inner().local.nodes.find((one) => one.kind === 'goals');
  assert.deepEqual([made.title, made.trust_status], ['Plain', 'not checked']);
  assert.ok(fx.ws.inner().local.edges.some((e) => e.from_id === made.id && e.to_id === 'plain' && e.kind === 'derived_from')); // prettier-ignore
  assert.deepEqual(offered(), []);
});

test('a draft never stays without its link', async () => {
  const asked = [];
  const api = async (path, { method }) => {
    asked.push(`${method} ${path}`);
    if (path.endsWith('/edges')) throw new Error('no link');
    return { node: { id: 'new' } };
  };
  await assert.rejects(addFrom({ api, coreBase: () => '/core' }, {}, 'from'), /no link/);
  assert.deepEqual(asked, ['POST /core/nodes', 'POST /core/edges', 'DELETE /core/nodes/new']);
});
