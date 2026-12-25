// A calculated value in the details (editor spec §57, calc_details_shown). It is marked as worked out, shows its
// expression, and has no field to change it. A gap, a loop or a refusal is said in words, never shown as zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gs from '@thoughtknot/graph-spec';
import { calculatedDetails } from '../src/calculated-details.ts';

const node = (id, labels, props) => [id, [new Set(labels), { id, ...props }]];
const graph = (nodes, edges = []) => new gs.Graph(new Map(nodes), edges);
const DECL = node('c', ['Calculated'], { of: 'Task', name: 'cost', is: 'hours * rate', unit: 'USD' });
const UNITS = [
  node('qh', ['Quantity'], { of: 'Task', name: 'hours', unit: 'h' }),
  node('qr', ['Quantity'], { of: 'Task', name: 'rate', unit: 'USD/h' }),
];

test('a calculated value shows its value, unit and expression', () => {
  const g = graph([DECL, ...UNITS, node('t', ['Task'], { hours: 2, rate: 10 })]);
  assert.deepEqual(calculatedDetails(g, 't'), [
    { name: 'cost', shown: '20 USD', expression: 'hours * rate', note: '' },
  ]);
});

test('a missing input is said in words, not shown as zero', () => {
  const g = graph([DECL, ...UNITS, node('t', ['Task'], { hours: 2 })]);
  const [row] = calculatedDetails(g, 't');
  assert.match(row.shown, /missing/);
  assert.doesNotMatch(row.shown, /^0/);
});

test('a loop names its things, and a refusal gives its reason', () => {
  const loop = graph([node('c', ['Calculated'], { of: 'Part', name: 'x', is: 'x + 1' }), node('a', ['Part'], {})]);
  assert.match(calculatedDetails(loop, 'a')[0].shown, /itself through a/);
  const bad = graph([node('c', ['Calculated'], { of: 'Part', name: 'x', is: 'now()' }), node('a', ['Part'], {})]);
  assert.match(calculatedDetails(bad, 'a')[0].shown, /calls "now"/);
});

test('a thing whose kind declares nothing has no calculated rows', () => {
  const g = graph([DECL, node('n', ['Note'], { hours: 1 })]);
  assert.deepEqual(calculatedDetails(g, 'n'), []);
});
