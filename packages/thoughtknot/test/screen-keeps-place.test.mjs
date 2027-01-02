// Parts of the notes screen that keep their place, and work that waits for its turn (#3990).
import assert from 'node:assert/strict';
import test from 'node:test';

import { afterDrops, free, hold, inTurn } from '../web/note-screen-hold.js';
import { keepToastClear } from '../web/toast-place.js';
import { showsFields } from '../web/note-fields-shown.js';
import { rootLook } from '../web/note-page.js';

const rest = () => new Promise((go) => setTimeout(go));

test('what is let go is saved one after the other, and never while something is held', async () => {
  const drawn = [];
  const said = [];
  const ctx = {
    local: { ink: { isOwed: false } },
    renderStage: () => drawn.push('drawn'),
    setStatus: (words) => said.push(words),
  };
  const done = [];
  const ends = [];
  const save = (name) => () => new Promise((go) => ends.push(() => go(done.push(name))));
  void inTurn(ctx, save('first'));
  void inTurn(ctx, save('second'));
  await rest();
  assert.equal(ends.length, 1);
  // The third one is picked up while the first one is being saved.
  hold(ctx);
  ctx.local.ink.isOwed = true;
  ends[0]();
  await rest();
  assert.deepEqual([done, ends.length], [['first'], 1]);
  const opened = [];
  afterDrops(ctx, () => opened.push('note'));
  await free(ctx);
  await rest();
  assert.equal(ends.length, 2);
  assert.ok(drawn.length > 0, 'it starts from what was saved');
  assert.deepEqual(opened, [], 'another note waits for what was let go');
  assert.match(said.join(), /Saving what you moved/);
  ends[1]();
  await rest();
  assert.deepEqual([done, opened], [['first', 'second'], ['note']]);
  afterDrops(ctx, () => opened.push('at once'));
  assert.equal(opened.at(-1), 'at once');
});

test('a drop starts from what was saved while it was in the hand, also when nothing is being saved any more', async () => {
  const order = [];
  const ctx = { local: { ink: { isOwed: false } } };
  ctx.renderStage = () => {
    ctx.local.ink.isOwed = false;
    order.push('drawn');
  };
  await inTurn(ctx, async () => void order.push('first'));
  hold(ctx);
  // The answer to the first save came in, and waits for the hand.
  ctx.local.ink.isOwed = true;
  await free(ctx, () => inTurn(ctx, async () => void order.push('second')));
  assert.deepEqual(order, ['first', 'drawn', 'second']);
});

test('the message with Undo stands at the foot, above the bars that are there', () => {
  const box = (left, top, width, height) => ({
    getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
  });
  const place = (bars) => {
    const hostEl = {
      classList: { contains: (name) => name === 'tk-note-screen' },
      querySelectorAll: () => bars,
      ...box(0, 0, 1000, 800),
    };
    const toast = { isConnected: true, style: {}, ...box(400, 700, 200, 40) };
    keepToastClear({ querySelectorAll: () => [] }, hostEl, toast);
    toast.isConnected = false;
    return toast.style.bottom;
  };
  assert.equal(place([]), '16px');
  assert.equal(place([box(0, 740, 1000, 60)]), '70px');
  assert.equal(place([box(0, 740, 1000, 60), box(450, 680, 100, 50)]), '130px');
  assert.equal(place([box(900, 740, 60, 60)]), '16px', 'a button beside it is no reason to move');
});

test('fields are hidden until the user shows them, and only a note is a sheet', (t) => {
  const was = globalThis.window;
  t.after(() => (was ? (globalThis.window = was) : delete globalThis.window));
  for (const [prefs, is] of [
    [undefined, false],
    [{}, false],
    [{ fields: true }, true],
  ]) {
    globalThis.window = { __TK_UI_PREFS__: { getPrefs: () => prefs } };
    assert.equal(showsFields(), is);
  }
  assert.match(rootLook({ id: 'a', role: 'container', kind: 'note' }), /is-sheet/);
  assert.doesNotMatch(rootLook({ id: 'all', _virtual: true }), /is-sheet/);
});
