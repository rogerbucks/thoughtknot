// A branch opened glides out of its parent (editor spec §71, explore_stays_put). Roger, 1 Nov 2026: nodes must not jump.
// Opening a branch puts its new things where the layout gives them. The eye follows them out of the thing they came
// from. The things already shown stay where they are on the screen.
// Requirements: explore_stays_put.
// - The exploration tells the card each thing's parent and its centre, so new things know where to glide from.
// - A new box starts on its parent's place; a deeper one, on its nearest parent that was drawn.
// - A box drawn before starts where it was; one that has not moved is left alone.
// - Where motion is to be still, nothing glides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExploreSession } from '../src/explore-session.ts';
import { edgesOf } from '../src/focus.ts';

const box = (key) => ({ key, kind: 'Thing', text: key });
const link = (from, to) => ({ from, to, type: 'Thing', reading: 'links' });
const TREE = {
  graph: 'G',
  boxes: ['idea', 'a', 'b', 'a1', 'a2'].map(box),
  links: [link('idea', 'a'), link('idea', 'b'), link('a', 'a1'), link('a', 'a2')],
  estimates: [],
};

// proves: explore_stays_put
test('the exploration tells the card each thing’s parent, and its centre, for what is new to glide out of', () => {
  const s = new ExploreSession(TREE, 'idea');
  s.open('a');
  const kept = s.kept(edgesOf(TREE));
  assert.equal(kept.centre, 'idea');
  assert.deepEqual([...kept.parents].sort(), [
    ['a', 'idea'],
    ['a1', 'a'],
    ['a2', 'a'],
    ['b', 'idea'],
  ]);
});
