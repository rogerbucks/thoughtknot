// Editor spec §77, unread_line_stays (decision D-13, semantic-layers review; the owner asked on 30 Nov 2026): a line a
// reader cannot read stays as typed and is shown as a problem, the rest of its block is still read, and the line never
// stops a note syncing. The Python engine's side is python/graph_spec/tests/test_unread_line_stays.py.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NOTE, TEXT, at, copyAll, devices } from '../packages/sync/test/helpers.js';

const N = createRequire(import.meta.url)('../packages/graph-spec/src/reader/notation.js');

describe('unread_line_stays', () => {
  // proves: unread_line_stays
  test('a line the notation reader cannot read gives its problem, and the lines after it still read', () => {
    const r = N.readNotation('// graph: hand · format 2\na -> {\n  b,\nc -> d');
    assert.deepEqual(r.problems, [{ line: 2, code: 'GN555' }]);
    assert.deepEqual(
      r.links.map((l) => `${l.from}>${l.to}`),
      ['c>d'],
    );
  });

  // proves: unread_line_stays
  test('an unreadable line stays as typed, shows as an error, and syncs to another device', async () => {
    const [desk, phone] = await devices('desktop', 'phone');
    await desk.notes.open(NOTE, TEXT);
    const price = at(TEXT, '10');
    assert.equal(await desk.notes.edit(NOTE, price, price + 2, '(((', 'Roger'), undefined, 'the edit is never refused');
    const typed = TEXT.replace('10', '(((');
    const read = desk.notes.read(NOTE);
    assert.equal(read.text, typed, 'the line stays as typed');
    assert.ok(
      read.reading.problems.some((p) => p.severity === 'error'),
      'and is shown as an error',
    );
    copyAll([desk, phone]);
    await phone.notes.open(NOTE, TEXT);
    await phone.notes.sync(NOTE);
    assert.equal(phone.notes.read(NOTE).text, typed, 'the note syncs with it');
  });
});
