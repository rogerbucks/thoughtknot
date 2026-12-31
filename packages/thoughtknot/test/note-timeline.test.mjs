// Requirements: #3345
// The timeline of a note, on the real screen with the real routes: made, edited in three steps, played and taken off.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapTime, spanOf } from '../web/note-timeline-rows.js';
import { looksOf } from '../web/note-timeline-look.js';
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
  fx.ws.timeline().player.play();
  await fx.pressKey('z');
  await until(async () => !(await setOf(fx)));
  assert.equal(fx.ws.timeline().player.playing, false);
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
  const { player } = fx.ws.timeline();
  player.seek(0);
  await fx.press('tl-play');
  player.tick(9000);
  assert.deepEqual([player.playing, player.currentTimeMs], [false, 3100]);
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
  const { player } = fx.ws.timeline();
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
