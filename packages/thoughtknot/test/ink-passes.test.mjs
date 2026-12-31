// Requirements: container_layouts
// Draw on, Rub out and Restyle (#3402): the worked examples in docs/design/ink-effects.md, in milliseconds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lastsFor, phaseAt, planPasses, showingAt, stretchesOf, styleAt } from '../web/ink-passes.js';

const LONG = new Map([
  ['A', 100],
  ['B', 300],
]);
const plan = (effects, options) =>
  planPasses(
    effects.map((one, i) => ({ id: `e${i}`, strokes: ['A', 'B'], ...one })),
    LONG,
    options,
  );
const share = (its, id, ms) => {
  const all = showingAt(its, id, ms);
  return all.reduce((a, b) => a + b, 0) / all.length;
};
const isAbout = (now, want, why, by = 0.02) => assert.ok(Math.abs(now - want) < by, `${why}: ${now}, not ${want}`);
const check = (its, all) => {
  for (const [ms, a, b] of all) {
    isAbout(share(its, 'A', ms), a, `A at ${ms}`);
    isAbout(share(its, 'B', ms), b, `B at ${ms}`);
  }
};
/** From where to where a stroke shows, in full. */
const shown = (its, ms, id = 'A') => stretchesOf(showingAt(its, id, ms)).filter(([, , much]) => much > 0.98);

test('strokes are drawn on one after the other, at one speed, and a share is of all of them together', () => {
  const on = { kind: 'on', at: 0, length: 4000 };
  check(plan([on]), [[0, 0, 0], [500, 0.5, 0], [1000, 1, 0], [2500, 1, 0.5], [4000, 1, 1], [9000, 1, 1]]); // prettier-ignore
  check(plan([{ ...on, amount: 0.5 }]), [[4000, 1, 0.33]]);
  check(plan([{ ...on, pause: 1000 }]), [[750, 1, 0], [1750, 1, 0], [2875, 1, 0.5], [4000, 1, 1]]); // prettier-ignore
  check(plan([{ ...on, pause: 60_000 }]), [[1200 * 0.25, 1, 0], [3100, 1, 0], [4000, 1, 1]]); // prettier-ignore
  check(plan([{ ...on, order: ['B'] }]), [[3000, 0, 1], [3500, 0.5, 1]]); // prettier-ignore
});

test('Rub out follows Draw on, from the same end', () => {
  const both = { strokes: ['A'], order: 'once', length: 2000, from: 'start' };
  const its = plan([{ ...both, kind: 'on', at: 0 }, { ...both, kind: 'off', at: 1000 }]); // prettier-ignore
  assert.deepEqual([1000, 2000, 3000].map((ms) => shown(its, ms).map(([a, b]) => [a, b])), [[[0, 0.5]], [[0.5, 1]], []]); // prettier-ignore
});

test('two edges from both ends meet, and what is past that never shows', () => {
  const both = { strokes: ['A'], order: 'once', length: 2000 };
  const its = plan([{ ...both, kind: 'on', at: 0 }, { ...both, kind: 'off', at: 1000 }]); // prettier-ignore
  for (const [ms, to] of [
    [1200, 0.6],
    [1500, 0.75],
    [2000, 0.5],
  ]) {
    const [[from, end], ...others] = shown(its, ms);
    assert.deepEqual([from, others.length], [0, 0]);
    isAbout(end, to, `at ${ms}`, 0.03);
  }
  assert.deepEqual(stretchesOf(showingAt(its, 'A', 3000)), []);
});

test('a faded edge goes along the stroke, end first', () => {
  const its = plan([{ kind: 'off', strokes: ['A'], order: 'once', edge: 'faded', at: 0, length: 2000 }]);
  const all = showingAt(its, 'A', 1000);
  isAbout(all[0], 1, 'start');
  isAbout(all[30], 0.49, 'middle', 0.06);
  isAbout(all[59], 0, 'end');
  check(its, [[2000, 0, 1]]);
});

test('what is there already takes no time, and from the middle it goes both ways', () => {
  const half = { kind: 'on', strokes: ['A'], at: 0, length: 1000, amount: 0.5 };
  check(plan([half, { ...half, at: 2000, amount: 1 }]), [[1000, 0.5, 1], [2500, 0.75, 1], [3000, 1, 1]]); // prettier-ignore
  const middle = plan([{ kind: 'on', strokes: ['A'], at: 0, length: 1000, from: 'middle' }]);
  assert.deepEqual(shown(middle, 500), [[0.25, 0.75, 1]]);
});

test('repeats and there and back end where they should, and less motion goes to the end of each run', () => {
  const back = { at: 0, length: 1000, repeat: 2, isBack: true };
  assert.equal(lastsFor(back), 4000);
  assert.deepEqual([500, 1000, 2000, 3000, 4000].map((ms) => phaseAt(back, ms)), [0.5, 1, 0, 1, 0]); // prettier-ignore
  assert.deepEqual([0, 500, 1500].map((ms) => phaseAt({ at: 100, length: 1000 }, ms, true)), [0, 1, 1]); // prettier-ignore
  assert.equal(phaseAt({ at: 0, length: 1000, pace: 'smooth' }, 250), 0.15625);
  const calm = plan([{ kind: 'on', at: 1000, length: 4000 }], { isCalm: true });
  check(calm, [[999, 0, 0], [1000, 1, 1]]); // prettier-ignore
  const twice = plan([{ kind: 'on', strokes: ['A'], at: 0, length: 1000, repeat: 2 }]);
  check(twice, [[900, 0.9, 1], [1500, 0.5, 1], [2000, 1, 1]]); // prettier-ignore
});

test('Restyle changes colour, thickness and strength, and says when all of a stroke looks the same', () => {
  const own = [0, 0, 0];
  const style = { kind: 'style', strokes: ['A'], at: 0, length: 1000, color: [200, 100, 0], width: 3, strength: 0.5 };
  const even = plan([style]);
  const [look, ...more] = styleAt(even, 'A', 500, own);
  assert.equal(more.length, 0);
  isAbout(look.color[0], 100, 'red', 0.1);
  isAbout(look.width, 2, 'width');
  isAbout(look.strength, 0.75, 'strength');
  assert.deepEqual(styleAt(even, 'B', 500, own), [{ color: own, width: 1, strength: 1 }]);
  const sharp = styleAt(plan([{ ...style, edge: 'sharp', pace: 'steady' }]), 'A', 500, own);
  // What keeps its colour has the very same one, so that it can go on following the theme.
  assert.ok(sharp.at(-1).color === own);
  assert.ok(styleAt(plan([{ ...style, color: 'own' }]), 'A', 500, own)[0].color === own);
  assert.deepEqual([sharp[10].width, sharp[50].width], [3, 1]);
  check(even, [[500, 1, 1]]);
  assert.deepEqual(own, [0, 0, 0]);
});

test('a stroke that is gone, or an effect without a length, changes nothing', () => {
  const its = plan([
    { kind: 'on', strokes: ['gone', 'A'], order: 'last', at: 0, length: 1000 },
    { kind: 'off', at: 0, length: 0 },
  ]);
  check(its, [[500, 0.5, 1], [1000, 1, 1]]); // prettier-ignore
  assert.equal(share(its, 'gone', 0), 1);
});
