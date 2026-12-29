// Requirements: storage_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_MIRROR_UNROLLS,
  ProgressiveRenderer,
  classifyTraversalNode,
  normalizeChrome,
  normalizeNesting,
  resolveEmbeddedMapMode,
} from '../web/container-renderer.js';
import {
  computeStrokeBounds,
  createInkAnnotatesEdge,
  createInkStrokePayload,
  resolveVisibleInk,
} from '../web/ink-anywhere.js';
import {
  computeAutoLayout,
  countTabSearchMatches,
  getLayout,
  hasLayout,
  listLayouts,
  registerLayout,
} from '../web/layout-registry.js';
import { isInInspectorSubtree, listUnclassifiedPeerLinks, resolveLinkedInspector } from '../web/linked-inspector.js';
import { executeSlashCommand, filterSlashCommands, parseSlashCommand } from '../web/slash-commands.js';
import {
  buildSaveMyViewPayload,
  buildUpdateDefaultPatch,
  createCalmModeOverride,
  resolveEffectiveView,
} from '../web/view-overrides.js';

test('Layout Registry supports all 7 built-in layouts, custom registration, tab search badges, and 1-click auto-layouts', () => {
  for (const mode of ['spatial', 'columns', 'grid', 'flow', 'tabs', 'table', 'chart']) {
    assert.equal(hasLayout(mode), true, `missing built-in layout: ${mode}`);
  }
  assert.ok(listLayouts().length >= 7);

  const nodesById = new Map([
    [
      't1',
      {
        id: 't1',
        role: 'container',
        kind: 'page',
        title: 'Overview',
        default_layout: 'columns',
        properties_json: '{"score":10}',
      },
    ],
    [
      't2',
      {
        id: 't2',
        role: 'container',
        kind: 'page',
        title: 'Risks',
        default_layout: 'grid',
        properties_json: '{"score":25}',
      },
    ],
    [
      'leaf-risk',
      {
        id: 'leaf-risk',
        role: 'element',
        kind: 'text',
        title: 'Vendor lock-in risk',
        content_json: '{"note":"critical"}',
        properties_json: '{}',
      },
    ],
  ]);
  const placements = [
    { id: 'p1', parent_id: 'root', child_id: 't1', col: 0, order_idx: 1, col_span: 2, row_span: 1, tab_order: 1 },
    { id: 'p2', parent_id: 'root', child_id: 't2', col: 1, order_idx: 2, col_span: 1, row_span: 2, tab_order: 2 },
  ];
  const placementsByParent = new Map([
    ['root', placements],
    ['t2', [{ id: 'p3', parent_id: 't2', child_id: 'leaf-risk', order_idx: 1 }]],
  ]);

  const grid = getLayout('grid').compute({ placements, columnCount: 4 });
  assert.equal(grid.items[0].colSpan, 2);
  assert.equal(grid.items[1].rowSpan, 2);

  const tabs = getLayout('tabs').compute({
    placements,
    nodesById,
    placementsByParent,
    activeTabId: 't1',
    searchQuery: 'lock-in',
  });
  assert.equal(tabs.activeTabId, 't1');
  assert.equal(tabs.tabs[0].searchHits, 0); // active tab doesn't show inactive badge
  assert.equal(tabs.tabs[1].searchHits, 1); // inactive tab shows match badge
  assert.equal(countTabSearchMatches('t2', { nodesById, placementsByParent, query: 'critical' }), 1);

  const table = getLayout('table').compute({ placements, nodesById });
  assert.equal(table.editable, true);
  assert.ok(table.columns.includes('score'));

  const chart = getLayout('chart').compute({ placements, nodesById, valueField: 'score' });
  assert.equal(chart.maxVal, 25);
  assert.equal(chart.points[1].value, 25);

  // Explicit 1-click auto-layouts
  for (const kind of ['hierarchy', 'cluster', 'tidy_grid', 'align_distribute']) {
    const out = computeAutoLayout(kind, {
      placements,
      edges: [{ from_id: 't1', to_id: 't2' }],
      nodesById,
    });
    assert.equal(out.changedCount, 2);
    assert.ok(out.placementPatches.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  }

  // Extensible registration
  registerLayout('custom_test_layout', {
    label: 'Custom',
    compute: ({ placements: ps }) => ({ mode: 'custom_test_layout', count: ps.length }),
  });
  assert.equal(getLayout('custom_test_layout').compute({ placements }).count, 2);
});

test('Chrome/Nesting, embedded Map auto-collapse chips, cycle mirror cap, and <= 8 ms BFS progressive renderer', () => {
  assert.equal(normalizeChrome('unbounded'), 'unbounded');
  assert.equal(normalizeChrome('invalid'), 'whisper');
  assert.equal(normalizeNesting('flush'), 'flush');
  assert.equal(normalizeNesting('invalid'), 'indented');

  const mapNode = { id: 'm1', role: 'container', kind: 'map', default_layout: 'spatial' };
  const noteNode = { id: 'n1', role: 'container', kind: 'note' };
  const commentNode = { id: 'c1', role: 'container', kind: 'comment' };

  assert.equal(
    resolveEmbeddedMapMode({ childNode: mapNode, placement: {}, parentNode: noteNode, parentLayoutMode: 'flow' }),
    'live_preview',
  );
  assert.equal(
    resolveEmbeddedMapMode({
      childNode: mapNode,
      placement: { frozen_snapshot_id: 'snap-1' },
      parentNode: noteNode,
      parentLayoutMode: 'flow',
    }),
    'frozen_preview',
  );
  assert.equal(
    resolveEmbeddedMapMode({ childNode: mapNode, placement: {}, parentNode: noteNode, parentLayoutMode: 'spatial' }),
    'chip',
  );
  assert.equal(
    resolveEmbeddedMapMode({ childNode: mapNode, placement: {}, parentNode: commentNode, parentLayoutMode: 'flow' }),
    'chip',
  );

  // Cycle & diamond classification
  const anc = new Set(['A', 'B']);
  const rendered = new Set(['A', 'B', 'D']);
  const cycleClosed = classifyTraversalNode({
    childId: 'A',
    ancestorIds: anc,
    renderedIds: rendered,
    unrolledMirrorPaths: new Set(),
    placementPath: 'A/p1',
    mirrorCount: 0,
  });
  assert.equal(cycleClosed.kind, 'ancestor_cycle');
  assert.equal(cycleClosed.canUnroll, false);

  const cycleOpen = classifyTraversalNode({
    childId: 'A',
    ancestorIds: anc,
    renderedIds: rendered,
    unrolledMirrorPaths: new Set(['A/p1']),
    placementPath: 'A/p1',
    mirrorCount: 0,
  });
  assert.equal(cycleOpen.canUnroll, true);

  const cycleCapped = classifyTraversalNode({
    childId: 'A',
    ancestorIds: anc,
    renderedIds: rendered,
    unrolledMirrorPaths: new Set(['A/p1']),
    placementPath: 'A/p1',
    mirrorCount: MAX_MIRROR_UNROLLS,
  });
  assert.equal(cycleCapped.canUnroll, false);
  assert.equal(cycleCapped.capped, true);

  const diamond = classifyTraversalNode({
    childId: 'D',
    ancestorIds: anc,
    renderedIds: rendered,
    unrolledMirrorPaths: new Set(),
    placementPath: 'A/p2',
    mirrorCount: 0,
  });
  assert.equal(diamond.kind, 'dag_diamond');

  // Breadth-first progressive renderer with <= 8 ms budget and cancellation
  let fakeNow = 0;
  const scheduled = [];
  const order = [];
  const pr = new ProgressiveRenderer({
    chunkBudgetMs: 8,
    now: () => fakeNow,
    schedule: (cb) => {
      scheduled.push(cb);
      return scheduled.length;
    },
    cancelSchedule: () => {},
  });
  pr.enqueue(() => {
    order.push('depth2');
    fakeNow += 5;
  }, 2);
  pr.enqueue(() => {
    order.push('depth0');
    fakeNow += 5;
  }, 0);
  pr.enqueue(() => {
    order.push('depth1');
    fakeNow += 5;
  }, 1);
  pr.run();
  // First chunk should run depth0 then depth1 (hits 10 >= 8 ms budget) and defer depth2
  assert.deepEqual(order, ['depth0', 'depth1']);
  assert.equal(scheduled.length, 1);
  // Cancel before second chunk runs
  pr.cancel();
  scheduled[0]();
  assert.deepEqual(order, ['depth0', 'depth1']);
});

test('Reader View Overrides, Linked Inspector loop guard, Slash Commands, and Ink Anywhere', async () => {
  // View Overrides & Calm Mode
  const container = { id: 'c-root', default_layout: 'spatial', default_chrome: 'boxed', nesting_style: 'indented' };
  const calm = createCalmModeOverride('c-root');
  const eff = resolveEffectiveView(container, calm);
  assert.equal(eff.calmMode, true);
  assert.equal(eff.chrome, 'unbounded');
  assert.equal(eff.isOverridden, true);

  const myView = buildSaveMyViewPayload('c-root', { layout_mode: 'grid', chrome: 'whisper', name: 'Focus Grid' });
  assert.equal(myView.persistence, 'saved');
  assert.equal(myView.owner_id, 'reader');

  const defPatch = buildUpdateDefaultPatch(container, { layout_mode: 'columns', chrome: 'whisper' });
  assert.equal(defPatch.default_layout, 'columns');

  // Linked Inspector + self-selection loop guard
  const nodesById = new Map([
    ['root', { id: 'root', role: 'container', inspector_hint: JSON.stringify({ inspector_container_id: 'ins-1' }) }],
    ['ins-1', { id: 'ins-1', role: 'container', inspector_binding: 'selection', title: 'Custom Inspector' }],
    ['ins-child', { id: 'ins-child', role: 'element', kind: 'text', title: 'Inspector Widget' }],
    ['item-1', { id: 'item-1', role: 'element', kind: 'text', title: 'Research Note' }],
  ]);
  const placements = [{ id: 'p-ins', parent_id: 'ins-1', child_id: 'ins-child' }];

  assert.equal(isInInspectorSubtree('ins-child', 'ins-1', placements), true);
  assert.equal(isInInspectorSubtree('item-1', 'ins-1', placements), false);

  const linkedOk = resolveLinkedInspector({
    selectedNode: nodesById.get('item-1'),
    activeContainer: nodesById.get('root'),
    nodesById,
    placements,
  });
  assert.equal(linkedOk.mode, 'linked');
  assert.equal(linkedOk.blockedSelfSelection, false);
  assert.equal(linkedOk.boundNode.id, 'item-1');

  const linkedBlocked = resolveLinkedInspector({
    selectedNode: nodesById.get('ins-child'),
    activeContainer: nodesById.get('root'),
    nodesById,
    placements,
  });
  assert.equal(linkedBlocked.blockedSelfSelection, true);
  assert.equal(linkedBlocked.boundNode, null);

  const rawFallback = resolveLinkedInspector({
    selectedNode: nodesById.get('item-1'),
    activeContainer: nodesById.get('root'),
    nodesById,
    placements,
    preferRawDefault: true,
  });
  assert.equal(rawFallback.mode, 'raw_default');

  const peers = listUnclassifiedPeerLinks('item-1', [{ id: 'e1', from_id: 'item-1', to_id: 'root', kind: 'links_to' }]);
  assert.equal(peers.length, 1);

  // Slash commands
  assert.ok(filterSlashCommands('calm').some((c) => c.command === '/calm'));
  const customSpan = parseSlashCommand('/span 3x2');
  assert.deepEqual(customSpan.action, { type: 'set_span', col_span: 3, row_span: 2 });
  let ran = null;
  const execRes = await executeSlashCommand('/grid', {
    set_layout: (a) => {
      ran = a.layout_mode;
    },
  });
  assert.equal(execRes.ok, true);
  assert.equal(ran, 'grid');

  // Ink Anywhere: bounds, anchor_space, non-spatial preservation, visibility toggles
  const stroke = createInkStrokePayload({
    inkNodeId: 'ink-c',
    points: [
      [10, 20],
      [50, 80],
    ],
  });
  assert.deepEqual(
    computeStrokeBounds([
      [10, 20],
      [50, 80],
    ]),
    { min_x: 10, min_y: 20, max_x: 50, max_y: 80 },
  );
  const elemStroke = createInkStrokePayload({
    inkNodeId: 'ink-e',
    points: [
      [1, 2],
      [3, 4],
    ],
  });
  const edges = [
    createInkAnnotatesEdge({ inkNodeId: 'ink-c', targetId: 'c-root', anchorSpace: 'container' }),
    createInkAnnotatesEdge({ inkNodeId: 'ink-e', targetId: 'item-1', anchorSpace: 'element' }),
  ];

  const spatialInk = resolveVisibleInk({
    containerId: 'c-root',
    layoutMode: 'spatial',
    strokes: [stroke, elemStroke],
    annotatesEdges: edges,
    elementIdsInContainer: new Set(['item-1']),
  });
  assert.equal(spatialInk.visibleStrokes.length, 2);
  assert.equal(spatialInk.preservedHiddenCount, 0);

  // Switch to non-spatial layout ('columns'): container-anchored ink is cleanly hidden & preserved, element ink stays visible
  const columnsInk = resolveVisibleInk({
    containerId: 'c-root',
    layoutMode: 'columns',
    strokes: [stroke, elemStroke],
    annotatesEdges: edges,
    elementIdsInContainer: new Set(['item-1']),
  });
  assert.equal(columnsInk.visibleStrokes.length, 1);
  assert.equal(columnsInk.preservedHiddenCount, 1);
  assert.equal(columnsInk.preservedHiddenStrokes[0].reason, 'non_spatial_layout');

  // Global toggle hides all without deleting
  const hiddenGlobal = resolveVisibleInk({
    containerId: 'c-root',
    layoutMode: 'spatial',
    strokes: [stroke, elemStroke],
    annotatesEdges: edges,
    visibilityState: { globalVisible: false },
    elementIdsInContainer: new Set(['item-1']),
  });
  assert.equal(hiddenGlobal.visibleStrokes.length, 0);
  assert.equal(hiddenGlobal.preservedHiddenCount, 2);
});
