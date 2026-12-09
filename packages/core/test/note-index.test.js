// What the Lenses screen knows of each note (editor spec §33, lenses_index_metadata): note-index.ts. A note's
// properties, tags, links, folder and change time are kept by path, and changed one note at a time.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { NoteIndex, factsOf, folderOf, titleOf } from '../src/vault-lenses/note-index.ts';

describe('a note’s facts (lenses_index_metadata)', () => {
  // proves: lenses_index_metadata
  test('come from the cache: properties, tags in the text and the properties, links, folder and name', () => {
    const facts = factsOf(
      'Work/Plans/Trip.md',
      { props: { status: 'open', tags: ['Travel', 'work'] }, tags: ['#trip', '#Work'], links: ['Paris'] },
      42,
    );
    assert.deepEqual(facts, {
      path: 'Work/Plans/Trip.md',
      folder: 'Work/Plans',
      title: 'Trip',
      tags: ['trip', 'work', 'travel'],
      props: { status: 'open', tags: ['Travel', 'work'] },
      links: ['Paris'],
      changed: 42,
    });
    assert.equal(folderOf('Top.md'), '');
    assert.equal(titleOf('a/b/Notes.v2.md'), 'Notes.v2');
    assert.deepEqual(factsOf('x.md', { props: { tags: 'a, b' } }, 0).tags, ['a', 'b'], 'tags written as text');
    assert.deepEqual(factsOf('x.md', { props: null }, 0).props, {}, 'a note with no properties');
  });

  // proves: lenses_index_metadata
  test('are kept one note at a time: put, changed, moved and dropped, each counted as a change', () => {
    const index = new NoteIndex();
    index.put(factsOf('a.md', {}, 1));
    index.put(factsOf('b.md', {}, 1));
    const v = index.version;
    index.put(factsOf('a.md', { props: { status: 'done' } }, 2));
    assert.equal(index.get('a.md').props.status, 'done');
    index.move('b.md', factsOf('Archive/b.md', {}, 3));
    assert.deepEqual(
      index
        .all()
        .map((n) => n.path)
        .sort(),
      ['Archive/b.md', 'a.md'],
    );
    index.drop('a.md');
    index.drop('gone.md');
    assert.equal(index.size, 1);
    assert.equal(index.version, v + 3, 'a drop of a note not held is no change');
  });

  // proves: lenses_index_metadata
  test('holds a big vault: twenty thousand notes put, and a change to one note replaces that note alone', () => {
    const index = new NoteIndex();
    for (let i = 0; i < 20_000; i++)
      index.put(factsOf(`F${i % 50}/n${i}.md`, { props: { status: i % 3 ? 'open' : 'done' }, tags: ['#t'] }, i));
    const before = index.version;
    index.put(factsOf('F1/n1.md', { props: { status: 'done' } }, 99));
    assert.equal(index.version, before + 1, 'one change, counted once');
    assert.equal(index.get('F1/n1.md').changed, 99);
    assert.equal(index.get('F2/n2.md').changed, 2, 'the others as they were');
    assert.equal(index.size, 20_000);
  });
});
