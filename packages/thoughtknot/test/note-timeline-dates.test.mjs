// Requirements: #3345
// A timeline that runs on real dates: what the note shows on a day, going from day to day, and nothing of it is kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dayOf } from '../web/field-values.js';
import { allDays, dayAt, dayLooks, dayTicks, onDates } from '../web/note-timeline-dates.js';
import { lengthOf } from '../web/note-timeline-data.js';
import { spanOf } from '../web/note-timeline-drag.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const until = async (isSo) => {
  for (let i = 0; i < 600 && !isSo(); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(isSo());
};

/** The garden with a timeline of one effect, a date on two of its items, and one on none of the others. */
async function start(t, { hasDates = true } = {}) {
  const fx = await openRealScreen(t, 'garden');
  if (hasDates) {
    const body = { name: 'Sow on', kind: 'date' };
    const { id } = (await fx.api(`${HERE}/fields`, { method: 'POST', body })).field;
    const set = (node_id, day) => ({ node_id, expected_rev: fx.repo.getNode(node_id).rev, set: { [id]: day } });
    const changes = [set('diary', '2027-03-04'), set('jobs', '2027-03-10')];
    await fx.api(`${HERE}/fields/values`, { method: 'POST', body: { changes } });
    await fx.ws.load();
  }
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  await fx.select('diary');
  await fx.press('tl-fx-dim');
  const tl = () => fx.ws.inner().timeline;
  await until(() => tl().data.cues.length > 0);
  const choose = async (unit) => {
    await fx.press('tl-set');
    await fx.press(`tl-unit-${unit}`);
    await until(() => tl().data.unit === unit);
  };
  /** How faint an item is and whether it has the line, when it is among those that look different on the page. */
  const look = (id) => {
    const { days } = tl().data;
    const own = dayLooks(days, dayAt(days, tl().now())).get(`node:${id}`);
    return [...tl().shown.keys()].some((el) => el.dataset.nodeId === id) && [own.opacity, own.highlight];
  };
  return { ...fx, tl, choose, look };
}

test('a long plan plays faster, and the ruler names a few days only', () => {
  const days = (count) => ({ first: dayOf('2027-01-01'), count, perDay: 500, items: [] });
  assert.equal(lengthOf({ cues: [], moments: [], days: days(7) }), 3500);
  assert.equal(spanOf({ cues: [], moments: [], days: days(7) }), 3500, 'it ends with the last day');
  for (const count of [1, 5, 40, 400, 9000]) assert.ok(dayTicks(days(count)).length <= 5, String(count));
  assert.equal(dayAt(days(7), 3500), dayOf('2027-01-07'), 'at the end it is still the last day');
  assert.equal(allDays({ ...days(1) }).includes(' to '), false);
});

test('an item that takes some days has the line on each of them', () => {
  const days = { items: [{ node: { id: 'a' }, start: 10, days: 3 }] };
  const at = (day) => [...dayLooks(days, day).values()].map((one) => [one.opacity, one.highlight])[0];
  assert.deepEqual([9, 10, 12, 13].map(at), [
    [0.25, 0],
    [1, 1],
    [1, 1],
    [1, 0],
  ]);
});

test('the note stands as it does on the day, and the effects come back with seconds', async (t) => {
  const fx = await start(t);
  const before = JSON.stringify(fx.repo.getNode('diary'));
  await fx.choose('date');
  assert.equal(fx.tl().now(), 0);
  assert.deepEqual(fx.look('diary'), [1, 1]);
  assert.deepEqual(fx.look('jobs'), [0.25, 0]);
  assert.equal(fx.byKey('tl-add-moment') ?? null, null, 'its moments are the days');
  assert.equal(fx.byKey('tl-sounds') ?? null, null);
  await fx.press('tl-next');
  assert.deepEqual(
    [fx.look('diary'), fx.look('jobs')],
    [
      [1, 0],
      [1, 1],
    ],
  );
  assert.match(fx.byKey('tl-ruler').getAttribute('aria-valuetext'), /10/);
  assert.equal(JSON.stringify(fx.repo.getNode('diary')), before, 'the note itself never changes');
  await fx.press('tl-details');
  assert.match(fx.byKey('tl-d-jobs').getAttribute('aria-label'), /jobs/);

  await fx.choose('sec');
  assert.equal(fx.tl().data.cues.length > 0, true);
  assert.equal(fx.tl().data.moments.length, 1);
  assert.equal(fx.tl().now(), 0);
});

test('without a date it says how to get one', async (t) => {
  const fx = await start(t, { hasDates: false });
  await fx.choose('date');
  await fx.press('tl-play');
  assert.equal(fx.tl().player.playing, false);
  assert.match(fx.tl().timeWords(0), /^$/);
  assert.equal(allDays(fx.tl().data.days), 'Nothing in this note has a date yet.');
  assert.equal(onDates({}, 'a', null), null);
});

test('presenting rests on each day on which something starts', async (t) => {
  const fx = await start(t);
  await fx.choose('date');
  const { show } = fx.ws.inner();
  t.after(() => show.stop());
  show.start('moments');
  show.step(1);
  assert.deepEqual(
    [fx.look('diary'), fx.look('jobs')],
    [
      [1, 1],
      [0.25, 0],
    ],
  );
  show.step(1);
  assert.equal(fx.tl().isRunning(), true, 'the days in between go by');
  // Waiting for the day itself, and not for the one before it.
  await until(() => !fx.tl().isRunning());
  assert.deepEqual(
    [fx.look('diary'), fx.look('jobs')],
    [
      [1, 0],
      [1, 1],
    ],
  );
});

test('the days of a note that keeps in step belong to the plan', () => {
  const data = { unit: 'date', cues: [], sounds: [], moments: [] };
  const ctx = { ui: {}, local: { nodes: [], placements: [], fields: [], datesIn: new Map() } };
  const days = { name: 'Sow on', items: [{ node: { id: 'peas' }, start: 20, days: 3 }] };
  const plan = (how) => onDates(ctx, 'garden', data, [{ how, data: { days } }]);
  const { first, count, name, items } = plan('follow').days;
  assert.deepEqual([first, count, name, items.length], [20, 3, 'Sow on', 0]);
  assert.deepEqual(
    plan('follow').moments.map((m) => m.see),
    ['peas'],
  );
  assert.equal(plan('press').days.count, 0);
});
