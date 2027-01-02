// Requirements: container_layouts
// After something only moved on a canvas, the items stay on the screen and go to their new places (#3942).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { canShrink, reachOnMap, spotOf } from '../web/item-place.js';
import { placeFor, trySizes } from '../web/item-size.js';
import { writeEmbed } from '../web/note-embed-line.js';
import { isSame, onlyMoved } from '../web/note-moved.js';
import { free, hold } from '../web/note-screen-hold.js';
import { saveMapSize } from '../web/note-screen-map-size.js';
import { lineAt } from '../web/note-embed-line.js';
import { mapFor, moveOnMap } from '../web/note-screen-map.js';
import { frameOf } from '../web/note-screen-pictures.js';
import { turnItems } from '../web/note-turn-map.js';
import { openData, settle } from './data-table-fixture.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';
import { openTable } from './note-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const HERE = '/api/core/research';
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const placeOf = (fx, id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);

async function open(t) {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  const put = fx.db.db.prepare(
    "UPDATE placements SET x = ?, y = 40, w = 200, h = 100 WHERE parent_id = 'garden' AND child_id = ?",
  );
  for (const [i, id] of ['jobs', 'diary'].entries()) put.run(40 + i * 260, id);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const frame = () => frameOf(ctx.ui);
  const slotOf = (id) => [...mapFor(ctx, 'garden').children].find((slot) => placeFor(slot)?.child_id === id);
  /** Moves an item as the user does, and says whether the items stayed on the screen. */
  const nodeOf = (id) => ctx.local.nodes.find((one) => one.id === id);
  const moveOf = (id, dx, dy) => () => {
    const by = (moving) => moving.map(spotOf).map(({ l, t: top, r, b }) => ({ l: l + dx, t: top + dy, r: r + dx, b: b + dy })); // prettier-ignore
    return ctx.screen.run(() => moveOnMap(ctx, { nodes: [nodeOf(id)], from: 'garden' }, by));
  };
  const move = async (id, dx, dy, meanwhile = () => {}) => {
    const was = frame();
    meanwhile();
    await moveOf(id, dx, dy)();
    await rest();
    return was === frame();
  };
  return Object.assign(fx, { ctx, frame, slotOf, nodeOf, moveOf, move });
}
/** Notes inside words are found in words that were made into a page. */
async function useWords(t) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { ...PAGE_WORDS };
  await import(`../web/mm-markdown.js?moved=${Math.random()}`);
}
const canWrite = ({ doc }) =>
  (doc.createTextNode = (words) => Object.assign(doc.createElement('#text'), { textContent: words }));
/** Where an item is on the screen and in what was read, next to what is stored. */
const where = (fx, id) => {
  const { x, y, rev } = placeOf(fx, id);
  const { l, t } = spotOf(fx.slotOf(id));
  const [drawn, read] = [placeFor(fx.slotOf(id)), fx.ctx.local.placements.find((p) => p.child_id === id && p.parent_id === 'garden')]; // prettier-ignore
  const shape = (p) => [p.x, p.y, p.rev];
  return { stored: [x, y, rev], shown: [l, t], drawn: shape(drawn), read: shape(read) };
};
const isRight = (fx, id) => {
  const { stored, ...others } = where(fx, id);
  for (const [name, at] of Object.entries(others)) assert.deepEqual(at, stored.slice(0, at.length), name);
  return stored;
};

test('moving an item draws no item again, and the next move starts from where it is now', async (t) => {
  const fx = await open(t);
  const other = fx.slotOf('diary');
  assert.equal(await fx.move('jobs', 0, 400), true);
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 440]);
  assert.ok(fx.slotOf('diary') === other);
  assert.equal(await fx.move('jobs', 20, 60), true, 'with the version that the first move gave it');
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [60, 500]);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 440], 'Undo');
  assert.ok(fx.slotOf('diary') === other, 'which only moves it back');
  // Drawn as a whole, it says the same.
  assert.equal(await fx.move('jobs', 0, 80), true);
  const [was, kept] = [where(fx, 'jobs'), fx.slotOf('diary')];
  fx.ctx.renderStage();
  assert.ok(fx.slotOf('diary') !== kept);
  assert.deepEqual(where(fx, 'jobs'), was);
});

test('the view stays where it is when the canvas gets smaller', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const { scroll } = ctx.ui;
  assert.equal(await fx.move('jobs', 0, 2000), true);
  Object.assign(scroll, { scrollLeft: 0, scrollTop: 1500 });
  // A browser scrolls back as soon as there is less to scroll.
  const canvas = mapFor(ctx, 'garden');
  canvas.style = new Proxy(canvas.style, {
    set: (style, key, value) => {
      if (key === 'minHeight' && parseFloat(value) < parseFloat(style.minHeight)) scroll.scrollTop = 0;
      return Reflect.set(style, key, value);
    },
  });
  assert.equal(await fx.move('jobs', 0, -1900), true);
  assert.equal(scroll.scrollTop, 1500);
  // Only that makes the browser say where the view is. One that stays inside it is no reason.
  const slots = ['jobs', 'diary'].map(fx.slotOf);
  assert.equal(canShrink(canvas, slots.slice(0, 1)), true, 'the lowest one');
  reachOnMap(canvas, [{ l: 0, t: 0, r: 5000, b: 5000 }]);
  assert.equal(canShrink(canvas, slots.slice(1)), true, 'a line goes further than all of them');
  reachOnMap(canvas, []);
  await fx.move('diary', 300, 0);
  await fx.move('jobs', -20, 300);
  const [low, high] = ['jobs', 'diary'].map(fx.slotOf);
  assert.ok(spotOf(low).b > spotOf(high).b && spotOf(high).r > spotOf(low).r);
  fx.repo.createNode({ id: 'middle', role: 'element', kind: 'note', title: 'Middle', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'middle', order_idx: 30, x: 40, y: 200, w: 100, h: 60 });
  await ctx.loadStage();
  const now = mapFor(ctx, 'garden');
  assert.equal(canShrink(now, [fx.slotOf('middle')]), false, 'two others go further');
  reachOnMap(now, [{ l: -200, t: 0, r: 0, b: 10 }]);
  assert.equal(canShrink(now, [fx.slotOf('middle')]), true, 'there is room before the start');
  reachOnMap(now, []);
});

test('a drawing that moved is drawn again, and the others in the same picture stay', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const inks = [];
  for (const y of [0.5, 0.6, 0.7]) {
    const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
    const strokes = [{ path_json: [[0.5, y], [0.55, y], [0.6, y]], color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 }]; // prettier-ignore
    const body = { target_id: 'garden', anchor_space: 'container', strokes, kept };
    inks.push((await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body })).ink_node.id);
  }
  await fx.ws.load();
  const lines = () => fx.all().filter((el) => el.tagName?.toLowerCase() === 'polyline' && inks.includes(el.dataset.drawing)); // prettier-ignore
  const was = lines();
  assert.deepEqual(was.map((el) => el.dataset.drawing), inks); // prettier-ignore
  const [row] = (await fx.api(`${HERE}/ink-strokes?ink_node_id=${inks[1]}`)).ink_strokes;
  const path = JSON.parse(row.path_json).map(([x, y]) => [x + 0.1, y]);
  const change = { drawing: inks[1], whole: true, lines: [{ id: row.stroke_id, rev: row.rev, path }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: change });
  await ctx.loadStage({ moved: true });
  const now = lines();
  assert.deepEqual(now.map((el) => el.dataset.drawing), inks, 'in the same order'); // prettier-ignore
  assert.deepEqual(now.map((el, i) => el === was[i]), [true, false, true]); // prettier-ignore
  // One that something was done to, such as hiding it while it is dragged, is as it should be again.
  now[0].style.visibility = 'hidden';
  const [next] = (await fx.api(`${HERE}/ink-strokes?ink_node_id=${inks[1]}`)).ink_strokes;
  change.lines = [{ id: next.stroke_id, rev: next.rev, path: path.map(([x, y]) => [x + 0.1, y]) }];
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: change });
  await ctx.loadStage({ moved: true });
  assert.ok(lines().every((el) => !el.style.visibility) && lines()[2] === was[2]);
  // It comes over an item, which says so in what is stored of it, and nothing else.
  const all = Object.fromEntries(ctx.lists.map((name) => [name, structuredClone(ctx.local[name])]));
  const ink = all.nodes.find(({ id }) => id === inks[1]);
  const { kept, ...props } = JSON.parse(ink.properties_json);
  const store = (more) => (ink.properties_json = JSON.stringify({ ...props, kept: { ...kept, ...more } }));
  store({ on: [{ id: 'jobs', x: 40, y: 40 }] });
  assert.equal(onlyMoved(ctx, all).inks.length, 1);
  store({ w: 500 });
  assert.equal(onlyMoved(ctx, all), null);
});

test('a drawing that goes onto an item, off it and back draws only those again', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const page = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
  const stroke = (y) => ({ path_json: [[0.5, y], [0.55, y], [0.6, y]], color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 }); // prettier-ignore
  const draw = async (y) => {
    const body = { target_id: 'garden', anchor_space: 'container', strokes: [stroke(y)], kept: page };
    return (await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body })).ink_node.id;
  };
  const [stays, goes] = [await draw(0.5), await draw(0.7)];
  await fx.ws.load();
  const holdersOf = (id) =>
    fx
      .all()
      .filter((el) => el.tagName?.toLowerCase() === 'polyline' && el.dataset.drawing === id)
      .map((el) => el.parentNode.parentNode.dataset.nodeId);
  const lineOf = (id) => fx.all().find((el) => el.tagName?.toLowerCase() === 'polyline' && el.dataset.drawing === id);
  const item = (id) => fx.all().find((el) => el.dataset.nodeId === id);
  const [frame, still, { edges }] = [fx.frame(), lineOf(stays), ctx.local];
  const put = async (target, kept) => {
    const { rev } = fx.repo.getNode(goes);
    const isPage = target === 'garden';
    const content = { anchor_space: isPage ? 'container' : 'element', target_id: target };
    const props = { ...JSON.parse(fx.repo.getNode(goes).properties_json), kept };
    fx.repo.updateNode(goes, rev, { content_json: content, properties_json: props });
    fx.db.db.prepare("DELETE FROM edges WHERE from_id = ? AND kind = 'annotates'").run(goes);
    fx.repo.createEdge({ from_id: goes, to_id: target, kind: 'annotates', anchor_space: content.anchor_space });
    await ctx.loadStage({ moved: true });
  };
  const card = { as: 'card', w: 200, sized: true };
  await put('jobs', card);
  assert.ok(fx.frame() === frame, 'the items stayed');
  assert.deepEqual([holdersOf(goes), holdersOf(stays)], [['jobs'], ['garden']]);
  assert.ok(item('jobs').classList.contains('has-kept-ink') && lineOf(stays) === still);
  assert.ok(ctx.local.edges === edges, 'who waits for an answer looks whether it is the same list');
  assert.equal(edges.find((one) => one.from_id === goes && !one.deleted_at).to_id, 'jobs');
  await put('diary', card);
  assert.ok(fx.frame() === frame && !item('jobs').classList.contains('has-kept-ink'));
  assert.ok(!fx.slotOf('jobs').classList.contains('holds-shape'), 'as if nothing was ever drawn on it');
  assert.deepEqual(holdersOf(goes), ['diary']);
  await put('garden', page);
  assert.ok(fx.frame() === frame && lineOf(stays) === still);
  assert.deepEqual(holdersOf(goes), ['garden']);
  // The last one on the canvas takes the room along that it had there, also before the start.
  const canvas = () => mapFor(ctx, 'garden');
  const room = () => [canvas().style.left, canvas().style.minHeight, fx.frame().style.minWidth];
  const narrow = room();
  fx.db.db.prepare('UPDATE ink_strokes SET deleted_at = ? WHERE ink_node_id = ?').run('2027-01-01', stays);
  const far = (x, y) => fx.db.db.prepare('UPDATE ink_strokes SET path_json = ? WHERE ink_node_id = ?').run(JSON.stringify([[x, y], [x + 0.1, y]]), goes); // prettier-ignore
  far(-0.9, 9);
  await ctx.loadStage();
  const [alone, wide] = [fx.frame(), room()];
  assert.ok(wide[0] !== '' && wide[1] !== narrow[1]);
  await put('jobs', card);
  assert.ok(fx.frame() === alone);
  const after = room();
  ctx.renderStage();
  assert.deepEqual(after, room(), 'as much as when it is drawn as a whole');
  assert.equal(after[0], '');
  far(0.5, 0.7);
  await put('garden', page);
  const order = fx.all().filter((el) => el.tagName?.toLowerCase() === 'polyline').map((el) => el.dataset.drawing); // prettier-ignore
  // Drawn as a whole, it says the same.
  ctx.renderStage();
  assert.deepEqual(fx.all().filter((el) => el.tagName?.toLowerCase() === 'polyline').map((el) => el.dataset.drawing), order); // prettier-ignore
  // Any other link, or a drawing that shows in another layout, is more than a move.
  const all = () => Object.fromEntries(ctx.lists.map((name) => [name, structuredClone(ctx.local[name])]));
  const other = all();
  other.edges.push({ ...other.edges[0], id: 'edge-new', kind: 'relates_to' });
  assert.equal(onlyMoved(ctx, other), null);
  const away = all();
  Object.assign(
    away.edges.find((one) => one.from_id === goes),
    { id: 'edge-new', to_id: 'jobs' },
  );
  assert.equal(onlyMoved(ctx, away), null, 'a link to an item, for a drawing that is on the note');
});

test('anything else that changed meanwhile draws all of it', async (t) => {
  const fx = await open(t);
  const { repo } = fx;
  const title = () =>
    fx
      .all()
      .find((el) => el.dataset.nodeId === 'diary')
      .getAttribute('aria-label');
  const rev = () => repo.getNode('diary').rev;
  assert.equal(await fx.move('jobs', 0, 400, () => repo.updateNode('diary', rev(), { title: 'Renamed' })), false);
  assert.equal(title(), 'Renamed');
  isRight(fx, 'jobs');
  const add = () => {
    repo.createNode({ id: 'late', role: 'element', kind: 'note', title: 'Late', topic: 'garden' });
    repo.createPlacement({ parent_id: 'garden', child_id: 'late', order_idx: 30, x: 900, y: 900 });
  };
  assert.equal(await fx.move('jobs', 0, 40, add), false);
  assert.ok(fx.slotOf('late'), 'one that came from elsewhere');
  const wide = () => fx.db.db.exec("UPDATE placements SET w = 333 WHERE child_id = 'late'");
  assert.equal(await fx.move('jobs', 0, 40, wide), false, 'another size');
  assert.equal(await fx.move('jobs', 0, 40, () => {}), true, 'and after that they stay again');
});

test('what was asked to be drawn as a whole is', async (t) => {
  const fx = await open(t);
  const was = fx.frame();
  await Promise.all([fx.ctx.loadStage(), fx.ctx.loadStage({ moved: true })]);
  assert.ok(fx.frame() !== was, 'a move that was asked for after it');
  const now = fx.frame();
  await fx.ctx.loadStage({ moved: true });
  assert.ok(fx.frame() !== now, 'and when nothing moved at all');
});

test('a move that had to wait for the user keeps the old version, so the next save puts nothing back', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  let isHeld = false;
  fx.after = (method) => {
    if (method !== 'POST' || isHeld) return;
    isHeld = true;
    hold(ctx); // the user picks up the other item before the first move is read again
    fx.db.db.exec("UPDATE placements SET y = 900, rev = rev + 1 WHERE parent_id = 'garden' AND child_id = 'diary'");
  };
  await fx.moveOf('jobs', 0, 500)();
  await rest();
  assert.ok(isHeld);
  assert.equal(placeFor(fx.slotOf('jobs')).rev, 1, 'not drawn yet, and it says so');
  await free(ctx, fx.moveOf('diary', 0, 300));
  await rest();
  await untilQuiet();
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 540]);
  assert.equal(isRight(fx, 'diary')[1], 900, 'what came from elsewhere');
});

test('a size that was tried and not saved does not stay after a move', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  // A drag of the corner that ends where it began.
  const slot = fx.slotOf('jobs');
  trySizes([[slot, { ...placeFor(slot) }, undefined]]);
  assert.equal(await fx.move('diary', 0, 300), false);
  isRight(fx, 'diary');
  await turnItems(ctx, { nodes: [fx.nodeOf('diary')], from: 'garden' }, 180);
  await rest();
  assert.deepEqual(isRight(fx, 'diary').slice(0, 2), [300, 340], 'turned where it is');
  // One that the server refused.
  fx.before = (method, at) => {
    if (method !== 'POST' || !at.includes('groups/size')) return;
    fx.before = null;
    throw new Error('no');
  };
  const wider = { nodes: [fx.nodeOf('jobs')], from: 'garden' };
  await ctx.screen.run(() => saveMapSize(ctx, wider, { w: 600 }, () => ['x']));
  await rest();
  assert.equal(fx.before, null);
  const sizeOf = () => [placeFor(fx.slotOf('jobs')).w, fx.slotOf('jobs').style.width];
  assert.deepEqual(sizeOf(), [200, '200px']);
  await fx.move('diary', 0, 40);
  assert.deepEqual(sizeOf(), [200, '200px']);
});

test('a canvas with a data table is drawn again, because the table reads itself', async (t) => {
  const fx = await openData(t);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  fx.db.db.exec("UPDATE placements SET x = 40 + 300 * order_idx, y = 40 WHERE parent_id = 'garden'");
  await fx.ws.load();
  await settle();
  const ctx = fx.ws.inner();
  const was = fx.text(1, 'Plant');
  await fx.type(1, 'Plant', 'Tree fern');
  await fx.pressKey('z');
  await settle();
  await settle();
  assert.equal(fx.text(1, 'Plant'), was, 'Undo shows');
  const frame = frameOf(ctx.ui);
  fx.db.db.exec("UPDATE placements SET y = 400, rev = rev + 1 WHERE parent_id = 'garden'");
  await ctx.loadStage({ moved: true });
  assert.ok(frameOf(ctx.ui) !== frame);
});

test('a note inside a text that is still being looked for is shown after a move', async (t) => {
  await useWords(t);
  const fx = await openTable(t, {});
  canWrite(fx);
  const set = (id, patch) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, patch);
  set('diary', { content_json: { note: writeEmbed({ id: 'allotment', as: 'card' }) } });
  const body = { expected_rev: fx.repo.getNode('allotment').rev };
  await fx.api(`${HERE}/nodes/allotment`, { method: 'DELETE', body });
  set('garden', { default_layout: 'spatial' });
  fx.db.db.exec("UPDATE placements SET x = 40 + 400 * order_idx, y = 40 WHERE parent_id = 'garden'");
  await fx.ws.focusContainer('garden');
  await untilQuiet();
  const ctx = fx.ws.inner();
  const words = () => fx.words(fx.all().find((el) => el.classList.contains('tk-embed')));
  let answer = null;
  fx.before = (method, at) => {
    if (method !== 'GET' || !at.includes('include_deleted') || answer) return undefined;
    return new Promise((resolve) => (answer = resolve));
  };
  await ctx.loadStage();
  assert.match(words(), /Looking/);
  const frame = frameOf(ctx.ui);
  fx.db.db.exec("UPDATE placements SET y = 400, rev = rev + 1 WHERE parent_id = 'garden' AND child_id = 'jobs'");
  await ctx.loadStage({ moved: true });
  assert.ok(frameOf(ctx.ui) === frame, 'the items stayed');
  answer();
  await rest();
  assert.match(words(), /was deleted/);
});

test('a field that is in use while a move is drawn still saves when the user leaves it', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const { field } = await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Owner', kind: 'text' } });
  const changes = [{ node_id: 'garden', expected_rev: fx.repo.getNode('garden').rev, set: { [field.id]: 'Ann' } }];
  await fx.api(`${HERE}/fields/values`, { method: 'POST', body: { changes } });
  await fx.ws.load();
  const [box, frame] = [fx.byKey(`value-${field.id}`), fx.frame()];
  assert.equal(box.value, 'Ann');
  box.focus();
  box.value = 'Ben';
  box.oninput();
  fx.db.db.exec("UPDATE placements SET y = 400, rev = rev + 1 WHERE parent_id = 'garden' AND child_id = 'jobs'");
  await ctx.loadStage({ moved: true });
  assert.ok(fx.frame() === frame && fx.byKey(`value-${field.id}`) === box, 'it stayed');
  box.blur();
  await rest();
  assert.deepEqual(JSON.parse(fx.repo.getNode('garden').properties_json), { Owner: 'Ben' });
});

test('an item that was pressed or dragged can be dragged again', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({ id: 'late', role: 'element', kind: 'note', title: 'Late', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'late', order_idx: 30, x: 900, y: 900 });
  await fx.ws.load();
  const el = fx.slotOf('late').children.find((one) => one.dataset.nodeId);
  assert.equal(el.draggable, true);
  await fx.point('pointerdown', el);
  assert.equal(el.draggable, false, 'the browser would take over');
  await fx.point('pointerup', el);
  assert.equal(el.draggable, true);
  await fx.point('pointerdown', el);
  await fx.point('pointermove', el, { clientX: 60, clientY: 60 });
  await fx.point('pointercancel', el);
  assert.equal(el.draggable, true, 'after a drag that was called off');
});

test('an item moves on a canvas whose own words show another note, with a drawing beside the items', async (t) => {
  await useWords(t);
  const fx = await open(t);
  canWrite(fx);
  const { rev } = fx.repo.getNode('garden');
  fx.repo.updateNode('garden', rev, { content_json: { note: writeEmbed({ id: 'allotment', as: 'card' }) } });
  const strokes = [{ path_json: [[0.8, 0.8], [0.85, 0.85], [0.9, 0.9]], color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 }]; // prettier-ignore
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
  const body = { target_id: 'garden', anchor_space: 'container', strokes, kept };
  await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  await untilQuiet();
  const shown = fx.all().find((el) => el.classList.contains('tk-embed-box') && el.dataset.nodeId === 'allotment');
  assert.ok(shown && !fx.slotOf('allotment'), 'it has no place on the canvas');
  await fx.move('jobs', 0, 400);
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 440]);
});

test('a drawing that the words of an item show as well is right there too', async (t) => {
  await useWords(t);
  const fx = await open(t);
  canWrite(fx);
  const stroke = { path_json: [[0.5, 0.6], [0.6, 0.62]], color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 }; // prettier-ignore
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
  const body = { target_id: 'garden', anchor_space: 'container', strokes: [stroke], kept };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, {
    content_json: { note: writeEmbed({ id: ink.id, as: 'card' }) },
  });
  await fx.ws.load();
  await untilQuiet();
  const points = () => {
    const [svg] = fx.all().filter((el) => el.getAttribute?.('class') === 'tk-embed-ink');
    return svg.children[0].getAttribute('points');
  };
  const was = points();
  const [line] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
  const lines = [{ id: line.stroke_id, rev: line.rev, path: [[0.5, 0.6], [0.8, 0.9]] }]; // prettier-ignore
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: { drawing: ink.id, whole: true, lines } });
  await fx.ctx.loadStage({ moved: true });
  await untilQuiet();
  assert.notEqual(points(), was);
});

test('moving a drawing draws only its picture again', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const stroke = { color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 };
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
  const strokes = [{ path_json: [[0.5, 0.6], [0.55, 0.6], [0.6, 0.62]], ...stroke }]; // prettier-ignore
  const body = { target_id: 'garden', anchor_space: 'container', strokes, kept };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const pictures = () => fx.all().filter((el) => el.classList.contains('tk-kept-ink'));
  const [was] = pictures();
  const before = was.children.at(-1);
  const [frame, slot] = [fx.frame(), fx.slotOf('jobs')];
  const [line] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
  const path = JSON.parse(line.path_json).map(([x, y]) => [x + 0.1, y]);
  const change = { drawing: ink.id, whole: true, lines: [{ id: line.stroke_id, rev: line.rev, path }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: change });
  await ctx.loadStage({ moved: true });
  assert.ok(fx.frame() === frame && fx.slotOf('jobs') === slot);
  assert.ok(pictures().length === 1 && pictures()[0] === was, 'the others in it stay');
  assert.ok(was.children.length === 1 && was.children[0] !== before, 'and the line from before is gone');
  const points = () => pictures()[0].children.at(-1).getAttribute('points');
  const moved = points();
  ctx.renderStage();
  assert.equal(points(), moved, 'as when all of it is drawn');
  // Hidden on this note only, it stays hidden.
  const again = async (by) => {
    const [one] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
    const to = JSON.parse(one.path_json).map(([x, y]) => [x + by, y]);
    const lines = [{ id: one.stroke_id, rev: one.rev, path: to }];
    await fx.api(`${HERE}/ink/change?by=another-one`, {
      method: 'POST',
      body: { drawing: ink.id, whole: true, lines },
    });
    await ctx.loadStage({ moved: true });
  };
  ctx.local.inkVisibility.containerVisible.garden = false;
  ctx.renderStage();
  await again(0.02);
  assert.equal(pictures().length, 0);
  delete ctx.local.inkVisibility.containerVisible.garden;
  ctx.renderStage();
  assert.equal(pictures().length, 1);
  // Deleted elsewhere, it is more than a move.
  const [now] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
  const gone = { drawing: ink.id, lines: [{ id: now.stroke_id, rev: now.rev, parts: [] }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: gone });
  await ctx.loadStage({ moved: true });
  assert.equal(pictures().length, 0);
});

test('only what a move can change counts as a move', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const all = () => Object.fromEntries(ctx.lists.map((name) => [name, structuredClone(ctx.local[name])]));
  assert.equal(onlyMoved(ctx, all()), null, 'nothing moved');
  const change = (name, how) => {
    const now = all();
    how(now[name].find((row) => row.child_id === 'jobs' || row.id === 'jobs') ?? now[name]);
    return onlyMoved(ctx, now);
  };
  assert.equal(change('placements', (row) => (row.x = 7)).places.length, 1);
  assert.equal(
    change('placements', (row) => (row.x = null)),
    null,
    'taken off its place',
  );
  assert.equal(
    change('placements', (row) => (row.parent_id = 'diary')),
    null,
    'into another note',
  );
  assert.equal(
    change('placements', (row) => (row.deleted_at = 'now')),
    null,
  );
  assert.equal(
    change('placements', (row) => (row.properties_json = '{"look":{"turn":9}}')),
    null,
  );
  assert.equal(
    change('nodes', (row) => (row.rev += 1)),
    null,
    'an item itself',
  );
  assert.equal(
    change('tags', (rows) => rows.push({ id: 'new' })),
    null,
  );
  ctx.local.activeContainerId = 'jobs';
  assert.equal(
    change('placements', (row) => (row.x = 7)),
    null,
    'another note is open',
  );
});

test('an item that stays listens once for what grows in it', async (t) => {
  const fx = await open(t);
  const stroke = { path_json: [[0.5, 0.6], [0.6, 0.62]], color: '#1a1a1a', width: 3, ref_w: 200, ref_h: 100 }; // prettier-ignore
  const kept = { as: 'card', w: 200, sized: true };
  const body = { target_id: 'diary', anchor_space: 'container', strokes: [stroke], kept };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const el = fx.slotOf('diary').children.find((one) => one.dataset.nodeId);
  const heard = { added: 0, removed: 0 };
  const [add, remove] = [el.addEventListener.bind(el), el.removeEventListener.bind(el)];
  el.addEventListener = (...all) => (heard.added++, add(...all));
  el.removeEventListener = (...all) => (heard.removed++, remove(...all));
  for (const x of [0.1, 0.2]) {
    fx.db.db.prepare('UPDATE ink_strokes SET min_x = ?, rev = rev + 1 WHERE ink_node_id = ?').run(x, ink.id);
    await fx.ctx.loadStage({ moved: true });
  }
  assert.ok(fx.slotOf('diary').children.includes(el), 'it stayed');
  assert.ok(heard.added > 0);
  assert.equal(heard.added, heard.removed);
});

test('two things that were read are the same only when all of them is', () => {
  const one = { a: [1, { b: null }], c: new Map([['k', { d: 1 }]]) };
  assert.ok(isSame(one, structuredClone(one)));
  for (const other of [
    { ...one, a: [1, { b: 0 }] },
    { ...one, e: undefined },
    { a: one.a },
    { ...one, c: new Map() },
    { ...one, c: {} },
    null,
  ])
    // prettier-ignore
    assert.equal(isSame(one, other), false);
  assert.equal(isSame(Promise.resolve(1), Promise.resolve(1)), false);
});

test('after a move the links, the way of reading and the stop for Tab are left as they are', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  await fx.move('jobs', 0, 200);
  const items = () => [...ctx.ui.treeHost.querySelectorAll('[data-node-id]')];
  const stops = () => items().flatMap((el) => (el.tabIndex === 0 ? [el.dataset.nodeId] : []));
  ctx.local.stop = {
    id: 'jobs',
    holder: 'garden',
    line: lineAt(fx.slotOf('jobs').children.find((el) => el.dataset.nodeId)),
  };
  ctx.drawItemBar();
  assert.deepEqual(stops(), ['jobs']);
  const diary = items().find((el) => el.dataset.nodeId === 'diary');
  // A count that is there stays, and what was drawn again in an item that is not the stop is none either.
  const [count, pin] = ['tk-used', 'tk-new'].map((name) => {
    const button = Object.assign(fx.doc.createElement('button'), { className: name });
    diary.append(button);
    return button;
  });
  const asked = { dir: 0, size: 0 };
  for (const el of items()) {
    const { getAttribute } = el;
    el.getAttribute = (name) => ((asked.dir += name === 'dir'), getAttribute.call(el, name));
    el.getClientRects = () => ((asked.size += 1), [{}]);
  }
  assert.equal(await fx.move('jobs', 0, 200), true);
  assert.deepEqual(asked, { dir: 0, size: 0 });
  assert.ok(count.parentElement === diary);
  assert.equal(pin.tabIndex, -1);
  assert.deepEqual(stops(), ['jobs']);
  // Another item that is chosen gets the stop all the same.
  ctx.local.selectedNodeId = 'diary';
  await fx.move('jobs', 0, 200);
  assert.deepEqual(stops(), ['diary']);
});
