// Requirements: container_layouts, storage_contract
// Turning items on a canvas and flipping photos (#3455).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { spotOf } from '../web/item-place.js';
import { lookOf, placeFor, sizePatch, slotOf } from '../web/item-size.js';
import { growsWhole, scaledBy, sizedFor } from '../web/note-screen-map-scale.js';
import { flipped, roundOf, shiftFor, turnedStep } from '../web/item-turn.js';
import { sizeBy } from '../web/note-screen-size.js';
import { turnItemsTo } from '../web/note-turn-map.js';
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
/** Gives an item this angle. */
const stand = async (fx, id, to) => {
  const ctx = fx.ws.inner();
  await turnItemsTo(ctx, { nodes: ctx.local.nodes.filter((n) => n.id === id), from: 'garden' }, to);
  await rest();
};
/** Boxes on the canvas are as wide as they are told to be, and 100 high. */
const measure = async (fx) => {
  const make = fx.doc.createElement;
  fx.doc.createElement = (tag) => {
    const el = make(tag);
    const isSlot = () => el.classList.contains('tk-slot');
    Object.defineProperty(el, 'offsetWidth', { get: () => (isSlot() && parseFloat(el.style.width)) || 100 });
    Object.defineProperty(el, 'offsetHeight', { get: () => (isSlot() ? 100 : 20) });
    return el;
  };
  await fx.ws.load();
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

test('the keys that turn rest while one-letter keys are off', async (t) => {
  const fx = await open(t);
  await select(fx, 'jobs');
  fx.doc.documentElement = { dataset: { letterKeys: 'off' } };
  await fx.pressKey('.', { ctrlKey: false });
  await rest(120);
  assert.equal(turnIn(fx, 'jobs'), 0);
});

test('an item that is on the canvas twice turns from its own angle in each place', async (t) => {
  const fx = await open(t);
  const [first] = listPlacements(fx.db, { parentId: 'garden' }).filter((p) => p.child_id === 'jobs');
  const { id, ...row } = { ...first, x: 900, y: 900, properties_json: JSON.stringify({ look: { turn: 90 } }) };
  const names = Object.keys(row).filter((name) => fx.db.db.prepare('PRAGMA table_info(placements)').all().some((c) => c.name === name)); // prettier-ignore
  fx.db.db
    .prepare(`INSERT INTO placements (id, ${names.join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})`)
    .run(`${id}-2`, ...names.map((name) => row[name]));
  await measure(fx);
  const ctx = fx.ws.inner();
  const slots = fx.all().filter((el) => el.classList.contains('tk-slot') && placeFor(el)?.child_id === 'jobs');
  assert.equal(slots.length, 2);
  // The handle of the first was dragged to 30 degrees, so that one shows as it will be. The other was at 90.
  const what = { nodes: ctx.local.nodes.filter((n) => n.id === 'jobs'), from: 'garden' };
  await turnItemsTo(ctx, what, 90, { slot: slots[0], was: 0 });
  await rest();
  const rows = () => listPlacements(fx.db, { parentId: 'garden' }).filter((p) => p.child_id === 'jobs');
  assert.deepEqual(rows().map((p) => lookOf(p).turn), [90, 90]); // prettier-ignore
  assert.deepEqual(rows().find((p) => p.id === `${id}-2`).x, 900);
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

test('the handle that turns goes away while the words are edited', async (t) => {
  const { startEditing } = await import('../web/note-screen-edit.js');
  const fx = await open(t);
  await select(fx, 'jobs');
  const { ui } = fx.ws.inner();
  assert.equal(ui.turner.hidden, false);
  await startEditing(fx.ws.inner(), 'jobs');
  assert.equal(ui.turner.hidden, true);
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
  await sizeBy(ctx, () => ({ nodes, from: 'garden' }), 'ArrowRight');
  await rest();
  const [photo, words] = ['jobs', 'diary'].map((id) => placeOf(fx, id));
  assert.deepEqual([photo.w, photo.h, lookOf(photo).scale], [220, 110, 1.1]);
  assert.deepEqual([words.w, words.h, lookOf(words).scale], [220, 80, 1]);
  assert.ok(fx.all().some((el) => el.textContent === '2 items have another size now.'));
  // Whatever is asked for, writing is not scaled.
  assert.deepEqual(sizedFor(nodes[1], words, { scale: 2, w: 9, h: 9 }), {});
});

const inkOf = (fx) => fx.db.db.prepare("SELECT id, properties_json FROM nodes WHERE kind = 'ink'").get();

test('a drawing round an item stays when that turns on the spot, and goes along when it moves', async (t) => {
  // One that remembers its items, and one from before drawings did.
  for (const isOld of [false, true]) {
    const fx = await open(t);
    await measure(fx);
    const on = ['jobs', 'diary'].map((id, i) => ({ id, place: placeOf(fx, id).id, x: 400 + i * 400, y: 400 }));
    const path_json = [[350, 350], [1050, 350], [1050, 550], [350, 550], [350, 350]].map(([x, y]) => [x / 1000, y / 1000]); // prettier-ignore
    await fx.api('/api/core/research/ink/annotate?by=me', {
      method: 'POST',
      body: {
        ...{ target_id: 'garden', anchor_space: 'container' },
        kept: { as: 'page', w: 1000, layout: 'spatial', ...(isOld ? {} : { on }) },
        strokes: [{ path_json, color: '#111111', width: 2, ref_w: 1000, ref_h: 1000 }],
      },
    });
    await fx.ws.load();
    const start = () => {
      const line = fx.all().find((el) => el.dataset.line);
      return line.attrs.points.split(' ')[0].split(',').map(Number);
    };
    const was = start();
    await stand(fx, 'jobs', 90);
    assert.equal(turnIn(fx, 'jobs'), 90);
    assert.equal(placeOf(fx, 'jobs').x, 450, 'the box round it is somewhere else');
    assert.deepEqual(start(), was, `it turns, old: ${isOld}`);
    fx.db.db.prepare('UPDATE placements SET x = x + 30 WHERE child_id IN (?, ?)').run('jobs', 'diary');
    await fx.ws.load();
    if (!isOld) assert.deepEqual(start(), [was[0] + 30, was[1]]);
  }
});

test('the first corner of a turned item stays when its size changes from a key or the menu', async (t) => {
  const fx = await open(t, { kinds: { jobs: ['media', 'element'] }, content: { jobs: PHOTO } });
  await measure(fx);
  await stand(fx, 'jobs', 180);
  const ctx = fx.ws.inner();
  const what = () => ({ nodes: [ctx.local.nodes.find((n) => n.id === 'jobs')], from: 'garden' });
  const { r, b } = spot(fx, 'jobs');
  await sizeBy(ctx, what, 'ArrowRight');
  await rest();
  const now = spot(fx, 'jobs');
  assert.deepEqual([now.r - now.l, now.r, now.b], [220, r, b]);
  assert.equal(placeOf(fx, 'jobs').x, r - 220);
});

test('a drawing goes on an item that stands upright, and over one that is turned', async (t) => {
  for (const isTurned of [false, true]) {
    const fx = await open(t);
    if (isTurned) await stand(fx, 'jobs', 15);
    fx.ws.inner().selectItem(null);
    await fx.press('pen');
    for (const el of fx.all()) {
      const isRoot = el.classList.contains('is-root');
      const isJobs = !isRoot && (el.dataset.nodeId === 'jobs' || el.children[0]?.dataset.nodeId === 'jobs');
      const [left, top, width, height] = isJobs ? [400, 400, 200, 100] : isRoot ? [0, 0, 1000, 1000] : [0, 0, 1, 1];
      el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height });
    }
    const surface = fx.all().find((one) => one.classList.contains('tk-stage2-body'));
    const at = (x) => ({ target: surface, pointerId: 1, clientX: x, clientY: 450 });
    surface.dispatch('pointerdown', at(420));
    for (let x = 430; x < 580; x += 10) surface.dispatch('pointermove', at(x));
    surface.dispatch('pointerup', at(580));
    await rest();
    const on = fx.db.db.prepare("SELECT to_id FROM edges WHERE from_id = ? AND kind = 'annotates'").get(inkOf(fx).id);
    assert.equal(on.to_id, isTurned ? 'garden' : 'jobs');
  }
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
