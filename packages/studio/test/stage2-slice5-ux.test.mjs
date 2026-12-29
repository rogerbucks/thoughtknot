// Requirements: storage_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findDerivedNodesForMedia,
  parseExternalRef,
  renderDerivedMediaDrawer,
  renderExternalRefCard,
  resolveAltitudeForNode,
} from '../web/altitude-and-media-ui.js';
import {
  TimelinePlayer,
  computeStepDiffCues,
  evalEasing,
  evaluateTimelineAt,
  findActiveTranscriptSegment,
  listTimelineSteps,
} from '../web/timeline-engine.js';
import { renderTimelineBar } from '../web/timeline-ui.js';
import {
  buildCapturePlan,
  computeAddToTabStripPlan,
  computeTearOffPlan,
  extractCaptureItems,
  showUndoToast,
} from '../web/uxin-capture-and-tabs.js';
import {
  buildQuickLookSummary,
  computeBreadcrumbTrail,
  computeMinimapModel,
  createQuickLookController,
  renderBreadcrumbTrail,
  renderSpatialMinimap,
} from '../web/uxin-nav-and-preview.js';

function makeEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    hidden: false,
    dataset: {},
    style: {},
    attrs: {},
    children: [],
    parentNode: null,
    classList: {
      add(c) {
        if (!el.className.split(' ').includes(c)) el.className = `${el.className} ${c}`.trim();
      },
      remove(c) {
        el.className = el.className
          .split(' ')
          .filter((x) => x !== c)
          .join(' ');
      },
      toggle(c, force) {
        if (force) this.add(c);
        else this.remove(c);
      },
    },
    setAttribute(k, v) {
      el.attrs[k] = String(v);
      if (k === 'class') el.className = String(v);
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) el.appendChild(n);
    },
    remove() {
      if (!el.parentNode) return;
      el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
    },
    addEventListener() {},
    click() {
      el.onclick?.({ stopPropagation() {}, preventDefault() {} });
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const matches = (node) => {
        if (sel.startsWith('.')) return node.className.split(' ').includes(sel.slice(1));
        if (sel.includes('.')) {
          const [t, c] = sel.split('.');
          return node.tagName.toLowerCase() === t.toLowerCase() && node.className.split(' ').includes(c);
        }
        return node.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (node) => {
        for (const ch of node.children) {
          if (matches(ch)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    get allText() {
      return [el.textContent, ...el.children.map((c) => c.allText)].join(' ');
    },
  };
  return el;
}

function createMockDoc() {
  return {
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
  };
}

test('Timeline Engine & UI: non-destructive visual overrides, easing, Record-by-Step auto-diff, transcript rail, and Edit Cues drawer', () => {
  assert.equal(evalEasing('linear', 0.5), 0.5);
  assert.equal(evalEasing('step', 0.9), 0);
  assert.equal(evalEasing('step', 1), 1);

  const cues = [
    {
      id: 'c1',
      track_id: 'tr-1',
      step_idx: 0,
      at_ms: 0,
      duration_ms: 1000,
      easing: 'linear',
      target_node_id: 'n1',
      props_json: JSON.stringify({ visible: true, opacity: 0.2, scale: 1, camera_viewport: { x: 0, y: 0, zoom: 1 } }),
    },
    {
      id: 'c2',
      track_id: 'tr-1',
      step_idx: 1,
      at_ms: 1000,
      duration_ms: 1000,
      easing: 'linear',
      target_node_id: 'n1',
      props_json: JSON.stringify({
        opacity: 1,
        scale: 1.5,
        highlight: true,
        camera_viewport: { x: 200, y: 100, zoom: 2 },
      }),
    },
    {
      id: 'c3',
      track_id: 'tr-1',
      step_idx: 1,
      at_ms: 1000,
      duration_ms: 1000,
      easing: 'linear',
      target_node_id: 'ink-1',
      target_stroke_id: 's-1',
      props_json: JSON.stringify({ stroke_progress: 1 }),
    },
  ];

  // Midpoint interpolation at 1500 ms
  const mid = evaluateTimelineAt(cues, 1500);
  const n1Ov = mid.overrides.get('node:n1');
  assert.equal(n1Ov.opacity, 0.6);
  assert.equal(n1Ov.scale, 1.25);
  assert.equal(mid.cameraViewport.x, 100);
  assert.equal(mid.cameraViewport.zoom, 1.5);
  assert.equal(mid.overrides.get('stroke:ink-1:s-1').stroke_progress, 0.5);

  // Step mode evaluates up to step_idx=0 only
  const step0 = evaluateTimelineAt(cues, 0, { stepIdx: 0 });
  assert.equal(step0.overrides.get('node:n1').opacity, 0.2);
  assert.equal(step0.overrides.has('stroke:ink-1:s-1'), false);
  assert.equal(listTimelineSteps(cues).length, 2);

  // Keynote-style Record-by-Step auto-diffing
  const prev = new Map([['node:n1', { target_node_id: 'n1', opacity: 0.2, visible: true }]]);
  const next = new Map([['node:n1', { target_node_id: 'n1', opacity: 1, visible: true, highlight: true }]]);
  const diffCues = computeStepDiffCues({ trackId: 'tr-1', stepIdx: 2, atMs: 2500, prevState: prev, nextState: next });
  assert.equal(diffCues.length, 1);
  assert.deepEqual(diffCues[0].props_json, { opacity: 1, highlight: true });

  // Synced transcript highlighting + TimelinePlayer
  const segments = [
    { timestamp_ms: 0, end_ms: 1000, text: 'Intro' },
    { timestamp_ms: 1000, end_ms: 3000, text: 'Deep dive' },
  ];
  assert.equal(findActiveTranscriptSegment(segments, 1500).index, 1);

  const player = new TimelinePlayer({ track: { id: 'tr-1', name: 'Demo', duration_ms: 3000 }, cues });
  player.setSpeed(2);
  player.playing = true;
  player.tick(500);
  assert.equal(player.currentTimeMs, 1000);
  player.goToStep(0);
  assert.equal(player.activeStepIdx, 0);
  player.destroy();

  // Render Timeline UI in mock DOM
  const doc = createMockDoc();
  const host = doc.createElement('div');
  renderTimelineBar({
    doc,
    targetEl: host,
    track: { id: 'tr-1', name: 'Demo', audio_node_id: 'aud-1', duration_ms: 3000 },
    cues,
    player,
    transcriptSegments: segments,
    drawerOpen: true,
  });
  assert.ok(host.querySelector('.tk-tl-steps'));
  assert.ok(host.querySelector('.tk-tl-transcript'));
  assert.ok(host.querySelector('.tk-tl-cues-drawer'));
});

test('UXIN A (Minimap + Breadcrumbs) and UXIN B (Quick-Look Preview for collapsed, Map chip, Parent Link, external_ref)', () => {
  const nodesById = new Map([
    ['A', { id: 'A', role: 'container', kind: 'map', title: 'Root Map' }],
    ['B', { id: 'B', role: 'container', kind: 'map', title: 'Area Map' }],
    ['C', { id: 'C', role: 'container', kind: 'note', title: 'Detail Note' }],
    [
      'ext-1',
      {
        id: 'ext-1',
        role: 'element',
        kind: 'external_ref',
        title: 'Tier 2 Policy Ref',
        content_json: JSON.stringify({
          target_tier: 'tier2_research',
          target_node_id: 'pub-42',
          snapshot_hash: 'a'.repeat(64),
        }),
      },
    ],
  ]);
  const placements = [
    { id: 'p1', parent_id: 'A', child_id: 'B', x: 50, y: 40, w: 300, h: 200 },
    { id: 'p2', parent_id: 'B', child_id: 'C', x: 10, y: 10, w: 200, h: 100 },
  ];
  const placementsByParent = new Map([
    ['A', [placements[0]]],
    ['B', [placements[1]]],
  ]);

  assert.deepEqual(computeBreadcrumbTrail('A', 'A', placements, nodesById), []);
  const trail = computeBreadcrumbTrail('A', 'C', placements, nodesById);
  assert.deepEqual(
    trail.map((t) => t.id),
    ['A', 'B', 'C'],
  );

  const doc = createMockDoc();
  const bcEl = doc.createElement('div');
  renderBreadcrumbTrail({ doc, targetEl: bcEl, trail: [] });
  assert.equal(bcEl.hidden, true);
  renderBreadcrumbTrail({ doc, targetEl: bcEl, trail });
  assert.equal(bcEl.hidden, false);
  assert.equal(bcEl.querySelectorAll('.tk-crumb').length, 3);

  const mmEl = doc.createElement('div');
  const model = computeMinimapModel({ placements: [placements[0]], nodesById });
  renderSpatialMinimap({ doc, targetEl: mmEl, model, visible: true });
  assert.equal(mmEl.hidden, false);
  assert.ok(mmEl.querySelector('svg.tk-minimap-svg'));

  const qlCollapsed = buildQuickLookSummary({
    targetType: 'collapsed_container',
    node: nodesById.get('B'),
    nodesById,
    placementsByParent,
  });
  assert.equal(qlCollapsed.childCount, 1);

  const qlExt = buildQuickLookSummary({ targetType: 'external_ref', node: nodesById.get('ext-1') });
  assert.ok(qlExt.badge.includes('tier2_research'));
  assert.ok(qlExt.lines.some((l) => l.includes('pub-42')));

  const qlHost = doc.createElement('div');
  const ctrl = createQuickLookController({
    doc,
    hostEl: qlHost,
    resolvePreview: (t, id) =>
      buildQuickLookSummary({ targetType: t, node: nodesById.get(id), nodesById, placementsByParent }),
  });
  ctrl.toggle('map_chip', 'B');
  assert.equal(ctrl.isOpen(), true);
  ctrl.toggle('map_chip', 'B');
  assert.equal(ctrl.isOpen(), false);
});

test('UXIN C (Drop-to-Capture + Undo Toast), UXIN E (Tear-Off Tabs), Altitude Bands, Derived Media Drawer & external_ref Card', () => {
  const items = extractCaptureItems({
    files: [{ name: 'receipt.png', type: 'image/png', size: 1024 }],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].needsDerived, true);

  const plan = buildCapturePlan({
    containerId: 'c-1',
    items,
    activeFocusFilter: { topic: 'finance', context_id: 'ctx-q4', tags: ['tax'] },
    dropCoords: { x: 120, y: 80 },
  });
  assert.equal(plan[0].nodePayload.topic, 'finance');
  assert.equal(plan[0].nodePayload.context_id, 'ctx-q4');
  assert.equal(plan[0].derivedPayload.extractor, 'local_ocr');

  const doc = createMockDoc();
  const root = doc.createElement('div');
  let undone = false;
  showUndoToast({ doc, hostEl: root, message: 'Captured 1 item.', onUndo: () => (undone = true), durationMs: 0 });
  root.querySelector('.tk-undo-toast').querySelector('button').click();
  assert.equal(undone, true);

  const tabPlacement = { id: 'pl-tab-2', parent_id: 'tabs-1', child_id: 'child-2', tab_order: 2, rev: 3 };
  const colPlan = computeTearOffPlan({
    tabsContainerId: 'tabs-1',
    tabPlacement,
    targetMode: 'columns',
    existingSiblingPlacements: [{ col: 0 }, { col: 1 }],
  });
  assert.equal(colPlan.placementPatch.tab_order, null);
  assert.equal(colPlan.placementPatch.col, 2);

  const spatialPlan = computeTearOffPlan({
    tabsContainerId: 'tabs-1',
    tabPlacement,
    targetMode: 'spatial',
    dropCoords: { x: 420, y: 150 },
  });
  assert.equal(spatialPlan.placementPatch.x, 420);

  const addTabPlan = computeAddToTabStripPlan({
    tabsContainerId: 'tabs-1',
    cardPlacement: { id: 'pl-card', child_id: 'card-9' },
    existingTabPlacements: [{ tab_order: 1 }, { tab_order: 2 }],
  });
  assert.equal(addTabPlan.newPlacementPayload.tab_order, 3);

  const nodesById = new Map([
    ['r', { id: 'r', role: 'container', kind: 'map', title: 'Root' }],
    ['m1', { id: 'm1', role: 'element', kind: 'media', title: 'Clip.mp3' }],
    [
      'd1',
      {
        id: 'd1',
        role: 'element',
        kind: 'text',
        title: 'OCR Page 1',
        trust_status: 'not checked',
        content_json: '{"text":"Invoice total $420"}',
      },
    ],
    [
      'band-2',
      {
        id: 'band-2',
        role: 'element',
        kind: 'altitude_band',
        title: 'Area',
        properties_json: '{"level":2,"scale":"default"}',
      },
    ],
  ]);
  const edges = [
    { id: 'e-alt', from_id: 'm1', to_id: 'band-2', kind: 'at_altitude' },
    {
      id: 'e-der',
      from_id: 'd1',
      to_id: 'm1',
      kind: 'derived_from',
      properties_json: '{"extractor":"omlx_ocr","timestamp_ms":2000}',
    },
  ];
  const alt = resolveAltitudeForNode({ nodeId: 'm1', rootNodeId: 'r', nodesById, edges, placements: [] });
  assert.equal(alt.source, 'explicit_band');
  assert.equal(alt.level, 2);

  const derived = findDerivedNodesForMedia('m1', nodesById, edges);
  assert.equal(derived.length, 1);
  const drawer = renderDerivedMediaDrawer({ doc, mediaNode: nodesById.get('m1'), derivedItems: derived });
  assert.ok(drawer.allText.includes('not checked'));
  assert.ok(drawer.allText.includes('Invoice total'));

  const extNode = {
    id: 'ext-9',
    kind: 'external_ref',
    title: 'External Research Doc',
    content_json: JSON.stringify({
      target_tier: 'tier2_research',
      target_node_id: 'doc-7',
      snapshot_hash: 'b'.repeat(64),
    }),
  };
  assert.equal(parseExternalRef(extNode).target_node_id, 'doc-7');
  const extCard = renderExternalRefCard({ doc, node: extNode });
  assert.equal(extCard.dataset.quicklookType, 'external_ref');
});
