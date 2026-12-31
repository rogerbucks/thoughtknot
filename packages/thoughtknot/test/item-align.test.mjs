// Requirements: container_layouts
// Lining things up: the sums (#3337, section 7).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ALIGNS, EVENS, alignBy } from '../web/item-align.js';
import { boxAt, makeWayAcross, pullTo } from '../web/item-map.js';

const page = boxAt(0, 0, 400, 300);

test('several line up with the outer edges of them all, and one alone with the page', () => {
  const two = [boxAt(10, 20, 100, 40), boxAt(50, 100, 60, 20)];
  const to = (how) => alignBy(two, how, page);
  assert.deepEqual(to('left'), [[0, 0], [-40, 0]]); // prettier-ignore
  assert.deepEqual(to('right'), [[0, 0], [0, 0]]); // prettier-ignore
  assert.deepEqual(to('centre'), [[0, 0], [-20, 0]]); // prettier-ignore
  assert.deepEqual(to('top'), [[0, 0], [0, -80]]); // prettier-ignore
  assert.deepEqual(to('bottom'), [[0, 60], [0, 0]]); // prettier-ignore
  assert.deepEqual(alignBy([two[0]], 'centre', page), [[140, 0]]);
  assert.deepEqual(alignBy([two[0]], 'bottom', page), [[0, 240]]);
  for (const how of ALIGNS) {
    const there = two.map(({ l, t, r, b }, i) => {
      const [x, y] = to(how)[i];
      return { l: l + x, t: t + y, r: r + x, b: b + y };
    });
    assert.ok(
      alignBy(there, how, page).every(([x, y]) => Math.abs(x) + Math.abs(y) < 1e-9),
      how,
    );
  }
});

test('the room between three becomes the same, the first and last stay, and two are left alone', () => {
  const three = [boxAt(200, 0, 40, 10), boxAt(0, 0, 20, 10), boxAt(30, 50, 60, 10)];
  assert.deepEqual(alignBy(three, 'across', page), [[0, 0], [0, 0], [50, 0]]); // prettier-ignore
  for (const how of EVENS) assert.deepEqual(alignBy(three.slice(1), how, page), [[0, 0], [0, 0]]); // prettier-ignore
});

test('what would be on top of something makes way to the right, and a drawing can go over the edge', () => {
  assert.deepEqual(makeWayAcross([boxAt(0, 0, 50, 50)], [boxAt(20, 0, 50, 50)]), [boxAt(86, 0, 50, 50)]);
  const [me, others] = [boxAt(-18, 100, 30, 30), [boxAt(-20, 0, 80, 40)]];
  assert.equal(pullTo(me, others).box.l, -18);
  assert.equal(pullTo(me, others, { isAnywhere: true }).box.l, -20);
});
