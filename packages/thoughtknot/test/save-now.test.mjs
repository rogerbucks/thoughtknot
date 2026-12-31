// proves: ui_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSaveNow } from '../web/save-now.js';

test('a window says that it has saved only when it has', async () => {
  const told = [];
  let state = 'saving';
  let isKept = false;
  let finish = async () => {};
  const field = { blur: () => setTimeout(() => (state = 'saved'), 80) };
  const make = (activeElement) =>
    createSaveNow({
      doc: { activeElement },
      saving: { state: () => state, isKept: () => isKept },
      finish,
      tell: async (body) => told.push(body),
      by: 'one',
      waitMs: 700,
    });
  assert.equal(await make(field)({ id: 'a' }), true);
  assert.deepEqual(told, [{ id: 'a', by: 'one' }]);
  state = 'failed';
  assert.equal(await make(null)({ id: 'b' }), false);
  state = 'waiting';
  assert.equal(await make(null)({ id: 'c' }), false, 'it is nowhere but on the screen');
  isKept = true;
  assert.equal(await make(null)({ id: 'd' }), true, 'it comes back when the notes open again');
  finish = () => new Promise(() => {});
  assert.equal(await make(null)({ id: 'e' }), false, 'a recording is not stored yet');
  assert.deepEqual(
    told.map(({ id }) => id),
    ['a', 'd'],
  );
});
