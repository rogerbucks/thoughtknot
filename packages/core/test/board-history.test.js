// The board's change log (editor spec §45, board_authorship). A change is recorded with its author. Undo takes back only
// that person's latest change, and says so in words when the board has moved on.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { readBoard, writeBoard } from '../src/board.ts';
import { boardEdit } from '../src/board-edit.ts';
import { carryOut, diffBoards, logLines, markUndone, record, undoPlan } from '../src/board-history.ts';

const RUNS = { seed: 4502, numRuns: 100 };

const START = `// graph: ideas · BOARD
(a:Sticky {x: 0, y: 0, text: 'One'})`;
const textOf = (text) => readBoard(text).board.items.find((i) => i.id === 'a').text;

const safeText = fc.stringMatching(/^[A-Za-z0-9 _-]{1,20}$/);
const coord = fc.integer({ min: -500, max: 500 });
const size = fc.integer({ min: 40, max: 400 });
const boardArb = fc.tuple(coord, coord, safeText, coord, coord, safeText).map(([ax, ay, at, bx, by, bt]) =>
  writeBoard({
    name: 'ideas',
    on: null,
    items: [
      { id: 'a', kind: 'Sticky', x: ax, y: ay, text: at, more: {} },
      { id: 'b', kind: 'Card', x: bx, y: by, text: bt, more: {} },
    ],
    connectors: [],
  }),
);

describe('the change log', () => {
  test('records an author and undoes only that person’s change', () => {
    const after = boardEdit(START, { kind: 'text', id: 'a', text: 'Mine' }).text;
    const log = record([], START, after, 'ann', 1);
    assert.equal(logLines(log).length, 1);
    const plan = undoPlan(log, after, 'ann');
    assert.ok('changes' in plan);
    assert.equal(textOf(carryOut(after, plan).text), 'One');
  });

  test('says there is nothing to undo for someone who changed nothing', () => {
    const after = boardEdit(START, { kind: 'text', id: 'a', text: 'Mine' }).text;
    const plan = undoPlan(record([], START, after, 'ann', 1), after, 'bob');
    assert.ok('refused' in plan);
  });

  test('undo sets back only what changed on an item, so the rest of the block stays as written', () => {
    // b is written with room a writer of the whole board would close up
    const hand = `${START},\n(b:Card {x: 300,   y: 20, text: 'Two'}),\n(c:Sticky {x: 0, y: 400})`;
    const undone = (change) => {
      const after = boardEdit(hand, change).text;
      const plan = undoPlan(record([], hand, after, 'ann', 1), after, 'ann');
      return { plan, text: carryOut(after, plan).text };
    };
    const moved = undone({ kind: 'move', id: 'a', x: 50, y: 60 });
    assert.deepEqual(moved.plan.changes, [{ kind: 'move', id: 'a', x: 0, y: 0 }]);
    assert.equal(moved.text, hand, 'not one byte differs from the block before the move');
    assert.equal(undone({ kind: 'text', id: 'a', text: 'Mine' }).text, hand);
    assert.equal(undone({ kind: 'lock', id: 'a', locked: true }).text, hand);
    // several items moved at once go back as one edit
    const many = undone({
      kind: 'moves',
      moves: [
        { id: 'a', x: 5, y: 5 },
        { id: 'c', x: 9, y: 9 },
      ],
    });
    assert.deepEqual(many.plan.changes, [
      {
        kind: 'moves',
        moves: [
          { id: 'c', x: 0, y: 400 },
          { id: 'a', x: 0, y: 0 },
        ],
      },
    ]);
    assert.equal(many.text, hand);
    // an item sized for the first time had no size to set back, so the whole item is put back
    const sized = undone({ kind: 'size', id: 'c', w: 90, h: 90 });
    assert.equal(sized.plan.changes[0].kind, 'put');
    assert.doesNotMatch(sized.text, /\(c:Sticky \{[^}]*w:/);
  });

  test('property: zero-diff record is idempotent and single-author edits round-trip cleanly on undo', () => {
    const editArb = fc.oneof(
      fc.record({ kind: fc.constant('move'), id: fc.constant('a'), x: coord, y: coord }),
      fc.record({ kind: fc.constant('size'), id: fc.constant('a'), w: size, h: size }),
      fc.record({ kind: fc.constant('text'), id: fc.constant('a'), text: safeText }),
      fc.record({ kind: fc.constant('lock'), id: fc.constant('a'), locked: fc.constant(true) }),
      fc.record({ kind: fc.constant('connect'), from: fc.constant('a'), to: fc.constant('b') }),
    );
    fc.assert(
      fc.property(boardArb, editArb, (before, change) => {
        const empty = [];
        assert.equal(record(empty, before, before, 'ann', 1), empty);
        const res = boardEdit(before, change);
        assert.ok('text' in res);
        const log = record([], before, res.text, 'ann', 1);
        if (log.length === 0) return; // edit was a no-op (e.g. moved to same coordinates)
        const plan = undoPlan(log, res.text, 'ann');
        assert.ok('changes' in plan, 'own latest edit must be undoable');
        const undone = carryOut(res.text, plan);
        assert.ok('text' in undone, 'undo plan must carry out cleanly');
        const diff = diffBoards(readBoard(before).board, readBoard(undone.text).board);
        assert.deepEqual(diff, { items: [], links: [] });
        const afterMark = markUndone(log, plan.entry.n);
        assert.ok('refused' in undoPlan(afterMark, undone.text, 'ann'));
      }),
      RUNS,
    );
  });

  test('property: multi-author undo preserves disjoint edits and refuses conflicting edits', () => {
    fc.assert(
      fc.property(boardArb, safeText, safeText, safeText, (b0, annText, bobBText, bobAText) => {
        const origA = readBoard(b0).board.items.find((i) => i.id === 'a').text;
        fc.pre(annText !== origA && bobAText !== annText);
        // 1. Disjoint: ann edits a, bob edits b -> ann's undo restores a while preserving bob's b
        const b1 = boardEdit(b0, { kind: 'text', id: 'a', text: annText }).text;
        const b2 = boardEdit(b1, { kind: 'text', id: 'b', text: bobBText }).text;
        const h1 = record(record([], b0, b1, 'ann', 1), b1, b2, 'bob', 2);
        const plan = undoPlan(h1, b2, 'ann');
        assert.ok('changes' in plan);
        const restored = carryOut(b2, plan);
        assert.ok('text' in restored);
        const items = new Map(readBoard(restored.text).board.items.map((i) => [i.id, i]));
        assert.equal(items.get('a').text, origA);
        assert.equal(items.get('b').text, bobBText);

        // 2. Conflicting: bob edits the same item a after ann -> ann's undo must refuse
        const bConflict = boardEdit(b1, { kind: 'text', id: 'a', text: bobAText }).text;
        const h2 = record(record([], b0, b1, 'ann', 1), b1, bConflict, 'bob', 2);
        const refused = undoPlan(h2, bConflict, 'ann');
        assert.ok('refused' in refused, 'must refuse to overwrite bob’s later edit on the same item');
      }),
      RUNS,
    );
  });
});
