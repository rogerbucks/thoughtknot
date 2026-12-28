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

test('Dependency Graph renders left-to-right layered DAG, edges behind nodes, and multi-hop trace inspector', () => {
  const code = fs.readFileSync(new URL('../web/mm-stage3.js', import.meta.url), 'utf8');
  const makeNode = (tag) => {
    const attrs = {};
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      textContent: '',
      style: {},
      attrs,
      children: [],
      classList: {
        add() {},
        remove() {},
      },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') this.className = String(v); },
      getAttribute(k) { return attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      querySelectorAll() { return []; },
    };
    return node;
  };
  const sandbox = {
    window: {},
    document: {
      createElement: makeNode,
      createElementNS: (_ns, tag) => makeNode(tag),
    },
  };
  vm.runInNewContext(code, sandbox);

  const st3 = sandbox.window.__TK_STAGE3__;
  assert.equal(typeof st3.renderDepsGraphCard, 'function');

  const outcomes = Array.from({ length: 7 }, (_, i) => ({
    id: `out-${i + 1}`,
    title: `Strategic Outcome ${i + 1} with a long descriptive label that should wrap cleanly`,
    status: i === 0 ? 'active' : 'planned',
    owner: 'Roger',
  }));
  const goals = [
    { id: 'goal-1', title: 'Core Platform Milestone', status: 'in_progress', owner: 'Sara' },
    { id: 'goal-2', title: 'Downstream Launch Gate', status: 'blocked', owner: 'Roger' },
  ];
  const relations = [
    { id: 'r1', from: 'outcomes/out-1', to: 'goals/goal-1', label: 'enables' },
    { id: 'r2', from: 'goals/goal-1', to: 'goals/goal-2', label: 'unlocks' },
  ];

  const opened = [];
  const renderOnce = () => st3.renderDepsGraphCard({
    outcomes,
    goals,
    relations,
    onSelect: (store, rec) => opened.push({ store, id: rec.id }),
  });

  const walk = (n, fn) => {
    fn(n);
    for (const c of (n.children || [])) walk(c, fn);
  };
  const findAll = (root, pred) => {
    const out = [];
    walk(root, (n) => { if (pred(n)) out.push(n); });
    return out;
  };

  // 1. Initial render: all 9 nodes (no silent .slice(0,6) truncation), edges layer before nodes layer
  const card1 = renderOnce();
  const svgs = findAll(card1, (n) => n.tagName === 'SVG');
  assert.equal(svgs.length, 1);
  const svg1 = svgs[0];
  const layerClasses = svg1.children.map((c) => c.className);
  const edgeLayerIdx = layerClasses.indexOf('dep-edges');
  const nodeLayerIdx = layerClasses.indexOf('dep-nodes');
  assert.ok(edgeLayerIdx >= 0 && nodeLayerIdx > edgeLayerIdx, 'edges layer must render before nodes layer');

  const nodeGroups = findAll(svg1, (n) => String(n.className).split(/\s+/).includes('dep-node'));
  assert.equal(nodeGroups.length, 9, 'all 7 outcomes + 2 goals render without silent truncation');

  const edgePaths = findAll(svg1, (n) => String(n.className).split(/\s+/).includes('dep-edge'));
  assert.equal(edgePaths.length, 2);
  assert.ok(edgePaths.every((p) => String(p.getAttribute('d')).includes('C ')), 'edges use smooth cubic Bezier curves');

  const tspans = findAll(nodeGroups[0], (n) => n.tagName === 'TSPAN');
  assert.equal(tspans.length, 2, 'long titles wrap across two tspan lines');

  // 2. Click middle node (goal-1) to trace upstream (out-1) & downstream (goal-2) without opening drawer
  const goal1Node = nodeGroups.find((g) => String(g.getAttribute('aria-label')).includes('Core Platform Milestone'));
  assert.ok(goal1Node);
  goal1Node.onclick();
  assert.equal(opened.length, 0, 'single click traces chain without prematurely opening drawer');

  const card2 = renderOnce();
  const nodes2 = findAll(card2, (n) => String(n.className).split(/\s+/).includes('dep-node'));
  const upNodes = nodes2.filter((n) => n.className.includes('is-up'));
  const dnNodes = nodes2.filter((n) => n.className.includes('is-dn'));
  const dimNodes = nodes2.filter((n) => n.className.includes('dep-node-dim'));
  assert.equal(upNodes.length, 1, 'out-1 highlighted as upstream prerequisite');
  assert.equal(dnNodes.length, 1, 'goal-2 highlighted as downstream unlock');
  assert.equal(dimNodes.length, 6, 'unrelated nodes dimmed during trace');

  const inspector = findAll(card2, (n) => String(n.className).includes('dep-inspector'));
  assert.equal(inspector.length, 1, 'trace inspector renders when a node is selected');
  const openBtn = findAll(inspector[0], (n) => n.tagName === 'BUTTON' && n.textContent === 'Open Details →')[0];
  assert.ok(openBtn, 'inspector exposes explicit Open Details button');
  openBtn.onclick();
  assert.deepEqual(opened, [{ store: 'goals', id: 'goal-1' }]);

  // 3. Records without .id and derived.lenses.dependencies still materialize nodes and links
  const card3 = st3.renderDepsGraphCard({
    outcomes: [],
    goals: [{ title: 'Goal Without Explicit Id', status: 'active' }],
    relations: [],
    derived: {
      lenses: {
        dependencies: [
          { label: 'Core Auth Cutover', needs: ['Keychain Migration'], unlocks: ['Goal Without Explicit Id'], status: 'blocked', owner: 'Roger' },
        ],
      },
    },
  });
  const nodes3 = findAll(card3, (n) => String(n.className).split(/\s+/).includes('dep-node'));
  const edges3 = findAll(card3, (n) => String(n.className).split(/\s+/).includes('dep-edge'));
  assert.equal(nodes3.length, 3, 'goal without id + prerequisite + dependency node all render');
  assert.equal(edges3.length, 2, 'needs and unlocks edges materialize from derived.lenses.dependencies');
});

test('Kanban Board Map supports pivoting columns by curated and auto-detected record fields', () => {
  const src = fs.readFileSync(new URL('../web/mm-kanban-board.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox);
  const { CURATED_GROUP_FIELDS, detectKanbanFields, buildKanbanColumns } = sandbox.window.__TK_KANBAN_BOARD__;

  assert.deepEqual(
    Array.from(CURATED_GROUP_FIELDS, (f) => f.id),
    ['status', 'owner', 'priority', 'horizon', 'trust_status', 'store'],
  );

  const sampleCards = [
    { store: 'goals', lane: 'in_progress', owner: 'Alex', rec: { id: 'g1', priority: 'high', horizon: 'Q1', trust_status: 'official', pillar: 'Platform' } },
    { store: 'now', lane: 'ready', owner: 'Sam', rec: { id: 'n1', priority: 'low', trust_status: 'not checked', pillar: 'Growth', url: 'https://example.com' } },
  ];

  // Auto-detects categorical custom fields ('pillar') while ignoring internal/URL/curated keys
  const detected = detectKanbanFields(sampleCards);
  assert.deepEqual(Array.from(detected, (d) => d.id), ['pillar']);

  // Priority pivot
  const byPrio = buildKanbanColumns(sampleCards, 'priority');
  assert.equal(byPrio.columns.find((c) => c.id === 'high').cards.length, 1);
  assert.equal(byPrio.columns.find((c) => c.id === 'low').cards.length, 1);

  // Trust Status pivot keeps 'official' read-only (human-only confirm gate)
  const byTrust = buildKanbanColumns(sampleCards, 'trust_status');
  assert.equal(byTrust.columns.find((c) => c.id === 'official').readOnly, true);
  assert.equal(byTrust.columns.find((c) => c.id === 'not checked').readOnly, false);

  // Store pivot is read-only
  const byStore = buildKanbanColumns(sampleCards, 'store');
  assert.equal(byStore.columns.every((c) => c.readOnly), true);

  // Auto-detected custom field ('pillar') pivot generates mutable patches
  const byPillar = buildKanbanColumns(sampleCards, 'pillar');
  const growthCol = byPillar.columns.find((c) => c.id === 'Growth');
  assert.equal(growthCol.cards.length, 1);
  assert.equal(growthCol.patch.pillar, 'Growth');
});
