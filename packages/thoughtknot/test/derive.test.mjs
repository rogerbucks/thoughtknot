// proves: views_in_the_note
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPortfolioGraph, computeFreshness, deriveHillPosition, evaluateWhatIf } from '../src/derive.mjs';

test('Generic derive.mjs computes TTL freshness, Hill Chart phases, Portfolio layout, and What-If deltas', () => {
  const now = '2026-12-28T00:00:00Z';
  assert.equal(computeFreshness({ updated_at: '2026-12-26T00:00:00Z', status: 'active' }, now).state, 'fresh');
  assert.equal(computeFreshness({ updated_at: '2026-12-18T00:00:00Z', status: 'active' }, now).state, 'aging');
  assert.equal(computeFreshness({ updated_at: '2026-12-01T00:00:00Z', status: 'active' }, now).state, 'stale');
  assert.equal(computeFreshness({ updated_at: '2026-12-10T00:00:00Z', status: 'paused' }, now).state, 'fresh');

  assert.equal(deriveHillPosition({ hill_pos: 20 }).phase, 'uphill');
  assert.equal(deriveHillPosition({ hill_pos: 48 }).phase, 'crest');
  assert.equal(deriveHillPosition({ hill_pos: 72 }).phase, 'downhill');
  assert.equal(deriveHillPosition({ status: 'done' }).phase, 'live');

  const graph = buildPortfolioGraph({
    strategicGoals: [{ id: 'sg-1', title: 'Strategy A' }],
    outcomes: [{ id: 'out-1', title: 'Outcome A' }],
    goals: [{ id: 'g-1', title: 'Goal A' }],
  });
  assert.equal(graph.columns.length, 3);
  assert.equal(graph.nodes.length, 3);

  const wi = evaluateWhatIf({
    baseValue: 100,
    parameters: [{ name: 'Rate', base: 10, value: 15, weight: 2 }],
    levers: [
      { id: 'l1', impact: -12, active: true },
      { id: 'l2', impact: 50, active: false },
    ],
  });
  assert.equal(wi.paramDelta, 10);
  assert.equal(wi.leverDelta, -12);
  assert.equal(wi.projected, 98);
});
