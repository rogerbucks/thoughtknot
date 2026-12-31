// Requirements: #3532
// A sketch from the New note box shows on the page of its note and on its card, also one that was kept long ago.
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawSketch } from '../web/note-sketch.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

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
