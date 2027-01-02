// Requirements: container_layouts, storage_contract
// Arrows, sketches and big rings, and the shape that what they are on keeps for them (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { boxRound, isBeside, mostlyOn, pictureItem } from '../web/ink-under.js';
import { fitKept, keptOf } from '../web/kept-ink.js';
import { bindInkSurfacePointers, createGlobalInkController } from '../web/ink-anywhere.js';
import { hiddenInk, looseLinks, readInk, saveInk, waitsForPen } from '../web/note-screen-ink.js';
import { picturesOf } from '../web/note-screen-pictures.js';
import { createStage2LocalState } from '../web/stage2-fallback.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const CARD = { as: 'card', w: 400 };
const LINE = {
  path_json: [
    [0, 0.1],
    [0.4, 0.2],
    [0.9, 1.1],
  ],
  color: '#111111',
  width: 2,
  ref_w: 400,
  ref_h: 200,
};
const post = (fx, at, body) => fx.api(`${HERE}${at}?${by}`, { method: 'POST', body });
const drawOn = (fx, more = {}) =>
  post(fx, '/ink/annotate', { target_id: 'diary', anchor_space: 'element', strokes: [LINE], ...more });
const undoLabel = async (fx) => (await fx.api(`${HERE}/steps?${by}`)).undo.label;

const box = (left, top, right, bottom, holds = []) => {
  const el = { contains: (other) => holds.includes(other) };
  return { el, at: { left, top, right, bottom } };
};
const between = ([ax, ay], [bx, by_]) =>
  Array.from({ length: 21 }, (_, i) => [ax + ((bx - ax) * i) / 20, ay + ((by_ - ay) * i) / 20]);

test('a picture is on one item, and on the whole note when it goes over two', () => {
  const [a, b] = [box(0, 0, 100, 100), box(110, 0, 210, 100)];
  const on = (from, to, items = [a, b]) => pictureItem(between(from, to), items);
  assert.equal(on([20, 20], [80, 80]), a);
  assert.equal(on([20, 50], [180, 50]), null, 'from one to the other');
  assert.equal(on([30, 50], [118, 50]), a, 'a slip over the edge does not count');
  assert.equal(on([20, 300], [80, 380]), null, 'beside them all');
  const ring = Array.from({ length: 25 }, (_, i) => {
    const turn = (i / 24) * 2 * Math.PI;
    return [105 + 160 * Math.cos(turn), 50 + 140 * Math.sin(turn)];
  });
  assert.equal(pictureItem(ring, [a, b]), null, 'round both of them');
  assert.equal(pictureItem(ring, [a]), a, 'round one');
});

test('a small mark by the edge of an item is on that one, and not on the next', () => {
  const [a, b] = [box(0, 0, 200, 100), box(0, 110, 200, 210)];
  assert.equal(pictureItem(between([20, 92], [40, 98]), [a, b]), a);
  assert.equal(pictureItem(between([20, 95], [30, 104]), [a, b]), a, 'over the edge');
});

test('inside an item in another one, a picture is on the inner one', () => {
  const [inner, next] = [box(20, 20, 100, 100), box(120, 20, 200, 100)];
  const outer = box(0, 0, 300, 120, [inner.el, next.el]);
  const all = [outer, inner, next];
  assert.equal(pictureItem(between([30, 30], [90, 90]), all), inner);
  assert.equal(pictureItem(between([40, 50], [180, 50]), all), outer);
});

test('an arrow from the words of the note to one item goes over the whole note', () => {
  const one = box(500, 0, 700, 100);
  assert.equal(pictureItem(between([20, 50], [560, 50]), [one]), null);
  assert.equal(mostlyOn(between([20, 50], [560, 50]), [box(0, 0, 100, 100), one]).at.left, 0);
});

test('only the pen draws, and letting go anywhere ends the stroke', () => {
  const on = {};
  let captured = null;
  const surfaceEl = {
    addEventListener: (name, fn) => (on[name] = fn),
    setPointerCapture: (id) => (captured = id),
  };
  const all = [];
  const inkController = createGlobalInkController({ onCommitStroke: ({ strokes }) => all.push(strokes[0].path_json) });
  inkController.toggleDrawMode(true);
  bindInkSurfacePointers({ surfaceEl, inkController, getContainerId: () => 'garden' });
  const at = (pointerId, clientX) => ({ pointerId, clientX, clientY: 10 });
  on.pointerdown(at(7, 10));
  on.pointerdown(at(8, 90));
  on.pointermove(at(8, 95));
  on.pointermove(at(7, 13));
  assert.equal(captured, null, 'a press on a button that slips is still one on the button');
  on.pointermove(at(7, 20));
  on.pointerup(at(8, 95));
  assert.deepEqual([captured, all.length], [7, 0]);
  on.lostpointercapture(at(7, 20));
  assert.deepEqual([all.length, all[0].length], [1, 3]);
});

/** The open screen, with every item in a place of its own: 200 wide and 100 high, 10 apart. */
function lay(fx, ids) {
  const el = (id) => fx.all().find((one) => one.dataset.nodeId === id);
  for (const one of fx.all().filter((it) => it.dataset.nodeId)) {
    const top = ids.indexOf(one.dataset.nodeId) * 110;
    const [height, width] = top < 0 ? [400, 200] : [100, 200];
    one.getBoundingClientRect = () => ({
      ...{ left: 0, right: width, width, height },
      top: max(top),
      bottom: max(top) + height,
    });
    Object.assign(one, { offsetWidth: width, offsetHeight: height, clientLeft: 0, clientTop: 0 });
  }
  return el;
}
const max = (n) => Math.max(0, n);
const linesNow = async (fx, id) => (await fx.api(`${HERE}/ink/for-target/${id}`)).strokes.map((one) => one.ink_node_id);
async function pullPen(fx, from, to) {
  const surface = fx.all().find((one) => one.classList.contains('tk-stage2-body'));
  const target = surface;
  const at = ([clientX, clientY]) => ({ target, pointerId: 1, clientX, clientY });
  surface.dispatch('pointerdown', at(from));
  for (const point of between(from, to)) surface.dispatch('pointermove', at(point));
  surface.dispatch('pointerup', at(to));
}
const rest = () => new Promise((resolve) => setTimeout(resolve, 60));

test('an arrow and its head are one drawing, and quick marks on two items are two', async (t) => {
  const fx = await open(t, 'jobs');
  fx.press('pen');
  lay(fx, ['gate', 'seeds']);
  await pullPen(fx, [20, 20], [90, 90]);
  await pullPen(fx, [60, 92], [90, 90]);
  await rest();
  const on = await linesNow(fx, 'gate');
  assert.deepEqual([on.length, new Set(on).size], [2, 1]);
  lay(fx, ['gate', 'seeds']);
  await pullPen(fx, [60, 115], [90, 130]);
  await rest();
  assert.deepEqual([(await linesNow(fx, 'gate')).length, (await linesNow(fx, 'seeds')).length], [2, 1]);
});

test('a note keeps the columns it had under a drawing from before sizes came, and under what is drawn beside it', async (t) => {
  for (const isOld of [false, true]) {
    const fx = await open(t, 'jobs');
    const kept = { as: 'page', w: 200, layout: 'flow' };
    if (isOld) await drawOn(fx, { target_id: 'jobs', anchor_space: 'container', kept });
    const had = new Set(await linesNow(fx, 'jobs'));
    await fx.ws.load();
    fx.press('pen');
    lay(fx, ['gate', 'seeds']);
    await pullPen(fx, [20, 20], [90, 190]);
    await rest();
    const id = (await linesNow(fx, 'jobs')).find((one) => !had.has(one));
    assert.equal(keptOf(fx.repo.getNode(id)).sized, isOld ? undefined : true);
    await fx.ws.load();
    const root = fx.all().find((el) => el.classList.contains('is-root'));
    assert.equal(root.classList.contains('had-columns'), isOld);
  }
});

test('a drawing that is wider than the screen is not cut off below the words', async (t) => {
  const fx = await open(t, 'jobs');
  await drawOn(fx, {
    ...{ target_id: 'jobs', anchor_space: 'container', kept: { as: 'page', w: 1000, layout: 'flow', sized: true } },
    strokes: [
      {
        ...LINE,
        path_json: [
          [0.1, 1],
          [0.2, 4],
        ],
        ref_w: 1000,
        ref_h: 100,
      },
    ],
  });
  const slot = fx.all().find((el) => el.classList.contains('is-root')).parentElement;
  const said = {};
  slot.style.setProperty = (name, value) => (said[name] = value);
  await fx.ws.load();
  assert.ok(slot.classList.contains('is-wide'));
  // The lowest point is at 400, and what is this wide shows at its smallest size.
  assert.ok(parseFloat(said['--tk-ink-foot']) >= 400 * 0.5, JSON.stringify(said));
});

test('while it is presented, a note that keeps its width fits the page whole, and then reads as it did', async (t) => {
  const fx = await open(t, 'jobs');
  const pageOf = () => fx.all().find((el) => el.classList.contains('is-root'));
  const kept = { as: 'page', w: 1400, layout: 'flow', sized: true };
  await drawOn(fx, { target_id: 'jobs', anchor_space: 'container', kept });
  const slot = pageOf().parentElement;
  let room = 1400;
  Object.defineProperty(slot, 'clientWidth', { configurable: true, get: () => room });
  await fx.ws.load();
  t.after(() => fx.ws.inner().show.stop());
  /** How far the right edge of the note, and so of its last column, is over the edge of the page. */
  const over = () => Math.round(1400 * Number(pageOf().style.zoom) - room);
  assert.equal(over(), 0);
  for (const how of ['slides', 'tour']) {
    for (const wide of [960, 370]) {
      room = wide;
      await fx.ws.load();
      const before = over();
      assert.ok(before > 0, 'to read, its words stay large enough and it scrolls');
      await fx.press('present');
      await fx.press(`present-${how}`);
      assert.deepEqual([over(), slot.classList.contains('is-wide')], [0, false], `${how} at ${wide}`);
      fx.ws.inner().show.stop();
      assert.deepEqual([over(), slot.classList.contains('is-wide')], [before, true]);
    }
  }
});

test('while it is presented, an item with a drawing fits its place whole, and one on another slide waits', async (t) => {
  const fx = await open(t, 'jobs');
  await drawOn(fx, { target_id: 'gate', kept: CARD });
  await fx.ws.load();
  t.after(() => fx.ws.inner().show.stop());
  const gate = () => fx.all().find((el) => el.dataset?.nodeId === 'gate');
  const zoom = () => Number(gate().style.zoom);
  const size = (room) =>
    Object.defineProperty(gate().parentElement, 'clientWidth', { configurable: true, value: room });
  size(100);
  fitKept(fx.ws.inner().ui.treeHost);
  const before = zoom();
  assert.ok(before > 0.25);
  await fx.press('present');
  await fx.press('present-tour');
  size(100);
  fitKept(fx.ws.inner().ui.treeHost);
  assert.equal(zoom(), 0.25);
  size(0);
  fitKept(fx.ws.inner().ui.treeHost);
  assert.equal(zoom(), 0.25, 'without room it is left as it was');
  size(100);
  fx.ws.inner().show.stop();
  assert.equal(zoom(), before);
});

test('an item can be let change shape, and Undo keeps it again', async (t) => {
  const fx = await open(t, 'jobs');
  const { ink_node: ink } = await drawOn(fx, { target_id: 'gate', kept: CARD });
  const free = () => Boolean(keptOf(fx.repo.getNode(ink.id)).free);
  await fx.ws.load();
  await fx.select('gate');
  await fx.press('item-shape');
  assert.equal(free(), true);
  await fx.pressKey('z');
  assert.equal(free(), false);
});

test('a note says where a drawing of it shows, and goes there', async (t) => {
  const fx = await open(t, 'jobs');
  await drawOn(fx, { target_id: 'jobs', anchor_space: 'container', kept: { as: 'page', w: 800, layout: 'grid' } });
  await fx.ws.load();
  const link = () => fx.byKey('ink-grid');
  assert.match(link().getAttribute('aria-label'), /1 drawing in Grid/);
  await fx.press('ink-grid');
  assert.equal(link(), undefined);
  const root = fx.all().find((one) => one.classList.contains('is-root'));
  const drawn = fx.all(root).filter((one) => one.dataset.drawing);
  assert.deepEqual([root.style.width, root.style.zoom, drawn.length], ['800px', '0.8', 1]);
});

test('a drawing over a tab shows on that tab only, and the note says where it is', async (t) => {
  const fx = await open(t, 'jobs');
  const kept = { as: 'page', w: 800, layout: 'tabs', tab: 'gate' };
  await drawOn(fx, { target_id: 'jobs', anchor_space: 'container', kept });
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'tabs' });
  await fx.ws.load();
  const drawn = () => fx.all().filter((one) => one.dataset.drawing).length;
  const tab = (id) => fx.click(fx.all().find((one) => one.dataset.tabId === id));
  await tab('gate');
  assert.deepEqual([drawn(), fx.byKey('ink-tabs-gate')], [1, undefined]);
  await tab('seeds');
  assert.equal(drawn(), 0);
  assert.match(fx.byKey('ink-tabs-gate').getAttribute('aria-label'), /1 drawing on "gate"/i);
  await fx.press('ink-tabs-gate');
  assert.equal(drawn(), 1);
});

test('a drawing on a note with tabs but no items is kept', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({
    id: 'bare',
    role: 'container',
    kind: 'note',
    title: 'Bare',
    topic: 'garden',
    default_layout: 'tabs',
  });
  await fx.ws.load();
  await fx.ws.focusContainer('bare');
  fx.press('pen');
  lay(fx, []);
  await pullPen(fx, [20, 20], [90, 90]);
  await rest();
  assert.equal((await linesNow(fx, 'bare')).length, 1);
});

test('a line drawn on another tab right after is a drawing of its own', async (t) => {
  const fx = await open(t, 'jobs');
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'tabs' });
  await fx.ws.load();
  fx.press('pen');
  lay(fx, ['gate']);
  await pullPen(fx, [20, 220], [190, 390]);
  fx.click(fx.all().find((one) => one.dataset.tabId === 'seeds'));
  lay(fx, ['seeds']);
  await pullPen(fx, [30, 230], [180, 380]);
  await rest();
  const on = await linesNow(fx, 'jobs');
  assert.deepEqual([on.length, new Set(on).size], [2, 2]);
  const tabs = [...new Set(on)].map((id) => keptOf(fx.repo.getNode(id)).tab);
  assert.deepEqual(tabs, ['gate', 'seeds']);
});

test('the way to a drawing on a card selects that card', async (t) => {
  const fx = await open(t, 'gate');
  await drawOn(fx, { target_id: 'gate', kept: CARD });
  await fx.ws.load();
  await fx.press('ink-card');
  const picked = fx.all().filter((one) => one.classList.contains('is-selected'));
  assert.deepEqual([...new Set(picked.map((one) => one.dataset.nodeId))], ['gate']);
});

test('lines keep the order they were drawn in, whatever number the screen sends', async (t) => {
  const fx = await open(t);
  const first = { ...LINE, seq: 1 };
  const { ink_node: ink } = await drawOn(fx, { kept: CARD, strokes: [first] });
  for (let i = 0; i < 2; i += 1) await drawOn(fx, { ink_node_id: ink.id, strokes: [first] });
  const { strokes } = await fx.api(`${HERE}/ink/for-target/diary`);
  assert.deepEqual(
    strokes.map((one) => one.seq),
    [1, 2, 3],
  );
});

test('a stroke close to the one before it belongs with it', () => {
  const shaft = boxRound([
    [0, 0],
    [50, 80],
  ]);
  const head = (x) => [
    [x, 70],
    [x + 10, 80],
  ];
  assert.deepEqual([isBeside(head(100), shaft, 60), isBeside(head(120), shaft, 60)], [true, false]);
  assert.equal(boxRound(head(100), shaft).right, 110);
});

test('a drawing from before this has no shape to keep', () => {
  assert.equal(keptOf({ properties_json: '{"ink_tool":"global_review"}' }), null);
  assert.equal(keptOf({ properties_json: 'not json' }), null);
  assert.deepEqual(keptOf({ properties_json: JSON.stringify({ kept: CARD }) }), CARD);
});

test('the shape is stored with the drawing, and a line goes on in the same drawing', async (t) => {
  const fx = await open(t);
  const { ink_node: ink } = await drawOn(fx, { kept: { ...CARD, more: 'no' } });
  assert.deepEqual(keptOf(fx.repo.getNode(ink.id)), CARD);
  await drawOn(fx, { ink_node_id: ink.id });
  const { strokes, edges } = await fx.api(`${HERE}/ink/for-target/diary`);
  assert.deepEqual([strokes.map((one) => one.seq), edges.length], [[1, 2], 1]);
  assert.deepEqual(JSON.parse(strokes[1].path_json).at(-1), [0.9, 1.1], 'a line can go over the edge');
  assert.equal(await undoLabel(fx), 'Drew on "diary"');
});

test('a shape that makes no sense is refused, and so is a line on another item', async (t) => {
  const fx = await open(t);
  for (const kept of [[], { as: 'wall', w: 1 }, { as: 'card', w: 0 }, { ...CARD, layout: '<b>' }, { as: 'card' }]) {
    await assert.rejects(drawOn(fx, { kept }), { code: 'schema' }, JSON.stringify(kept));
  }
  const { ink_node: ink } = await drawOn(fx, { kept: CARD });
  const other = fx.repo.createNode(
    { role: 'element', kind: 'note', title: 'Other', topic: 'default' },
    { actorKind: 'human' },
  );
  await assert.rejects(drawOn(fx, { target_id: other.id, ink_node_id: ink.id }), { code: 'conflict' });
});

test('rubbing out half of a straight line is told from moving its end', async (t) => {
  const fx = await open(t);
  const ends = [
    [0.1, 0.1],
    [0.9, 0.5],
  ];
  const drawn = await drawOn(fx, { strokes: [{ ...LINE, path_json: ends }] });
  const [id] = drawn.stroke_ids;
  const change = (rev, how) =>
    post(fx, '/ink/change', { drawing: drawn.ink_node.id, lines: [{ id: id.stroke_id ?? id, rev, ...how }] });
  await change(1, { parts: [[ends[0], [0.5, 0.3]]] });
  assert.equal(await undoLabel(fx), 'Rubbed out ink on "diary"');
  await change(2, { path: [ends[0], [0.5, 0.9]] });
  assert.equal(await undoLabel(fx), 'Changed a drawing on "diary"');
});

const ink = (id, kept) => ({ id, kind: 'ink', properties_json: JSON.stringify({ kept }) });
const edge = (from, to) => ({ from_id: from, to_id: to, kind: 'annotates', anchor_space: 'element' });
const stroke = (of) => ({
  stroke_id: `${of}-1`,
  ink_node_id: of,
  seq: 1,
  path_json: '[[0,0],[1,1]]',
  color: '#111111',
});
const local = (more = {}) => ({
  ...createStage2LocalState(),
  activeContainerId: 'garden',
  nodes: [
    { id: 'garden' },
    { id: 'diary' },
    ink('new', CARD),
    ink('old'),
    ink('across', { as: 'page', w: 900, layout: 'grid' }),
  ],
  placements: [{ parent_id: 'garden', child_id: 'diary' }],
  edges: [edge('new', 'diary'), edge('old', 'diary'), edge('across', 'garden')],
  inkStrokes: [stroke('new'), stroke('old'), stroke('across')],
  ...more,
});

test('a picture is drawn in place and not over the whole note, and an old one is left as it was', () => {
  const now = local();
  assert.deepEqual(
    looseLinks(now).map((one) => one.from_id),
    ['old'],
  );
  assert.deepEqual(
    picturesOf(now, 'diary').map((one) => one.id),
    ['new'],
  );
  const gone = local({ inkStrokes: [{ ...stroke('new'), deleted_at: 'now' }] });
  assert.deepEqual(picturesOf(gone, 'diary'), []);
});

test('pictures count as hidden in a table and when drawings are off', () => {
  const count = (layout, more = {}) => hiddenInk(local(more), 'garden', [{ child_id: 'diary' }], layout);
  const off = { inkVisibility: { globalVisible: false, containerVisible: {} } };
  assert.deepEqual([count('grid'), count('table'), count('grid', off), count('flow', off)], [0, 1, 2, 1]);
});

/** A screen that only saves: `answer` gets each request, and what was sent and drawn is kept. */
function screen(answer) {
  const sent = [];
  const ctx = {
    local: local(),
    loads: 0,
    said: [],
    api: async (_url, { body }) => {
      sent.push(body);
      return answer(body, sent.length);
    },
    coreBase: () => HERE,
    asStep: (fn) => fn(),
    loadStage: async () => void (ctx.loads += 1),
    setStatus: (text) => ctx.said.push(text),
    userApi: () => null,
  };
  return Object.assign(ctx, { sent });
}
const drawn = (more) => ({ target_id: 'diary', anchor_space: 'element', strokes: [LINE], kept: CARD, ...more });
const refuse = (status) => Promise.reject(Object.assign(new Error('no'), { status }));

test('words that changed in the meantime leave the ring as a picture', async () => {
  const ctx = screen((body) => (body.on ? refuse(409) : { ink_node: { id: 'made' } }));
  await saveInk(ctx, drawn({ on: { id: 'ring' } }));
  assert.deepEqual(
    ctx.sent.map(({ on, kept }) => [Boolean(on), kept]),
    [
      [true, undefined],
      [false, CARD],
    ],
  );
  assert.deepEqual([ctx.loads, ctx.said], [1, []]);
});

test('strokes that follow each other are one drawing, and the screen is drawn once', async () => {
  const ctx = screen((_body, n) => ({ ink_node: { id: `made-${n}` } }));
  const first = saveInk(ctx, drawn());
  const { last } = ctx.local.ink;
  await Promise.all([first, saveInk(ctx, drawn({ last }))]);
  assert.deepEqual(
    ctx.sent.map((body) => body.ink_node_id),
    [undefined, 'made-1'],
  );
  assert.equal(ctx.loads, 1);
});

test('when the first drawing was not saved, the next stroke is one of its own', async () => {
  const ctx = screen((_body, n) => (n === 1 ? refuse(500) : { ink_node: { id: 'made' } }));
  const first = saveInk(ctx, drawn());
  const { last } = ctx.local.ink;
  await Promise.all([first, saveInk(ctx, drawn({ last }))]);
  assert.deepEqual([ctx.sent.length, ctx.sent[1].ink_node_id, ctx.sent[1].kept], [2, undefined, CARD]);
  assert.deepEqual(
    [...ctx.local.unsaved.values()].map(({ what, why }) => [what, Boolean(why)]),
    [['the line you drew', true]],
  );
});

test('nothing on the screen moves while the pen is down', async () => {
  const ctx = screen(() => ({ ink_node: { id: 'made' } }));
  const saving = saveInk(ctx, drawn());
  ctx.local.ink.isDown = true;
  await saving;
  assert.deepEqual([ctx.loads, waitsForPen(ctx), ctx.local.ink.isOwed], [0, true, true]);
});

test('every line is read, however many there are', async () => {
  const lines = Array.from({ length: 6001 }, (_, i) => i);
  const asked = [];
  const ctx = {
    coreBase: () => HERE,
    api: async (url) => {
      asked.push(url);
      const at = new URL(url, 'http://x').searchParams;
      const from = Number(at.get('offset') ?? 0);
      return { ink_strokes: lines.slice(from, from + Number(at.get('limit'))) };
    },
  };
  assert.deepEqual(await readInk(ctx), lines);
  assert.equal(asked.length, 3);
});
