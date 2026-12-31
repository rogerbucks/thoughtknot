// Requirements: #3337
// How a note becomes slides, and what the user can choose about them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { choiceOf, choicePatch, keptWith, pagesOf, partsOf, planSlides } from '../web/note-show-plan.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const MOST = 500;
/** Items one under the other, each with a height, and with more where it matters. */
const note = (title, items, more = {}) => {
  let top = 0;
  const units = items.map(([id, high, props = {}, slide = null]) => {
    const unit = { id, title: id, top, bottom: top + high, ...props };
    unit.place = { id: `p-${id}`, parent_id: title, properties_json: JSON.stringify(slide ? { slide } : {}) };
    top += high;
    return unit;
  });
  return { title, mode: 'flow', units, ...more };
};
const plan = (n, more) => planSlides(n, { most: MOST, ...more }).map((s) => [s.title, s.units.map((u) => u.id).join()]);

test('items fill a slide and then start the next, and a group is a slide with its own title', () => {
  const list = note('Plan', [
    ['a', 200],
    ['b', 200],
    ['c', 200],
    ['d', 200],
  ]);
  assert.deepEqual(plan(list), [
    ['Plan', 'a,b'],
    ['Plan', 'c,d'],
  ]);
  const costs = note('costs', [
    ['x', 100],
    ['y', 100],
  ]);
  const mixed = note('Plan', [
    ['a', 100],
    ['costs', 250, { isOwn: true, note: costs }],
    ['b', 100],
  ]);
  assert.deepEqual(plan(mixed), [
    ['Plan', 'a'],
    ['costs', 'x,y'],
    ['Plan', 'b'],
  ]);
  // What is chosen for the slide of a group is kept with the group.
  const slides = planSlides(mixed, { most: MOST });
  assert.deepEqual(
    keptWith(slides[1]).map((u) => u.id),
    ['costs'],
  );
  assert.deepEqual(
    keptWith(slides[0]).map((u) => u.id),
    ['a'],
  );
});

test('a note inside the note stays an item while it fits, and becomes slides when it does not', () => {
  const inside = (high) =>
    note('inner', [
      ['x', high],
      ['y', high],
    ]);
  const small = note('Plan', [
    ['a', 100],
    ['inner', 220, { note: inside(100) }],
  ]);
  assert.deepEqual(plan(small), [['Plan', 'a,inner']]);
  const large = note('Plan', [
    ['a', 100],
    ['inner', 820, { note: inside(400) }],
  ]);
  assert.deepEqual(plan(large), [
    ['Plan', 'a'],
    ['inner', 'x'],
    ['inner', 'y'],
  ]);
});

test('the user can start a slide, keep an item with the one before, and skip one, and a new item joins its neighbour', () => {
  const items = [
    ['a', 200],
    ['b', 200, {}, { starts: 1 }],
    ['new', 50],
    ['c', 400, {}, { starts: -1 }],
    ['d', 100, {}, { skip: true }],
  ];
  assert.deepEqual(plan(note('Plan', items)), [
    ['Plan', 'a'],
    ['Plan', 'b,new,c'],
  ]);
  // A group of which everything is skipped has no slide.
  const none = note('none', [['x', 100, {}, { skip: true }]]);
  assert.deepEqual(
    plan(
      note('Plan', [
        ['a', 100],
        ['none', 140, { isOwn: true, note: none }],
      ]),
    ),
    [['Plan', 'a']],
  );
});

test('columns and headings each start a slide, and a map is shown whole and then by its parts', () => {
  const lanes = note(
    'Plan',
    [
      ['a', 100, { lane: 0 }],
      ['b', 100, { lane: 0 }],
      ['c', 100, { lane: 1 }],
    ],
    { mode: 'columns' },
  );
  assert.deepEqual(plan(lanes), [
    ['Plan', 'a,b'],
    ['Plan', 'c'],
  ]);
  const heads = note('Plan', [
    ['a', 100, { heading: 'High' }],
    ['b', 100, { heading: 'Low' }],
  ]);
  assert.deepEqual(plan(heads), [
    ['High', 'a'],
    ['Low', 'b'],
  ]);
  const map = note(
    'Plan',
    [
      ['a', 100],
      ['b', 100],
      ['c', 100],
      ['d', 100],
    ],
    { mode: 'spatial' },
  );
  const edges = [
    { from_id: 'a', to_id: 'c' },
    { from_id: 'b', to_id: 'elsewhere' },
  ];
  const slides = planSlides(map, { most: MOST, edges });
  assert.deepEqual(
    slides.map((s) => s.focus?.map((u) => u.id)),
    [undefined, ['a', 'c']],
  );
  // With everything joined, or nothing, the parts would be the whole again.
  assert.deepEqual(partsOf(map.units, []), []);
  assert.deepEqual(partsOf(map.units.slice(0, 2), [{ from_id: 'a', to_id: 'b' }]), []);
});

test('what does not fit goes on in another slide, and a choice leaves what else is kept with the place', () => {
  assert.deepEqual(
    [400, 600, 640, 1300].map((high) => pagesOf(high, MOST)),
    [1, 1, 2, 3],
  );
  const place = { properties_json: { look: { mini: true }, slide: { starts: 1, later: 2 } } };
  assert.deepEqual(choicePatch(place, { skip: true }).properties_json, {
    look: { mini: true },
    slide: { starts: 1, later: 2, skip: true },
  });
  const one = { properties_json: '{"look":{"mini":true},"slide":{"skip":true}}' };
  assert.deepEqual(choicePatch(one, { skip: false }).properties_json, { look: { mini: true } });
  assert.deepEqual(choiceOf({ properties_json: '{"slide":{"starts":7}}' }), { starts: 0, skip: false });
  assert.deepEqual(choiceOf({ properties_json: 'not json' }), { starts: 0, skip: false });
});

const until = async (isSo) => {
  for (let i = 0; i < 400 && !(await isSo()); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await isSo());
};

test('slides are presented on the real screen, a slide is skipped and brought back, and each is one step of Undo', async (t) => {
  const fx = await openRealScreen(t);
  const { show } = fx.ws.inner();
  t.after(() => show.stop());
  const slideOf = (id) => choiceOf(fx.ws.getPlacements().find((p) => p.id === `garden>${id}`));
  const seen = () => show.slides.map((s) => s.units.flatMap((u) => (u.place ? [u.id] : [])).join());
  await fx.press('present');
  await fx.press('present-slides');
  assert.equal(show.isOn(), true);
  await until(() => show.slides.length > 0);
  assert.ok(seen().join().includes('diary'));

  await fx.press('show-set');
  await fx.press('present-split');
  await until(() => show.slides.length === 2);
  assert.deepEqual(seen(), ['jobs', 'diary']);
  assert.equal(slideOf('diary').starts, 1);
  assert.match(fx.said(), /Split in two slides/);

  await fx.press('show-set');
  await fx.press('present-skip');
  await until(() => !seen().join().includes('jobs'));
  assert.deepEqual([seen().at(-1), slideOf('jobs').skip], ['diary', true]);
  await fx.click(fx.toastButton('Undo'));
  await until(() => seen().join().includes('jobs'));
  assert.equal(slideOf('jobs').skip, false);

  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(show.isOn(), false);
  assert.equal(fx.all().filter((el) => /is-show-(?:away|bare)/.test(el.className)).length, 0);
});

test('the menu of an item says what it does on slides, and changes it', async (t) => {
  const fx = await openRealScreen(t);
  const choice = () => choiceOf(fx.ws.getPlacements().find((p) => p.id === 'garden>diary'));
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-slides');
  await fx.press('slides-skip');
  await until(() => choice().skip);
  assert.match(fx.said(), /Slides skip it/);
  const { changes } = await fx.api('/api/core/research/steps/changes');
  assert.match(changes[0].words ?? JSON.stringify(changes[0]), /Changed the slides of/);
});

test('the pen works while presenting, and Escape puts it down before it ends the slides', async (t) => {
  const fx = await openRealScreen(t);
  const ctx = fx.ws.inner();
  t.after(() => ctx.show.stop());
  const isDrawing = () => ctx.inkController.getState().drawMode;
  await fx.press('present');
  await fx.press('present-slides');
  await fx.press('show-pen');
  assert.deepEqual([isDrawing(), ctx.show.isOn()], [true, true]);
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.deepEqual([isDrawing(), ctx.show.isOn()], [false, true]);
  await fx.press('show-pen');
  await fx.press('show-stop');
  assert.deepEqual([isDrawing(), ctx.show.isOn()], [false, false]);
});
