// The five layers (editor spec §40, five_layer_stack), as reworded on 30 Nov 2026 (D-13). The engine reads and checks
// the statements of a note. It shows each line it cannot read as a problem. It never refuses that line, and never
// stops it replicating. Here two devices each type one, and each device has both lines after a sync.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE, TEXT, at, copyAll, devices } from './helpers.js';

const unread = (text) => text.split('\n').filter((l) => l.includes('((('));

describe('five_layer_stack', () => {
  // proves: five_layer_stack
  test('the engine shows an unreadable line as a problem, never refusing it or stopping it replicating', async () => {
    const [desk, phone] = await devices('desktop', 'phone');
    await desk.notes.open(NOTE, TEXT);
    copyAll([desk, phone]);
    await phone.notes.open(NOTE);
    const price = at(TEXT, 'price: 10');
    assert.equal(await desk.notes.edit(NOTE, price, price, '(((\n', 'Roger'), undefined, 'the desktop is not refused');
    const name = at(TEXT, "(w:Product {name: 'Widget'");
    assert.equal(await phone.notes.edit(NOTE, name, name, '(((\n', 'Claude'), undefined, 'the phone is not refused');
    for (const d of [desk, phone]) {
      const errors = d.notes.read(NOTE).reading.problems.filter((p) => p.severity === 'error');
      assert.ok(errors.length, `${d.name} shows the line as a problem`);
    }
    copyAll([desk, phone]);
    await desk.notes.sync(NOTE);
    await phone.notes.sync(NOTE);
    const lines = [desk, phone].map((d) => unread(d.notes.read(NOTE).text).length);
    assert.deepEqual(lines, [2, 2], 'each device has both unreadable lines');
    assert.equal(desk.notes.read(NOTE).text, phone.notes.read(NOTE).text, 'and the same note');
  });
});
