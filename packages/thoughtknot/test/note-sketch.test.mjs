// Requirements: #3532
// A sketch from the New note box shows on the page of its note and on its card, also one that was kept long ago.
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawSketch } from '../web/note-sketch.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = () => new Promise((resolve) => setTimeout(resolve, 60));

/** On a wide pad a line can start left of what a narrow pad shows. */
const WIDE = [
  [-70, 10],
  [20, 40],
  [430, 90],
];

test('a sketch is as large as its lines, and what can’t be read is left out', () => {
  const doc = makeFakeDoc();
  const svg = drawSketch(doc, { content_json: { ink_strokes: [WIDE, [[1, 2]], [['a', 1], [2, 3]], null, 'x'] } }); // prettier-ignore
  assert.equal(svg.getAttribute('viewBox'), '-74 6 508 88');
  assert.deepEqual([svg.getAttribute('width'), svg.getAttribute('aria-label')], ['508', 'Sketch']);
  assert.deepEqual(
    svg.children.map((el) => el.getAttribute('points')),
    ['-70,10 20,40 430,90'],
  );
  for (const none of [undefined, [], [[[1, 1]]], {}, 'x'])
    assert.equal(drawSketch(doc, { content_json: JSON.stringify({ ink_strokes: none }) }), null);
  assert.equal(drawSketch(doc, { content_json: '{' }), null);
});

test('it shows on the open note and on its card, with and without words', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const sketches = () => fx.all().filter((el) => el.getAttribute?.('class') === 'tk-mm-sketch');
  const make = (id, more) =>
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json: { ink_strokes: [WIDE], ...more } }); // prettier-ignore
  make('alone', { note: '', blocks: [] });
  make('worded', { note: 'By the gate', blocks: [{ type: 'rich_text', text: 'By the gate' }] });
  for (const id of ['alone', 'worded']) fx.repo.createPlacement({ parent_id: 'garden', child_id: id, order_idx: 9 });
  // What the box itself saves is of this kind.
  fx.db.db.prepare("UPDATE nodes SET kind = 'items' WHERE id = 'worded'").run();
  await fx.ws.load();
  assert.equal(sketches().length, 2, 'on both cards');
  for (const id of ['alone', 'worded']) {
    fx.ws.inner().openNote(id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(sketches().length, 1, id);
  }
});

test('it becomes a drawing where it is, in one step, and Undo makes it a sketch again', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const blocks = [{ type: 'rich_text', text: 'By the gate' }];
  fx.repo.createNode({ id: 'one', role: 'element', kind: 'note', title: 'One', topic: 'garden', content_json: { note: 'By the gate', blocks, ink_strokes: [WIDE, [[1, 2], [3, 4]]] } }); // prettier-ignore
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'one', order_idx: 9 });
  await fx.ws.load();
  assert.equal(fx.byKey('sketch-edit'), undefined, 'not on a card');
  fx.ws.inner().openNote('one');
  await rest();
  const content = () =>
    JSON.parse(fx.db.db.prepare("SELECT content_json FROM nodes WHERE id = 'one'").get().content_json);
  const was = content();
  await fx.press('more');
  await fx.press('more-ink-all');
  assert.equal(fx.byKey('sketch-edit'), undefined, 'not while drawings are hidden');
  await fx.press('more-ink-all');
  // The button is under the sketch, and its row is part of the room that is kept.
  fx.byKey('sketch-edit').getBoundingClientRect = () => ({ left: 10, top: 80, width: 100, height: 44 });
  await fx.press('sketch-edit');
  await rest();
  const { ink_strokes: _lines, ...words } = was;
  const { sketch_room: room, ...now } = content();
  assert.deepEqual(now, words);
  assert.equal(room, 104);
  const drawing = fx.ws.inner().local.ink.picked;
  const lines = fx.db.db.prepare('SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL').all(drawing);
  assert.equal(lines.length, 2);
  assert.ok(
    fx.all().some((el) => el.classList.contains('tk-mm-sketch-room')),
    'nothing moves under it',
  );
  // A second one, from another window, is refused as a whole.
  const count = () => fx.db.db.prepare("SELECT count(*) AS n FROM nodes WHERE kind = 'ink'").get().n;
  const [before, { rev }] = [count(), fx.repo.getNode('one')];
  const again = { target_id: 'one', strokes: [{ points: [[0, 0], [1, 1]] }], sketch: { expected_rev: rev, room: 5 } }; // prettier-ignore
  await assert.rejects(fx.api('/api/core/research/ink/annotate', { method: 'POST', body: again }), /already/);
  assert.equal(count(), before);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(content(), was);
  assert.ok(fx.byKey('sketch-edit'));
});
