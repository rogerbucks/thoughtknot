// proves: several_assistants
// Two changes of the same thing are put together, and where they clash both versions are there (#3521).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeChanges } from '../src/merge-changes.mjs';

const merge = (...three) => {
  const { merged, clashes } = mergeChanges(...three);
  return [merged, clashes.map(({ path, stands, other }) => [path.join('/'), stands, other])];
};

test('changes to different parts are all kept', () => {
  assert.deepEqual(merge({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3, c: 4 }), [{ a: 2, b: 3, c: 4 }, []]);
  assert.deepEqual(merge({ a: 1, b: 1 }, { a: 1 }, { a: 5, b: 1 }), [{ a: 5 }, []], 'one took a part out');
});

test('changes to different paragraphs are all kept, also when both add one at the end', () => {
  const was = 'One.\n\nTwo.\n\nThree.';
  assert.deepEqual(merge(was, 'One!\n\nTwo.\n\nThree.', 'One.\n\nTwo.\n\nThree?'), ['One!\n\nTwo.\n\nThree?', []]);
  assert.deepEqual(merge('One.', 'One.\nTheirs.', 'One.\nMine.'), ['One.\nTheirs.\nMine.', []]);
  assert.deepEqual(merge('', 'Theirs.', 'Mine.')[1].length, 1, 'an empty note that both fill in');
});

test('the same words changed twice: what is saved stays, and the other version is handed back', () => {
  const got = merge({ note: 'One.\nTwo.' }, { note: 'One.\nTheirs.' }, { note: 'One.\nMine.' });
  assert.deepEqual(got, [{ note: 'One.\nTheirs.' }, [['note', 'Theirs.', 'Mine.']]]);
  assert.deepEqual(merge({ a: 1 }, { a: 2 }, { a: 3 }), [{ a: 2 }, [['a', 2, 3]]]);
  assert.deepEqual(merge({ a: 1 }, {}, { a: 3 }), [{}, [['a', null, 3]]], 'one took it out and the other changed it');
});

test('the same change made twice is one change', () => {
  assert.deepEqual(merge('One.', 'Two.', 'Two.'), ['Two.', []]);
  assert.deepEqual(merge({ a: 1 }, { b: 2, a: 5 }, { a: 5 }), [{ a: 5, b: 2 }, []]);
});

test('lists are put together piece by piece, down to the cells of a table', () => {
  assert.deepEqual(merge([1, 2, 3], [1, 2, 3, 4], [0, 1, 2, 3]), [[0, 1, 2, 3, 4], []]);
  assert.deepEqual(merge([1, 2, 3], [1, 3], [1, 2, 9]), [[1, 3], [['', [3], [2, 9]]]]);
  const table = (...cells) => ({ blocks: [{ type: 'table', rows: [cells] }] });
  assert.deepEqual(merge(table('a', 'b'), table('A', 'b'), table('a', 'B')), [table('A', 'B'), []]);
  assert.deepEqual(merge(table('a', 'b'), table('A', 'b'), table('x', 'b')), [
    table('A', 'b'),
    [['blocks/0/rows/0/0', 'A', 'x']],
  ]);
});

test('a text that is too long to compare is never replaced', () => {
  const long = (sign) => Array.from({ length: 3000 }, (_, i) => `${sign}${i}`).join('\n');
  const [merged, clashes] = merge(long('a'), long('b'), long('c'));
  assert.equal(merged, long('b'));
  assert.equal(clashes[0][2], long('c'));
});

test('what both added in one place, or moved, is there once', () => {
  assert.deepEqual(merge('One.', 'One.\nMulch.', 'One.\nMulch.\nTie up.'), ['One.\nMulch.\nTie up.', []]);
  assert.deepEqual(merge(['x'], ['x', 'red'], ['x', 'red', 'big']), [['x', 'red', 'big'], []]);
  const tags = (...of) => ({ tags: of });
  assert.deepEqual(merge(tags('x'), tags('x', 'red', 'old'), tags('x', 'big', 'red')), [
    tags('x', 'red', 'old', 'big'),
    [],
  ]);
  const [moved] = merge('A.\nB.\nC.\nD.', 'B.\nA.\nC.\nD.', 'B.\nC.\nD.\nA.');
  assert.deepEqual(moved.split('\n').toSorted(), ['A.', 'B.', 'C.', 'D.']);
});

test('the same words that two writers put in places of their own are all kept', () => {
  assert.deepEqual(merge(['no', 'maybe'], ['yes', 'maybe'], ['no', 'yes']), [['yes', 'yes'], []]);
  const days = '# Mon\n\n# Tue\n\nEnd\n';
  const [plan] = merge(days, days.replace('# Mon\n', '# Mon\n- Water\n'), days.replace('# Tue\n', '# Tue\n- Water\n'));
  assert.equal(plan, '# Mon\n- Water\n\n# Tue\n- Water\n\nEnd\n');
  const code = (after) => `${after}\n~~~\nx of ${after}\n~~~\n`;
  const [two] = merge('A\nB\nC\n', `${code('A')}B\nC\n`, `A\n${code('B')}C\n`);
  assert.equal(two, `${code('A')}${code('B')}C\n`);
});

test('things with an id are followed by it', () => {
  const block = (id, text = id) => ({ id, text });
  const [a, b, c] = ['a', 'b', 'c'].map((id) => block(id));
  assert.deepEqual(merge([a, b, c], [b, a, c], [a, c, b]), [[b, a, c], []]);
  assert.deepEqual(merge([a, b], [b, a], [a, block('b', 'B')]), [[block('b', 'B'), a], []], 'moved and changed');
  assert.deepEqual(merge([a], [a, block('n', 'One')], [a, block('n', 'Two')]), [
    [a, block('n', 'One')],
    [['n/text', 'One', 'Two']],
  ]);
  assert.deepEqual(merge([a, b], [a, block('b', 'B')], [a, c]), [
    [a, block('b', 'B'), c],
    [['b', block('b', 'B'), null]],
  ]);
});

test('a table that got another column stays whole, and the other version is kept', () => {
  const was = { columns: ['A', 'B'], rows: [[1, 2]] };
  const taller = {
    columns: ['A', 'B'],
    rows: [
      [1, 2],
      [3, 4],
    ],
  };
  const wider = { columns: ['A', 'B', 'C'], rows: [[1, 2, 5]] };
  assert.deepEqual(merge(was, taller, wider), [taller, [['', taller, wider]]]);
});

test('lines that are there more than once all stay, when others changed elsewhere', () => {
  const base = 'Intro\n\n```\nx\n```\n\n- [ ] Water\n- [ ] Water\n\nEnd\n';
  const { merged, clashes } = mergeChanges(base, base.replace('Intro', 'Intro by A'), base.replace('End', 'End by B'));
  assert.equal(merged, base.replace('Intro', 'Intro by A').replace('End', 'End by B'));
  assert.deepEqual(clashes, []);
});
