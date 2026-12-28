// Merging two versions of a board edited apart (editor spec §45, board_offline_merge). A change only one side made is
// taken. A clash keeps both sides and is flagged, so neither is silently picked.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { readBoard, writeBoard } from '../src/board.ts';
import { boardEdit } from '../src/board-edit.ts';
import { CLASH, mergeBoards } from '../src/board-merge.ts';

const RUNS = { seed: 4501, numRuns: 100 };

const BASE = `// graph: ideas · BOARD
(a:Sticky {x: 0, y: 0, text: 'One'}),
(b:Sticky {x: 200, y: 0, text: 'Two'})`;
const edit = (text, change) => boardEdit(text, change).text;
const items = (text) => readBoard(text).board.items;
const byId = (text) => new Map(items(text).map((i) => [i.id, i]));
const connKeys = (text) =>
  readBoard(text)
    .board.connectors.map((c) => `${c.from}->${c.to}:${c.label ?? ''}`)
    .sort();

const safeText = fc.stringMatching(/^[A-Za-z0-9 _-]{1,20}$/);
const coord = fc.integer({ min: -500, max: 500 });
const itemSpec = (id) =>
  fc.record({
    id: fc.constant(id),
    kind: fc.constantFrom('Sticky', 'Card', 'Text'),
    x: coord,
    y: coord,
    text: safeText,
    more: fc.constant({}),
  });
const boardArb = fc.tuple(itemSpec('a'), itemSpec('b'), itemSpec('c'), fc.boolean()).map(([a, b, c, linked]) =>
  writeBoard({
    name: 'ideas',
    on: null,
    items: [a, b, c],
    connectors: linked ? [{ from: 'a', to: 'b' }] : [],
  }),
);

describe('merging boards', () => {
  test('takes a change only one side made, and both sides’ changes to different things', () => {
    const ours = edit(BASE, { kind: 'text', id: 'a', text: 'Mine' });
    const theirs = edit(BASE, { kind: 'text', id: 'b', text: 'Theirs' });
    const merged = mergeBoards(BASE, ours, theirs);
    assert.equal(merged.clashes.length, 0);
    assert.deepEqual(
      items(merged.text).map((i) => i.text),
      ['Mine', 'Theirs'],
    );
  });

  test('keeps both sides of a clash and flags it', () => {
    const ours = edit(BASE, { kind: 'text', id: 'a', text: 'Mine' });
    const theirs = edit(BASE, { kind: 'text', id: 'a', text: 'Theirs' });
    const merged = mergeBoards(BASE, ours, theirs);
    assert.equal(merged.clashes.length, 1);
    const texts = items(merged.text).map((i) => i.text);
    assert.ok(texts.includes('Mine') && texts.includes('Theirs'));
    assert.ok(items(merged.text).some((i) => i.more[CLASH] !== undefined));
  });

  test('property: identity, agreement, and one-sided fast-forward produce zero clashes', () => {
    fc.assert(
      fc.property(boardArb, coord, coord, safeText, (base, nx, ny, ntext) => {
        const changed = edit(edit(base, { kind: 'move', id: 'a', x: nx, y: ny }), {
          kind: 'text',
          id: 'a',
          text: ntext,
        });
        const same = mergeBoards(base, base, base);
        assert.equal(same.clashes.length, 0);
        assert.deepEqual(byId(same.text), byId(base));
        assert.deepEqual(connKeys(same.text), connKeys(base));

        const agreed = mergeBoards(base, changed, changed);
        assert.equal(agreed.clashes.length, 0);
        assert.deepEqual(byId(agreed.text), byId(changed));

        const leftOnly = mergeBoards(base, changed, base);
        assert.equal(leftOnly.clashes.length, 0);
        assert.deepEqual(byId(leftOnly.text), byId(changed));

        const rightOnly = mergeBoards(base, base, changed);
        assert.equal(rightOnly.clashes.length, 0);
        assert.deepEqual(byId(rightOnly.text), byId(changed));
      }),
      RUNS,
    );
  });

  test('property: disjoint edits commute with zero clashes', () => {
    fc.assert(
      fc.property(boardArb, coord, coord, safeText, safeText, (base, nx, ny, textA, textB) => {
        const ours = edit(edit(base, { kind: 'move', id: 'a', x: nx, y: ny }), { kind: 'text', id: 'a', text: textA });
        const theirs = edit(base, { kind: 'text', id: 'b', text: textB });
        const ab = mergeBoards(base, ours, theirs);
        const ba = mergeBoards(base, theirs, ours);
        assert.equal(ab.clashes.length, 0);
        assert.equal(ba.clashes.length, 0);
        assert.deepEqual(byId(ab.text), byId(ba.text));
        assert.deepEqual(connKeys(ab.text), connKeys(ba.text));
      }),
      RUNS,
    );
  });

  test('property: clashes cross-reference both sides and never leave dangling connectors', () => {
    fc.assert(
      fc.property(boardArb, safeText, safeText, fc.boolean(), (base, text1, text2, removeB) => {
        const ours = edit(base, { kind: 'text', id: 'a', text: text1 });
        const theirsBase = edit(base, { kind: 'text', id: 'a', text: text2 });
        const theirs = removeB ? edit(theirsBase, { kind: 'remove', id: 'b' }) : theirsBase;
        const merged = mergeBoards(base, ours, theirs);
        const map = byId(merged.text);
        for (const clash of merged.clashes) {
          assert.ok(map.has(clash.id), `clashed item ${clash.id} stays present`);
          if (clash.copy !== null) {
            assert.ok(map.has(clash.copy), `clash copy ${clash.copy} is present`);
            assert.equal(map.get(clash.id).more[CLASH], clash.copy);
            assert.equal(map.get(clash.copy).more[CLASH], clash.id);
          }
        }
        for (const c of readBoard(merged.text).board.connectors) {
          assert.ok(map.has(c.from) && map.has(c.to), 'connector endpoints exist in merged board');
        }
      }),
      RUNS,
    );
  });
});
