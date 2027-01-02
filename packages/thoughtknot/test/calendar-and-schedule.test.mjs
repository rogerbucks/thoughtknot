// Requirements: container_layouts
// The calendar and the schedule of a note (#3488).
import assert from 'node:assert/strict';
import test from 'node:test';
import { dateOf, dayOf } from '../web/field-values.js';
import { monthAfter, monthFor, monthOf, renderCalendarLayout, renderScheduleLayout } from '../web/layout-dates.js';
import { setAllOnMany } from '../web/note-many.js';
import { reveal } from '../web/note-screen-used.js';
import { region } from '../web/region.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const CORE = '/api/core/research';
const rest = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const post = (fx, path, body) => fx.api(`${CORE}${path}`, { method: 'POST', body });
const NOW = region().today();
const MONTH = NOW.slice(0, 7);
const on = (day) => `${MONTH}-${String(day).padStart(2, '0')}`;

/** The note "jobs" with a date on the gate, the 10th of this month, in this layout. */
async function openDated(t, layout, { linked = false, blank = false } = {}) {
  const fx = await openRealScreen(t, 'jobs');
  fx.fields = {};
  const make = async (name, kind, settings) => {
    const { field } = await post(fx, '/fields', { name, kind, settings });
    fx.fields[name] = field;
    return field;
  };
  fx.set = async (id, values) => {
    const set = Object.fromEntries(Object.entries(values).map(([name, value]) => [fx.fields[name].id, value]));
    const { rev } = fx.repo.getNode(id);
    await post(fx, '/fields/values', { changes: [{ node_id: id, expected_rev: rev, set }] });
  };
  if (!blank) {
    const start = await make('Start', 'date');
    if (linked) {
      const end = await make('End', 'date');
      await make('Duration', 'duration', { start: start.id, end: end.id });
    }
    await fx.set('gate', { Start: on(10), ...(linked ? { Duration: 3 } : {}) });
  }
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: layout });
  fx.draw = async () => {
    await fx.ws.load();
    await rest();
  };
  await fx.draw();
  fx.item = (id) => fx.all().find((el) => el.dataset.nodeId === id);
  fx.day = (key) =>
    fx.all().find((el) => el.classList.contains('tk-day') && el.children[0].dataset.group === key) ?? null;
  fx.inDay = (key) => fx.all(fx.day(key)).map((el) => el.dataset.nodeId).filter(Boolean); // prettier-ignore
  fx.valueOf = (id, name = 'Start') => JSON.parse(fx.repo.getNode(id).properties_json)[fx.fields[name].key] ?? null;
  fx.drag = async (id, to, [from, x] = [40, 40]) => {
    await fx.point('pointerdown', fx.item(id), { clientX: from, clientY: 40 });
    await fx.point('pointermove', to, { clientX: x + 20, clientY: 60 });
    await fx.point('pointermove', to, { clientX: x, clientY: 60 });
    const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
    await fx.point('pointerup', to, { clientX: x, clientY: 60 });
    await rest();
    return label;
  };
  return fx;
}

test('a calendar shows this month, and what has no date stands in the tray', async (t) => {
  const fx = await openDated(t, 'calendar');
  assert.deepEqual(fx.inDay(on(10)), ['gate']);
  assert.deepEqual(fx.inDay(''), ['seeds']);
  const days = fx.all().filter((el) => el.classList.contains('tk-cal-day'));
  assert.equal(days.length, dayOf(`${monthAfter(MONTH, 1)}-01`) - dayOf(`${MONTH}-01`));
  assert.equal(fx.day(NOW).children[0].attrs['aria-current'], 'date');
  assert.match(fx.words(fx.byKey('chip-group')), /By Start/);
  const kept = fx.db.db.prepare("SELECT count(*) AS n FROM view_overrides WHERE owner_id = 'app:options'").get();
  assert.equal(kept.n, 0, 'showing it saves nothing');
});

test('letting go on a day sets the date, on the tray clears it, and Undo puts it back', async (t) => {
  const fx = await openDated(t, 'calendar');
  assert.equal(await fx.drag('gate', fx.day(on(12))), `Set Start to ${region().day(on(12))}`);
  assert.equal(fx.valueOf('gate'), on(12));
  assert.deepEqual(fx.inDay(on(12)), ['gate']);
  assert.equal(await fx.drag('gate', fx.day('')), 'Clear Start');
  assert.equal(fx.valueOf('gate'), null);
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.valueOf('gate'), on(12));
  await fx.drag('seeds', fx.day(on(12)));
  assert.deepEqual(fx.inDay(on(12)), ['gate', 'seeds'], 'two on one day');
});

test('the menu of an item moves it by a day or a week, and one without a date has no such rows', async (t) => {
  const fx = await openDated(t, 'calendar');
  const rows = () => fx.all().filter((el) => /^item-day-/.test(el.dataset.k ?? ''));
  await fx.select('gate');
  await fx.press('item-more');
  assert.equal(rows().length, 4);
  await fx.press('item-day-7');
  await rest();
  assert.equal(fx.valueOf('gate'), on(17));
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.valueOf('gate'), on(10));
  await fx.set('gate', { Start: null });
  await fx.draw();
  await fx.select('gate');
  await fx.press('item-more');
  assert.equal(rows().length, 0);
});

test('the other months are a press away, and an empty one says where the next thing is', async (t) => {
  const fx = await openDated(t, 'calendar');
  await fx.press('month-after');
  await rest();
  assert.equal(fx.day(on(10)), null);
  assert.match(fx.words(fx.byKey('month-nearest')), /Go to/);
  await fx.press('month-nearest');
  await rest();
  assert.deepEqual(fx.inDay(on(10)), ['gate']);
});

test('without any date field it offers to add one, and that is one step of Undo', async (t) => {
  const fx = await openDated(t, 'calendar', { blank: true });
  assert.equal(await fx.drag('gate', fx.day(on(12))), 'Drag between items, or hold over a note');
  await fx.press('dates-add');
  await rest(150);
  const { fields } = await fx.api(`${CORE}/fields`);
  assert.deepEqual(fields.map((f) => [f.name, f.kind]), [['Date', 'date']]); // prettier-ignore
  assert.equal(fx.byKey('dates-add'), undefined);
  assert.match(await fx.drag('gate', fx.day(on(12))), /^Set Date to /);
  await fx.pressKey('z');
  await fx.pressKey('z');
  await rest();
  assert.ok(fx.byKey('dates-add'), 'the field and the choice of it go together');
});

test('another date can be chosen for a note, and it is kept', async (t) => {
  const fx = await openDated(t, 'calendar');
  const { field } = await post(fx, '/fields', { name: 'Paid', kind: 'date' });
  fx.fields.Paid = field;
  await fx.set('seeds', { Paid: on(20), Start: on(11) });
  await fx.draw();
  await fx.press('options');
  await fx.press('chip-group');
  await fx.press(`dates-start-${field.id}`);
  await rest();
  assert.deepEqual([fx.inDay(on(20)), fx.inDay('')], [['seeds'], ['gate']]);
  await fx.press('dates-start-auto');
  await rest();
  assert.deepEqual([fx.inDay(on(10)), fx.inDay(on(11))], [['gate'], ['seeds']], 'the date that most of them have');
});

test('a filter does not change which date it goes by, and a used date stays', async (t) => {
  const fx = await openDated(t, 'calendar');
  const { field } = await post(fx, '/fields', { name: 'Due', kind: 'date' });
  fx.fields.Due = field;
  await fx.set('seeds', { Due: on(20), Start: on(11) });
  const rules = [{ field: field.id, op: 'filled' }];
  const options = (deltas) => ({
    ...{ target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' },
    deltas_json: { v: 1, ...deltas },
  });
  await fx.api(`${CORE}/view-overrides`, { method: 'POST', body: options({ filter: { any: false, rules } }) });
  await fx.draw();
  assert.deepEqual([fx.item('gate'), fx.inDay(on(11))], [undefined, ['seeds']], 'by Start, as most of them all are');
  assert.equal(await fx.drag('seeds', fx.day(on(12))), `Set Start to ${region().day(on(12))}`);
  assert.deepEqual([fx.valueOf('seeds'), fx.valueOf('seeds', 'Due')], [on(12), on(20)]);
  assert.deepEqual(fx.inDay(on(12)), ['seeds']);
  await fx.set('gate', { Start: null });
  await fx.set('seeds', { Start: null });
  await fx.draw();
  assert.match(fx.words(fx.byKey('chip-group')), /By Start/);
});

test('a new date gets a name that no other field has', async (t) => {
  const fx = await openDated(t, 'calendar', { blank: true });
  await post(fx, '/fields', { name: 'date', kind: 'text' });
  await fx.draw();
  await fx.press('dates-add');
  await rest(150);
  const { fields } = await fx.api(`${CORE}/fields`);
  assert.deepEqual(fields.map((f) => f.name).sort(), ['Date 2', 'date']);
});

test('in a schedule a bar goes by as many days as it is dragged, and its end goes along', async (t) => {
  const fx = await openDated(t, 'schedule', { linked: true });
  assert.match(fx.words(fx.byKey('chip-group')), /From Start, with End/);
  assert.match(fx.item('gate').attrs['aria-label'], /3 days$/);
  assert.deepEqual(fx.inDay(''), ['seeds']);
  const time = fx.all().find((el) => el.classList.contains('tk-sch-time'));
  const days = Number(time.dataset.until) - Number(time.dataset.from);
  time.getBoundingClientRect = () => ({
    left: 0,
    right: days * 10,
    width: days * 10,
    top: 0,
    bottom: 100,
    height: 100,
  });
  const at = (day) => (dayOf(on(day)) - Number(time.dataset.from)) * 10 + 5;
  assert.equal(await fx.drag('gate', time, [at(11), at(13)]), `Set Start to ${region().day(on(12))}`);
  assert.deepEqual(
    [fx.valueOf('gate'), fx.valueOf('gate', 'End'), fx.valueOf('gate', 'Duration')],
    [on(12), on(14), 3],
  );
  // Another one is selected too, which has no date yet.
  await fx.set('seeds', { Duration: 5 });
  await fx.draw();
  for (const id of ['gate', 'seeds'])
    fx.item(id)
      .closest('.tk-tree-host')
      .dispatch('click', { target: fx.item(id), shiftKey: true });
  assert.ok(fx.item('gate').classList.contains('is-picked') && fx.item('seeds').classList.contains('is-picked'));
  const bar = fx.all().find((el) => el.classList.contains('tk-sch-time'));
  bar.getBoundingClientRect = time.getBoundingClientRect;
  const said = await fx.drag('gate', bar, [at(12), at(13)]);
  assert.equal(said, `Set Start to ${region().day(on(13))}`);
  assert.deepEqual([fx.valueOf('gate'), fx.valueOf('seeds'), fx.valueOf('seeds', 'Duration')], [on(13), null, 5]);
});

test('dragged by the Move button, a bar starts on the day where it is let go', async (t) => {
  const fx = await openDated(t, 'schedule', { linked: true });
  const time = fx.all().find((el) => el.classList.contains('tk-sch-time'));
  const width = (Number(time.dataset.until) - Number(time.dataset.from)) * 10;
  time.getBoundingClientRect = () => ({ left: 0, right: width, width, top: 0, bottom: 100, height: 100 });
  const at = (day) => (dayOf(on(day)) - Number(time.dataset.from)) * 10;
  await fx.select('gate');
  fx.item('gate').getBoundingClientRect = () => ({
    ...{ left: at(10), right: at(13), width: 30, top: 0, bottom: 20, height: 20 },
  });
  const button = fx.byKey('item-move');
  const press = { target: button, pointerId: 1, pointerType: 'mouse', button: 0, clientX: at(3), clientY: 300 };
  button.closest('.tk-note-screen').dispatch('pointerdown', press);
  await fx.point('pointermove', time, { clientX: at(12) + 5, clientY: 60 });
  await fx.point('pointermove', time, { clientX: at(12) + 6, clientY: 60 });
  await fx.point('pointerup', time, { clientX: at(12) + 6, clientY: 60 });
  await rest();
  assert.deepEqual([fx.valueOf('gate'), fx.valueOf('gate', 'End')], [on(12), on(14)]);
});

test('a length that is no number of days is kept, and counts as one day', async (t) => {
  const fx = await openDated(t, 'schedule');
  const { field } = await post(fx, '/fields', { name: 'Takes', kind: 'duration' });
  const dates = { start: fx.fields.Start.id, end: field.id };
  const options = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' };
  await fx.api(`${CORE}/view-overrides`, { method: 'POST', body: { ...options, deltas_json: { v: 1, dates } } });
  const store = async (days) => {
    const raw = JSON.stringify({ [fx.fields.Start.key]: on(10), [field.key]: days });
    fx.db.db.prepare("UPDATE nodes SET properties_json = ? WHERE id = 'gate'").run(raw);
    await fx.draw();
    return fx.item('gate').attrs['aria-label'];
  };
  assert.match(await store('4 days'), /4 days$/);
  assert.match(await store(1_000_000_000), /1 day$/);
});

test('a formula or something without fields is refused, and says why', async (t) => {
  const fx = await openDated(t, 'calendar');
  const { field } = await post(fx, '/fields', { name: 'Due', kind: 'date', settings: {} });
  fx.fields.Due = field;
  await fx.set('gate', { Due: on(12) });
  await fx.set('seeds', { Start: on(3) });
  await fx.set('gate', { Start: `=[${field.id}]` });
  await fx.draw();
  assert.deepEqual(fx.inDay(on(12)), ['gate']);
  assert.match(await fx.drag('gate', fx.day(on(20))), /worked out by a formula/);
  assert.deepEqual(fx.inDay(on(12)), ['gate'], 'and it stays');
});

test('an end that a formula works out keeps its formula, and the start moves alone', async (t) => {
  const fx = await openDated(t, 'calendar');
  const make = async (name, settings = {}) => {
    const { field } = await post(fx, '/fields', { name, kind: 'date', settings });
    fx.fields[name] = field;
    return field;
  };
  const cell = await make('Until');
  const whole = await make('Ready', { formula: `=[${fx.fields.Start.id}]+5` });
  await fx.set('gate', { Until: `=[${fx.fields.Start.id}]+5` });
  const options = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' };
  let day = 11;
  for (const end of [cell, whole]) {
    const dates = { start: fx.fields.Start.id, end: end.id };
    await fx.api(`${CORE}/view-overrides`, { method: 'POST', body: { ...options, deltas_json: { v: 1, dates } } });
    await fx.draw();
    day += 1;
    assert.equal(await fx.drag('gate', fx.day(on(day))), `Set Start to ${region().day(on(day))}`);
    assert.equal(fx.valueOf('gate'), on(day));
    await fx.draw();
    assert.equal(fx.valueOf('gate', 'Until'), on(day + 5), 'still worked out');
  }
});

test('a schedule without any date still has days to drop something on', async (t) => {
  const fx = await openDated(t, 'schedule', { blank: true });
  await fx.press('dates-add');
  await rest(150);
  const [{ id, key }] = (await fx.api(`${CORE}/fields`)).fields;
  fx.fields.Start = { id, key };
  const time = fx.all().find((el) => el.classList.contains('tk-sch-time'));
  const [from, until] = [Number(time.dataset.from), Number(time.dataset.until)];
  const width = (until - from) * 10;
  time.getBoundingClientRect = () => ({ left: 0, right: width, width, top: 0, bottom: 90, height: 90 });
  const day = dateOf(from + 4);
  assert.equal(await fx.drag('gate', time, [5, 45]), `Set Date to ${region().day(day)}`);
  assert.equal(fx.valueOf('gate'), day);
});

test('an item that has lost its date since stays without, and the others still go along', async (t) => {
  const fx = await openDated(t, 'calendar');
  const [ctx, start] = [fx.ws.inner(), fx.fields.Start];
  const nodes = ['gate', 'seeds'].map((id) => ctx.local.nodes.find((n) => n.id === id));
  const setFor = ({ id }) => (id === 'gate' ? [[ctx.local.fields.find((f) => f.id === start.id), on(11)]] : []);
  await setAllOnMany(ctx, nodes, setFor, 'Moved.');
  assert.deepEqual([fx.valueOf('gate'), fx.valueOf('seeds')], [on(11), null]);
});

test('a sort by a field that is gone does not keep a schedule from going by its dates', async (t) => {
  const fx = await openDated(t, 'schedule');
  await fx.set('seeds', { Start: on(3) });
  const options = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' };
  const deltas_json = { v: 1, sort: [{ field: 'gone', part: null, down: false }] };
  await fx.api(`${CORE}/view-overrides`, { method: 'POST', body: { ...options, deltas_json } });
  await fx.draw();
  const bars = fx.all().filter((el) => el.classList.contains('tk-mini') && el.closest('.tk-sch-time'));
  assert.deepEqual(
    bars.map((el) => el.dataset.nodeId),
    ['seeds', 'gate'],
  );
});

test('it goes by a date that can be changed, before one that a formula works out', async (t) => {
  const fx = await openDated(t, 'calendar');
  const settings = { formula: `=[${fx.fields.Start.id}]+5` };
  await post(fx, '/fields', { name: 'A follow up', kind: 'date', settings });
  await fx.draw();
  assert.deepEqual(fx.inDay(on(10)), ['gate']);
  assert.match(await fx.drag('gate', fx.day(on(12))), /^Set Start to /);
});

test('one that goes to the tray loses both of its dates, and keeps how long it takes', async (t) => {
  const fx = await openDated(t, 'calendar', { linked: true });
  const all = () => ['Start', 'End', 'Duration'].map((name) => fx.valueOf('gate', name));
  assert.equal(await fx.drag('gate', fx.day('')), 'Clear Start and End');
  assert.deepEqual(all(), [null, null, 3]);
  await fx.drag('gate', fx.day(on(20)));
  assert.deepEqual(all(), [on(20), on(22), 3], 'also after the end that it had');
});

test('the month stays when its only item goes, and turns to an item that is looked for', async (t) => {
  const fx = await openDated(t, 'calendar');
  const far = `${Number(MONTH.slice(0, 4)) + 1}-03-05`;
  await fx.set('seeds', { Start: far });
  await fx.draw();
  await fx.drag('gate', fx.day(''));
  assert.ok(fx.day(on(10)), 'this month still shows');
  assert.deepEqual(fx.inDay(''), ['gate']);
  const ctx = fx.ws.inner();
  reveal(ctx, 'jobs', 'seeds');
  await fx.draw();
  assert.deepEqual(fx.inDay(far), ['seeds']);
  assert.equal(ctx.local.lookFor.size, 0, 'so a calendar that is opened later is not turned');
});

test('the month it opens at, and the months around it', () => {
  const at = (...days) => days.map((day) => ({ start: day === null ? null : dayOf(day) }));
  const now = dayOf('2026-12-31');
  assert.equal(monthFor([], now), '2026-12');
  assert.equal(monthFor(at(null, '2026-12-01', '2027-03-01'), now), '2026-12');
  assert.equal(monthFor(at('2026-02-01', '2027-05-01', '2027-03-01'), now), '2027-03', 'the next thing');
  assert.equal(monthFor(at('2026-02-01', '2025-05-01'), now), '2026-02', 'or the last one');
  assert.deepEqual([monthAfter('2026-12', 1), monthAfter('2027-01', -1)], ['2027-01', '2026-12']);
  assert.equal(monthOf(dayOf('2027-02-28')), '2027-02');
});

test('both draw from plain data, also a very long time and no dates at all', () => {
  const doc = makeFakeDoc();
  const picked = [];
  const callbacks = { onPick: (id) => picked.push(id) };
  const item = (id, start, days = 1) => ({ node: { id, title: id }, placement: { id: `p-${id}` }, start, days });
  const all = (el) => [el, ...el.children.flatMap(all)];
  const found = (el, cls) => all(el).filter((one) => String(one.className).split(' ').includes(cls));
  const today = dayOf('2026-12-31');
  const month = { month: '2027-02', today, items: [item('a', dayOf('2027-02-01'))], has: true };
  const drawn = renderCalendarLayout(doc, month, { callbacks });
  found(drawn, 'tk-mini')[0].onclick();
  assert.deepEqual(picked, ['a']);
  for (const span of [1, 60, 500, 40_000]) {
    const items = [item('a', today, span), item('b', null)];
    const lines = found(renderScheduleLayout(doc, { items, today, has: true }, { callbacks }), 'tk-sch-line');
    assert.ok(lines.length > 0 && lines.length < 130, `${span} days have ${lines.length} lines`);
  }
  const empty = renderScheduleLayout(doc, { items: [item('b', null)], today, has: true }, { callbacks });
  assert.deepEqual([found(empty, 'tk-sch-time').length, found(empty, 'tk-mini').length], [1, 1]);
  const none = renderScheduleLayout(doc, { items: [item('b', null)], today, has: false }, { callbacks });
  assert.equal(found(none, 'tk-sch-time').length, 0);
  assert.equal(dateOf(today), '2026-12-31');
});

test('a schedule can be compared with the day that things were planned to end', async (t) => {
  const fx = await openDated(t, 'schedule', { linked: true });
  const { field } = await post(fx, '/fields', { name: 'Planned', kind: 'date' });
  fx.fields.Planned = field;
  await fx.set('gate', { Planned: on(7) });
  await fx.draw();
  const when = () => fx.all().find((el) => el.className === 'tk-sch-when').textContent;
  const marks = () => fx.all().filter((el) => el.classList.contains('tk-sch-plan'));
  assert.doesNotMatch(when(), /planned/, 'only when it is asked for');
  assert.equal(marks().length, 0);
  await fx.press('options');
  await fx.press('chip-group');
  await fx.press(`dates-plan-${field.id}`);
  await rest();
  assert.match(when(), /3 days, 5 days later than planned$/);
  assert.ok(marks()[0].classList.contains('is-late'));
  await fx.set('gate', { Planned: on(12) });
  await fx.draw();
  assert.match(when(), /as planned$/);
  await fx.set('gate', { Planned: on(13) });
  await fx.draw();
  assert.match(when(), /1 day earlier than planned$/);
  await fx.press('chip-group');
  await fx.press('dates-plan-auto');
  await rest();
  assert.equal(marks().length, 0);
});
