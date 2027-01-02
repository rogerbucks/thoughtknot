// Tests for Work-Back Planning engine, MCP tools, fail-closed reads, and shared UI bundle (#3105).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import {
  buildWorkbackGraph,
  classifyWorkbackReadiness,
  computeWorkbackPlan,
  formatWorkbackSummary,
} from '../src/workback-planner.mjs';
import { wbIsoDate } from '../src/workback-graph.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);
const SRC_DIR = path.join(PKG_DIR, 'src');
const WEB_DIR = path.join(PKG_DIR, 'web');

test('single-goal backward trace classifies readiness, dates, critical path, and handles cycles safely', () => {
  const stores = {
    goals: [{ id: 'g-launch', title: 'Launch Alpha', status: 'active', owner: 'Alice', target_date: '2026-06-20' }],
    now: [
      { id: 'n-spec', title: 'Spec complete', status: 'done', owner: 'Alice', duration_days: 2 },
      { id: 'n-api', title: 'Build API', status: 'open', owner: 'Alice', duration_days: 5, depends_on: ['n-spec'] },
      { id: 'n-qa', title: 'Run QA', status: 'open', owner: 'Bob', duration_days: 3, depends_on: ['n-api'] },
      { id: 'n-ui', title: 'Polish UI', status: 'open', owner: 'Cara', duration_days: 2, depends_on: ['n-spec'] },
      { id: 'n-pick', title: 'Confirm floor', status: 'open', owner: 'Cara', floor_status: 'unconfirmed' },
      { id: 'n-deploy', title: 'Deploy', status: 'blocked', owner: 'Bob', depends_on: ['n-qa', 'n-ui', 'n-pick'] },
      { id: 'n-cyc-a', title: 'Cycle A', status: 'open', owner: 'Bob', depends_on: ['n-cyc-b'] },
      { id: 'n-cyc-b', title: 'Cycle B', status: 'open', owner: 'Bob', depends_on: ['n-cyc-a'] },
    ],
    issues: [{ id: 'iss-1', title: 'Staging outage', status: 'open', affects: ['n-deploy'] }],
  };
  const relations = [
    { from: 'n-deploy', to: 'g-launch', type: 'enables' },
    { from: 'n-cyc-a', to: 'g-launch', type: 'enables' },
  ];

  const plan = computeWorkbackPlan({ goalIds: ['g-launch'], stores, relations, today: '2026-06-15' });
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));

  assert.equal(byId.get('n-spec').readiness.state, 'met');
  assert.equal(byId.get('n-api').readiness.state, 'actionable');
  assert.equal(byId.get('n-qa').readiness.state, 'gap');
  assert.equal(byId.get('n-pick').readiness.state, 'unknown');
  assert.equal(byId.get('n-deploy').readiness.state, 'blocked');
  assert.ok(byId.get('n-deploy').blockerIds.includes('iss-1'));

  // Backward date propagation & overdue flagging
  assert.equal(byId.get('g-launch').latestFinish, '2026-06-20');
  assert.equal(byId.get('g-launch').latestStart, '2026-06-19');
  assert.equal(byId.get('n-deploy').latestFinish, '2026-06-19');
  assert.equal(byId.get('n-qa').latestFinish, '2026-06-18');
  assert.equal(byId.get('n-qa').latestStart, '2026-06-15');
  assert.equal(byId.get('n-api').latestFinish, '2026-06-15');
  assert.equal(byId.get('n-api').latestStart, '2026-06-10');
  assert.equal(byId.get('n-api').overdue, true);

  // Critical path picks longest unfinished chain (n-api -> n-qa -> n-deploy -> g-launch)
  assert.ok(plan.criticalPathIds.includes('n-api'));
  assert.ok(plan.criticalPathIds.includes('n-qa'));
  assert.ok(plan.criticalPathIds.includes('n-deploy'));
  assert.ok(plan.criticalPathIds.includes('g-launch'));

  // Cycle detected without infinite loop
  assert.ok(plan.cycles.length >= 1);

  // Proposals are always reviewable and stamped not checked
  assert.ok(plan.proposals.length >= 2);
  for (const prop of plan.proposals) {
    assert.equal(prop.trust_status, 'not checked');
    assert.equal(prop.source, 'workback_proposal');
  }

  // Missing-all-fields node classifies as unknown
  const bare = classifyWorkbackReadiness({ id: 'x', status: '', owner: '', due: '', raw: {} });
  assert.equal(bare.state, 'unknown');

  const md = formatWorkbackSummary(plan);
  assert.match(md, /Work-Back Plan/);
  assert.match(md, /Launch Alpha/);
  assert.match(md, /trust_status: "not checked"/);
});

test('multi-goal alignment surfaces shared prerequisites, contradictions, owner clashes, cashflow crunches, and reinforcements', () => {
  const stores = {
    goals: [
      { id: 'g-1', title: 'Ship API v2', status: 'active', owner: 'Alice', target_date: '2026-07-10' },
      { id: 'g-2', title: 'Onboard Pilot', status: 'active', owner: 'Bob', target_date: '2026-07-11' },
    ],
    now: [
      {
        id: 'n-auth',
        title: 'Unified Auth',
        status: 'open',
        owner: 'Alice',
        effort: 'high',
        duration_days: 5,
        goal_ids: ['g-1', 'g-2'],
      },
      {
        id: 'n-docs',
        title: 'API Docs',
        status: 'open',
        owner: 'Alice',
        effort: 'high',
        duration_days: 5,
        due: '2026-07-08',
        goal_ids: ['g-1'],
      },
      { id: 'n-billing', title: 'Billing Setup', status: 'open', owner: 'Bob', due: '2026-08-12', goal_ids: ['g-2'] },
    ],
  };
  const relations = [
    { from: 'g-1', to: 'g-2', type: 'supports', why: 'v2 enables pilot onboarding' },
    { from: 'n-docs', to: 'n-billing', type: 'contradicts', why: 'scope freeze conflict' },
  ];
  const derived = { spend_plan: { crunch_months: ['2026-08'] } };

  const graph = buildWorkbackGraph({ stores, relations });
  assert.equal(graph.contradictEdges.length, 1);

  const plan = computeWorkbackPlan({
    goalIds: ['g-1', 'g-2'],
    stores,
    relations,
    today: '2026-07-01',
    derived,
  });

  // Shared prerequisite
  assert.equal(plan.sharedPrerequisites.length, 1);
  assert.equal(plan.sharedPrerequisites[0].id, 'n-auth');
  assert.equal(plan.sharedPrerequisites[0].unlocksCount, 2);
  assert.match(plan.sharedPrerequisites[0].label, /Unlocks 2 goals/);

  // Conflicts: contradiction, owner clash, cashflow crunch
  const kinds = new Set(plan.conflicts.map((c) => c.kind));
  assert.ok(kinds.has('contradiction'), 'expected contradiction conflict');
  assert.ok(kinds.has('owner_clash'), 'expected owner_clash conflict');
  assert.ok(kinds.has('cashflow_crunch'), 'expected cashflow_crunch conflict');

  // Reinforcements
  assert.equal(plan.reinforcements.length, 1);
  assert.equal(plan.reinforcements[0].from, 'g-1');
  assert.equal(plan.reinforcements[0].to, 'g-2');
});

test('MCP tools return structured plan, refuse private zone, refuse official proposals, and fail closed when SQLCipher offline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-workback-mcp-'));
  const { handleRequest, store, close } = createStudioMcpHandler({
    vaultRoot: dir,
    configPath: path.join(dir, 'none.json'),
  });
  try {
    store.save({
      zone: 'research',
      collection: 'goals',
      id: 'g-1',
      record: { id: 'g-1', topic: 'workspace-main', title: 'Goal One', status: 'active', target_date: '2026-08-01' },
      source: 'test',
    });
    store.save({
      zone: 'research',
      collection: 'now',
      id: 'n-1',
      record: { id: 'n-1', topic: 'workspace-main', title: 'Step One', status: 'blocked', goal_ids: ['g-1'] },
      source: 'test',
    });

    // Tools listed
    const listRes = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const toolNames = listRes.result.tools.map((t) => t.name);
    assert.ok(toolNames.includes('thoughtknot_workback_plan'));
    assert.ok(toolNames.includes('thoughtknot_workback_propose_steps'));

    // Plan call
    const planRes = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_workback_plan', arguments: { goalIds: ['g-1'], today: '2026-07-20' } },
    });
    assert.ok(!planRes.result.isError);
    assert.match(planRes.result.content[0].text, /Goal One/);
    assert.equal(planRes.result.structuredContent.readiness.counts.blocked, 1);

    // Reject private zone
    const privRes = await handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_workback_plan', arguments: { zone: 'private' } },
    });
    assert.equal(privRes.error.code, -32602);

    // Refuse official status on propose_steps
    const officialRes = await handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_workback_propose_steps',
        arguments: { steps: [{ title: 'Fake official', trust_status: 'official' }] },
      },
    });
    assert.equal(officialRes.result.isError, true);
    assert.match(officialRes.result.content[0].text, /official/i);

    // Accept valid reviewed proposal -> stamped not checked
    const saveRes = await handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_workback_propose_steps',
        arguments: { steps: [{ id: 'wb-step-1', title: 'Unblock Step One', why: 'Clear blocker', goal_ids: ['g-1'] }] },
      },
    });
    assert.ok(!saveRes.result.isError);
    assert.equal(saveRes.result.structuredContent.savedCount, 1);
    const saved = store.get('research', 'now', 'wb-step-1');
    assert.equal(saved.trust_status, 'not checked');
    assert.equal(saved.source, 'workback_proposal');

    // Fail-closed read when SQLCipher is configured but disconnected
    const failClosedRes = await dispatchToolCall(
      6,
      'thoughtknot_workback_plan',
      {},
      {
        store,
        sqlcipherConfigured: true,
        sqlcipherAdapter: null,
        collectSnapshot: async () => ({
          sqlcipherConnected: false,
          missionStores: {},
          relations: [],
          items: [],
          decisions: [],
        }),
      },
    );
    assert.equal(failClosedRes.result.isError, true);
    assert.match(failClosedRes.result.content[0].text, /SQLCipher is configured but unavailable/i);
  } finally {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shared UI bundle inlines workback core and widget with zero unsafe sinks or Studio branding', () => {
  const html = buildMcpAppHtml();
  assert.ok(html.includes('window.__TK_WORKBACK_CORE__'), 'Expected inlined workback core');
  assert.ok(html.includes('window.__TK_WORKBACK__'), 'Expected workback UI widget');
  assert.ok(html.includes('workbackPlannerCard'), 'Expected card id wired in mcp-app.js');

  // Verify the inlined core executes identically inside a clean browser-like VM context
  const stripEsm = (src) =>
    src
      .replace(/^import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?\s*$/gm, '')
      .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '')
      .replace(/\bexport\s+(?=(?:function|const|let|var)\b)/g, '');
  const coreSrc =
    stripEsm(fs.readFileSync(path.join(SRC_DIR, '../web/workback-graph.js'), 'utf8')) +
    '\n' +
    stripEsm(fs.readFileSync(path.join(SRC_DIR, '../web/workback-planner.js'), 'utf8'));
  const win = {};
  vm.runInNewContext(
    `(function () {\n${coreSrc}\n  window.__TK_WORKBACK_CORE__ = { computeWorkbackPlan, formatWorkbackSummary };\n})();`,
    { window: win, Date, Map, Set, Math, Object, Array, String, Number, Boolean, RegExp },
  );
  const vmPlan = win.__TK_WORKBACK_CORE__.computeWorkbackPlan({
    goalIds: ['g1'],
    stores: { goals: [{ id: 'g1', title: 'Browser Parity', status: 'active', target_date: '2026-09-01' }] },
    today: '2026-08-20',
  });
  assert.equal(vmPlan.targets[0].id, 'g1');

  // Guards: line counts, zero unsafe HTML sinks, zero banned Studio branding
  const banned = /\b(?:ThoughtKnot Studio|Mission Studio|Visual Studio|Unified Studio|Studio UI|Main Studio)\b/i;
  for (const fp of [
    path.join(SRC_DIR, '../web/workback-graph.js'),
    path.join(SRC_DIR, '../web/workback-planner.js'),
    path.join(SRC_DIR, 'workback-mcp.mjs'),
    path.join(SRC_DIR, 'mcp-tool-dispatch.mjs'),
    path.join(SRC_DIR, 'mcp-tools-schema.mjs'),
    path.join(SRC_DIR, 'mcp-html.mjs'),
    path.join(WEB_DIR, 'mm-workback.js'),
  ]) {
    const text = fs.readFileSync(fp, 'utf8');
    const lines = text.trimEnd().split('\n').length;
    if (fp.startsWith(SRC_DIR)) assert.ok(lines <= 385, `${path.basename(fp)} has ${lines} lines (> 385)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${fp} uses unsafe sink`);
    assert.equal(banned.test(text), false, `${fp} contains banned Studio branding`);
  }
});

test('iterative relaxation propagates tightened deadlines across diamond prerequisites', () => {
  // Goal (due 2026-06-20, dur 1 -> ls 2026-06-19) depends on short (dur 1) FIRST, then long (dur 6).
  // Both depend on shared node X (dur 2), which depends on Y (dur 3).
  // Single-visit walk() visited X via short first and left Y stuck at 2026-06-16 instead of 2026-06-11.
  const stores = {
    goals: [
      {
        id: 'g-d',
        title: 'Launch',
        status: 'active',
        owner: 'Alice',
        target_date: '2026-06-20',
        duration_days: 1,
        depends_on: ['n-short', 'n-long'],
      },
    ],
    now: [
      { id: 'n-short', title: 'Short', status: 'open', owner: 'Alice', duration_days: 1, depends_on: ['n-x'] },
      { id: 'n-long', title: 'Long', status: 'open', owner: 'Alice', duration_days: 6, depends_on: ['n-x'] },
      { id: 'n-x', title: 'Shared X', status: 'open', owner: 'Bob', duration_days: 2, depends_on: ['n-y'] },
      { id: 'n-y', title: 'Root Y', status: 'open', owner: 'Cara', duration_days: 3 },
    ],
  };

  const plan = computeWorkbackPlan({ goalIds: ['g-d'], stores, today: '2026-06-01' });
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));

  assert.equal(byId.get('n-long').latestStart, '2026-06-13');
  assert.equal(byId.get('n-x').latestFinish, '2026-06-13');
  assert.equal(byId.get('n-x').latestStart, '2026-06-11');
  assert.equal(byId.get('n-y').latestFinish, '2026-06-11');
  assert.equal(byId.get('n-y').latestStart, '2026-06-08');

  // An item has to be ready on its own day, and another day that is tried takes the place of that.
  const own = { ...stores, now: stores.now.map((one) => (one.id === 'n-x' ? { ...one, due: '2026-06-05' } : one)) };
  const startOf = (targetDates) =>
    computeWorkbackPlan({ goalIds: ['g-d'], stores: own, today: '2026-06-01', targetDates }).nodes.find(
      (n) => n.id === 'n-x',
    ).latestStart;
  assert.equal(startOf({}), '2026-06-03');
  assert.equal(startOf({ 'n-x': '2026-06-09' }), '2026-06-07');
  assert.equal(startOf({ 'n-x': '2026-06-30' }), '2026-06-11');
});

test('cyclic diamond graph completes fast (<50ms) and surfaces cycle warnings in summary', () => {
  const depth = 25;
  const nowItems = [];
  for (let i = 0; i < depth; i += 1) {
    const nextA = i === depth - 1 ? 'cyc-a' : `d-${i + 1}-a`;
    const nextB = i === depth - 1 ? 'cyc-b' : `d-${i + 1}-b`;
    nowItems.push({
      id: `d-${i}-a`,
      title: `Stage ${i}A`,
      status: 'open',
      owner: 'Alice',
      duration_days: 1,
      depends_on: [nextA, nextB],
    });
    nowItems.push({
      id: `d-${i}-b`,
      title: `Stage ${i}B`,
      status: 'open',
      owner: 'Bob',
      duration_days: 1,
      depends_on: [nextA, nextB],
    });
  }
  nowItems.push(
    { id: 'cyc-a', title: 'Cycle A', status: 'open', owner: 'Alice', duration_days: 1, depends_on: ['cyc-b'] },
    { id: 'cyc-b', title: 'Cycle B', status: 'open', owner: 'Bob', duration_days: 1, depends_on: ['cyc-a'] },
  );
  const stores = {
    goals: [
      {
        id: 'g-cyc',
        title: 'Cyclic Diamond',
        status: 'active',
        owner: 'Alice',
        target_date: '2026-12-30',
        depends_on: ['d-0-a', 'd-0-b'],
      },
    ],
    now: nowItems,
  };

  const t0 = performance.now();
  const plan = computeWorkbackPlan({ goalIds: ['g-cyc'], stores, today: '2026-10-01' });
  const elapsedMs = performance.now() - t0;

  assert.ok(elapsedMs < 50, `Expected <50ms on cyclic diamond graph, got ${elapsedMs.toFixed(1)}ms`);
  assert.ok(plan.cycles.length >= 1, 'Expected detected cycle');
  const md = formatWorkbackSummary(plan);
  assert.match(md, /Cycle Warning/i);
  assert.match(md, /cyc-a/);
});

test('wbIsoDate validates real calendar dates and avoids UTC day shift', () => {
  assert.equal(wbIsoDate('2026-02-31'), '');
  assert.equal(wbIsoDate('2026-13-01'), '');
  assert.equal(wbIsoDate('2026-02-29'), '');
  assert.equal(wbIsoDate('2024-02-29'), '2024-02-29');
  assert.equal(wbIsoDate('2026-06-15'), '2026-06-15');
  assert.equal(wbIsoDate('2026-06-15T23:45:00+11:00'), '2026-06-15');
});

test('inferred same-area siblings are tagged inferred: true and never falsely block explicit goals', () => {
  const stores = {
    goals: [
      { id: 'g-area', title: 'Ship Feature', status: 'active', owner: 'Alice', area: 'platform', due: '2026-09-01' },
    ],
    issues: [{ id: 'iss-unlinked', title: 'Unrelated Note', status: 'open', owner: 'Bob', area: 'platform' }],
    risks: [
      { id: 'rsk-unlinked', title: 'Area Risk', status: 'open', severity: 'high', owner: 'Bob', area: 'platform' },
    ],
    now: [{ id: 'n-sibling', title: 'Unrelated Task', status: 'open', owner: 'Cara', area: 'platform' }],
  };

  const graph = buildWorkbackGraph({ stores });
  assert.equal(graph.blockersOf.get('g-area'), undefined);
  assert.equal(graph.prereqsOf.get('g-area'), undefined);
  assert.equal(graph.inferredEdges.length, 3);
  for (const edge of graph.inferredEdges) {
    assert.equal(edge.inferred, true);
    assert.equal(edge.to, 'g-area');
  }

  const plan = computeWorkbackPlan({ goalIds: ['g-area'], stores, today: '2026-08-01' });
  const goal = plan.nodes.find((n) => n.id === 'g-area');
  assert.equal(goal.readiness.state, 'actionable');
  assert.equal(goal.blockerIds.length, 0);
  assert.equal(plan.inferredEdges.length, 3);
});
