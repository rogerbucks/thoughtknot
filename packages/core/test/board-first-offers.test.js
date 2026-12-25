// The ways to begin on an empty board (editor spec ES§76, board_first_ways_in). A person types a note, gives text to an
// AI to turn into a graph, or imports. They are folded small beside the board, cover no part of it, and go once an item is made.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readBoard } from '../src/board.ts';
import { waysIn } from '../src/board-first.ts';

const EMPTY = readBoard('// graph: ideas_board · BOARD').board;
const ONE = readBoard("// graph: ideas_board · BOARD\n(s1:Sticky {x: 0, y: 0, text: 'Go by train'})").board;

describe('board_first_ways_in', () => {
  test('an empty board offers typing, text to graph and import, and a board with an item offers none', () => {
    assert.deepEqual(
      waysIn(EMPTY).map((w) => w.way),
      ['type', 'text-to-graph', 'import'],
    );
    for (const w of waysIn(EMPTY)) assert.ok(w.name && w.sentence);
    assert.deepEqual(waysIn(ONE), []);
  });
});
