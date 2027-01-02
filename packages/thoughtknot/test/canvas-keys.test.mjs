// Backspace in words must never delete what is still selected on the canvas (#3451).
import assert from 'node:assert/strict';
import test from 'node:test';
import { bindCanvasKeys } from '../web/canvas-keys.js';

test('the canvas takes no key from any place where words are typed, and changes nothing while it is hidden', () => {
  let press;
  const did = [];
  const on = { isShown: true };
  const win = { document: { querySelector: () => null }, addEventListener: (_type, fn) => (press = fn) };
  bindCanvasKeys(win, {
    isShown: () => on.isShown,
    tool: () => 'note',
    hasSelection: () => true,
    undo: () => did.push('undo'),
    redo: () => did.push('redo'),
    select: () => did.push('select'),
    deleteSelected: () => did.push('delete'),
  });
  const key = (name, target, more = {}) => {
    let kept = false;
    press({ key: name, target, ...more, preventDefault: () => (kept = true) });
    return kept;
  };
  const canvas = { tagName: 'BODY' };
  for (const target of [{ tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }]) {
    for (const name of ['Backspace', 'Delete', 'Escape']) assert.equal(key(name, target), false);
    assert.equal(key('z', target, { metaKey: true }), false);
  }
  assert.deepEqual(did, []);
  assert.equal(key('Backspace', canvas), true);
  key('z', canvas, { metaKey: true });
  key('Z', canvas, { ctrlKey: true, shiftKey: true });
  key('Escape', canvas);
  assert.deepEqual(did, ['delete', 'undo', 'redo', 'select']);
  key('y', canvas, { ctrlKey: true });
  assert.equal(did.at(-1), 'redo', 'Ctrl+Y is Redo here too (#3989)');
  on.isShown = false;
  assert.equal(key('Delete', canvas), false);
  assert.equal(key('z', canvas, { metaKey: true }), false, 'no Undo of what cannot be seen');
  assert.equal(did.length, 5);
});
