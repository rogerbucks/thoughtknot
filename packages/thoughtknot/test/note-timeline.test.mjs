// Requirements: #3345
// The timeline of a note, on the real screen with the real routes: made, edited in three steps, played and taken off.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapTime, spanOf } from '../web/note-timeline-drag.js';
import { boxElOf } from '../web/item-size.js';
import { free, hold, measured } from '../web/note-screen-hold.js';
import { openHistory } from '../web/note-history.js';
import { fetchTimelines } from '../web/note-timeline-data.js';
import { EFFECTS } from '../web/note-timeline-fx.js';
import { looksOf, showLooks } from '../web/note-timeline-look.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const cuesOf = async (fx) => (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues;
const setOf = async (fx) => {
  const { view_overrides } = await fx.api(`${HERE}/view-overrides?owner_id=app:timeline`);
  const [row] = view_overrides;
  return row && (typeof row.deltas_json === 'string' ? JSON.parse(row.deltas_json) : row.deltas_json);
};
const looks = (cues) =>
  cues.map((c) => [c.target_node_id, c.at_ms, c.duration_ms]).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
const until = async (isSo) => {
  for (let i = 0; i < 400 && !(await isSo()); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await isSo());
};
const keyOf = (fx, start) => fx.all().find((el) => el.dataset.k?.startsWith(start));
const arrow = (el, key, more = {}) => el.onkeydown({ key, preventDefault() {}, stopPropagation() {}, ...more });

async function withTimeline(t, more) {
  const fx = await openRealScreen(t, 'garden', more);
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  return fx;
}
/** Moves the playhead with the keys, as someone does who can't drag. */
const goTo = (fx, seconds) => {
  arrow(fx.byKey('tl-ruler'), 'Home');
  for (let i = 0; i < seconds; i += 1) arrow(fx.byKey('tl-ruler'), 'ArrowRight', { shiftKey: true });
};
const add = async (fx, item, effect, at) => {
  const before = (await cuesOf(fx)).length;
  await fx.select(item);
  goTo(fx, at);
  await fx.press(`tl-fx-${effect}`);
  await until(async () => (await cuesOf(fx)).length > before);
  await until(() => fx.ws.isDrawn() && keyOf(fx, 'tl-chip-'));
};

test('a timeline is added in one step of Undo, and an effect goes on the chosen item at the playhead', async (t) => {
  const fx = await withTimeline(t);
  assert.deepEqual(
    (await setOf(fx)).moments.map((m) => [m.at, m.name]),
    [[0, 'Start']],
  );
  assert.match(fx.said(), /Timeline added/);
  await add(fx, 'diary', 'appear', 4);
  assert.deepEqual(looks(await cuesOf(fx)), [
    ['diary', 4000, 0],
    ['diary', 4000, 800],
  ]);
  assert.match(fx.said(), /"diary" appears at 0:04/);
  await fx.click(fx.toastButton('Undo'));
  await until(async () => (await cuesOf(fx)).length === 0);
  // The timeline itself is one step too, with its first moment.
  // Undone while it plays, it stops.
  fx.ws.inner().timeline.player.play();
  await fx.pressKey('z');
  await until(async () => !(await setOf(fx)));
  assert.equal(fx.ws.inner().timeline.player.playing, false);
  assert.match(fx.said(), /Added a timeline to "garden"/);
  assert.equal(fx.byKey('tl-play'), undefined);
});

test('one press takes an effect off, all of an item can go at once, and the timeline can be taken off', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'slide', 1);
  await add(fx, 'diary', 'dim', 3);
  assert.equal((await cuesOf(fx)).length, 3);
  await fx.click(keyOf(fx, 'tl-off-'));
  await until(async () => (await cuesOf(fx)).length === 1);
  await add(fx, 'diary', 'highlight', 5);
  await fx.press('tl-clear');
  await until(async () => (await cuesOf(fx)).length === 0);
  await fx.press('tl-set');
  await fx.press('tl-remove');
  await until(async () => (await fx.api(`${HERE}/timelines`)).timelines.length === 0);
  assert.equal(await setOf(fx), undefined);
  assert.equal(fx.byKey('tl-open'), undefined);
});

test('moments are named, moved with buttons, and stop the playhead when it runs on clicks', async (t) => {
  const fx = await withTimeline(t);
  goTo(fx, 3);
  await fx.press('tl-add-moment');
  await until(() => fx.byKey('tl-moment-name'));
  const name = fx.byKey('tl-moment-name');
  name.value = 'Prices';
  name.onchange();
  await until(async () => (await setOf(fx)).moments.at(-1).name === 'Prices');
  await fx.press('tl-moment-later');
  await until(async () => (await setOf(fx)).moments.at(-1).at === 3100);
  await fx.press('tl-moment-done');
  await fx.press('tl-set');
  await fx.press('tl-unit-click');
  await until(async () => (await setOf(fx)).unit === 'click');
  const { player } = fx.ws.inner().timeline;
  player.seek(0);
  const gone = [];
  fx.ws.inner().timeline.data.moments.at(-1).see = 'diary';
  for (const el of fx.all()) if (el.dataset.nodeId === 'diary') el.scrollIntoView = () => gone.push('diary');
  await fx.press('tl-play');
  player.tick(9000);
  assert.deepEqual([player.playing, player.currentTimeMs], [false, 3100]);
  assert.ok(gone.includes('diary'), 'what the moment is about is brought into sight when it stops there');
  // Settings that a newer app keeps beside the moments stay.
  const [row] = (await fx.api(`${HERE}/view-overrides?owner_id=app:timeline`)).view_overrides;
  const deltas_json = { ...(await setOf(fx)), later: { a: 1 } };
  await fx.api(`${HERE}/view-overrides/${row.id}`, {
    method: 'PATCH',
    body: { expected_rev: row.rev, patch: { deltas_json } },
  });
  await fx.ws.load();
  await fx.press('tl-unit-sec');
  await until(async () => (await setOf(fx)).unit === 'sec');
  assert.deepEqual((await setOf(fx)).later, { a: 1 });
});

test('in Details an effect moves as a whole and a dot by itself, with the arrow keys', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'highlight', 2);
  await fx.press('tl-details');
  arrow(keyOf(fx, 'tl-e-'), 'ArrowRight', { shiftKey: true });
  await until(async () => (await cuesOf(fx))[0].at_ms === 3000);
  assert.deepEqual(looks(await cuesOf(fx)), [
    ['diary', 3000, 400],
    ['diary', 5000, 400],
  ]);
  await until(() => fx.ws.isDrawn() && keyOf(fx, 'tl-c-'));
  const dots = fx.all().filter((el) => el.dataset.k?.startsWith('tl-c-'));
  arrow(dots.at(-1), 'ArrowRight');
  await until(async () => (await cuesOf(fx))[1].at_ms === 5100);
  assert.equal((await cuesOf(fx))[0].at_ms, 3000);
});

test('a key that is held down moves things as often as it repeats, and never past the start or the next dot', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'slide', 1);
  await fx.press('tl-details');
  const [first] = fx.all().filter((el) => el.dataset.k?.startsWith('tl-c-'));
  const bar = keyOf(fx, 'tl-e-');
  // The screen is not drawn again between these.
  for (let i = 0; i < 4; i += 1) arrow(first, 'ArrowLeft');
  await until(async () => looks(await cuesOf(fx))[0][1] === 600);
  await until(() => fx.ws.isDrawn());
  for (let i = 0; i < 3; i += 1) arrow(bar, 'ArrowLeft', { shiftKey: true });
  await until(async () => looks(await cuesOf(fx))[0][1] === 0);
  const dot = fx.all().filter((el) => el.dataset.k?.startsWith('tl-c-'))[0];
  for (let i = 0; i < 12; i += 1) arrow(dot, 'ArrowRight');
  await fx.ws.inner().timeline.change(() => null);
  const [hides, shows] = (await cuesOf(fx)).toSorted((a, b) => a.duration_ms - b.duration_ms);
  assert.deepEqual([hides.at_ms, shows.at_ms], [400, 400]);

  const moment = keyOf(fx, 'tl-m-');
  for (let i = 0; i < 3; i += 1) arrow(moment, 'ArrowRight');
  await until(async () => (await setOf(fx)).moments[0].at === 300);
  assert.doesNotMatch(fx.said(), /not changed/);
});

test('a bar and the playhead are dragged with the pointer, and a press without a drag only chooses', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'dim', 2);
  await fx.press('tl-details');
  const drag = (el, x) => {
    const ev = { pointerId: 1, button: 0, clientX: 10, clientY: 0, stopPropagation() {}, preventDefault() {} };
    el.onpointerdown(ev);
    if (x) el.dispatch('pointermove', { ...ev, clientX: 10 + x });
    el.dispatch('pointerup', { ...ev, clientX: 10 + x });
  };
  // The ruler is 100 pixels wide here, for ten seconds.
  drag(fx.byKey('tl-ruler'), 70);
  assert.equal(fx.ws.inner().timeline.player.currentTimeMs, 7000);
  drag(keyOf(fx, 'tl-e-'), 15);
  await until(async () => (await cuesOf(fx))[0].at_ms === 3500);
  const revs = (await cuesOf(fx))[0].rev;
  drag(keyOf(fx, 'tl-e-'), 0);
  await fx.click(keyOf(fx, 'tl-e-'));
  assert.equal((await cuesOf(fx))[0].rev, revs);
  assert.ok(fx.byKey('tl-copy'));
});

test('Escape gives up a drag on the rows, and closes nothing', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'dim', 2);
  await fx.press('tl-details');
  const { timeline: tl } = fx.ws.inner();
  tl.jump(1000);
  const was = await cuesOf(fx);
  await fx.press('more');
  assert.equal(fx.isOpen('more'), true);
  const bar = keyOf(fx, 'tl-e-');
  const ev = { pointerId: 1, button: 0, clientX: 10, clientY: 0, stopPropagation() {}, preventDefault() {} };
  bar.onpointerdown(ev);
  bar.dispatch('pointermove', { ...ev, clientX: 25 });
  assert.notEqual(bar.style.translate || '', '');
  // Twice, as when the key is held down.
  for (let i = 0; i < 2; i += 1) assert.equal(await fx.pressKey('Escape', { ctrlKey: false }), true);
  bar.dispatch('pointermove', { ...ev, clientX: 40 });
  assert.deepEqual([bar.style.translate, tl.now()], ['', 1000]);
  assert.equal(fx.isOpen('more'), true, 'an open panel stays too');
  bar.dispatch('pointerup', { ...ev, clientX: 40 });
  await fx.click(bar);
  assert.deepEqual(await cuesOf(fx), was);
  assert.equal(fx.ws.inner().local.timelineOpen, true);
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.isOpen('more'), false, 'the next one closes the panel');
});

test('the exact look at a time is saved, changed again in its place, and copied to another time', async (t) => {
  const fx = await withTimeline(t);
  await fx.select('diary');
  goTo(fx, 3);
  await fx.press('tl-fine');
  await fx.press('tl-tint-green');
  await until(async () => (await cuesOf(fx)).length === 1);
  await until(() => fx.byKey('tl-tint-green').getAttribute('aria-pressed') === 'true');
  await fx.press('tl-bigger');
  const propsOf = async (i = 0) => JSON.parse((await cuesOf(fx))[i].props_json);
  await until(async () => (await propsOf()).scale === 1.1);
  assert.deepEqual([looks(await cuesOf(fx)), (await propsOf()).fill], [[['diary', 2000, 1000]], 'green']);
  await fx.click(keyOf(fx, 'tl-chip-'));
  goTo(fx, 6);
  await fx.press('tl-copy');
  await until(async () => (await cuesOf(fx)).length === 2);
  assert.deepEqual(looks(await cuesOf(fx)), [
    ['diary', 2000, 1000],
    ['diary', 5000, 1000],
  ]);
  const [a, b] = [await propsOf(0), await propsOf(1)];
  assert.deepEqual([a.scale, a.fill], [b.scale, b.fill]);
  assert.notEqual(a.fx.id, b.fx.id);
});

test('Space plays and pauses, and a plain note offers no timeline', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'dim', 2);
  const { player } = fx.ws.inner().timeline;
  player.pause();
  fx.doc.activeElement = null;
  assert.equal(await fx.pressKey(' ', { ctrlKey: false }), true);
  assert.equal(player.playing, true);
  await fx.pressKey(' ', { ctrlKey: false });
  assert.equal(player.playing, false);
  await fx.ws.focusContainer('diary');
  await fx.press('add');
  assert.deepEqual([Boolean(fx.byKey('add-text')), Boolean(fx.byKey('add-timeline'))], [true, false]);
});

test('in the window of an assistant a timeline can be tried, and nothing is saved', async (t) => {
  const fx = await withTimeline(t, { assistant: true });
  assert.match(fx.said(), /Only you can keep it/);
  await fx.select('diary');
  await fx.press('tl-fx-dim');
  await until(() => keyOf(fx, 'tl-chip-'));
  assert.deepEqual([(await cuesOf(fx)).length, (await fx.api(`${HERE}/timelines`)).timelines.length], [0, 0]);
});

test('an effect whose item was taken out waits, and the note says so', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'dim', 1);
  const row = (await fx.api(`${HERE}/placements?limit=100`)).placements.find((p) => p.id === 'garden>diary');
  await fx.api(`${HERE}/placements/${encodeURIComponent(row.id)}`, {
    method: 'DELETE',
    body: { expected_rev: row.rev },
  });
  await fx.ws.load();
  assert.ok(fx.all().some((el) => el._text === '1 effect waiting for its item to come back'));
  assert.equal((await cuesOf(fx)).length, 1);
});

test('the note looks as it always does while the timeline is closed', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'dim', 0);
  const { player } = fx.ws.inner().timeline;
  player.pause();
  player.seek(5000);
  const isChanged = () => fx.all().filter((el) => el.getAttribute?.('data-tl')).length;
  assert.ok(isChanged() > 0);
  await fx.press('tl-close');
  assert.equal(isChanged(), 0);
  assert.ok(fx.byKey('tl-open'));
});

test('the spotlight dims everything beside the item once, and nothing that is around it', () => {
  const make = (id, parent) => {
    const el = { dataset: { nodeId: id }, parent, classList: { contains: () => false } };
    const chain = (from) => (from ? [from, ...chain(from.parent)] : []);
    el.contains = (other) => chain(other).includes(el);
    el.parentElement = { closest: () => parent ?? null };
    return el;
  };
  const [a, group] = [make('a'), make('group')];
  const [inner, beside] = [make('inner', group), make('beside', group)];
  const deep = make('deep', a);
  const root = { querySelectorAll: () => [a, group, inner, beside, deep] };
  const found = looksOf(root, new Map([['node:inner', { target_node_id: 'inner', spot: 1, highlight: 1 }]]));
  assert.deepEqual(
    [a, beside, group, deep].map((el) => found.get(el)?.opacity),
    [0.25, 0.25, undefined, undefined],
  );
  assert.equal(found.get(inner).light, 1);
  // Two at once: neither dims the other, and the rest is dimmed once.
  const spot = (id, amount) => [`node:${id}`, { target_node_id: id, spot: amount }];
  const both = looksOf(root, new Map([spot('inner', 1), spot('a', 1)]));
  assert.deepEqual(
    [a, beside, group, inner, deep].map((el) => both.get(el)?.opacity ?? 1),
    [1, 0.25, 1, 1, 1],
  );
  // One that is fading out goes down to the others without a jump.
  const fading = looksOf(root, new Map([spot('inner', 0.5), spot('beside', 1)]));
  assert.deepEqual(
    [a, beside, inner].map((el) => fading.get(el)?.opacity ?? 1),
    [0.25, 1, 0.625],
  );
});

test('the ruler has room after the end, and a drag holds on to moments and effects', () => {
  const data = { cues: [{ at_ms: 2000, duration_ms: 800 }], moments: [{ at: 5000 }] };
  assert.equal(spanOf(data), 10_000);
  assert.deepEqual(
    [2030, 2790, 4960, 3333].map((ms) => snapTime(data, ms, 10_000)),
    [2000, 2800, 5000, 3350],
  );
  assert.ok(spanOf({ cues: [], moments: [{ at: 60_000 }] }) >= 69_000);
});

test('a moment made right after the timeline is opened again asks for its name, and stands beside the slider', async (t) => {
  const fx = await withTimeline(t);
  await fx.select('diary');
  await fx.press('tl-close');
  await fx.select('seeds');
  await fx.press('tl-open');
  goTo(fx, 3);
  await fx.press('tl-add-moment');
  await until(() => fx.byKey('tl-moment-name'));
  assert.ok(fx.byKey('tl-moment-name'));
  const inSlider = fx.all().filter((el) => el.dataset.k?.startsWith('tl-m-') && el.parentElement?.dataset?.k);
  assert.equal(inSlider.length, 0);
});

test('a card on a map gets its look where its box is drawn, and so does one with a height of its own', () => {
  const classes = (...names) => ({ contains: (name) => names.includes(name), toggle() {} });
  const make = (props) => {
    const el = { dataset: {}, set: {}, querySelectorAll: () => [], ...props };
    el.style = { setProperty: (name, value) => (el.set[name] = value) };
    el.setAttribute = (name, value) => (el.set[name] = value);
    el.removeAttribute = (name) => delete el.set[name];
    return el;
  };
  const place = (id, body, ...names) => {
    const slot = make({ classList: classes('tk-slot', ...names), parentElement: { classList: classes(body) } });
    const el = make({ dataset: { nodeId: id }, classList: classes('tk-element'), parentElement: slot });
    return { slot, el };
  };
  const [map, high, plain] = [
    place('map', 'layout-body-spatial'),
    place('high', 'layout-body-grid', 'has-height'),
    place('plain', 'layout-body-grid'),
  ];
  const root = { querySelectorAll: () => [map.el, high.el, plain.el] };
  const looks = new Map(['map', 'high', 'plain'].map((id) => [id, { target_node_id: id, opacity: 0.5, fill: 'red' }]));
  const shown = new Map();
  showLooks(root, looks, shown);
  const tints = () => [map, high, plain].map(({ slot, el }) => [slot.set['data-tl'], el.set['data-tl']]);
  assert.deepEqual(tints(), [
    ['red', undefined],
    ['red', undefined],
    [undefined, 'red'],
  ]);
  assert.deepEqual([map.slot.set['--tl-opacity'], plain.el.set['--tl-opacity']], ['0.5', '0.5']);
  showLooks(root, null, shown);
  assert.deepEqual(tints().flat().filter(Boolean), []);
});

test('ink is drawn one line after the other, and is whole again when the timeline is closed', () => {
  const whole = '0,0 0.5,0 0.5,0.5';
  const copies = new Set();
  const makeLine = () => {
    const [set, classes] = [{ points: whole }, new Set()];
    const line = {
      set,
      classes,
      dataset: { drawing: 'd' },
      classList: { toggle: (name, isOn) => (isOn ? classes.add(name) : classes.delete(name)) },
      getAttribute: (name) => set[name],
      setAttribute: (name, value) => (set[name] = value),
      removeAttribute: (name) => delete set[name],
      cloneNode: makeLine,
      after: (copy) => copies.add(copy),
      remove: () => copies.delete(line),
    };
    return line;
  };
  const lines = [makeLine(), makeLine()];
  const item = { dataset: { nodeId: 'a' }, classList: { contains: () => false }, style: {}, setAttribute() {} };
  item.querySelectorAll = () => lines;
  for (const line of lines) line.closest = () => item;
  const root = { querySelectorAll: () => [item] };
  const shown = new Map();
  const drawn = (stroke_progress) => new Map([['node:a', { target_node_id: 'a', stroke_progress }]]);
  /** Which lines are hidden, and what is shown of one that is halfway. */
  const seen = () => [lines.map((line) => line.classes.has('is-tl-undrawn')), [...copies].map((one) => one.set.points)];
  showLooks(root, drawn(0.75), shown);
  assert.deepEqual(seen(), [[false, true], ['0,0 0.5,0']]);
  showLooks(root, drawn(0.875), shown);
  assert.deepEqual(seen(), [[false, true], ['0,0 0.5,0 0.5,0.25']]);
  // The pen's tools read the lines themselves, so those never change.
  assert.deepEqual(
    lines.map((line) => line.set.points),
    [whole, whole],
  );
  showLooks(root, drawn(0.875), shown, { inkId: 'd' });
  assert.deepEqual(seen(), [[false, false], []], 'a drawing that is selected shows whole');
  showLooks(root, drawn(0), shown);
  assert.deepEqual(seen(), [[true, true], []]);
  // One that gets an effect of its own is left to that, and the others keep their times.
  showLooks(root, drawn(0.25), shown);
  assert.deepEqual(seen(), [[true, true], ['0,0 0.5,0']]);
  showLooks(root, drawn(0.75), shown, { skip: new Set([lines[0]]) });
  assert.deepEqual(seen(), [[true, true], ['0,0 0.5,0']]);
  lines[0].classes.clear();
  showLooks(root, null, shown);
  assert.deepEqual([...seen(), shown.size], [[false, false], [], 0]);
});

test('Grow never makes an item smaller, and more timelines than one answer holds are all read', async (t) => {
  const grown = (scale) => EFFECTS.grow.rows({ scale })[0][2].scale;
  assert.deepEqual([1, 1.55, 2, 3].map(grown), [1.12, 1.67, 2.12, 3]);
  const fx = await openRealScreen(t);
  for (const id of ['a', 'b', 'c']) {
    await fx.api(`${HERE}/timelines`, { method: 'POST', body: { id, container_id: 'garden', name: id } });
  }
  const { timelines } = await fx.api(`${HERE}/timelines?limit=2&offset=2`);
  assert.deepEqual(
    timelines.map((one) => one.id),
    ['c'],
  );
  const inNote = await fx.api(`${HERE}/timelines?container_id=garden&limit=2&offset=2`);
  assert.equal(inNote.timelines.length, 1);
  for (const track_id of ['a', 'b']) {
    await fx.api(`${HERE}/timeline-cues`, { method: 'POST', body: { track_id, target_node_id: 'diary', at_ms: 0 } });
    const more = { owner_id: 'app:timeline', persistence: 'saved', deltas_json: {} };
    const target_container_id = track_id === 'a' ? 'garden' : 'diary';
    await fx.api(`${HERE}/view-overrides`, { method: 'POST', body: { target_container_id, ...more } });
  }
  for (const [at, name] of [
    ['timeline-cues?', 'cues'],
    ['view-overrides?owner_id=app:timeline&', 'view_overrides'],
  ]) {
    const read = async (offset) => (await fx.api(`${HERE}/${at}limit=1&offset=${offset}`))[name].map((one) => one.id);
    const [first, second, third] = [await read(0), await read(1), await read(2)];
    assert.ok(first[0] !== second[0] && second.length === 1, name);
    assert.deepEqual(third, [], name);
  }
  const asked = [];
  const api = async (at) => {
    asked.push(at);
    const from = Number(/offset=(\d+)/.exec(at)?.[1] ?? 0);
    const rows = Array.from({ length: at.includes('/timelines?') ? 1001 : 0 }, (_, i) => ({ id: i }));
    return { timelines: rows.slice(from, from + 1000), cues: [], view_overrides: [] };
  };
  const all = await fetchTimelines({ api, coreBase: () => '' });
  assert.deepEqual([all.timelines.length, asked.length], [1001, 4]);
});

test('an item is measured and moved as it is in the note, and not as a timeline shows it', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'grow', 1);
  const ctx = { local: { isHolding: false, ink: {} }, timeline: fx.ws.inner().timeline };
  const itemOf = () => fx.all().find((el) => el.dataset.nodeId === 'diary');
  const isLarger = () => (boxElOf(itemOf()).getAttribute('data-tl') ?? null) !== null;
  ctx.timeline.halt();
  ctx.timeline.player.seek(1600);
  assert.ok(isLarger());
  assert.equal(measured(ctx, isLarger), false);
  assert.ok(isLarger());
  hold(ctx);
  assert.equal(isLarger(), false);
  assert.equal(measured(ctx, isLarger), false);
  assert.equal(isLarger(), false, 'measuring does not end what is held');
  await free(ctx);
  assert.ok(isLarger());
});

test('a name that is being typed stays when the panel is drawn again, and a sound is not taken for the timeline', async (t) => {
  const fx = await withTimeline(t);
  goTo(fx, 3);
  await fx.press('tl-add-moment');
  await until(() => fx.byKey('tl-moment-name'));
  const box = fx.byKey('tl-moment-name');
  box.value = 'Pri';
  box.oninput();
  await fx.api(`${HERE}/timelines`, {
    method: 'POST',
    body: { id: 'a-sound', container_id: 'garden', name: 'Rain', audio_node_id: 'diary' },
  });
  await fx.ws.load();
  await until(() => fx.byKey('tl-moment-name') !== box);
  const now = fx.byKey('tl-moment-name');
  assert.equal(now.value, 'Pri');
  assert.notEqual(fx.ws.inner().timeline.data.track.id, 'a-sound');
  now.value = 'Prices';
  now.oninput();
  now.onblur();
  await until(async () => (await setOf(fx)).moments.at(-1).name === 'Prices');
});

test('a movement in the history is played from its start to its end, and not when the note has it otherwise', async (t) => {
  const fx = await withTimeline(t);
  await add(fx, 'diary', 'appear', 4);
  const ctx = fx.ws.inner();
  const tl = ctx.timeline;
  goTo(fx, 0);
  const { createElement } = ctx.doc;
  ctx.doc.createElement = (tag) => {
    const el = createElement.call(ctx.doc, tag);
    el.style.setProperty ??= (name, value) => (el.style[name] = value);
    return el;
  };
  const heads = () => fx.all().filter((el) => el.dataset.k?.startsWith('history-') && el.classList.contains('tk-hist-head')); // prettier-ignore
  const openNewest = async () => {
    await openHistory(ctx);
    await until(() => heads().length > 0);
    await fx.click(heads()[0]);
  };
  await openNewest();
  await until(() => fx.byKey('look-play-0'));
  const seen = [];
  tl.player.schedule = () => 0;
  tl.player.subscribe(({ playing, currentTimeMs }) => seen.push([playing, currentTimeMs]));
  await fx.press('look-play-0');
  await until(() => tl.player.playing);
  assert.deepEqual(seen.at(-1), [true, 4000]);
  tl.player.tick(5000);
  assert.deepEqual(seen.at(-1), [false, 4800], 'it stops at the end of that movement');

  await ctx.openNote('diary');
  await until(() => tl.noteId === 'diary');
  await openNewest();
  await fx.press('look-play-0');
  await until(() => tl.noteId === 'garden' && tl.player.playing);
  assert.equal(ctx.local.timelineOpen, true, 'nothing moves while the timeline is closed');
  tl.player.tick(1);
  assert.ok(tl.shown.size > 0, 'the item looks as the movement has it');
  tl.halt();

  // A timeline that runs on dates has no movements of its own.
  await openNewest();
  tl.data.days = [];
  await fx.press('look-play-0');
  await until(() => /runs on dates now/.test(fx.said()));
  assert.equal(tl.player.playing, false);
  delete tl.data.days;

  await openNewest();
  await fx.press('history-back');
  await until(async () => (await cuesOf(fx)).length === 0);
  await until(() => !fx.byKey('look-play-0'));
});
