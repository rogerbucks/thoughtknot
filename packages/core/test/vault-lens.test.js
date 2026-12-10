// A lens over the vault (editor spec §33, lenses_filter_chips and lenses_list_board): vault-lens.ts. It has filters
// and a sort, and shows a list or a board of the answer. Running one changes no note.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf } from '../src/vault-lenses/note-index.ts';
import {
  blankLens,
  boardColumns,
  filterChoices,
  meets,
  propertyKeys,
  runLens,
  sorted,
  withFilter,
} from '../src/vault-lenses/vault-lens.ts';

const NOTES = [
  factsOf('Work/Plan.md', { props: { status: 'open', due: '2026-12-01' }, tags: ['#project'] }, 30),
  factsOf('Work/Deep/Spec.md', { props: { status: 'Done' }, tags: ['#project', '#spec'] }, 20),
  factsOf('Home/Shop.md', { props: { status: 'open', due: '2026-11-20' } }, 10),
  factsOf('Idea.md', { props: { kind: 'idea' }, tags: ['#project'] }, 40),
  factsOf('Lenses/Mine.md', { props: { thoughtknot: 'lens', 'lens-tag': 'project' } }, 50),
];
const paths = (ns) => ns.map((n) => n.path);

describe('a lens’s filters (lenses_filter_chips)', () => {
  // proves: lenses_filter_chips
  test('a tag, a folder and one property’s value each narrow the notes, all of them together', () => {
    const lens = blankLens('Mine');
    assert.deepEqual(paths(runLens(NOTES, withFilter(lens, 'tag', 'project'))), [
      'Idea.md',
      'Work/Plan.md',
      'Work/Deep/Spec.md',
    ]);
    assert.deepEqual(paths(runLens(NOTES, withFilter(lens, 'folder', 'Work'))), ['Work/Plan.md', 'Work/Deep/Spec.md']);
    const done = withFilter(lens, 'property', { key: 'status', value: 'done' });
    assert.deepEqual(paths(runLens(NOTES, done)), ['Work/Deep/Spec.md'], 'case is ignored');
    const all = withFilter(withFilter(lens, 'tag', 'project'), 'property', { key: 'status', value: 'open' });
    assert.deepEqual(paths(runLens(NOTES, all)), ['Work/Plan.md']);
    assert.deepEqual(withFilter(all, 'tag', null).filters, { property: { key: 'status', value: 'open' } }, 'removed');
    assert.ok(!meets(NOTES[0], { folder: 'Wor' }), 'a folder is matched whole, never by its start');
  });

  // proves: lenses_filter_chips
  test('each chip offers what the notes hold, the most used first; a saved lens is never among the notes', () => {
    assert.deepEqual(filterChoices(NOTES, 'tag'), ['project', 'spec']);
    assert.deepEqual(filterChoices(NOTES, 'folder'), ['Home', 'Work', 'Work/Deep']);
    assert.deepEqual(filterChoices(NOTES, 'property', 'status'), ['open', 'Done']);
    assert.deepEqual(propertyKeys(NOTES), ['status', 'due', 'kind', 'lens-tag']);
    assert.ok(!paths(runLens(NOTES, blankLens('All'))).includes('Lenses/Mine.md'));
  });
});

describe('a list or a board of the same notes (lenses_list_board)', () => {
  // proves: lenses_list_board
  test('a list is sorted newest first, by name, or soonest due first', () => {
    assert.deepEqual(paths(sorted(NOTES.slice(0, 4), 'changed')), [
      'Idea.md',
      'Work/Plan.md',
      'Work/Deep/Spec.md',
      'Home/Shop.md',
    ]);
    assert.deepEqual(paths(sorted(NOTES.slice(0, 4), 'title')), [
      'Idea.md',
      'Work/Plan.md',
      'Home/Shop.md',
      'Work/Deep/Spec.md',
    ]);
    assert.deepEqual(paths(sorted(NOTES.slice(0, 4), 'due')).slice(0, 2), ['Home/Shop.md', 'Work/Plan.md']);
  });

  // proves: lenses_list_board
  test('a board groups the same notes by a chosen property, in the order met, those with none last', () => {
    const notes = runLens(NOTES, blankLens('All'));
    const columns = boardColumns(notes, 'status');
    assert.deepEqual(
      columns.map((c) => [c.value, paths(c.notes)]),
      [
        ['open', ['Work/Plan.md', 'Home/Shop.md']],
        ['Done', ['Work/Deep/Spec.md']],
        ['', ['Idea.md']],
      ],
    );
    assert.equal(columns.flatMap((c) => c.notes).length, notes.length, 'the same notes as the list, each once');
    assert.deepEqual(
      boardColumns(notes, 'kind').map((c) => c.value),
      ['idea', ''],
    );
  });
});
