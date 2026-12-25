// Each card sized by its reader (editor spec §73, render_cards): render/render-cards-rooms.ts. Roger, 15 Nov
// 2026: a card shrinks to its name or grows to all it holds, card by card. The card sized keeps its place, the cards
// round it make room, and no card lies over another.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// proves: render_cards
test('a card pinned stays put while the cards it covers move aside the whole way, in rooms too', async () => {
  const { keepInRooms } = await import('../src/render/render-cards-rooms.ts');
  const box = (key, x, y, h) => ({ key, x, y, w: 240, h });
  // a card grown down over the one below: only the one below moves
  const flat = { depths: ['i'], nodes: new Map(), roots: [], named: [], roads: [[]] };
  const cards = [box('a', 0, 0, 300), box('b', 0, 100, 60), box('c', 1000, 0, 60)];
  keepInRooms(flat, new Map(), cards, new Set(['a']));
  const at = new Map(cards.map((b) => [b.key, b]));
  assert.deepEqual([at.get('a').x, at.get('a').y], [0, 0], 'the pinned card stays');
  assert.ok(at.get('b').y - 30 >= 150, 'the one below moves clear of it');
  assert.deepEqual([at.get('c').x, at.get('c').y], [1000, 0], 'a card it does not cover stays');
  // in rooms, the room holding the pinned card stays, and the room it now covers moves
  const nodes = new Map([
    ['A', { key: 'A', name: 'A', depth: 0, children: ['a'], items: ['a'] }],
    ['B', { key: 'B', name: 'B', depth: 0, children: ['b'], items: ['b'] }],
    ['a', { key: 'a', name: 'a', depth: 1, parent: 'A', children: [], items: ['a'] }],
    ['b', { key: 'b', name: 'b', depth: 1, parent: 'B', children: [], items: ['b'] }],
  ]);
  const scene = { depths: ['g', 'i'], nodes, roots: ['A', 'B'], named: ['A', 'B'], roads: [[], []] };
  const spots = new Map([
    ['A', { x: 0, y: 0, r: 10 }],
    ['B', { x: 0, y: 200, r: 10 }],
  ]);
  const two = [box('a', 0, 0, 300), box('b', 0, 200, 60)];
  keepInRooms(scene, spots, two, new Set(['a']));
  assert.deepEqual([spots.get('A').x, spots.get('A').y], [0, 0], 'the room holding it stays');
  const [A, B] = [spots.get('A'), spots.get('B')];
  assert.ok(Math.hypot(A.x - B.x, A.y - B.y) >= A.r + B.r, 'the other room moved clear');
});
