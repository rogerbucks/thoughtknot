// Requirements: #3337
// How a note becomes slides, and what the user can choose about them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { updatePlacement } from '../src/core-repo-crud.mjs';
import { canMove, choiceOf, choicePatch, keptWith, pagesOf, partsOf, planSlides } from '../web/note-show-plan.js';
import { showSlide } from '../web/note-show-slides.js';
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
  // It is also slides when the user starts one inside it.
  const parted = note('Plan', [
    ['a', 100],
    [
      'inner',
      220,
      {
        note: note('inner', [
          ['x', 100],
          ['y', 100, {}, { starts: 1 }],
        ]),
      },
    ],
  ]);
  assert.deepEqual(plan(parted), [
    ['Plan', 'a'],
    ['inner', 'x'],
    ['inner', 'y'],
  ]);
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

test('what follows a group inside a group is not in the same place as that group', () => {
  const inner = note('inner', [['x', 100]]);
  const outer = note('outer', [
    ['inner', 140, { isOwn: true, note: inner }],
    ['y', 100],
    ['z', 100, {}, { starts: 1 }],
  ]);
  const slides = planSlides(note('Plan', [['outer', 400, { isOwn: true, note: outer }]]), { most: MOST });
  assert.deepEqual(
    slides.map((s) => [s.units[0].id, s.around.id]),
    [
      ['x', 'inner'],
      ['y', 'outer'],
      ['z', 'outer'],
    ],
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
  assert.equal(planSlides(heads, { most: MOST }).some(canMove), false);
  assert.equal(planSlides(lanes, { most: MOST }).some(canMove), false);
  assert.equal(slides.some(canMove), false);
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

const HERE = '/api/core/research';
/** Slides on the real screen, after `set` has changed the notes. */
async function withSlides(t, set = async () => {}) {
  const fx = await openRealScreen(t);
  const change = (id, patch, table = 'nodes') =>
    fx.api(`${HERE}/${table}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { expected_rev: 1, patch } });
  await set({ change, fx });
  await fx.ws.load();
  const { show } = fx.ws.inner();
  t.after(() => show.stop());
  const start = async () => {
    await fx.press('present');
    await fx.press('present-slides');
    await until(() => show.slides.length > 0);
  };
  const seen = () => show.slides.map((s) => s.units.flatMap((u) => (u.place ? [u.id] : [])).join()).filter(Boolean);
  const choice = (id) => choiceOf(fx.ws.getPlacements().find((p) => p.id === id));
  /** Goes to the slide of an item and opens the settings. */
  const at = async (id) => {
    show.go(show.slides.findIndex((s) => s.units.some((u) => u.id === id)));
    if (fx.ws.inner().screen.panels.current() !== 'present') await fx.press('show-set');
  };
  const has = (key) => Boolean(fx.byKey(`present-${key}`));
  return Object.assign(fx, { show, start, seen, choice, at, has });
}

test('a slide moves, and joins the one before, each in one step of Undo', async (t) => {
  const fx = await withSlides(t);
  await fx.start();
  await fx.at('jobs');
  await fx.press('present-split');
  await until(() => fx.seen().length === 2);
  assert.deepEqual([fx.choice('garden>jobs').starts, fx.choice('garden>diary').starts], [0, 1]);
  await fx.at('diary');
  assert.deepEqual([fx.has('earlier'), fx.has('later'), fx.has('join')], [true, false, true]);
  await fx.press('present-earlier');
  await until(() => fx.seen()[0] === 'diary');
  assert.deepEqual(fx.seen(), ['diary', 'jobs']);
  assert.equal(fx.choice('garden>jobs').starts, 1);
  await fx.click(fx.toastButton('Undo'));
  await until(() => fx.seen()[0] === 'jobs');
  assert.deepEqual([fx.choice('garden>jobs').starts, fx.choice('garden>diary').starts], [0, 1]);
  await fx.at('diary');
  await fx.press('present-join');
  await until(() => fx.seen().length === 1);
  assert.equal(fx.choice('garden>diary').starts, -1);
  await fx.click(fx.toastButton('Undo'));
  await until(() => fx.seen().length === 2);
});

test('a column is a slide and keeps its items, so it has no buttons to move it', async (t) => {
  const fx = await withSlides(t, async ({ change }) => {
    await change('garden', { default_layout: 'columns' });
    await change('garden>diary', { col: 1 }, 'placements');
  });
  await fx.start();
  assert.deepEqual(fx.seen(), ['jobs', 'diary']);
  await fx.at('diary');
  assert.deepEqual([fx.has('skip'), fx.has('earlier'), fx.has('later')], [true, false, false]);
});

test('each tab is a slide in the order of the tabs, also in a note inside, and Stop shows one tab again', async (t) => {
  for (const id of ['garden', 'jobs']) {
    const fx = await withSlides(t, async ({ change }) => {
      await change(id, { default_layout: 'tabs' });
      if (id !== 'jobs') return;
      await change('jobs>gate', { tab_order: 2 }, 'placements');
      await change('jobs>seeds', { tab_order: 1 }, 'placements');
    });
    const onPage = () => fx.all().flatMap((el) => (el.dataset.nodeId ? [el.dataset.nodeId] : []));
    const [first, last] = id === 'jobs' ? ['seeds', 'gate'] : ['jobs', 'diary'];
    assert.equal(onPage().includes(last), false);
    await fx.start();
    await until(() => fx.seen().includes(last));
    assert.deepEqual(fx.seen(), id === 'jobs' ? [first, last, 'diary'] : ['gate,seeds', last]);
    await fx.at(last);
    assert.deepEqual([fx.has('earlier'), fx.has('later')], [false, false]);
    fx.show.stop();
    await until(() => !onPage().includes(last));
    assert.equal(onPage().includes(first), true);
  }
});

test('an item that is kept as its title shows in full, and skipped items of several notes come back in one step', async (t) => {
  const fx = await withSlides(t, async ({ change }) => {
    await change('garden>jobs', { properties_json: { look: { mini: true } } }, 'placements');
    await change('garden>diary', { properties_json: { slide: { skip: true } } }, 'placements');
    await change('jobs>gate', { properties_json: { slide: { skip: true } } }, 'placements');
  });
  const jobs = () => fx.all().find((el) => el.dataset.nodeId === 'jobs' && !el.classList.contains('is-root'));
  assert.equal(jobs().classList.contains('is-folded'), true);
  await fx.start();
  await until(() => !jobs().classList.contains('is-folded'));
  await fx.at('jobs');
  await fx.press('present-unskip');
  const isBack = (skip) => ['garden>diary', 'jobs>gate'].every((id) => fx.choice(id).skip === skip);
  await until(() => isBack(false));
  await fx.click(fx.toastButton('Undo'));
  await until(() => isBack(true));
  fx.show.stop();
  await until(() => jobs().classList.contains('is-folded'));
});

test('what is skipped stays out of a note that shows whole, and a link is not beside items it has nothing to do with', async (t) => {
  const fx = await withSlides(t, async ({ change, fx: { api } }) => {
    // The allotment is in the garden and in the jobs, which has a link to it.
    for (const parent_id of ['garden', 'jobs'])
      await api(`${HERE}/placements`, { method: 'POST', body: { parent_id, child_id: 'allotment', order_idx: 9 } });
    await change('allotment>diary', { properties_json: { slide: { skip: true } } }, 'placements');
    await change('jobs>seeds', { properties_json: { slide: { starts: 1 } } }, 'placements');
  });
  await fx.start();
  await until(() => fx.seen().length === 3);
  assert.deepEqual(fx.seen(), ['gate', 'seeds', 'diary,allotment']);
  const link = fx.all().find((el) => el.classList.contains('tk-diamond-chip'));
  const [plot] = fx.all().filter((el) => el.dataset.nodeId === 'allotment');
  const skipped = plot.querySelectorAll('[data-node-id]').find((el) => el.dataset.nodeId === 'diary');
  const isAway = (el) => Boolean(el.closest('.is-show-away'));
  for (const [id, isPlotAway] of Object.entries({ gate: true, seeds: true, allotment: false })) {
    await fx.at(id);
    assert.deepEqual([isAway(link), isAway(plot), isAway(skipped)], [true, isPlotAway, true]);
  }
});

test('slides do not go on by themselves while the pen is on', async (t) => {
  const fx = await withSlides(t, ({ change }) =>
    change('garden>diary', { properties_json: { slide: { starts: 1 } } }, 'placements'),
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.timers.reset();
  await fx.start();
  fx.show.go(0);
  const ctx = fx.ws.inner();
  await fx.press('show-pen');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fx.show.set({ isAuto: true });
  t.mock.timers.tick(60_000);
  assert.equal(fx.show.at, 0);
  ctx.inkController.toggleDrawMode(false);
  fx.show.again();
  t.mock.timers.tick(8000);
  assert.equal(fx.show.at, 1);
  fx.show.go(0);
  ctx.inkController.toggleDrawMode(true);
  fx.show.again();
  t.mock.timers.tick(60_000);
  assert.equal(fx.show.at, 0);
  t.mock.timers.reset();
});

test('with everything skipped only the title is left, and it can be brought back', async (t) => {
  const skip = { properties_json: { slide: { skip: true } } };
  const fx = await withSlides(t, async ({ change }) => {
    for (const id of ['garden>jobs', 'garden>diary']) await change(id, skip, 'placements');
  });
  await fx.start();
  const items = () =>
    fx.all().filter((el) => ['jobs', 'diary'].includes(el.dataset.nodeId) && !el.classList.contains('is-root'));
  for (const at of fx.show.slides.keys()) {
    fx.show.go(at);
    assert.ok(items().every((el) => el.closest('.is-show-away')));
  }
  await fx.press('show-set');
  await fx.press('present-unskip');
  await until(() => fx.seen().join().includes('diary'));
});

test('while the settings are open the slide stays, and Undo works from the keyboard', async (t) => {
  const fx = await withSlides(t, ({ change }) =>
    change('garden>diary', { properties_json: { slide: { starts: 1 } } }, 'placements'),
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.timers.reset();
  await fx.start();
  await fx.at('jobs');
  const { at } = fx.show;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fx.show.set({ isAuto: true });
  t.mock.timers.tick(60_000);
  assert.equal(fx.show.at, at);
  fx.ws.inner().screen.panels.close();
  t.mock.timers.tick(8000);
  assert.equal(fx.show.at, at + 1);
  t.mock.timers.reset();
  fx.show.set({ isAuto: false });
  await fx.at('diary');
  await fx.press('present-skip');
  await until(() => fx.choice('garden>diary').skip);
  await fx.pressKey('z');
  await until(() => !fx.choice('garden>diary').skip);

  // Changed on another device since, so it asks, and by a name that the user knows.
  await fx.at('diary');
  await fx.press('present-skip');
  await until(() => fx.choice('garden>diary').skip);
  const place = fx.repo.studioDb.db.prepare('SELECT id, rev FROM placements WHERE id = ?').get('garden>diary');
  const patch = { properties_json: { slide: { starts: 1, skip: false } } };
  updatePlacement(fx.repo.studioDb, place.id, place.rev, patch, { actorKind: 'human', actorId: 'human/other-device' });
  await fx.pressKey('z');
  await until(() => fx.isOpen('pick'));
  assert.match(fx.panel('pick'), /diary[^:]*: slides/i);
});

test('the looks of the timeline are not on slides', async (t) => {
  const fx = await withSlides(t, async ({ fx: { api } }) => {
    const post = (at, body) => api(`${HERE}${at}`, { method: 'POST', body });
    await post('/timelines', { id: 'tour', container_id: 'garden', name: 'Tour' });
    const props_json = { fx: { v: 1, id: 'f', name: 'appear' }, opacity: 0 };
    const row = { track_id: 'tour', target_node_id: 'diary', at_ms: 1000, duration_ms: 0, props_json };
    await post('/timeline-cues/change', {
      create: [row, { ...row, duration_ms: 800, props_json: { ...props_json, opacity: 1 } }],
    });
  });
  const ctx = fx.ws.inner();
  ctx.local.timelineOpen = true;
  ctx.timeline.paint();
  assert.equal(ctx.timeline.shown.size, 1);
  await fx.start();
  assert.equal(ctx.timeline.shown.size, 0);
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
  ctx.inkController.beginStroke({ targetEl: ctx.ui.scroll, fallbackContainerId: 'garden', x: 5, y: 5 });
  ctx.inkController.appendPoint(60, 60);
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.deepEqual([ctx.inkController.endStroke(), isDrawing()], [null, true], 'the line goes first');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.deepEqual([isDrawing(), ctx.show.isOn()], [false, true]);
  await fx.press('show-pen');
  await fx.press('show-stop');
  assert.deepEqual([isDrawing(), ctx.show.isOn()], [false, false]);
});

test('a drawing below the items is on the slide that shows the whole note, and on no slide with a part of it', async (t) => {
  const fx = await withSlides(t, async ({ fx: real }) => {
    const line = { path_json: [[0.1, 0.2], [0.3, 2]], color: '#111111', width: 2, ref_w: 1000, ref_h: 400 }; // prettier-ignore
    const kept = { as: 'page', w: 1000, layout: 'flow', sized: true };
    const body = { target_id: 'garden', anchor_space: 'container', kept, strokes: [line] };
    await real.api(`${HERE}/ink/annotate`, { method: 'POST', body });
  });
  const { ui, inkController } = fx.ws.inner();
  Object.assign(ui.scroll, { clientWidth: 1440, clientHeight: 900 });
  ui.stageBody.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 900 });
  Object.defineProperty(ui.stageBody, 'offsetWidth', { value: 1000 });
  // The items end at 70, and the drawing at `low`.
  let low = 780;
  const measure = () => {
    for (const el of fx.all().filter((one) => one.parentElement?.classList?.contains('tk-kept-ink')))
      el.getBoundingClientRect = () => ({ left: 10, top: 600, width: 100, height: low - 600 });
  };
  /** How far down the drawing and the items come on the screen. */
  const lowest = () => {
    measure();
    fx.show.again();
    const [, y, by] = /, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(ui.stageBody.style.transform).map(Number);
    return [low, 70].map((at) => Math.round(y + at * by));
  };
  await fx.start();
  assert.equal(fx.show.slides.length, 1);
  const [ink, items] = lowest();
  assert.ok(ink <= 900 - 76, `${ink} is above the buttons`);
  // While the pen is down nothing moves away under it.
  inkController.toggleDrawMode(true);
  low = 1500;
  assert.equal(lowest()[1], items);
  inkController.toggleDrawMode(false);
  assert.ok(lowest()[0] <= 900 - 76);

  await fx.at('diary');
  await fx.press('present-split');
  await until(() => fx.show.slides.length === 2);
  assert.ok(lowest()[0] > 900, 'a part of the note is as large as it was');
});

test('with the pen down, going from a whole map to a part of it leaves the drawing of the whole behind', async (t) => {
  const fx = await withSlides(t);
  const ctx = fx.ws.inner();
  await fx.start();
  const [whole] = fx.show.slides;
  const part = { ...whole, focus: [whole.units[0]] };
  ctx.inkController.toggleDrawMode(true);
  const keys = [whole, part, whole].map((slide) => (showSlide(ctx, slide, { isCalm: true }), fx.show.slideInk.key));
  assert.deepEqual([keys[0] === keys[1], keys[0] === keys[2]], [false, true]);
});
