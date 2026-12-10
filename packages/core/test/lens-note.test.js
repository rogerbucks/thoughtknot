// A lens saved as a small Markdown note (editor spec §33, lenses_saved_note): lens-note.ts. Its properties hold the
// filters, the view and the sort, so it syncs and can be linked, and it reads back as the same lens.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lensFileName, lensFromProps, lensNoteText, lensPath } from '../src/vault-lenses/lens-note.ts';

/** Front matter read as a plain YAML reader reads simple lines: `key: value`, quotes left on. */
const propsOf = (text) =>
  Object.fromEntries(
    /^---\n([\s\S]*?)\n---/
      .exec(text)[1]
      .split('\n')
      .map((l) => /^([\w-]+):\s*(.*)$/.exec(l))
      .map((m) => [m[1], m[2]]),
  );

describe('a saved lens (lenses_saved_note)', () => {
  const LENS = {
    name: 'Open work',
    filters: { tag: 'project', folder: 'Work', property: { key: 'status', value: 'in review: now' } },
    view: 'board',
    groupBy: 'status',
    sort: 'due',
  };

  // proves: lenses_saved_note
  test('is a small note whose properties hold its filters, view and sort, and which reads back the same', () => {
    const text = lensNoteText(LENS, 'A lens.');
    assert.match(text, /^---\nthoughtknot: lens\nlens-view: board\nlens-group-by: status\nlens-sort: due\n/);
    assert.match(text, /\nlens-value: "in review: now"\n---\n\nA lens.\n$/, 'a value YAML would misread is quoted');
    assert.deepEqual(lensFromProps('Open work', propsOf(text)), LENS);
    assert.equal(lensPath('Open/work: now?'), 'Lenses/Open work now.md');
    assert.equal(lensFileName('///'), 'Lens');
  });

  // proves: lenses_saved_note
  test('a note that is not a lens is none, and an odd value falls back to the lens’s own default', () => {
    assert.equal(lensFromProps('x', { status: 'open' }), null);
    assert.equal(lensFromProps('x', null), null);
    assert.deepEqual(lensFromProps('Odd', { thoughtknot: 'lens', 'lens-view': 'table', 'lens-sort': 3 }), {
      name: 'Odd',
      filters: {},
      view: 'list',
      groupBy: 'status',
      sort: 'changed',
    });
    const numbers = lensFromProps('N', { thoughtknot: 'lens', 'lens-property': 'size', 'lens-value': 3 });
    assert.deepEqual(numbers.filters, { property: { key: 'size', value: '3' } }, 'a number read back as its word');
  });
});
