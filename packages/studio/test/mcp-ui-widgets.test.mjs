// Checks Mission Studio view layouts, zoom/fit (zoom_buttons_and_gestures), Sankey links, Kanban, Execution Views, and Decision Log.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

test('Strategic Mission Map computeMapFit fills top-to-bottom and only shifts/shrinks when vertical toolbar overlaps', () => {
  const src = fs.readFileSync(new URL('../web/mm-portfolio-map.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox);
  const { computeMapFit } = sandbox.window.__TK_PORTFOLIO_MAP__;
  const vb = { width: 1120, height: 860 };

  // 1. Wide canvas: toolbar on right does not overlap -> full top-to-bottom, centered, zero shrink.
  const wideRect = { left: 0, top: 0, width: 1400, height: 580 };
  const wideTb = { left: 1344, right: 1390, top: 10, bottom: 190, width: 46, height: 180 };
  const wideFit = computeMapFit(wideRect, vb, wideTb);
  const expectedFullK = (580 - 8) / 580; // pad=4 top & bottom
  assert.ok(Math.abs(wideFit.k - expectedFullK) < 1e-4, `expected full-height k≈${expectedFullK}, got ${wideFit.k}`);
  assert.ok(Math.abs(wideFit.x - (vb.width * (1 - expectedFullK)) / 2) < 0.5, 'wide canvas should stay horizontally centered');

  // 2. Medium canvas: centered diagram would touch vertical toolbar -> shifts left with zero shrink.
  const medRect = { left: 0, top: 0, width: 840, height: 580 };
  const medTb = { left: 784, right: 830, top: 10, bottom: 190, width: 46, height: 180 };
  const medFit = computeMapFit(medRect, vb, medTb);
  assert.ok(Math.abs(medFit.k - expectedFullK) < 1e-4, `medium canvas should shift without shrinking (got k=${medFit.k})`);
  assert.ok(medFit.x < (vb.width * (1 - expectedFullK)) / 2, 'medium canvas should shift left to clear toolbar');

  // 3. Narrow canvas: toolbar forces shrink to fit left of vertical toolbar.
  const narRect = { left: 0, top: 0, width: 680, height: 580 };
  const narTb = { left: 624, right: 670, top: 10, bottom: 190, width: 46, height: 180 };
  const narFit = computeMapFit(narRect, vb, narTb);
  const baseScale = Math.min(narRect.width / vb.width, narRect.height / vb.height);
  const offX = (narRect.width - vb.width * baseScale) / 2;
  const renderedRight = offX + (narFit.x + vb.width * narFit.k) * baseScale;
  assert.ok(narFit.k < expectedFullK, 'narrow canvas should shrink when toolbar is in the way');
  assert.ok(renderedRight <= narTb.left - 8 + 0.5, `diagram right (${renderedRight}) should stay clear of toolbar (${narTb.left - 8})`);
});

test('Kanban Board Map classifies record statuses across all five execution lanes', () => {
  const src = fs.readFileSync(new URL('../web/mm-kanban-board.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox);
  const { KANBAN_LANES, classifyKanbanLane } = sandbox.window.__TK_KANBAN_BOARD__;

  assert.deepEqual(
    Array.from(KANBAN_LANES, (l) => l.id),
    ['backlog', 'ready', 'in_progress', 'blocked', 'done'],
  );
  assert.equal(classifyKanbanLane({ status: 'planned' }), 'backlog');
  assert.equal(classifyKanbanLane({ lifecycle_status: 'seed' }), 'backlog');
  assert.equal(classifyKanbanLane({ status: 'open' }), 'ready');
  assert.equal(classifyKanbanLane({ status: 'active' }), 'in_progress');
  assert.equal(classifyKanbanLane({ status: 'in progress' }), 'in_progress');
  assert.equal(classifyKanbanLane({ status: 'blocked' }), 'blocked');
  assert.equal(classifyKanbanLane({ status: 'Slipped' }), 'blocked');
  assert.equal(classifyKanbanLane({ status: 'completed' }), 'done');
  assert.equal(classifyKanbanLane({ kanban_lane: 'blocked', status: 'open' }), 'blocked');
  assert.equal(classifyKanbanLane({}), 'ready');
});

test('Execution Views (Agenda, Workload Heatmap, Priority Matrix, Pulse) and Decision Log compute accurately', () => {
  const kbSrc = fs.readFileSync(new URL('../web/mm-kanban-board.js', import.meta.url), 'utf8');
  const exSrc = fs.readFileSync(new URL('../web/mm-execution-views.js', import.meta.url), 'utf8');
  const dlSrc = fs.readFileSync(new URL('../web/mm-decision-log.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(kbSrc, sandbox);
  vm.runInNewContext(exSrc, sandbox);
  vm.runInNewContext(dlSrc, sandbox);

  const {
    collectFocusAgenda,
    computeWorkloadMatrix,
    classifyPriorityQuadrant,
    computeFlowSummary,
    computeBurndownSeries,
  } = sandbox.window.__TK_EXECUTION_VIEWS__;
  const { normalizeDecisionStatus } = sandbox.window.__TK_DECISION_LOG__;

  // 1. 14-Day Focus Agenda bucketing (fixed reference date)
  const nowMs = Date.parse('2026-12-28T00:00:00Z');
  const agenda = collectFocusAgenda({
    nowMs,
    schedule: [
      { id: 's1', title: 'Past Milestone', target_date: '2026-12-25', status: 'active' },
      { id: 's2', title: 'Done Milestone', target_date: '2026-12-26', status: 'done' },
      { id: 's3', title: 'This Week', target_date: '2027-01-02', status: 'open' },
    ],
    contracts: [{ id: 'c1', title: 'Hosting Renewal', renewal_date: '2027-01-08', status: 'active' }],
    recurringItems: [{ id: 'r1', title: 'Monthly Review', cadence: 'Monthly' }],
  });
  assert.equal(agenda.overdue.length, 1);
  assert.equal(agenda.week1.length, 1);
  assert.equal(agenda.week2.length, 1);
  assert.equal(agenda.recurring.length, 1);

  // 2. Owner Workload Heatmap overload detection
  const heat = computeWorkloadMatrix({
    people: [{ id: 'p1', name: 'Alex' }],
    nowItems: [
      { id: 'n1', owner: 'Alex', status: 'blocked' },
      { id: 'n2', owner: 'Alex', status: 'blocked' },
      { id: 'n3', owner: 'Sam', status: 'active' },
    ],
  });
  const alex = heat.find((r) => r.owner === 'Alex');
  const sam = heat.find((r) => r.owner === 'Sam');
  assert.equal(alex.overloaded, true);
  assert.equal(alex.counts.blocked, 2);
  assert.equal(sam.overloaded, false);
  assert.equal(sam.counts.in_progress, 1);

  // 3. Priority Matrix 2x2 classification
  assert.equal(classifyPriorityQuadrant({ impact: 'high', effort: 'low' }), 'quick_wins');
  assert.equal(classifyPriorityQuadrant({ impact: 'high', effort: 'high' }), 'major_bets');
  assert.equal(classifyPriorityQuadrant({ impact: 'low', effort: 'low' }), 'fill_ins');
  assert.equal(classifyPriorityQuadrant({ impact: 'low', effort: 'high' }), 'reconsider');

  // 4. Flow & Burndown calculations
  const flow = computeFlowSummary({
    nowItems: [{ status: 'done' }, { status: 'blocked' }, { status: 'active' }, { status: 'open' }],
  });
  assert.equal(flow.total, 4);
  assert.equal(flow.donePct, 25);
  assert.equal(flow.blockedPct, 25);
  const burn = computeBurndownSeries({
    schedule: [{ status: 'done' }, { status: 'active' }, { status: 'planned' }, { status: 'done' }],
  });
  assert.equal(burn.total, 4);
  assert.equal(burn.completed, 2);
  assert.equal(burn.remaining, 2);
  assert.equal(burn.points.length, 7);

  // 5. Decision Log status normalization
  assert.equal(normalizeDecisionStatus({ status: 'approved' }), 'decided');
  assert.equal(normalizeDecisionStatus({ status: 'reopened' }), 'revisited');
  assert.equal(normalizeDecisionStatus({ status: 'deprecated' }), 'superseded');
  assert.equal(normalizeDecisionStatus({}), 'proposed');
});

test('Sankey Connection Atlas keeps exact box-to-link sizing, zero port overlap, and full ribbon highlighting', () => {
  const webDir = path.resolve(import.meta.dirname, '../web');
  const css = fs.readFileSync(path.join(webDir, 'mm-chrome.css'), 'utf8');
  const js = fs.readFileSync(path.join(webDir, 'mm-connection-atlas.js'), 'utf8');

  // 1. CSS: Swimlane hover rule must not collapse Sankey ribbons; Sankey highlights filled ribbons through fill-opacity
  assert.match(css, /\.atlas-svg:not\(\.atlas-sankey\)\.atlas-hover-active\s+\.atlas-edge\.atlas-hover-hit\s*\{[^}]*stroke-width:\s*2\.5/);
  assert.match(css, /\.atlas-svg\.atlas-sankey\.atlas-hover-active\s+\.atlas-edge\.atlas-hover-hit\s*\{[^}]*fill-opacity:/);
  assert.doesNotMatch(css, /\.atlas-svg\.atlas-sankey\.atlas-hover-active\s+\.atlas-edge\.atlas-hover-hit\s*\{[^}]*stroke-width:/);

  // 2. Sankey SVG gets atlas-sankey class while Swimlane keeps plain atlas-svg
  const sankeyBlock = js.slice(js.indexOf('function buildSankeySvg'), js.indexOf('function buildSwimlaneSvg'));
  const swimlaneBlock = js.slice(js.indexOf('function buildSwimlaneSvg'), js.indexOf('function renderAtlasWidget'));
  assert.match(sankeyBlock, /class:\s*'atlas-svg atlas-sankey'/);
  assert.doesNotMatch(swimlaneBlock, /atlas-sankey/);
  assert.match(js, /edgeEls\.forEach\(\(eEl,\s*eIdx\)\s*=>/);

  // 3. Execute computeSankeyLayout and verify exact Sankey geometry invariants
  const sandbox = { window: {}, document: {} };
  vm.runInNewContext(js, sandbox);
  const { computeSankeyLayout } = sandbox.window.__TK_ATLAS__;
  assert.equal(typeof computeSankeyLayout, 'function');

  const nodes = [
    { id: 's1', col: 0, code: 'S1', label: 'Source A', value: 600 },
    { id: 's2', col: 0, code: 'S2', label: 'Source B', value: 400 },
    { id: 'm1', col: 1, code: 'M1', label: 'Pool 1', value: 500 },
    { id: 'm2', col: 1, code: 'M2', label: 'Pool 2', value: 500 },
    { id: 't1', col: 2, code: 'T1', label: 'Use X', value: 300 },
    { id: 't2', col: 2, code: 'T2', label: 'Use Y', value: 450 },
    { id: 't3', col: 2, code: 'T3', label: 'Use Z', value: 250 },
  ];
  const edges = [
    { from: 's1', to: 'm2', weight: 200 },
    { from: 's1', to: 'm1', weight: 400 },
    { from: 's2', to: 'm1', weight: 100 },
    { from: 's2', to: 'm2', weight: 300 },
    { from: 'm1', to: 't1', weight: 300 },
    { from: 'm1', to: 't2', weight: 200 },
    { from: 'm2', to: 't2', weight: 250 },
    { from: 'm2', to: 't3', weight: 250 },
  ];

  const layout = computeSankeyLayout({ nodes, edges });
  const eps = 1e-6;

  // Box height must equal max(sum(inH), sum(outH)) for every node here (all >= minBoxH)
  for (const n of nodes) {
    const p = layout.pos[n.id];
    const outs = layout.ribbons.filter((r) => r.from === n.id).sort((a, b) => a.y1Top - b.y1Top);
    const ins = layout.ribbons.filter((r) => r.to === n.id).sort((a, b) => a.y2Top - b.y2Top);
    const outSum = outs.reduce((s, r) => s + r.h, 0);
    const inSum = ins.reduce((s, r) => s + r.h, 0);
    assert.ok(Math.abs(p.h - Math.max(outSum, inSum)) < eps, `node ${n.id} box height (${p.h}) must match max link sum (${Math.max(outSum, inSum)})`);

    // Zero overlap and strict containment on outgoing side
    for (let i = 0; i < outs.length; i++) {
      assert.ok(outs[i].y1Top >= p.y - eps && outs[i].y1Bot <= p.y + p.h + eps, `out ribbon ${i} of ${n.id} stays inside box`);
      if (i > 0) {
        assert.ok(outs[i].y1Top >= outs[i - 1].y1Bot - eps, `out ribbons of ${n.id} must not overlap`);
      }
    }
    // Zero overlap and strict containment on incoming side
    for (let i = 0; i < ins.length; i++) {
      assert.ok(ins[i].y2Top >= p.y - eps && ins[i].y2Bot <= p.y + p.h + eps, `in ribbon ${i} of ${n.id} stays inside box`);
      if (i > 0) {
        assert.ok(ins[i].y2Top >= ins[i - 1].y2Bot - eps, `in ribbons of ${n.id} must not overlap`);
      }
    }
  }

  // Proportionality across all ribbons: weight 400 must be 2x height of weight 200
  const r400 = layout.ribbons.find((r) => r.from === 's1' && r.to === 'm1');
  const r200 = layout.ribbons.find((r) => r.from === 's1' && r.to === 'm2');
  assert.ok(Math.abs(r400.h / r200.h - 2) < eps, 'ribbon thickness must stay strictly proportional to weight');

  // 4. 5+ level Sankey expands svgW and preserves clean non-overlapping column gaps
  const deepNodes = [
    { id: 'c0', col: 0, code: 'L0', label: 'Level 0', value: 100 },
    { id: 'c1', col: 1, code: 'L1', label: 'Level 1', value: 100 },
    { id: 'c2', col: 2, code: 'L2', label: 'Level 2', value: 100 },
    { id: 'c3', col: 3, code: 'L3', label: 'Level 3', value: 100 },
    { id: 'c4', col: 4, code: 'L4', label: 'Level 4', value: 100 },
    { id: 'c5', col: 5, code: 'L5', label: 'Level 5', value: 100 },
  ];
  const deepEdges = [
    { from: 'c0', to: 'c1', weight: 100 },
    { from: 'c1', to: 'c2', weight: 100 },
    { from: 'c2', to: 'c3', weight: 100 },
    { from: 'c3', to: 'c4', weight: 100 },
    { from: 'c4', to: 'c5', weight: 100 },
  ];
  const deep = computeSankeyLayout({ nodes: deepNodes, edges: deepEdges });
  assert.equal(deep.colIndices.length, 6);
  assert.ok(deep.svgW > 1120, `6-level Sankey should expand svgW (${deep.svgW}) past 1120`);
  for (let i = 1; i < deep.colIndices.length; i++) {
    const prevX = deep.colXMap[deep.colIndices[i - 1]];
    const nextX = deep.colXMap[deep.colIndices[i]];
    assert.ok(nextX - (prevX + deep.colW) >= 100, `column gap ${i - 1}->${i} must stay >= 100px`);
  }

  // 5. Skip-level link (col 0 -> col 2 bypassing col 1) routes through a dedicated corridor without crossing any col 1 node
  const skipNodes = [
    { id: 'a1', col: 0, code: 'A1', label: 'Direct Source', value: 200 },
    { id: 'a2', col: 0, code: 'A2', label: 'Normal Source', value: 300 },
    { id: 'b1', col: 1, code: 'B1', label: 'Mid 1', value: 150 },
    { id: 'b2', col: 1, code: 'B2', label: 'Mid 2', value: 150 },
    { id: 'c1', col: 2, code: 'C1', label: 'Dest 1', value: 350 },
    { id: 'c2', col: 2, code: 'C2', label: 'Dest 2', value: 150 },
  ];
  const skipEdges = [
    { from: 'a1', to: 'c1', weight: 200 }, // bypasses col 1!
    { from: 'a2', to: 'b1', weight: 150 },
    { from: 'a2', to: 'b2', weight: 150 },
    { from: 'b1', to: 'c1', weight: 150 },
    { from: 'b2', to: 'c2', weight: 150 },
  ];
  const skip = computeSankeyLayout({ nodes: skipNodes, edges: skipEdges });
  const bypass = skip.ribbons.find((r) => r.from === 'a1' && r.to === 'c1');
  assert.equal(bypass.waypoints.length, 1, 'col 0 -> col 2 link must reserve 1 intermediate corridor in col 1');
  const wp = bypass.waypoints[0];
  for (const midId of ['b1', 'b2']) {
    const mp = skip.pos[midId];
    const clearAbove = wp.y + wp.h <= mp.y + eps;
    const clearBelow = wp.y >= mp.y + mp.h - eps;
    assert.ok(clearAbove || clearBelow, `bypass corridor [${wp.y}, ${wp.y + wp.h}] must not intersect col-1 node ${midId} [${mp.y}, ${mp.y + mp.h}]`);
  }

  // 6. Varied categorical palette assigns distinct colors across adjacent nodes and solid outbound link colors
  const { buildAtlasColorMap } = sandbox.window.__TK_ATLAS__;
  assert.equal(typeof buildAtlasColorMap, 'function');
  const cmap = buildAtlasColorMap(nodes);
  assert.notEqual(cmap.s1, cmap.s2, 'adjacent nodes in col 0 must have distinct hues');
  assert.notEqual(cmap.s1, cmap.m1, 'connected nodes across adjacent columns must have distinct hues');
  assert.notEqual(cmap.t1, cmap.t2);
  assert.notEqual(cmap.t2, cmap.t3);
  assert.doesNotMatch(sankeyBlock, /linearGradient|addFlowGradient/, 'Sankey ribbons must use solid outbound box color, not gradients');
  assert.doesNotMatch(swimlaneBlock, /linearGradient|addFlowGradient/, 'Swimlane links must use solid outbound box color, not gradients');
  assert.match(sankeyBlock, /fill:\s*fromCol/);
  assert.match(swimlaneBlock, /stroke:\s*fromCol/);
  const depJs = fs.readFileSync(path.join(webDir, 'mm-stage3.js'), 'utf8');
  assert.match(depJs, /DEP_PALETTE/);
  assert.match(depJs, /dep-arr-cat-/);
  assert.doesNotMatch(depJs, /linearGradient/);
  assert.match(css, /--atlas-cat-0:/);
  assert.match(css, /--atlas-cat-9:/);
});
