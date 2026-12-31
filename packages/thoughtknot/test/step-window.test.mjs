// The window that shows a job in steps, while it works (#3589, #3590).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createStepWindow } from '../web/step-window.js';
import { makeFakeDoc } from './fake-dom.mjs';

test('the number of the work is drawn a few times a second, and the last one always shows', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const doc = makeFakeDoc();
  const make = doc.createElement;
  doc.body = make('body');
  doc.createElement = (tag) =>
    Object.assign(make(tag), {
      showModal() {
        this.open = true;
      },
      replaceChildren(...parts) {
        this.children = [];
        this.append(...parts);
      },
    });
  const win = createStepWindow({ doc, title: 'Work', close: 'Close', onOpen: () => {} });
  win.open();
  const drawn = [];
  const words = ({ at, of }) => (drawn.push(at), `${at} of ${of}`);
  const update = win.showWork({ label: 'Work', words });
  for (let at = 1; at <= 1000; at += 1) {
    update({ at, of: 1000 });
    t.mock.timers.tick(1);
  }
  t.mock.timers.tick(200);
  assert.deepEqual([drawn[0], drawn.at(-1)], [1, 1000]);
  assert.ok(drawn.length <= 7, `drawn ${drawn.length} times in a second`);

  // What waits is not drawn over the next step.
  update({ at: 1, of: 2 });
  update({ at: 2, of: 2 });
  const count = drawn.length;
  win.show(win.text('Done'));
  t.mock.timers.tick(1000);
  assert.equal(drawn.length, count);
});
