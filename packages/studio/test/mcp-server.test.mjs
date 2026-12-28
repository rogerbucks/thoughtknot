// proves: zoom_buttons_and_gestures, storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { APP_URI, createStudioMcpHandler, expandHome, loadUserStudioConfig } from '../src/mcp-server.mjs';

test('Studio MCP server exposes Tier 2 research tools + MCP App UI, forces not-checked proposals, and blocks private zone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-mcp-'));
  try {
    const { handleRequest } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'no-studio-config.json'),
    });

    // 1. Initialize & list resources/tools.
    const init = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
    assert.equal(init.result.serverInfo.name, 'thoughtknot-studio');

    const resList = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} });
    assert.equal(resList.result.resources[0].uri, APP_URI);
    assert.equal(resList.result.resources[0].mimeType, 'text/html;profile=mcp-app');

    const resRead = await handleRequest({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: APP_URI } });
    const html = resRead.result.contents[0].text;
    assert.ok(html.includes('ThoughtKnot Mission Studio'));
    assert.ok(html.includes('routeConnector'));
    for (const idAttr of ['lensMission', 'lensCanvas', 'lensPlan', 'lensFinance', 'lensGovernance', 'lensResearch', 'lensPublisher', 'btnReview', 'btnHistory', 'researchAreaWrap', 'presetSelect', 'themeMenuBtn', 'floatingFilterBar', 'zoomResetBtn', 'ArbuxSans', 'toolLasso', 'btnSavePreset', 'btnDraftMission']) {
      assert.ok(html.includes(idAttr), `Expected Side Pane HTML to include ${idAttr}`);
    }
    const navOrder = ['lensMission', 'lensCanvas', 'lensPlan', 'lensFinance', 'lensGovernance', 'lensResearch', 'lensPublisher'].map((id) => html.indexOf(`id="${id}"`));
    for (let i = 1; i < navOrder.length; i += 1) {
      assert.ok(navOrder[i] > navOrder[i - 1], `Expected mode tab ${i} to appear after tab ${i - 1}`);
    }
    assert.ok(html.includes('publishContext'), 'Expected Publisher lens to track active mode context');
    assert.ok(html.includes('id="btnPrint" class="mm-icon-btn" type="button" hidden'), 'Expected Print to be a Publish-only option');
    assert.ok(html.indexOf('id="btnPrint"') > html.indexOf('id="lensPublisher"'), 'Expected Print to appear in Publish controls, not the top icon bar');
    const settingsPanelIdx = html.indexOf('id="themeMenuPanel"');
    const settingsDisplayIdx = html.indexOf('id="settingsDisplaySection"');
    const zoomCtrlIdx = html.indexOf('class="ui-zoom-ctrl"');
    const navTabsIdx = html.indexOf('class="mm-nav-tabs"');
    assert.ok(settingsPanelIdx > 0 && settingsDisplayIdx > settingsPanelIdx, 'Expected Settings popover to house System + Display sections');
    for (const movedId of ['btnBackup', 'btnRefresh', 'btnHistory']) {
      const idx = html.indexOf(`id="${movedId}"`);
      assert.ok(idx > settingsPanelIdx && idx < settingsDisplayIdx, `Expected ${movedId} to live inside the Settings popover`);
    }
    assert.ok(zoomCtrlIdx > settingsDisplayIdx && zoomCtrlIdx < navTabsIdx, 'Expected UI zoom control to be the rightmost control in the top icon bar');
    assert.ok(html.includes('class="mm-zoom-body"') && html.indexOf('class="mm-zoom-body"') > html.indexOf('</header>'), 'Expected zoom body to sit below the header so zoom buttons stay pixel-locked');
    assert.ok(html.includes('aria-label="Research area"'), 'Expected topicSelect to be labeled as Research area');
    for (const removedId of ['modeView', 'modeEdit', 'modeReview', 'modeHistory', 'lensReview', 'lensHistory']) {
      assert.ok(!html.includes(`id="${removedId}"`), `Expected redundant ${removedId} control to be removed`);
    }
    assert.ok(html.includes('[hidden] { display: none !important; }'), 'Expected [hidden] CSS rule');
    assert.ok(html.includes('flex-direction: column;') && html.includes("aria-orientation', 'vertical'"), 'Expected vertical map zoom/fit toolbar');
    assert.ok(html.includes('__TK_KANBAN_BOARD__') && html.includes('.kb-board'), 'Expected Kanban Board Map module and styles in MCP App HTML');
    assert.ok(
      html.includes('__TK_EXECUTION_VIEWS__') &&
        html.includes('__TK_DECISION_LOG__') &&
        html.includes('.ex-agenda-grid') &&
        html.includes('.ex-matrix-grid') &&
        html.includes('.dl-grid'),
      'Expected Option A+B Execution Views and Decision Log modules/styles in MCP App HTML',
    );

    const tools = await handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} });
    const openTool = tools.result.tools.find((t) => t.name === 'open_thoughtknot_studio');
    assert.equal(openTool._meta.ui.resourceUri, APP_URI);
    assert.equal(openTool._meta['com.google.antigravity/ui'].entrypoints.length, 2);

    // 2. Any attempt to pass zone="private" is rejected hard.
    const privAttempt = await handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'studio_list', arguments: { collection: 'items', zone: 'private' } },
    });
    assert.equal(privAttempt.error.code, -32602);

    // 3. Proposing a note as "official" is refused; valid proposal saves as "not checked".
    const spoofOfficial = await handleRequest({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'studio_propose_note', arguments: { name: 'Bad', status: 'official' } },
    });
    assert.equal(spoofOfficial.result.isError, true);

    const n1 = await handleRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'studio_propose_note',
        arguments: { id: 'note-alpha', name: 'Architecture Note', note: 'Zero lock-in research graph', goal_ids: ['goal-03'] },
      },
    });
    assert.equal(n1.result.structuredContent.record.trust_status, 'not checked');

    const n2 = await handleRequest({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'studio_propose_note', arguments: { id: 'note-beta', name: 'MCP Bridge', note: 'Connects Gemini cleanly' } },
    });
    assert.equal(n2.result.structuredContent.record.trust_status, 'not checked');

    const c1 = await handleRequest({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'studio_propose_connector',
        arguments: { id: 'rel-1', from: 'note-alpha', to: 'note-beta', label: 'uses', why: 'Tier 2 research only' },
      },
    });
    assert.equal(c1.result.structuredContent.record.trust_status, 'not checked');

    // 4. Search & open_thoughtknot_studio return live structuredContent.
    const srch = await handleRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'studio_search', arguments: { query: 'lock-in', goalId: 'goal-03' } },
    });
    assert.equal(srch.result.structuredContent.count, 1);
    assert.equal(srch.result.structuredContent.results[0].record_id, 'note-alpha');

    const opened = await handleRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'open_thoughtknot_studio', arguments: {} },
    });
    assert.equal(opened.result.structuredContent.counts.items, 2);
    assert.equal(opened.result.structuredContent.counts.relations, 1);

    // 5. App-only save & delete work and cannot mark official.
    const appOfficial = await handleRequest({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'studio_app_save', arguments: { collection: 'items', record: { id: 'note-alpha', topic: 'workspace-main', status: 'official', rev: 2 } } },
    });
    assert.equal(appOfficial.result.isError, true);

    const appDel = await handleRequest({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'studio_app_delete', arguments: { collection: 'relations', id: 'rel-1' } },
    });
    assert.equal(appDel.result.structuredContent.counts.relations, 0);

    // 6. studio_intake_run calls runIntake(store, opts) cleanly without throwing.
    const intake = await handleRequest({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: { name: 'studio_intake_run', arguments: { ocrMode: 'none' } },
    });
    assert.equal(intake.result.isError, undefined);
    assert.equal(intake.result.structuredContent.zone, 'research');

    // 7. Mission goals + comments + journal version history & forward-logged restore work end-to-end.
    const gCreate = await handleRequest({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: { name: 'studio_app_save', arguments: { collection: 'goals', record: { id: 'goal-v1', topic: 'workspace-main', title: 'Initial Title', trust_status: 'not checked', rev: 1 } } },
    });
    assert.equal(gCreate.result.structuredContent.counts.goals, 1);
    const gUpdate = await handleRequest({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: { name: 'studio_app_save', arguments: { collection: 'goals', record: { id: 'goal-v1', topic: 'workspace-main', title: 'Changed Title', trust_status: 'not checked', rev: 2 } } },
    });
    const updateVer = gUpdate.result.structuredContent.journal.find((j) => j.recordId === 'goal-v1' && j.action === 'update');
    assert.ok(updateVer);
    const restored = await handleRequest({
      jsonrpc: '2.0',
      id: 17,
      method: 'tools/call',
      params: { name: 'studio_app_restore', arguments: { versionId: updateVer.id } },
    });
    assert.equal(restored.result.structuredContent.goals.find((g) => g.id === 'goal-v1').title, 'Initial Title');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Studio MCP server loads portable ~/ paths from user studio.json config when env vars are unset', async () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-home-'));
  try {
    const cfgPath = path.join(fakeHome, 'studio.json');
    const bridgePath = path.join(fakeHome, 'bridge.js');
    fs.writeFileSync(bridgePath, 'window.__tkTestBridge = true;');
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        vaultRoot: '~/my-vault',
        mcpBridgeJsPath: '~/bridge.js',
      }),
    );

    assert.equal(expandHome('~/my-vault', fakeHome), path.join(fakeHome, 'my-vault'));
    const cfg = loadUserStudioConfig(cfgPath, fakeHome);
    assert.equal(cfg.vaultRoot, path.join(fakeHome, 'my-vault'));
    assert.equal(cfg.mcpBridgeJsPath, bridgePath);

    const prevVault = process.env.STUDIO_VAULT_ROOT;
    const prevBridge = process.env.STUDIO_MCP_BRIDGE_JS;
    delete process.env.STUDIO_VAULT_ROOT;
    delete process.env.STUDIO_MCP_BRIDGE_JS;
    try {
      const absCfgPath = path.join(fakeHome, 'studio-abs.json');
      fs.writeFileSync(
        absCfgPath,
        JSON.stringify({
          vaultRoot: path.join(fakeHome, 'my-vault'),
          mcpBridgeJsPath: bridgePath,
        }),
      );
      const { handleRequest } = createStudioMcpHandler({ configPath: absCfgPath });
      const resRead = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: APP_URI } });
      assert.ok(resRead.result.contents[0].text.includes('__tkTestBridge'));
    } finally {
      if (prevVault !== undefined) process.env.STUDIO_VAULT_ROOT = prevVault;
      if (prevBridge !== undefined) process.env.STUDIO_MCP_BRIDGE_JS = prevBridge;
    }
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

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

  // 6. Varied categorical palette assigns distinct colors across adjacent nodes and columns
  const { buildAtlasColorMap } = sandbox.window.__TK_ATLAS__;
  assert.equal(typeof buildAtlasColorMap, 'function');
  const cmap = buildAtlasColorMap(nodes);
  assert.notEqual(cmap.s1, cmap.s2, 'adjacent nodes in col 0 must have distinct hues');
  assert.notEqual(cmap.s1, cmap.m1, 'connected nodes across adjacent columns must have distinct hues for source->target gradients');
  assert.notEqual(cmap.t1, cmap.t2);
  assert.notEqual(cmap.t2, cmap.t3);
  assert.match(css, /--atlas-cat-0:/);
  assert.match(css, /--atlas-cat-9:/);
});

test('Unified Review Inbox surfaces signals (feeds), not-checked intake/AI proposals, and comments', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-review-'));
  try {
    const { handleRequest } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'no-studio-config.json'),
    });

    // 1. Built MCP App HTML includes the Review Inbox module.
    const resRead = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: APP_URI } });
    const html = resRead.result.contents[0].text;
    assert.ok(html.includes('__TK_REVIEW_INBOX__'), 'Expected Review Inbox module in MCP App HTML');
    assert.ok(html.includes('Signals, Needs Check, Notes &amp; Actions'), 'Expected updated Review button tooltip');

    // 2. Save a signal into feeds, propose a not-checked note, and add a comment.
    const sigSave = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'studio_app_save',
        arguments: {
          collection: 'feeds',
          record: { id: 'sig-1', topic: 'workspace-main', title: 'Vendor price change', channel: 'email', status: 'open', summary: 'Renewal quote increased 12%', rev: 1 },
        },
      },
    });
    assert.ok(!sigSave.result.isError);
    assert.equal(sigSave.result.structuredContent.feeds.length, 1);
    assert.equal(sigSave.result.structuredContent.counts.feeds, 1);

    const noteProp = await handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'studio_propose_note', arguments: { id: 'note-1', name: 'Draft finding', note: 'Needs human check' } },
    });
    assert.equal(noteProp.result.structuredContent.record.trust_status, 'not checked');

    const commSave = await handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'studio_app_save',
        arguments: {
          collection: 'comments',
          record: { id: 'ann-1', topic: 'workspace-main', itemId: 'note-1', kind: 'action', status: 'open', body: 'Check numbers', rev: 1 },
        },
      },
    });
    const snap = commSave.result.structuredContent;
    assert.equal(snap.feeds.length, 1);
    assert.equal(snap.items.length, 1);
    assert.equal(snap.comments.length, 1);
    assert.ok(Array.isArray(snap.files));

    // 3. Unit-test computeInboxSummary & renderReviewInbox in a lightweight DOM sandbox.
    const code = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
    const makeEl = (tag) => {
      const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        style: {},
        children: [],
        appendChild(c) { this.children.push(c); return c; },
      };
      return node;
    };
    const sandbox = { window: {}, document: { createElement: makeEl } };
    vm.runInNewContext(code, sandbox);

    const api = sandbox.window.__TK_REVIEW_INBOX__;
    assert.equal(typeof api.computeInboxSummary, 'function');
    const summary = api.computeInboxSummary({
      feeds: [
        ...snap.feeds,
        { id: 'sig-closed', title: 'Old alert', status: 'dismissed' },
      ],
      items: [
        ...snap.items,
        { id: 'note-ok', name: 'Already accepted', trust_status: 'my link' },
      ],
      files: [{ id: 'file-1', name: 'scan.pdf', trust_status: 'not checked' }],
      relations: [{ id: 'rel-1', from: 'note-1', to: 'note-ok', label: 'supports', trust_status: 'not checked' }],
      comments: [
        ...snap.comments,
        { id: 'ann-done', itemId: 'note-1', kind: 'note', status: 'resolved', body: 'Done' },
      ],
    });
    assert.equal(summary.openSignals.length, 1, 'only open signals count');
    assert.equal(summary.needsCheck.length, 3, 'not-checked item + file + relation count');
    assert.equal(summary.openComments.length, 1, 'only open comments count');
    assert.equal(summary.totalOpen, 5, 'totalOpen aggregates signals + needsCheck + comments');

    const tree = api.renderReviewInbox({
      feeds: snap.feeds,
      items: snap.items,
      files: [{ id: 'file-1', name: 'scan.pdf', trust_status: 'not checked' }],
      relations: [],
      comments: snap.comments,
    });
    const collectText = (n) => [n.textContent, ...(n.children || []).map(collectText)].filter(Boolean).join(' | ');
    const rendered = collectText(tree);
    assert.ok(rendered.includes('Incoming Signals'));
    assert.ok(rendered.includes('Vendor price change'));
    assert.ok(rendered.includes('Needs Check'));
    assert.ok(rendered.includes('Draft finding'));
    assert.ok(rendered.includes('scan.pdf'));
    assert.ok(rendered.includes('Check numbers'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
