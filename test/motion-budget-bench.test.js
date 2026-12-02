// The motion budget bench (editor spec §77, motion_budget): scripts/motion-budget.mjs. Its sums are tested here with no
// browser. They are the percentiles, what a run comes to, what misses, and the size a painter first misses at. The
// design records the figures it measured (docs/design/semantic-layers-motion.md). The browser run itself is
// `npm run bench:motion`, as it needs a Chrome and a quiet machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BUDGET,
  DROPPED_AT,
  PAINTERS,
  firstMiss,
  limits,
  median,
  misses,
  options,
  percentile,
  summarise,
  table,
} from '../scripts/motion-budget.mjs';
import { path, read } from './repository/repo.js';

/** Frames whose make, work and gap are all `ms`, `n` of them, each gap `gap` unless `slow` frames take `slowGap`. */
const frames = (ms, n = 20, gap = 16.7, slow = 0, slowGap = 33.4) => ({
  make: Array(n).fill(ms),
  work: Array(n).fill(ms),
  gap: Array.from({ length: n }, (_, i) => (i < slow ? slowGap : gap)),
});

test('a percentile is the nearest rank: the smallest value with that share at or below it', () => {
  const ten = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
  assert.equal(percentile(ten, 50), 5);
  assert.equal(percentile(ten, 95), 10);
  assert.equal(percentile(ten, 90), 9);
  assert.equal(percentile(ten, 0), 1, 'the least, never below it');
  assert.equal(percentile(ten, 100), 10);
  assert.equal(percentile([4], 95), 4);
  assert.ok(Number.isNaN(percentile([], 50)), 'nothing measured is not zero');
  assert.deepEqual(ten, [10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 'the values given are left as they were');
});

test('the median of an even count is the lower middle, and one slow frame does not move it', () => {
  assert.equal(median([1, 2, 3, 4]), 2);
  assert.equal(median([5, 5, 5, 5, 5, 5, 5, 5, 5, 400]), 5);
});

test('a run comes to the median, 95th percentile and most of each time, and the share dropped', () => {
  const s = summarise(frames(4, 20, 16.7, 2), 16.7);
  assert.deepEqual(s.make, { median: 4, p95: 4, max: 4 });
  assert.equal(s.frames, 20);
  assert.equal(s.gap.max, 33.4);
  assert.equal(s.gap.median, 16.7);
  assert.equal(s.dropped, 0.1, '2 of 20 passed 1.5 refresh intervals');
  assert.equal(summarise(frames(4, 20, 16.7, 0), 16.7).dropped, 0);
  assert.equal(DROPPED_AT, 1.5);
});

test('a faster display drops more frames at the same gap', () => {
  // at 120 Hz a 16.7 ms gap is two missed slots; at 60 Hz it is on time
  assert.equal(summarise(frames(1, 10, 16.7), 8.3).dropped, 1);
  assert.equal(summarise(frames(1, 10, 16.7), 16.7).dropped, 0);
});

test('a run misses on make over 10 ms, work over 16 ms, or over 5% dropped, and says which', () => {
  assert.deepEqual(misses(summarise(frames(9), 16.7)), []);
  assert.match(misses(summarise(frames(11), 16.7))[0], /make p95 11 ms over 10/);
  const work = { ...frames(5), work: Array(20).fill(17) };
  assert.match(misses(summarise(work, 16.7)).join(), /work p95 17 ms over 16/);
  assert.match(misses(summarise(frames(5, 20, 16.7, 2), 16.7)).join(), /10% of frames dropped/);
  assert.deepEqual(misses(summarise(frames(5, 20, 16.7, 1), 16.7)), [], 'exactly 5% dropped still holds');
  assert.deepEqual(BUDGET, { frameMs: 16, makeMs: 10, dropped: 0.05 }, 'the figures the design names, from RAIL');
});

test('the first size that misses is the least one, whatever order the rows come in', () => {
  const row = (size, ms) => ({ size, summary: summarise(frames(ms), 16.7) });
  const rows = [row(5000, 40), row(100, 2), row(1000, 12), row(500, 6)];
  assert.equal(firstMiss(rows), 1000);
  assert.equal(firstMiss([row(100, 2), row(200, 3)]), null, 'none misses');
  assert.equal(firstMiss([{ size: 100, unavailable: 'no adapter' }, row(200, 3)]), null, 'a size not run is skipped');
});

test('the report says each painter first misses at its size, holds, or was not run', () => {
  const row = (size, ms) => ({ size, summary: summarise(frames(ms), 16.7) });
  const lines = limits([
    { painter: 'svg', unit: 'things', rows: [row(100, 2), row(500, 12)] },
    { painter: 'gl', unit: 'boxes', rows: [row(1000, 1), row(100000, 2)] },
    { painter: 'gpu', unit: 'boxes', rows: [{ size: 1000, unavailable: 'no adapter' }] },
  ]);
  assert.deepEqual(lines, [
    'svg: first misses at 500 things',
    'gl: holds the budget up to 100,000 boxes, the most tried',
    'gpu: not run on this machine',
  ]);
});

test('the table has a row for each size, marks what misses, and names a painter that did not run', () => {
  const row = (size, ms) => ({ size, summary: summarise(frames(ms), 16.7) });
  const text = table([
    { painter: 'svg', unit: 'things', rows: [row(100, 2), row(500, 12)] },
    { painter: 'gpu', unit: 'boxes', rows: [{ size: 1000, unavailable: 'webgpu gave no painter' }] },
  ]);
  const lines = text.split('\n');
  assert.equal(lines.length, 5);
  assert.match(lines[2], /^\| svg \| 100 things \| 2 \| 2 \| 2 \| 2 \| 16\.7 \| 0% \| holds \|$/);
  assert.match(lines[3], /\| misses \|$/);
  assert.match(lines[4], /not run: webgpu gave no painter/);
});

test('every painter has a move in the page, sizes that grow, and no machine named in the code', () => {
  const page = read('scripts/benchmarks/motion-budget-page.mjs');
  for (const [name, p] of Object.entries(PAINTERS)) {
    assert.ok(page.includes(`window.${p.call} =`), `${name}: the page has no ${p.call}`);
    assert.ok(p.sizes.length >= 4, `${name}: a few sizes, to find where it misses`);
    assert.ok(
      p.sizes.every((s, i) => i === 0 || s > p.sizes[i - 1]),
      `${name}: sizes grow`,
    );
  }
  for (const file of ['scripts/motion-budget.mjs', 'scripts/benchmarks/motion-budget-page.mjs'])
    assert.doesNotMatch(read(file), /\/Users\/|mac14|mac16|Rogers-MBP/, `${file} names a machine or a personal path`);
});

test('the command line picks painters, sizes, the graphics chip and a Chrome', () => {
  assert.deepEqual(options([]), { only: undefined, sizes: undefined, gpu: 'real', chrome: undefined, json: false });
  const o = options([
    '--only',
    'svg,gpu',
    '--sizes',
    '100,1000',
    '--gpu',
    'software',
    '--chrome',
    '/x/chrome',
    '--json',
  ]);
  assert.deepEqual(o, { only: ['svg', 'gpu'], sizes: [100, 1000], gpu: 'software', chrome: '/x/chrome', json: true });
});

test('the design records the figures measured on a Mac, and says the phone is still to be measured', () => {
  const design = read('docs/design/semantic-layers-motion.md');
  assert.match(design, /Measured on a Mac/i);
  assert.match(design, /npm run bench:motion/);
  assert.match(design, /phone[^.]*still to be measured/i);
  assert.ok(path('scripts/motion-budget.mjs'));
});
