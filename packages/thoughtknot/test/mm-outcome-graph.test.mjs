// proves: views_in_the_note
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import '../web/known-names.js';

test('Shared outcome graph classifies primary vs sub outcomes and routes Strategic Mission Map arrows to real parents', () => {
  const graphSrc = fs.readFileSync(new URL('../web/mm-outcome-graph.js', import.meta.url), 'utf8');
  const mapSrc = fs.readFileSync(new URL('../web/mm-portfolio-map.js', import.meta.url), 'utf8');

  const mkMockNode = (tag) => ({
    tag,
    attrs: {},
    children: [],
    textContent: '',
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return this.attrs[k] ?? null;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...items) {
      this.children.push(...items);
    },
  });
  const walk = (node, acc = []) => {
    acc.push(node);
    for (const c of node.children || []) walk(c, acc);
    return acc;
  };

  const sandbox = {
    window: { __TK_WORDS__: globalThis.__TK_WORDS__ },
    document: {
      createElement: (tag) => mkMockNode(tag),
      createElementNS: (_ns, tag) => mkMockNode(tag),
    },
  };
  vm.runInNewContext(graphSrc, sandbox);
  vm.runInNewContext(mapSrc, sandbox);

  const outcomes = [
    { id: 'm1-hub', code: 'M1', level: 'primary', short_title: 'North Star Goal', feeds_into: [] },
    { id: 'm2-feeder', code: 'M2', level: 'primary', short_title: 'Capital Feeder', feeds_into: ['m1-hub'] },
    {
      id: 'm3-feeder',
      code: 'M3',
      level: 'primary',
      short_title: 'Capability Feeder',
      feeds_into: ['m1-hub'],
      linked_pillars: ['p-core'],
    },
    {
      id: 'm4-standalone',
      code: 'M4',
      level: 'primary',
      mission_type: 'ongoing',
      short_title: 'Ongoing Vision',
      feeds_into: [],
    },
    { id: 'm3-1', code: 'M3.1', level: 'sub', short_title: 'Sub Skill A', feeds_into: ['m3-feeder'] },
    { id: 'm3-2', code: 'M3.2', level: 'sub', short_title: 'Sub Skill B', feeds_into: ['m3-feeder'] },
  ];
  const pillars = [{ id: 'p-core', title: 'Core Platform' }];

  const classified = sandbox.window.__TK_OUTCOME_GRAPH__.classifyOutcomes(outcomes, pillars);
  assert.deepEqual(
    Array.from(classified.orderedPrimary, (o) => o.id),
    ['m4-standalone', 'm2-feeder', 'm1-hub', 'm3-feeder'],
    'Band 1 keeps all 4 primary outcomes in zero-crossing order (standalone, left feeder, hub, right feeder)',
  );
  assert.deepEqual(
    Array.from(classified.sub, (o) => o.id),
    ['m3-1', 'm3-2'],
    'only level=sub outcomes belong in sub-missions',
  );
  assert.deepEqual(JSON.parse(JSON.stringify(classified.primaryEdges)), [
    { from: 'm2-feeder', to: 'm1-hub' },
    { from: 'm3-feeder', to: 'm1-hub' },
  ]);
  assert.deepEqual(Array.from(classified.subTargetIds), ['m3-feeder']);
  assert.deepEqual(Array.from(classified.pillarTargetIds), ['m3-feeder']);
  assert.equal(classified.resolvePrimaryParent('m3-1'), 'm3-feeder');

  const { svg } = sandbox.window.__TK_PORTFOLIO_MAP__.buildHierarchySvg({
    derived: { strategic_outcomes: outcomes, pillars, workstreams: [] },
  });
  const allNodes = walk(svg);
  const band1Ids = Array.from(
    allNodes.filter((n) => n.attrs && n.attrs['data-outcome-id']),
    (n) => n.attrs['data-outcome-id'],
  );
  assert.deepEqual(band1Ids, ['m4-standalone', 'm2-feeder', 'm1-hub', 'm3-feeder']);

  const edges = allNodes
    .filter((n) => n.attrs && n.attrs['data-edge-from'] && n.attrs['data-edge-to'])
    .map((n) => `${n.attrs['data-edge-from']}->${n.attrs['data-edge-to']}`);
  assert.ok(edges.includes('m2-feeder->m1-hub'), 'M2 primary mission feeds into M1 hub');
  assert.ok(edges.includes('m3-feeder->m1-hub'), 'M3 primary mission feeds into M1 hub');
  assert.ok(edges.includes('sub-missions->m3-feeder'), 'sub-missions point into M3, not M4 standalone');
  assert.ok(edges.includes('pillars-bus->m3-feeder'), 'pillars bus points into M3, not M4 standalone');
  assert.equal(
    edges.some((e) => e.endsWith('->m4-standalone')),
    false,
    'standalone ongoing mission receives zero false feeder arrows',
  );
});
