// Requirements: container_layouts
// A new note on the whiteboard can be typed in from the first press, also while the whiteboard is drawn again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCardName } from '../web/card-name.js';
import { makeFakeDoc } from './fake-dom.mjs';

function start() {
  const doc = makeFakeDoc();
  const saved = [];
  const names = createCardName({ doc, save: (rec, name) => saved.push([rec.id, name]) });
  const cards = new Map();
  /** As the whiteboard does it: the old cards go, and new ones come. */
  const draw = (...ids) =>
    names.during(() => {
      for (const id of ids) {
        const title = doc.createElement('div');
        cards.set(id, title);
        names.place(id, title);
      }
    });
  const box = (id) => cards.get(id)?.children[0];
  const press = (id, key, more = {}) => {
    const ev = { key, ...more, preventDefault: () => (ev.isPrevented = true), stopPropagation: () => {} };
    box(id).dispatch('keydown', ev);
    return ev;
  };
  return { names, saved, draw, box, press };
}

test('the words and the box go to the new card when the whiteboard is drawn again', () => {
  const { names, saved, draw, box } = start();
  names.start({ id: 'a' });
  draw('a', 'b');
  const first = box('a');
  first.value = 'Late pe';
  draw('a', 'b');
  assert.ok(box('a') === first && first.value === 'Late pe' && !box('b'));
  assert.deepEqual(saved, [], 'drawing is not the end of it');
});

test('Enter, Escape and leaving it save the name, once', () => {
  for (const key of ['Enter', 'Escape', null]) {
    const { names, saved, draw, box, press } = start();
    names.start({ id: 'a' });
    draw('a');
    const field = box('a');
    field.value = ' Late peas ';
    assert.ok(!press('a', 'Enter', { isComposing: true }).isPrevented, 'this one chooses a letter');
    if (key) press('a', key);
    field.dispatch('blur', {});
    assert.deepEqual(saved, [['a', 'Late peas']]);
    assert.equal(names.of(), null);
  }
});

test('with nothing typed it says so, and a second new note ends the first', () => {
  const { names, saved, draw, box } = start();
  names.start({ id: 'a' });
  draw('a');
  box('a').value = 'First';
  names.start({ id: 'b' });
  draw('a', 'b');
  box('b').dispatch('blur', {});
  assert.deepEqual(saved, [
    ['a', 'First'],
    ['b', null],
  ]);
});

test('a name that could not be saved stands in its box again, and takes no cursor', () => {
  const { names, saved, draw, box, press } = start();
  names.start({ id: 'a' }, 'Late peas');
  let focused = 0;
  draw('a');
  const field = box('a');
  field.focus = () => (focused += 1);
  draw('a');
  assert.deepEqual([field.value, focused], ['Late peas', 0]);
  field.dispatch('focus', {});
  draw('a');
  assert.equal(focused, 1, 'once the user is in it, it stays that way');
  press('a', 'Enter');
  assert.deepEqual(saved, [['a', 'Late peas']]);
});
