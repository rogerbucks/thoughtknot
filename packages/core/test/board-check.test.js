// A board graph is checked like any graph (editor spec §45, board_checked). A kind the board does not know is a
// problem with its fix. So is a place that is not whole numbers, and a link to a thing that is gone. The board still
// holds every item it can read, so it can still be drawn.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readBoard } from '../src/board.ts';
import { boardThings, boardThingsOf } from '../src/board-links.ts';
import { boardSvg } from '../src/board-svg.ts';
import { PALETTES } from '../src/palette.ts';

const codes = (problems) => problems.map((p) => [p.code, p.line]);

describe('checking a board', () => {
  test('a sound board has no problems', () => {
    const text = `// graph: ideas · BOARD ON trip\n(a:Sticky {x: 1, y: 2, graph: 'paris'})`;
    assert.deepEqual(readBoard(text, new Set(['paris'])).problems, []);
  });

  test('an item kind the board does not know is a problem naming the kinds it does, and the item is left out', () => {
    const text = `// graph: ideas · BOARD\n(a:Sticky {x: 1, y: 2}),\n(b:Blob {x: 3, y: 4})`;
    const { board, problems } = readBoard(text);
    assert.deepEqual(codes(problems), [['GN901', 3]]);
    assert.match(problems[0].message, /Blob/);
    assert.match(problems[0].fix, /Sticky/);
    assert.deepEqual(
      board.items.map((i) => i.id),
      ['a'],
    );
  });

  test('a place that is missing or not a whole number is a problem, and the item is drawn at the nearest whole place', () => {
    const text = `// graph: ideas · BOARD\n(a:Sticky {x: 1.5, y: 2}),\n(b:Sticky {y: 4})`;
    const { board, problems } = readBoard(text);
    assert.deepEqual(codes(problems), [
      ['GN902', 2],
      ['GN902', 3],
    ]);
    assert.deepEqual(
      board.items.map((i) => [i.id, i.x, i.y]),
      [
        ['a', 2, 2],
        ['b', 0, 4],
      ],
    );
  });

  test('a link to a thing the graph does not hold is a problem whose fix offers to relink or remove it', () => {
    const text = `// graph: ideas · BOARD ON trip\n(a:Sticky {x: 1, y: 2, graph: 'rome'})`;
    const { board, problems } = readBoard(text, new Set(['paris']));
    assert.deepEqual(codes(problems), [['GN903', 2]]);
    assert.match(problems[0].message, /rome/);
    assert.match(problems[0].fix, /trip/);
    assert.equal(board.items[0].graph, 'rome', 'the link is kept, never removed silently');
  });

  test('a link is not checked when the board names no graph or none is given', () => {
    const text = `// graph: ideas · BOARD ON trip\n(a:Sticky {x: 1, y: 2, graph: 'rome'})`;
    assert.deepEqual(readBoard(text).problems, []);
  });

  test('a link of a kind other than CONNECTS is a problem, and is left out', () => {
    const text = `// graph: ideas · BOARD\n(a:Sticky {x: 1, y: 2}),\n(b:Sticky {x: 3, y: 4}),\n(a)-[:KNOWS]->(b)`;
    const { board, problems } = readBoard(text);
    assert.deepEqual(codes(problems), [['GN904', 4]]);
    assert.deepEqual(board.connectors, []);
  });

  test('a block that cannot be read is a problem, and the board still holds what could be read', () => {
    const text = `// graph: ideas · BOARD\n(a:Sticky {x: 1, y: 2}),\n(b:Sticky {x: 3, y: `;
    const { board, problems } = readBoard(text);
    assert.ok(problems.length > 0);
    assert.ok(problems.every((p) => p.severity === 'error' && p.code && p.fix));
    assert.deepEqual(
      board.items.map((i) => i.id),
      ['a'],
    );
  });

  test('every problem names the board graph, its block and line, with a code and a fix', () => {
    const text = `// graph: ideas · BOARD\n(b:Blob {x: 3, y: 4})`;
    const [p] = readBoard(text).problems;
    assert.equal(p.graph, 'ideas');
    assert.equal(p.block, 0);
    assert.equal(p.severity, 'error');
    assert.ok(p.fix);
  });
});

// The things a board is checked against are read from its note: the things of the graph it is on.
const TRIP = `// graph: trip\n(paris:Place {name: 'Paris'}),\n(lyon:Place {name: 'Lyon'})`;
const BROKEN = `// graph: ideas · BOARD ON trip
(a:Sticky {x: 1, y: 2, text: 'Paris', graph: 'paris'}),
(b:Sticky {x: 200, y: 2, text: 'Rome', graph: 'rome'}),
(c:Blob {x: 400, y: 2})`;
const noteOf = (...blocks) => blocks.map((b) => '```gql\n' + b + '\n```').join('\n\n');

describe('the things of the graph a board is on', () => {
  test('are read from the note, so a link to a thing that is gone can be found', () => {
    assert.deepEqual([...boardThings(noteOf(TRIP, BROKEN), 'ideas')].sort(), ['lyon', 'paris']);
  });

  test('are not known for a free board, nor for a graph the note does not hold, so no link is wrongly called gone', () => {
    assert.equal(boardThings(noteOf(`// graph: wall · BOARD\n(a:Sticky {x: 0, y: 0})`), 'wall'), undefined);
    assert.equal(boardThings(noteOf(BROKEN), 'ideas'), undefined);
    assert.equal(boardThings(noteOf(TRIP), 'ideas'), undefined, 'no such board');
  });

  test('are given to a host as it reads its note, as the arranger is', async () => {
    const things = boardThingsOf(async () => noteOf(TRIP, BROKEN), 'ideas');
    assert.deepEqual([...(await things())].sort(), ['lyon', 'paris']);
  });
});

describe('a broken board is still drawn', () => {
  test('an unknown kind and a link to a thing that is gone are both listed with fixes, and every readable item is drawn', () => {
    const { board, problems } = readBoard(BROKEN, boardThings(noteOf(TRIP, BROKEN), 'ideas'));
    assert.deepEqual(codes(problems), [
      ['GN903', 3],
      ['GN901', 4],
    ]);
    assert.ok(problems.every((p) => p.fix));
    const svg = boardSvg(board, PALETTES.light);
    assert.match(svg, /data-item="a"/);
    assert.match(svg, /data-item="b"/, 'the item whose thing is gone is still drawn');
    assert.doesNotMatch(svg, /data-item="c"/, 'the item of an unknown kind is left out, and listed');
  });
});
