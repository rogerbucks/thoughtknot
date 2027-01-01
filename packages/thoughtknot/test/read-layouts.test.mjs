// Requirements: container_layouts, storage_contract
// The layouts for arranging and reading: Main and side, Gallery, Fold-out list, Checklist and Flashcards (#3631).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { CONTAINER_MCP_TOOLS } from '../src/mcp-container-tools-schema.mjs';
import { suggest } from '../web/layout-picker.js';
import { hasLayout } from '../web/layout-registry.js';
import { optionsOf } from '../web/note-options.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const MODES = ['main', 'gallery', 'fold', 'checklist', 'flashcards'];
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** The garden with three small items as well: jobs, diary, peas, beans, corn. */
async function openIn(t, layout, given) {
  const fx = await openRealScreen(t, 'garden', given);
  for (const [i, id] of ['peas', 'beans', 'corn'].entries()) {
    const content_json = { note: `About ${id}` };
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 10 + i });
  }
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
  await fx.ws.load();
  await rest();
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const slots = () => {
    const body = root().children.find((el) => el.classList.contains(`layout-body-${layout}`));
    return body.children.filter((el) => el.classList.contains('tk-slot'));
  };
  const idOf = (slot) => slot.children.find((el) => el.dataset.nodeId)?.dataset.nodeId;
  return Object.assign(fx, {
    root,
    slots,
    shown: () => slots().map(idOf),
    slot: (id) => slots().find((one) => idOf(one) === id),
    stored: () =>
      fx.db.db.prepare("SELECT child_id FROM placements WHERE parent_id = 'garden' ORDER BY order_idx").all(),
    has: (cls) => fx.all(root()).filter((el) => el.classList.contains(cls)),
    text: (cls) => fx.all(root()).find((el) => el.classList.contains(cls))?._text,
    tick: async (id) => {
      await fx.press(`done-${id}`);
      await rest();
    },
    undo: async () => {
      await fx.pressKey('z');
      await rest();
    },
  });
}

test('the five are known to the picker and to an assistant', () => {
  const schema = JSON.stringify(CONTAINER_MCP_TOOLS);
  for (const mode of MODES) {
    assert.ok(hasLayout(mode), mode);
    assert.ok(schema.includes(`"${mode}"`), `${mode} in the tools`);
  }
});

test('a gallery is suggested for three pictures, and a checklist for things to do', () => {
  const ctx = { coreBase: () => '', local: { fields: [], edges: [], blankFields: new Map() } };
  const note = (id, words, tags = []) => ({ id, role: 'element', kind: 'note', content_json: { note: words }, properties_json: { tags } }); // prettier-ignore
  const ids = (nodes) => suggest(ctx, nodes).map(([id]) => id);
  const pictures = ['a', 'b', 'c'].map((id) => note(id, `![${id}](${id}.png)`));
  assert.deepEqual(ids(pictures), ['gallery']);
  assert.deepEqual(ids(pictures.slice(1)), [], 'two are too few');
  assert.deepEqual(ids([note('a', '', ['todo']), note('b', '', ['todo'])]), ['checklist', 'board']);
});

test('every one shows the items in the order of the note, with none, one or 500 of them', async (t) => {
  for (const mode of MODES) {
    const fx = await openIn(t, mode);
    assert.deepEqual(fx.shown(), ['jobs', 'diary', 'peas', 'beans', 'corn'], mode);
    for (let i = 0; i < 495; i++) {
      fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
      fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
    }
    await fx.ws.load();
    await rest();
    assert.equal(fx.slots().length, 500, mode);
    const drop = (sql) => fx.db.db.prepare(sql).run();
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden' AND child_id <> 'peas'");
    await fx.ws.load();
    await rest();
    assert.deepEqual(fx.shown(), ['peas'], mode);
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden'");
    await fx.ws.load();
    await rest();
    assert.ok(fx.root(), mode);
    assert.equal(fx.has('tk-cards').length, 0, 'no cards without items');
  }
});

test('the first tick makes the field, and one Undo takes the tick back', async (t) => {
  const fx = await openIn(t, 'checklist');
  const before = fx.stored();
  assert.equal(fx.text('tk-done-count'), '0 of 5 done');
  await fx.tick('diary');
  assert.equal(fx.text('tk-done-count'), '1 of 5 done');
  assert.deepEqual(fx.shown(), ['jobs', 'peas', 'beans', 'corn', 'diary'], 'what is done goes last');
  assert.deepEqual(fx.stored(), before, 'and the order that is stored stays');
  const { local } = fx.ws.inner();
  assert.deepEqual(
    local.fields.map(({ name, kind }) => [name, kind]),
    [['Done', 'yesno']],
  );
  assert.equal(fx.byKey('done-diary').getAttribute('aria-checked'), 'true');
  assert.equal(fx.byKey('done-diary').getAttribute('aria-label'), 'Done: diary');
  await fx.undo();
  assert.equal(fx.text('tk-done-count'), '0 of 5 done');
  assert.deepEqual(fx.shown(), ['jobs', 'diary', 'peas', 'beans', 'corn']);
  await fx.tick('peas');
  await fx.tick('jobs');
  assert.equal(fx.ws.inner().local.fields.length, 1, 'the field is made once');
  await fx.tick('peas');
  assert.deepEqual(fx.shown(), ['diary', 'peas', 'beans', 'corn', 'jobs']);
});

test('a tick does not say that a note is checked', async (t) => {
  const fx = await openIn(t, 'checklist');
  const status = () => fx.repo.getNode('peas').status;
  const before = status();
  await fx.tick('peas');
  assert.equal(status(), before);
});

test('a field named Done that holds something else is not taken over', async (t) => {
  const fx = await openIn(t, 'checklist');
  await fx.api(`${fx.ws.inner().coreBase()}/fields`, {
    method: 'POST',
    body: { name: 'Done', kind: 'text', choices: [], settings: {} },
  });
  await fx.ws.load();
  await fx.tick('peas');
  assert.deepEqual(
    fx.ws.inner().local.fields.map(({ kind }) => kind),
    ['text'],
  );
  assert.equal(fx.text('tk-done-count'), '0 of 5 done');
});

test('an assistant sees the ticks and the cards, and can change neither', async (t) => {
  const fx = await openIn(t, 'checklist', { assistant: true });
  assert.equal(fx.byKey('done-peas').disabled, true);
  assert.equal(fx.byKey('done-add'), undefined);
  const cards = await openIn(t, 'flashcards', { assistant: true });
  await cards.press('card-turn');
  assert.equal(cards.byKey('card-know'), undefined);
});

test('something to do is typed in the last line, and goes at the end', async (t) => {
  const fx = await openIn(t, 'checklist');
  const box = fx.byKey('done-add');
  box.value = '  Order mulch ';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await rest(150);
  const last = fx.stored().at(-1).child_id;
  assert.equal(fx.repo.getNode(last).title, 'Order mulch');
  assert.equal(fx.shown().at(-1), last);
  assert.equal(fx.byKey('done-add').value, '');
  assert.equal(fx.text('tk-done-count'), '0 of 6 done');
});

test('a fold-out list starts closed, opens all, and is closed again in another layout', async (t) => {
  const fx = await openIn(t, 'fold');
  const shut = () => fx.slots().filter((el) => el.classList.contains('is-mini') || fx.all(el)[0].classList.contains('is-folded')); // prettier-ignore
  assert.equal(shut().length, 5);
  await fx.press('openAll-garden');
  assert.equal(shut().length, 0);
  await fx.press('foldAll-garden');
  assert.equal(shut().length, 5);
  await fx.press('fold-garden>peas');
  assert.equal(shut().length, 4);
  await fx.press('openAll-garden');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'checklist' });
  await fx.ws.load();
  await rest();
  assert.equal(fx.byKey('fold-garden>peas').getAttribute('aria-expanded'), 'false');
});

test('a card is turned, put aside and brought back, each as one step of Undo', async (t) => {
  const fx = await openIn(t, 'flashcards');
  const now = () => fx.shown().filter((id) => !fx.slot(id).classList.contains('is-away'));
  const known = () => optionsOf(fx.ws.inner(), 'garden').known;
  const isFront = () => fx.slot(now()[0]).classList.contains('is-front');
  const step = async (key) => {
    await fx.press(key);
    await rest();
  };
  assert.deepEqual([now(), isFront()], [['jobs'], true]);
  assert.equal(fx.byKey('card-before').disabled, true);
  await step('card-next');
  assert.deepEqual([now(), isFront()], [['diary'], true]);
  await step('card-turn');
  assert.equal(isFront(), false);
  await step('card-know');
  assert.deepEqual([now(), known()], [['peas'], ['diary']]);
  assert.equal(isFront(), true, 'the next one starts with its front');
  await fx.undo();
  assert.deepEqual(known(), []);
  for (let i = 0; i < 5; i++) {
    await step('card-turn');
    await step('card-know');
  }
  assert.deepEqual(now(), [], 'all are known');
  assert.equal(known().length, 5);
  await step('card-all');
  assert.deepEqual([known(), now().length], [[], 1]);
  await fx.undo();
  assert.equal(known().length, 5);
});

test('Again goes to the next card, and after the last one to the first', async (t) => {
  const fx = await openIn(t, 'flashcards');
  const now = () => fx.shown().find((id) => !fx.slot(id).classList.contains('is-away'));
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push(now());
    await fx.press('card-turn');
    await fx.press('card-again');
  }
  assert.deepEqual(seen, ['jobs', 'diary', 'peas', 'beans', 'corn', 'jobs']);
});

test('the menu of an item makes it the main one', async (t) => {
  const fx = await openIn(t, 'main');
  const { orderRows } = await import('../web/note-screen-order.js');
  const ctx = fx.ws.inner();
  const body = fx.doc.createElement('div');
  const node = ctx.local.nodes.find((one) => one.id === 'beans');
  const place = ctx.local.placements.find((one) => one.id === 'garden>beans');
  orderRows(ctx, body, { target: 'x', nodes: [node], places: [place], from: fx.root().dataset.placementPath });
  const row = fx.all(body).find((el) => el.dataset.k === 'x-order-first');
  assert.match([row, ...fx.all(row)].map((el) => el._text).join(' '), /Make it the main item/);
  await row.onclick({ stopPropagation() {} });
  await rest(120);
  assert.equal(fx.shown()[0], 'beans');
});

test('a card that was looked for shows, also when it was put aside', async (t) => {
  const fx = await openIn(t, 'flashcards');
  const now = () => fx.shown().filter((id) => !fx.slot(id).classList.contains('is-away'));
  await fx.press('card-turn');
  await fx.press('card-know');
  await rest();
  assert.deepEqual(now(), ['diary']);
  const ctx = fx.ws.inner();
  ctx.local.bringIntoView = 'jobs';
  ctx.renderStage();
  await rest();
  assert.deepEqual(now(), ['jobs']);
  assert.equal(fx.slot('jobs').classList.contains('is-front'), false, 'with all that it holds');
});

test('what an area only lists can be ticked off as well', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  const properties_json = { _legacy_collection: 'items', topic_id: 'garden', topicId: 'garden' };
  fx.repo.createNode({ id: 'loose', role: 'element', kind: 'note', title: 'loose', topic: 'garden', properties_json });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'checklist' });
  await fx.ws.load();
  await rest();
  await fx.press('done-loose');
  await rest();
  assert.equal(fx.byKey('done-loose').getAttribute('aria-checked'), 'true');
});

test('an item of a checklist is moved among those that are open, while others are done', async (t) => {
  const fx = await openIn(t, 'checklist');
  await fx.tick('jobs');
  assert.deepEqual(fx.shown(), ['diary', 'peas', 'beans', 'corn', 'jobs']);
  const move = async (id, way) => {
    const { moveBy } = await import('../web/note-screen-order.js');
    const { local } = fx.ws.inner();
    const nodes = [local.nodes.find((one) => one.id === id)];
    const places = local.placements.filter((one) => one.parent_id === 'garden' && one.child_id === id);
    await moveBy(fx.ws.inner(), () => ({ nodes, places, from: 'garden' }), way);
    await rest();
  };
  await move('corn', 'later');
  assert.deepEqual(fx.shown(), ['diary', 'peas', 'beans', 'corn', 'jobs'], 'it is the last of the open ones');
  await move('peas', 'last');
  assert.deepEqual(fx.shown(), ['diary', 'beans', 'corn', 'peas', 'jobs']);
  assert.match(fx.said(), /to 4 of 5/);
  await move('corn', 'first');
  assert.deepEqual(fx.shown(), ['corn', 'diary', 'beans', 'peas', 'jobs']);
  await fx.tick('jobs');
  assert.equal(fx.shown()[0], 'jobs', 'what was done has kept its place in the order');
});

test('what is typed stays when it could not be added', async (t) => {
  const fx = await openIn(t, 'checklist');
  fx.before = (method) => {
    if (method === 'POST') throw new Error('No connection');
  };
  const box = fx.byKey('done-add');
  box.value = 'Order mulch';
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await rest(150);
  fx.before = null;
  assert.equal(fx.byKey('done-add').value, 'Order mulch');
});

test('a card that goes out of sight is not selected any more', async (t) => {
  const fx = await openIn(t, 'flashcards');
  const { local } = fx.ws.inner();
  await fx.press('card-next');
  await fx.select('diary');
  await fx.press('card-turn');
  assert.equal(local.selectedNodeId, 'diary');
  await fx.press('card-next');
  assert.equal(local.selectedNodeId, null);
  await fx.select('peas');
  await fx.press('card-turn');
  await fx.press('card-know');
  await rest();
  assert.equal(local.selectedNodeId, null);
});

test('what an area only lists shows in full again in another layout', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  const properties_json = { _legacy_collection: 'items', topic_id: 'garden', topicId: 'garden' };
  fx.repo.createNode({ id: 'loose', role: 'element', kind: 'note', title: 'loose', topic: 'garden', properties_json });
  const show = async (layout) => {
    fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
    await fx.ws.load();
    await rest();
  };
  const isShut = () => fx.all().some((el) => el.classList.contains('is-mini') && el.children[0].dataset.nodeId === 'loose'); // prettier-ignore
  await show('fold');
  assert.equal(isShut(), true);
  await fx.press('openAll-garden');
  assert.equal(isShut(), false);
  await show('flow');
  assert.equal(isShut(), false);
});

test('a tick that could not be saved says why', async (t) => {
  const fx = await openIn(t, 'checklist');
  await fx.tick('jobs');
  const said = [];
  const ctx = fx.ws.inner();
  const { setStatus } = ctx;
  ctx.setStatus = (words) => (said.push(words), setStatus?.(words));
  fx.before = (method, path) => {
    if (method !== 'GET' && !path.includes('/steps')) throw new Error('No connection');
  };
  await fx.tick('peas');
  fx.before = null;
  assert.match(said.join(), /No connection/);
  assert.equal(ctx.local.fieldDrafts.size, 0);
});

test('each checklist keeps what is typed in it', async (t) => {
  const fx = await openIn(t, 'checklist');
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'checklist' });
  await fx.ws.load();
  const type = (words) => {
    const box = fx.byKey('done-add');
    box.value = words;
    box.oninput();
  };
  type('Order mulch');
  await fx.ws.focusContainer('jobs');
  await rest();
  assert.equal(fx.byKey('done-add').value, '');
  type('Oil the hinge');
  await fx.ws.focusContainer('garden');
  await rest();
  assert.equal(fx.byKey('done-add').value, 'Order mulch');
});

test('the gallery’s styles name what they are about, because :has() there makes each change on any screen slow', () => {
  const css = fs.readFileSync(new URL('../web/note-read-layouts.css', import.meta.url), 'utf8');
  const [rule] = /^\.layout-body-gallery > \.tk-slot > \.tk-element:not\(\.is-typing-in\) \{[^]*?^\}/m.exec(css) ?? [];
  assert.ok(rule?.includes('.tk-md-part.has-picture'));
  assert.doesNotMatch(rule.replace(/\/\*[^]*?\*\//g, ''), /:has\(/);
});

test('an item that has a picture and nothing else says so, and so does one that is typed in, for the gallery', async (t) => {
  const fx = await openIn(t, 'gallery');
  const content_json = { blocks: [{ id: 'one', type: 'image', src: 'https://example.com/rose.png' }] };
  fx.repo.createNode({ id: 'rose', role: 'element', kind: 'note', title: 'Rose', topic: 'garden', content_json });
  fx.repo.createPlacement({ id: 'garden>rose', parent_id: 'garden', child_id: 'rose', order_idx: 30 });
  await fx.ws.load();
  await rest();
  const count = (id) => fx.all(fx.slot(id)).filter((el) => el.classList.contains('is-figure')).length;
  assert.deepEqual([count('rose'), count('beans')], [1, 0]);

  const host = fx.all().find((el) => el.classList.contains('tk-tree-host'));
  const card = fx.slot('beans').children.find((el) => el.classList.contains('tk-element'));
  const box = card.appendChild(fx.doc.createElement('textarea'));
  Object.assign(box, { matches: () => true });
  Object.assign(host, { contains: () => true });
  host.dispatch('focusin', { target: box });
  assert.deepEqual(fx.has('is-typing-in'), [card]);
  host.dispatch('focusout', { target: box });
  assert.deepEqual(fx.has('is-typing-in'), []);
});
