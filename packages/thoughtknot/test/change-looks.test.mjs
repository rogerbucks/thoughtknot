// What a change did to the look (#3457): where things stand, their order, the layout and the timing, before and after.
import assert from 'node:assert/strict';
import test from 'node:test';
import { softDeletePlacement, updatePlacement, updateViewOverride } from '../src/core-repo-crud.mjs';
import { createViewOverrideRecord } from '../src/core-repo-entities.mjs';
import { createField } from '../src/core-repo-fields.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { changeTimelineCues, createTimelineCue, deleteTimelineCue } from '../src/core-repo-timeline-cues.mjs';
import { createTimelineTrack } from '../src/core-repo-timelines.mjs';
import { drawParts } from '../web/note-history.js';
import { ME, openVault, user } from './baseline-vault.mjs';
import { makeFakeDoc } from './fake-dom.mjs';

const partsOf = (v, step) => listHistory(v.db, {}).changes.find((one) => one.step === step)?.parts;
const step = (txId) => ({ ...ME, txId });
function garden(t) {
  const v = openVault(t);
  for (const id of ['map', 'rose', 'fern', 'pond']) v.add(id);
  ['rose', 'fern', 'pond'].forEach((id, i) => v.put('map', id, i + 1));
  const move = (txId, id, patch) =>
    user(() => {
      const { rev } = v.db.db.prepare('SELECT rev FROM placements WHERE id = ?').get(`p-map-${id}`);
      updatePlacement(v.db, `p-map-${id}`, rev, patch, step(txId));
    });
  return { v, move };
}

test('a move says where from and where to, as it was then, also after later moves', (t) => {
  const { v, move } = garden(t);
  move('first', 'rose', { x: 10, y: 20, w: 200, h: 100 });
  move('still', 'fern', { x: 500, y: 20 });
  move('both', 'rose', { x: 300 });
  move('both', 'pond', { x: 0, y: 400 });
  move('late', 'rose', { x: 900, w: 50 });
  move('late', 'fern', { x: 800 });
  const [part, ...others] = partsOf(v, 'both');
  assert.deepEqual([part.name, part.title, part.isLook, others], ['Places', 'map', true, []]);
  assert.deepEqual(part.look, {
    kind: 'places',
    moves: [
      { title: 'rose', was: { x: 10, y: 20, w: 200, h: 100 }, now: { x: 300, y: 20, w: 200, h: 100 } },
      { title: 'pond', was: null, now: { x: 0, y: 400, w: null, h: null } },
    ],
    others: [],
    still: [{ title: 'fern', x: 500, y: 20, w: null, h: null }],
    more: 0,
  });
});

test('an order says the place in the list, and other settings say their values', (t) => {
  const { v, move } = garden(t);
  move('up', 'pond', { order_idx: 0.5 });
  move('same', 'pond', { order_idx: 0.7 });
  move('wide', 'rose', { col_span: 2, w: 300 });
  assert.deepEqual(partsOf(v, 'up')[0].look, {
    kind: 'order',
    moves: [{ title: 'pond', was: 3, now: 1 }],
    count: 3,
    more: 0,
  });
  const said = (parts) => {
    const box = makeFakeDoc().createElement('div');
    box.append(...drawParts({ doc: makeFakeDoc() }, { parts, more: 0 }));
    const words = (el) => [el.textContent, ...(el.children ?? []).map(words)].filter(Boolean).join(' ');
    return words(box);
  };
  assert.match(said(partsOf(v, 'up')), /pond: place 1 of 3, was place 3/);
  // What once stood on a canvas keeps its place there, also in a list.
  move('there', 'fern', { x: 5, y: 5 });
  move('first', 'fern', { order_idx: 0.1 });
  assert.deepEqual(partsOf(v, 'first')[0].look.moves, [{ title: 'fern', was: 3, now: 1 }]);
  assert.deepEqual(
    partsOf(v, 'same').map((one) => [one.name, one.look]),
    [['Layout', undefined]],
    'the same order says only that the look changed',
  );
  assert.deepEqual(
    partsOf(v, 'wide').map(({ name, title, was, now }) => [name, title, was, now]),
    [
      ['Size', 'rose', '', '300 × auto'],
      ['Columns wide', 'rose', '1', '2'],
    ],
  );
});

test('a layout goes by its name, and what only looks different comes last in the review', async (t) => {
  const { v } = garden(t);
  v.tick('map');
  await v.ask('PATCH', '/nodes/map', { expected_rev: v.repo.getNode('map').rev, patch: { default_layout: 'board' } });
  await v.change('map', { title: 'Garden map' });
  const { changes } = listReview(v.db);
  assert.deepEqual(
    changes.map((one) => [one.is_small, one.parts[0].look]),
    [
      [false, undefined],
      [true, { kind: 'layout', was: null, now: 'board' }],
    ],
  );
});

test('a movement says when it ran before and after, also when it is new or gone', (t) => {
  const { v } = garden(t);
  const cue = (at, look) => ({
    at_ms: at,
    duration_ms: 500,
    props_json: { ...look, fx: { v: 1, id: 'f', name: 'slide' } },
  });
  const [a, b] = user(() => {
    const { id } = createTimelineTrack(v.db, { container_id: 'map', name: 'Show' }, step('track'));
    const given = { track_id: id, target_node_id: 'rose' };
    const one = createTimelineCue(v.db, { ...given, ...cue(0, { opacity: 0 }) }, step('new'));
    return [one, createTimelineCue(v.db, { ...given, ...cue(1000, { opacity: 1 }) }, step('more'))];
  });
  user(() => {
    changeTimelineCues(v.db, { update: [{ id: b.id, expected_rev: 1, patch: { at_ms: 4000 } }] }, step('later'));
    deleteTimelineCue(v.db, a.id, step('less'));
    deleteTimelineCue(v.db, b.id, step('gone'));
  });
  const span = (id) => {
    const [{ was, now }] = partsOf(v, id)[0].look.items;
    return [was, now].map((one) => one && [one.name, one.at, one.end]);
  };
  assert.deepEqual(partsOf(v, 'track')[0].now, 'Show');
  assert.equal(partsOf(v, 'new')[0].look.items[0].play, null, 'it is not in the note any more');
  assert.deepEqual(span('new'), [null, ['slide', 0, 500]]);
  assert.deepEqual(
    span('later'),
    [
      ['slide', 0, 1500],
      ['slide', 0, 4500],
    ],
    'an effect is all of its rows, also those that stayed',
  );
  assert.deepEqual(span('gone'), [['slide', 4000, 4500], null]);
  const drawn = (id) => {
    const doc = makeFakeDoc();
    const { createElement } = doc;
    doc.createElement = (tag) => {
      const el = createElement(tag);
      el.style.setProperty = (name, value) => (el.style[name] = value);
      return el;
    };
    const words = (el) => [el.textContent, ...(el.children ?? []).map(words)].filter(Boolean).join(' ');
    return drawParts({ doc }, { parts: partsOf(v, id), more: 0 })
      .map(words)
      .join(' ');
  };
  assert.match(drawn('new'), /Before: Not there.*After: .*0:00.* to /);
  assert.match(drawn('gone'), /Before: .*0:04.* to .*After: Not there/);
});

test('a movement can be played only while its item is still in the note, and when it takes time', (t) => {
  const { v } = garden(t);
  user(() => {
    const { id } = createTimelineTrack(v.db, { container_id: 'map', name: 'Show' }, step('track'));
    const make = (name, more) => {
      const props_json = { opacity: 1, fx: { v: 1, id: name, name: 'appear' } };
      createTimelineCue(v.db, { track_id: id, target_node_id: 'rose', at_ms: 0, props_json, ...more }, step(name));
    };
    make('slow', { duration_ms: 500 });
    make('now', { duration_ms: 0 });
  });
  const playOf = (name) => partsOf(v, name)[0].look.items[0].play;
  assert.deepEqual([playOf('slow'), playOf('now')], [{ note: 'map', see: 'rose' }, null]);
  v.db.db.prepare("UPDATE placements SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE child_id = 'rose'").run();
  assert.equal(playOf('slow'), null);
  v.db.db.prepare("UPDATE nodes SET kind = 'topics' WHERE id = 'map'").run();
  assert.deepEqual(playOf('slow'), { note: 'map', see: 'rose' }, 'the page of a topic lists what is in no note');
  const canPlay = () => playOf('slow') !== null;
  const set = (sql) => v.db.db.exec(sql);
  set("UPDATE nodes SET topic = 'default' WHERE id = 'rose'");
  assert.ok(canPlay(), 'one with no topic is on the page of each');
  set("UPDATE nodes SET topic = 'kitchen' WHERE id = 'rose'");
  assert.equal(canPlay(), false, 'one of another topic is not');
  set("UPDATE nodes SET topic = 'garden' WHERE id = 'rose'");
  v.add('shed');
  v.put('shed', 'rose');
  assert.equal(canPlay(), false, 'it is in a note of this topic now');
  set("UPDATE nodes SET topic = 'kitchen' WHERE id = 'shed'");
  assert.ok(canPlay(), 'a note of another topic does not count');
  set("UPDATE nodes SET topic = 'garden', kind = 'grouping' WHERE id = 'shed'");
  assert.ok(canPlay(), 'nor does a group');
});

test('the old place counts the items that were there then', (t) => {
  const { v, move } = garden(t);
  for (const id of ['oak', 'elm']) v.add(id);
  ['oak', 'elm'].forEach((id, i) => v.put('map', id, i + 4));
  // From rose, fern, pond, oak, elm to fern, elm, pond, oak.
  user(() => softDeletePlacement(v.db, 'p-map-rose', step('both')));
  move('both', 'elm', { order_idx: 2.5 });
  const { look } = partsOf(v, 'both').find((one) => one.name === 'Order');
  assert.deepEqual([look.moves, look.count], [[{ title: 'elm', was: 5, now: 2 }], 4]);
});

/** The settings of a note, as the screen saves them. */
function settings(v) {
  let row = null;
  return (txId, deltas) =>
    user(() => {
      const at = { target_container_id: 'map', owner_id: 'app:options', persistence: 'saved' };
      const deltas_json = JSON.stringify({ v: 1, ...deltas });
      row = row
        ? updateViewOverride(v.db, row.id, row.rev, { deltas_json }, step(txId))
        : createViewOverrideRecord(v.db, { ...at, deltas_json }, step(txId));
    });
}
const read = (parts) => parts.map(({ name, was, now }) => [name, was, now]).filter(([, was, now]) => was || now);

test('settings of a note say the names of fields and choices, never what the app keeps', (t) => {
  const { v } = garden(t);
  const [cost, state] = ['Cost', 'State'].map((name) => user(() => createField(v.db, { name, kind: 'text' }, ME)));
  const save = settings(v);
  const first = { columns: [cost.id, 'checked'], widths: { [cost.id]: 240 }, sort: [{ field: cost.id, down: true }] };
  save('first', first);
  save('next', {
    ...{ columns: [state.id, cost.id], widths: { [cost.id]: 300 }, sort: [{ field: state.id, part: 'x' }] },
    ...{ theme: 'chalk', roles: { 'head.color': 'pink', 'box.fill': 'hatch', 'box.later': 7 }, space: 1.5 },
    ...{ zoom: { wide: 2 }, known: { [state.id]: ['c1'] }, 'later-thing': { id: 'x-1' } },
  });
  assert.deepEqual(read(partsOf(v, 'first')), [
    ['Columns', '', 'Cost, Checked'],
    ['Width of Cost', '', '240'],
    ['Sorted by', '', 'Cost, last first'],
  ]);
  assert.deepEqual(read(partsOf(v, 'next')), [
    ['Columns', 'Cost, Checked', 'State, Cost'],
    ['Width of Cost', '240', '300'],
    ['Sorted by', 'Cost, last first', 'State'],
    ['Theme', '', 'Chalkboard'],
    ['Headings: Colour', '', 'Pink'],
    ['Boxes: Fill', '', 'Hatch'],
    ['Space between items', '', '150%'],
  ]);
  assert.doesNotMatch(JSON.stringify([partsOf(v, 'first'), partsOf(v, 'next')]), /field-|later|x-1|"v"/);
  const doc = makeFakeDoc();
  const box = doc.createElement('div');
  box.append(...drawParts({ doc }, { parts: partsOf(v, 'next'), more: 0 }));
  assert.deepEqual(
    box.querySelectorAll('.tk-look-dot').map((dot) => dot.dataset.color),
    ['pink'],
  );
  save('zoomed', { zoom: { wide: 1 } });
  save('again', { zoom: { wide: 3 } });
  assert.deepEqual(read(partsOf(v, 'again')), []);
  assert.equal(partsOf(v, 'again').length, 1, 'then it says only that the look changed');
});

test('in columns the place and the column are the ones on the screen', async (t) => {
  const { v, move } = garden(t);
  v.add('oak');
  v.put('map', 'oak', 9);
  move('col', 'rose', { col: 1 });
  assert.deepEqual(read(partsOf(v, 'col')), [], 'a list has no columns to see');
  await v.ask('PATCH', '/nodes/map', { expected_rev: v.repo.getNode('map').rev, patch: { default_layout: 'columns' } });
  move('order', 'oak', { order_idx: 2.5 });
  assert.deepEqual(
    partsOf(v, 'order').map(({ name, look }) => [name, look.moves, look.count]),
    [['Order in column 1', [{ title: 'oak', was: 3, now: 2 }], 3]],
  );
  move('over', 'fern', { col: 1 });
  assert.deepEqual(read(partsOf(v, 'over')), [['Column', '1', '2']]);
});

test('every item that moved is on the picture, also past the ones with a number', (t) => {
  const { v, move } = garden(t);
  const ids = Array.from({ length: 14 }, (_, i) => `bed-${i}`);
  ids.forEach((id, i) => (v.add(id), v.put('map', id, i + 9), move('all', id, { x: i * 10, y: 0 })));
  const { look } = partsOf(v, 'all').find((one) => one.name === 'Places');
  assert.deepEqual([look.moves.length, look.others.length, look.more, look.still], [12, 2, 2, []]);
});

test('a change to a look says in how many places the note is shown', async (t) => {
  const { v } = garden(t);
  v.add('book');
  v.put('book', 'rose');
  const patch = { default_layout: 'board' };
  await v.ask('PATCH', '/nodes/rose', { expected_rev: v.repo.getNode('rose').rev, patch });
  assert.equal(listHistory(v.db, {}).changes[0].uses, 2);
  const both = (id) => v.repo.updateNode(id, v.repo.getNode(id).rev, { default_layout: 'table' }, step('both'));
  user(() => ['rose', 'fern'].forEach(both));
  assert.equal(listHistory(v.db, {}).changes[0].uses, undefined, 'one number would be true of neither');
});

test('the picture shows after, before, or the change with a line from the old place', (t) => {
  const { v, move } = garden(t);
  move('one', 'rose', { x: 10, y: 20 });
  move('one', 'fern', { x: 500, y: 20 });
  move('two', 'rose', { x: 10, y: 300, w: 400, h: 300 });
  move('two', 'fern', { x: 100, y: 20 });
  const doc = makeFakeDoc();
  const { createElement } = doc;
  doc.createElement = (tag) => {
    const el = createElement(tag);
    el.style.setProperty = (name, value) => (el.style[name] = value);
    return el;
  };
  const box = doc.createElement('div');
  box.append(...drawParts({ doc }, { parts: partsOf(v, 'two'), more: 0, uses: 3 }));
  const words = (el) => [el.textContent, ...(el.children ?? []).map(words)].filter(Boolean).join(' ');
  const all = (cls) => box.querySelectorAll(`.${cls}`);
  const key = (k) => box.querySelectorAll('.tk-nb').find((one) => one.dataset.k === k);
  assert.match(words(box), /1\. rose: moved down, now bigger/);
  assert.match(words(box), /2\. fern: moved left/);
  assert.match(words(box), /shown in 3 places/);
  const seen = () => [all('is-moved').length, all('is-old').length, all('tk-look-line').length];
  assert.deepEqual(seen(), [2, 1, 1]);
  key('look-before').onclick();
  assert.deepEqual([...seen(), key('look-before').getAttribute('aria-pressed')], [2, 0, 0, 'true']);
  key('look-move-1').onclick();
  assert.deepEqual([...seen(), key('look-changes').getAttribute('aria-pressed')], [2, 1, 1, 'true']);
  assert.match(words(all('is-chosen')[0]), /fern/);
});
