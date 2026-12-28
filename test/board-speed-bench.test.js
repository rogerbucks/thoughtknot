// The board speed benchmark (editor spec §45, board_speed): scripts/benchmarks/board-speed.mjs. Its sums and its small
// run are tested here, in a few hundred items and a few frames. The 5,000-item run is `npm run bench:board`, as time
// moves with the machine. The phone half is not measured here, so the test's status is partial.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET, boardText, measure, percentile, verdict, viewAt } from '../scripts/benchmarks/board-speed.mjs';
import { readBoard } from '../packages/core/src/board.ts';
import { read } from './repository/repo.js';
import { readRequirements } from '../scripts/requirements-files.mjs';

test('the budget is a second to open and a frame of 60 a second, on a board of 5,000 items', () => {
  assert.deepEqual(BUDGET, { items: 5000, openMs: 1000, frameMs: 1000 / 60 });
});

test('the board made is the same each time, with the items asked for and connectors between them', () => {
  const text = boardText(300);
  assert.equal(text, boardText(300));
  const { board, problems } = readBoard(text);
  assert.deepEqual(problems, []);
  assert.equal(board.items.length, 300);
  assert.ok(board.connectors.length >= 150, 'about one connector for two items');
  assert.ok(new Set(board.items.map((i) => i.kind)).size >= 3, 'more than one kind of item');
});

test('a percentile is the nearest rank, and nothing measured is not zero', () => {
  assert.equal(percentile([4, 1, 3, 2], 50), 2);
  assert.equal(percentile([4, 1, 3, 2], 95), 4);
  assert.ok(Number.isNaN(percentile([], 95)));
});

test('a view moves by the zoom and shows less of the board when it is zoomed in', () => {
  const wide = viewAt({ scale: 1, x: 0, y: 0 }, { width: 400, height: 300 }, { x: 0, y: 0 });
  assert.deepEqual(wide, { x: 0, y: 0, w: 400, h: 300 });
  const near = viewAt({ scale: 2, x: -100, y: -40 }, { width: 400, height: 300 }, { x: -10, y: 5 });
  assert.deepEqual(near, { x: 40, y: 25, w: 200, h: 150 });
});

test('a verdict holds only when the open and the 95th percentile of the frames are within their budgets', () => {
  const run = (openMs, p95) => ({ openMs, frames: { p95 } });
  assert.deepEqual(verdict(run(900, 10)), { open: true, frames: true, holds: true });
  assert.deepEqual(verdict(run(1100, 10)), { open: false, frames: true, holds: false });
  assert.deepEqual(verdict(run(900, 17)), { open: true, frames: false, holds: false });
});

test('a small run opens a board, plays pan and zoom frames, and draws only what is in view', () => {
  const run = measure({ items: 400, frames: 12, warm: 2 });
  assert.equal(run.items, 400);
  assert.equal(run.frames.count, 12);
  assert.ok(run.openMs > 0 && Number.isFinite(run.openMs));
  assert.ok(run.frames.p95 >= run.frames.median && run.frames.median > 0);
  assert.ok(run.drawn.least < run.items, 'a frame never draws the whole board');
  assert.ok(run.drawn.most > 0, 'and never draws nothing');
});

test('a run with no items or no frames is refused, never reported as fast', () => {
  assert.throws(() => measure({ items: 0, frames: 5 }), /items/);
  assert.throws(() => measure({ items: 10, frames: 0 }), /frames/);
});

test('the design records the figures measured on a Mac, and says the phone is still to be measured', () => {
  const design = read('docs/design/board-speed-bench.md');
  assert.match(design, /## Figures from a Mac/);
  assert.match(design, /Apple M1 Pro/);
  assert.match(design, /\*\*A phone\.\*\*[^\n]*\n?[^\n]*`partial`/);
  assert.match(readRequirements(), /\(test_board_speed:Test \{[^\n]*status: 'partial'\}\)/);
});

test('the file names no machine or personal path', () => {
  assert.doesNotMatch(read('scripts/benchmarks/board-speed.mjs'), /\/Users\/|\bmac(?:14|16)\b|Rogers-MBP/);
});
