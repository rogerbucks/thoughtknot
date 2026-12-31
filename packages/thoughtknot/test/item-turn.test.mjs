// Requirements: container_layouts, storage_contract
// Turning items on a canvas and flipping photos (#3455).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { spotOf } from '../web/item-place.js';
import { lookOf, sizePatch, slotOf } from '../web/item-size.js';
import { growsWhole, scaledBy, sizedFor } from '../web/note-screen-map-scale.js';
import { flipped, roundOf, shiftFor, turnedStep } from '../web/item-turn.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const placeOf = (fx, id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
const turnIn = (fx, id) => lookOf(placeOf(fx, id)).turn;
const middle = ({ l, t, r, b }) => [(l + r) / 2, (t + b) / 2].map(Math.round);
const spot = (fx, id) => spotOf(slotOf(itemOf(fx, id)));
const isNear = (a, b, words) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) <= 1, `${words}: ${a} and ${b}`));

/** A canvas with two notes. `kinds` can make one of them something else. */
async function open(t, { kinds = {}, layout = 'spatial', content = {} } = {}) {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: layout });
  for (const [i, id] of ['jobs', 'diary'].entries()) {
    const [kind, role] = kinds[id] ?? ['note', 'container'];
    fx.db.db.prepare('UPDATE nodes SET kind = ?, role = ? WHERE id = ?').run(kind, role, id);
    if (content[id]) fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(JSON.stringify(content[id]), id); // prettier-ignore
    fx.db.db
      .prepare("UPDATE placements SET x = ?, y = 400, w = 200, h = 100 WHERE parent_id = 'garden' AND child_id = ?")
      .run(400 + i * 400, id);
  }
  await fx.ws.load();
  return fx;
}
/** A press on a note opens it, so it is selected as the keys do. */
const select = async (fx, id) => {
  fx.ws.inner().selectItem(id);
  await rest();
};
const menu = async (fx, id) => {
  await select(fx, id);
  await fx.press('item-more');
};
const PHOTO = { blocks: [{ type: 'image', src: 'data:image/png;base64,AA==', alt: 'A pond' }] };

test('the box round something that is turned, and which way it goes', () => {
  assert.deepEqual(roundOf(200, 100, 90), [100, 200]);
  assert.deepEqual(roundOf(200, 100, -180), [200, 100]);
  assert.deepEqual(turnedStep([10, 0], 90), [0, 10]);
  assert.deepEqual(shiftFor({ w: 200, h: 100, turn: 0 }, { w: 200, h: 100, turn: 90 }), [50, -50]);
  // The corner across from the one that is dragged stays: a quarter turned, that is the top right one of the box.
  assert.deepEqual(shiftFor({ w: 200, h: 100, turn: 90 }, { w: 300, h: 140, turn: 90 }, [-1, -1]), [-40, 0]);
  assert.deepEqual(shiftFor({ w: 200, h: 100, turn: 0 }, { w: 300, h: 140, turn: 0 }, [-1, -1]), [0, 0]);
  assert.deepEqual([flipped(null, 'across'), flipped('x', 'down'), flipped('x', 'across')], ['x', 'xy', null]);
});

test('an angle is kept beside the size, and what can’t be read is upright', () => {
  const place = { properties_json: { look: { across: 6, later: 1 }, mine: 2 } };
  const patch = sizePatch(place, { turn: 15, flip: 'x', by: [1, 2] }, true);
  assert.deepEqual(patch, { properties_json: { look: { across: 6, later: 1, turn: 15, flip: 'x' }, mine: 2 } });
  assert.deepEqual(sizePatch(patch, { turn: 0, flip: null }, false).properties_json, place.properties_json);
  for (const turn of ['15', NaN, null, {}]) assert.equal(lookOf({ properties_json: { look: { turn } } }).turn, 0);
  assert.equal(lookOf({ properties_json: { look: { flip: 'z' } } }).flip, null);
});

test('a note on a canvas turns from its menu round its own middle, and Undo puts it back', async (t) => {
  const fx = await open(t);
  const before = middle(spot(fx, 'jobs'));
  await menu(fx, 'jobs');
  await fx.press('item-turn-by15');
  await rest();
  assert.equal(turnIn(fx, 'jobs'), 15);
  const slot = slotOf(itemOf(fx, 'jobs'));
  assert.deepEqual([slot.style.rotate, slot.classList.contains('is-turned')], ['15deg', true]);
  isNear(middle(spot(fx, 'jobs')), before, 'it stays where it is');
  const field = fx.byKey('item-turn-angle') ?? (await menu(fx, 'jobs'), fx.byKey('item-turn-angle'));
  assert.equal(field.value, '15');
  field.value = '-270';
  field.onchange();
  await rest();
  assert.equal(turnIn(fx, 'jobs'), 90);
  isNear(middle(spot(fx, 'jobs')), before, 'a quarter turned');
  await fx.pressKey('z');
  await rest();
  assert.equal(turnIn(fx, 'jobs'), 15);
  await menu(fx, 'jobs');
  await fx.press('item-turn-upright');
  await rest();
  assert.deepEqual([turnIn(fx, 'jobs'), JSON.parse(placeOf(fx, 'jobs').properties_json).look?.turn], [0, undefined]);
  assert.equal(slotOf(itemOf(fx, 'jobs')).style.rotate || '', '');
});

test('keys turn what is selected, and nothing else', async (t) => {
  const fx = await open(t);
  await select(fx, 'jobs');
  await fx.pressKey('.', { ctrlKey: false });
  await fx.pressKey('.', { ctrlKey: false });
  await fx.pressKey('<', { ctrlKey: false, shiftKey: true });
  await rest(120);
  assert.deepEqual([turnIn(fx, 'jobs'), turnIn(fx, 'diary')], [29, 0]);
});

test('writing stays upright, alone and with others', async (t) => {
  const fx = await open(t, { kinds: { diary: ['note', 'element'] } });
  await select(fx, 'diary');
  const said = [];
  fx.ws.inner().setStatus = (words) => said.push(words);
  await fx.pressKey('.', { ctrlKey: false });
  await rest();
  assert.deepEqual([turnIn(fx, 'diary'), said], [0, ['Writing stays upright.']]);
  await menu(fx, 'diary');
  assert.equal(fx.byKey('item-turn-by15'), undefined);
});

test('several turn as one, round the middle of them all', async (t) => {
  const { turnItems } = await import('../web/note-turn-map.js');
  const fx = await open(t, { kinds: { diary: ['note', 'element'] } });
  const ctx = fx.ws.inner();
  const nodes = ['jobs', 'diary'].map((id) => ctx.local.nodes.find((n) => n.id === id));
  await turnItems(ctx, { nodes, from: 'garden' }, 90);
  await rest();
  assert.deepEqual([turnIn(fx, 'jobs'), turnIn(fx, 'diary')], [90, 0]);
  const [a, b] = ['jobs', 'diary'].map((id) => middle(spot(fx, id)));
  isNear([a[0], a[1]], [b[0], a[1]], 'one is above the other now');
  isNear([b[1] - a[1]], [400], 'as far from each other as before');
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(['jobs', 'diary'].map((id) => placeOf(fx, id).x), [400, 800]); // prettier-ignore
});

test('the handle turns, pulls to a quarter, and Escape leaves it as it was', async (t) => {
  const fx = await open(t);
  await select(fx, 'jobs');
  const handle = fx.byKey('item-turn-handle');
  assert.equal(handle.hidden, false);
  const slot = () => slotOf(itemOf(fx, 'jobs'));
  const place = { left: 400, right: 600, top: 400, bottom: 500, width: 200, height: 100 };
  slot().getBoundingClientRect = () => place;
  const send = (type, x, y, more) =>
    handle.dispatch(type, { pointerId: 1, button: 0, clientX: x, clientY: y, ...more });
  send('pointerdown', 500, 550);
  // From straight under it to the left of it, and a little further.
  send('pointermove', 400, 447);
  assert.deepEqual([slot().style.rotate, handle.dataset.now], ['90deg', '90°']);
  await fx.pressKey('Escape', { ctrlKey: false });
  await rest();
  assert.deepEqual([slot().style.rotate, turnIn(fx, 'jobs')], ['', 0]);
  slot().getBoundingClientRect = () => place;
  send('pointerdown', 500, 550);
  send('pointermove', 400, 447);
  send('pointerup', 400, 447);
  await rest(80);
  assert.equal(turnIn(fx, 'jobs'), 90);
});

test('a photo flips in any layout, turns only on a canvas, and leans the other way after that', async (t) => {
  const fx = await open(t, { kinds: { jobs: ['media', 'element'] }, content: { jobs: PHOTO } });
  await menu(fx, 'jobs');
  await fx.press('item-turn-by15');
  await rest();
  await menu(fx, 'jobs');
  await fx.press('item-flip-across');
  await rest();
  assert.deepEqual([turnIn(fx, 'jobs'), lookOf(placeOf(fx, 'jobs')).flip], [-15, 'x']);
  assert.ok(slotOf(itemOf(fx, 'jobs')).classList.contains('is-flip-x'));
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'flow' });
  await fx.ws.load();
  const slot = slotOf(itemOf(fx, 'jobs'));
  assert.deepEqual([slot.style.rotate ?? '', slot.classList.contains('is-flip-x')], ['', true]);
  await menu(fx, 'jobs');
  assert.equal(fx.byKey('item-turn-by15'), undefined);
  await fx.press('item-flip-down');
  await rest();
  assert.equal(lookOf(placeOf(fx, 'jobs')).flip, 'xy');
  await menu(fx, 'diary');
  assert.equal(fx.byKey('item-flip-across'), undefined, 'a note does not flip');
});

test('a flip shows in the layouts that give items no size, and a note with a photo in it has none', async (t) => {
  const fx = await open(t, {
    ...{ layout: 'gallery', kinds: { diary: ['media', 'element'], gate: ['media', 'element'] } },
    content: { diary: PHOTO },
  });
  fx.db.db.prepare("UPDATE nodes SET kind = 'media', content_json = ? WHERE id = 'gate'").run(JSON.stringify(PHOTO));
  await fx.ws.load();
  await menu(fx, 'diary');
  await fx.press('item-flip-across');
  await rest();
  const isFlipped = () => slotOf(itemOf(fx, 'diary')).classList.contains('is-flip-x');
  assert.deepEqual([lookOf(placeOf(fx, 'diary')).flip, isFlipped()], ['x', true]);
  for (const layout of ['flashcards', 'steps', 'matrix', 'pyramid', 'checklist', 'fold']) {
    fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
    await fx.ws.load();
    if (itemOf(fx, 'diary')) assert.ok(isFlipped(), layout);
  }
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  assert.ok(isFlipped());
  await menu(fx, 'jobs');
  assert.ok(itemOf(fx, 'jobs').querySelector('.tk-mm-image'), 'it shows the photo in it');
  assert.ok(fx.byKey('item-turn-by15'));
  assert.equal(fx.byKey('item-flip-across'), undefined);
});

test('an item that is open for reading turns as high as it is when it is closed', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare("UPDATE placements SET h = NULL WHERE child_id = 'jobs'").run();
  await fx.ws.load();
  await select(fx, 'jobs');
  const slot = slotOf(itemOf(fx, 'jobs'));
  Object.assign(slot, { offsetWidth: 200, offsetHeight: 420 });
  slot.children[0].offsetHeight = 600;
  const { turnItems } = await import('../web/note-turn-map.js');
  const ctx = fx.ws.inner();
  await turnItems(ctx, { nodes: [ctx.local.nodes.find((n) => n.id === 'jobs')], from: 'garden' }, 90);
  await rest();
  // 200 by 110 becomes 110 by 200 round the same middle.
  assert.deepEqual([placeOf(fx, 'jobs').x, placeOf(fx, 'jobs').y], [445, 355]);
});

test('one that was never placed keeps the height of its contents when it is turned', async (t) => {
  const fx = await open(t, { kinds: { diary: ['note', 'element'] } });
  fx.db.db.prepare("UPDATE placements SET x = NULL, y = NULL, w = NULL, h = NULL WHERE parent_id = 'garden'").run();
  await fx.ws.load();
  const { turnItems } = await import('../web/note-turn-map.js');
  const ctx = fx.ws.inner();
  const nodes = ['jobs', 'diary'].map((id) => ctx.local.nodes.find((n) => n.id === id));
  await turnItems(ctx, { nodes, from: 'garden' }, 90);
  await rest();
  const told = ['jobs', 'diary'].map((id) => [placeOf(fx, id).x !== null, lookOf(placeOf(fx, id)).fit, turnIn(fx, id)]);
  assert.deepEqual(told, [[true, true, 90], [true, true, 0]]); // prettier-ignore
});

test('the message says how large it is now, also when it could not go as far as was asked', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare("UPDATE placements SET h = 60 WHERE child_id = 'jobs'").run();
  await fx.ws.load();
  await select(fx, 'jobs');
  await fx.press('item-size-corner');
  await fx.press('size-scale-50');
  await rest();
  assert.equal(lookOf(placeOf(fx, 'jobs')).scale, 0.733);
  assert.ok(fx.all().some((el) => /"jobs" shows at 73%/.test(el.textContent)));
});

test('what is dragged shows as large as it is, also when it is turned and scaled', async (t) => {
  const fx = await open(t);
  fx.db.db
    .prepare("UPDATE placements SET properties_json = ? WHERE parent_id = 'garden' AND child_id = 'jobs'")
    .run(JSON.stringify({ look: { turn: 90, scale: 2 } }));
  await fx.ws.load();
  const item = itemOf(fx, 'jobs');
  Object.assign(slotOf(item), { offsetWidth: 200, offsetHeight: 100 });
  const { cloneNode } = item;
  item.cloneNode = (...given) => Object.assign(cloneNode(...given), { style: { ...item.style } });
  await fx.point('pointerdown', item);
  await fx.point('pointermove', itemOf(fx, 'diary'), { clientX: 60, clientY: 60 });
  const [copy] = fx.all().find((el) => el.classList.contains('tk-drag-copy')).children;
  assert.deepEqual([copy.style.zoom, copy.style.width, copy.style.height, copy.style.rotate], ['2', '100px', '50px', '90deg']); // prettier-ignore
  await fx.pressKey('Escape', { ctrlKey: false });
});

test('a note scales with all that is in it, and 100% brings back its size', async (t) => {
  const fx = await open(t);
  const size = () => {
    const place = placeOf(fx, 'jobs');
    return [place.w, place.h, lookOf(place).scale];
  };
  const press = async (key) => {
    await select(fx, 'jobs');
    await fx.press('item-size-corner');
    await fx.press(key);
    await rest();
  };
  await press('size-scale-150');
  assert.deepEqual(size(), [300, 150, 1.5]);
  assert.equal(itemOf(fx, 'jobs').style.zoom, '1.5');
  await press('size-scale-75');
  assert.deepEqual(size(), [150, 75, 0.75]);
  await press('size-scale-100');
  assert.deepEqual([size(), itemOf(fx, 'jobs').style.zoom || ''], [[200, 100, 1], '']);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(size(), [150, 75, 0.75]);
  await press('size-scale-100');
  // The corner makes the box larger, until it is told to scale it all.
  const drag = async () => {
    await select(fx, 'jobs');
    const corner = fx.byKey('item-size-corner');
    const send = (type, x, y) => corner.dispatch(type, { pointerId: 1, button: 0, clientX: x, clientY: y });
    const slot = slotOf(itemOf(fx, 'jobs'));
    Object.assign(slot, { offsetWidth: 200, offsetHeight: 100 });
    slot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
    send('pointerdown', 200, 100);
    send('pointermove', 300, 150);
    send('pointerup', 300, 150);
    await rest(80);
  };
  await press('size-corner-scales');
  await drag();
  assert.deepEqual(size(), [300, 150, 1.5]);
  await press('size-scale-100');
  await press('size-corner-wraps');
  await drag();
  assert.deepEqual(size(), [300, 150, 1]);
});

test('keys that size several items scale each photo from its own size, and never writing', async (t) => {
  const fx = await open(t, { kinds: { jobs: ['media', 'element'], diary: ['note', 'element'] }, content: { jobs: PHOTO } }); // prettier-ignore
  fx.db.db.prepare("UPDATE placements SET w = 300, h = 80 WHERE child_id = 'diary'").run();
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const nodes = ['jobs', 'diary'].map((id) => ctx.local.nodes.find((n) => n.id === id));
  const { sizeBy } = await import('../web/note-screen-size.js');
  await sizeBy(ctx, () => ({ nodes, from: 'garden' }), 'ArrowRight');
  await rest();
  const [photo, words] = ['jobs', 'diary'].map((id) => placeOf(fx, id));
  assert.deepEqual([photo.w, photo.h, lookOf(photo).scale], [220, 110, 1.1]);
  assert.deepEqual([words.w, words.h, lookOf(words).scale], [220, 80, 1]);
  assert.ok(fx.all().some((el) => el.textContent === '2 items have another size now.'));
  // Whatever is asked for, writing is not scaled.
  assert.deepEqual(sizedFor(nodes[1], words, { scale: 2, w: 9, h: 9 }), {});
});

test('how large an item can get has an end, and what can’t be read is 100%', () => {
  const place = { w: 200, h: 100, properties_json: { look: { scale: 2 } } };
  assert.deepEqual(scaledBy(place, 100), { scale: 8, w: 800, h: 400 });
  assert.deepEqual(scaledBy(place, 0.001), { scale: 0.88, w: 88, h: 44 });
  for (const scale of ['2', 0, 99, null]) assert.equal(lookOf({ properties_json: { look: { scale } } }).scale, 1);
  assert.equal(growsWhole({ kind: 'media', role: 'element' }, lookOf(null)), true);
  assert.equal(growsWhole({ kind: 'note', role: 'container' }, lookOf(null)), false);
  assert.equal(growsWhole({ kind: 'note', role: 'element' }, { grows: true }), false, 'writing wraps');
});
