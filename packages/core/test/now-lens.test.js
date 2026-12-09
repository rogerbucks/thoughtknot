// The Now lens, the Lenses screen's home (editor spec §33, lenses_now_home): now-lens.ts. Overdue and soon-due notes,
// open questions and notes changed since the screen was last opened, most pressing first. Worked out from the index.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf } from '../src/vault-lenses/note-index.ts';
import { nowLens, nowReasons } from '../src/vault-lenses/now-lens.ts';

const NOW = new Date(2026, 11, 8, 9, 30).getTime(); // 8 Dec 2026, mid-morning, on this machine's clock
const LAST = new Date(2026, 11, 7, 18, 0).getTime();
const note = (path, props, changed = LAST - 1000) => factsOf(path, { props }, changed);

describe('the Now lens (lenses_now_home)', () => {
  // proves: lenses_now_home
  test('says why each note needs the person: overdue, due within a week, open, or changed since last time', () => {
    const ask = { now: NOW, lastOpened: LAST };
    assert.deepEqual(nowReasons(note('a.md', { due: '2026-12-07' }), ask), ['overdue']);
    assert.deepEqual(nowReasons(note('b.md', { due: '2026-12-08' }), ask), ['due-soon'], 'due today is soon');
    assert.deepEqual(nowReasons(note('c.md', { deadline: '2026-12-15' }), ask), ['due-soon']);
    assert.deepEqual(nowReasons(note('d.md', { due: '2026-12-16' }), ask), [], 'over a week ahead');
    assert.deepEqual(nowReasons(note('e.md', { status: 'Open' }), ask), ['open']);
    assert.deepEqual(nowReasons(note('f.md', {}, LAST + 1), ask), ['changed']);
    assert.deepEqual(nowReasons(note('f.md', {}, LAST + 1), { now: NOW, lastOpened: null }), [], 'the first time');
    assert.deepEqual(nowReasons(note('g.md', { due: 'soon', status: 'done' }), ask), [], 'no readable date');
  });

  // proves: lenses_now_home
  test('lists the most pressing first, leaves out what needs nothing, and the saved lenses', () => {
    const notes = [
      note('changed.md', {}, LAST + 5),
      note('open.md', { status: 'open' }),
      note('soon.md', { due: '2026-12-10' }),
      note('late.md', { due: '2026-12-01' }),
      note('later.md', { due: '2026-12-05' }),
      note('quiet.md', { status: 'done' }),
      note('Lenses/Mine.md', { thoughtknot: 'lens', status: 'open' }),
    ];
    const now = nowLens(notes, { now: NOW, lastOpened: LAST });
    assert.deepEqual(
      now.map((n) => [n.note.path, n.why]),
      [
        ['late.md', ['overdue']],
        ['later.md', ['overdue']],
        ['soon.md', ['due-soon']],
        ['open.md', ['open']],
        ['changed.md', ['changed']],
      ],
    );
    const filtered = nowLens(notes, {
      now: NOW,
      lastOpened: LAST,
      filters: { property: { key: 'status', value: 'open' } },
    });
    assert.deepEqual(
      filtered.map((n) => n.note.path),
      ['open.md'],
      'chips narrow the Now lens too',
    );
  });
});
