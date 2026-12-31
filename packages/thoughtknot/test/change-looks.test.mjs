// What a change did to the look (#3457): where things stand, their order, the layout and the timing, before and after.
import assert from 'node:assert/strict';
import test from 'node:test';
import { softDeletePlacement, updatePlacement } from '../src/core-repo-crud.mjs';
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
  box.append(...drawParts(doc, { parts: partsOf(v, 'two'), more: 0, uses: 3 }));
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
