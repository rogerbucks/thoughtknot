// proves: storage_contract, views_in_the_note
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { LIVE_MISSION_STORES } from '../src/mcp-tools-schema.mjs';
import { createStudioServer } from '../src/server.mjs';
import '../web/known-names.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const WEB_DIR = path.resolve(import.meta.dirname, '../web');
const SRC_DIR = path.resolve(import.meta.dirname, '../src');

function makeFakeDoc() {
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      type: '',
      disabled: false,
      style: {},
      attrs: {},
      children: [],
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
      },
      appendChild(child) {
        el.children.push(child);
        return child;
      },
    };
    return el;
  }
  return { createElement: makeEl };
}

function walkText(node) {
  if (!node) return '';
  return [node.textContent || '', ...(node.children || []).map(walkText)].filter(Boolean).join(' ');
}

function findByClass(node, cls, out = []) {
  if (!node) return out;
  if (
    String(node.className || '')
      .split(/\s+/)
      .includes(cls)
  )
    out.push(node);
  for (const c of node.children || []) findByClass(c, cls, out);
  return out;
}

function makeMockSqlCipherFetch(storeData, derivedPayload) {
  return async (urlStr) => {
    const u = new URL(urlStr);
    if (u.pathname === '/v1/capabilities') {
      return new Response(JSON.stringify({ ok: true, adapter: 'sqlcipher-http' }), { status: 200 });
    }
    if (u.pathname === '/v1/admin/backup-status') {
      return new Response(JSON.stringify({ count: 2, latest: 'snap-2' }), { status: 200 });
    }
    if (u.pathname === '/v1/derived') {
      return new Response(JSON.stringify(derivedPayload), { status: 200 });
    }
    const m = /^\/v1\/stores\/([^/]+)\/items$/.exec(u.pathname);
    if (m) {
      const store = decodeURIComponent(m[1]);
      return new Response(JSON.stringify({ items: storeData[store] || [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: `Unhandled mock route: ${u.pathname}` }), { status: 404 });
  };
}

function makeMemoryKeyProvider() {
  let key = crypto.randomBytes(32);
  return {
    getKey: () => key,
    setKey: (buf) => {
      key = Buffer.from(buf);
    },
  };
}

test('Dashboard module builds compact current-state view without big-number KPI wall', () => {
  const files = ['mm-dashboard-money.js', 'mm-dashboard.js'];
  const code = files.map((file) => fs.readFileSync(path.join(WEB_DIR, file), 'utf8')).join('\n');
  const fakeDoc = makeFakeDoc();
  const sandbox = {
    window: { __TK_REGION__: globalThis.__TK_REGION__, __TK_WORDS__: globalThis.__TK_WORDS__ },
    document: fakeDoc,
  };
  vm.runInNewContext(code, sandbox);

  const api = sandbox.window.__TK_DASHBOARD__;
  assert.equal(typeof api.buildDashboardModel, 'function');
  assert.equal(typeof api.renderDashboardLens, 'function');

  const todayMonth = new Date().toISOString().slice(0, 7);
  const storeMap = {
    goals: [{ id: 'g1', title: 'Ship Unified View', status: 'active', owner: 'Roger' }],
    outcomes: [{ id: 'o1', title: 'Primary Outcome', level: 'primary', status: 'on_track', target_date: '2027-03-01' }],
    now: [
      { id: 'n1', title: 'Verify backup', status: 'open', owner: 'Roger' },
      { id: 'n2', title: 'Closed action', status: 'done', owner: 'Roger' },
    ],
    risks: [{ id: 'r1', title: 'Scope creep', severity: 'high', status: 'open' }],
    issues: [{ id: 'i1', title: 'Broken link', severity: 'medium', status: 'open' }],
    situations: [],
    schedule: [],
    recurring_items: [],
    contracts: [{ id: 'c1', title: 'Hosting', expiring_soon: true }],
    spend_ongoing: [],
    spend_one_off: [],
    assets: [],
  };
  const navCalls = [];
  const proofCalls = [];
  const selectedCalls = [];
  const tree = api.renderDashboardLens({
    openReviews: 5,
    state: {
      sqlcipherConnected: true,
      decisions: [{ id: 'd1', title: 'Pick layout', status: 'proposed' }],
      questions: [{ id: 'q1', question: 'Check latency?', priority: 'high' }],
      items: [{ id: 'it1', name: 'Draft note', trust_status: 'not checked' }],
      feeds: [{ id: 'f1', title: 'Alert', status: 'open' }],
      files: [],
      relations: [],
      comments: [],
      watchers: [{ id: 'w1', name: 'Release Monitor', enabled: true }],
      derived: {
        strategic_outcomes: storeMap.outcomes,
        outcome_specs: [{ id: 'sp1', title: 'Cash Floor', current: '$40k', threshold: '$50k', status: 'watch' }],
        situations: { active: [{ id: 'sit1', title: 'Renewal Window', severity: 'warn' }] },
        exceptions: [{ kind: 'alert', label: '1 Expiring Contract', severity: 'warn' }],
        spend_plan: {
          currency: 'AUD',
          today_month: todayMonth,
          monthly_by_scenario: {
            base: [
              { month: todayMonth, closing_cash: 42000, total_out: 3100, ongoing: 2500, one_off: 600, crunch: true },
              { month: '2027-06', closing_cash: 55000, total_out: 2400, ongoing: 2400, one_off: 0, crunch: false },
            ],
          },
        },
        assets: { currency: 'AUD', totals: { net_equity: 120000 } },
        contracts: { currency: 'AUD', items: storeMap.contracts },
        orchestrator: {
          projects: [{ id: 'p1', name: 'Core Studio', now_open_count: 1 }],
          tier1_mailbox_notice: { unread_count: 2 },
        },
      },
    },
    getStoreList: (k) => storeMap[k] || [],
    onSelect: (store, rec) => selectedCalls.push([store, rec.id]),
    onNavigate: (target) => navCalls.push(target),
    onOpenProof: (pid) => proofCalls.push(pid),
  });

  // Zero big-number KPI wells on Dashboard
  assert.equal(findByClass(tree, 'mm-kpi-val').length, 0);
  assert.equal(findByClass(tree, 'mm-wells').length, 0);

  const txt = walkText(tree);
  assert.ok(txt.includes('SQLCipher Live'));
  assert.ok(txt.includes('5 Review'), 'the number that the button in the top bar shows');
  assert.ok(txt.includes('Primary Outcome'));
  assert.ok(txt.includes('Cash Floor'));
  assert.ok(txt.includes('Renewal Window'));
  assert.ok(txt.includes('Core Studio'));
  assert.ok(txt.includes('Tier-1 Local Notice'));
  assert.ok(txt.includes('1 expiring'));

  // Clicking a pill navigates to target view; proof button triggers proof inspector
  const pills = findByClass(tree, 'mm-dash-pill');
  pills[0].onclick();
  assert.equal(navCalls[0], 'plan');

  const proofBtns = findByClass(tree, 'mm-dash-proof');
  assert.ok(proofBtns.length >= 2);
  proofBtns[0].onclick();
  assert.equal(proofCalls[0], 'kpi-cash-floor');

  // Clicking a row opens the inspector drawer
  const rows = findByClass(tree, 'mm-dash-row');
  rows[0].onclick();
  assert.equal(selectedCalls.length, 1);

  // Local fallback mode (no derived) still renders cleanly
  const fallbackModel = api.buildDashboardModel({
    sqlcipherConnected: false,
    spendOngoing: [{ monthly_aud: 1200 }],
    assets: [{ value_aud: 50000 }],
    contracts: [{ id: 'c2' }],
  });
  assert.equal(fallbackModel.sqlcipherConnected, false);
  assert.equal(fallbackModel.finance.hasDerived, false);
  assert.equal(fallbackModel.finance.rows.length, 4);
});

test('Strategy view removes big-number Executive KPI Wells card', () => {
  const appSrc = fs.readFileSync(path.join(WEB_DIR, 'mcp-app.js'), 'utf8');
  const start = appSrc.indexOf('function renderMissionLens(');
  const end = appSrc.indexOf('function renderPublisherLens(');
  assert.ok(start > 0 && end > start);
  const missionBody = appSrc.slice(start, end);
  assert.ok(!missionBody.includes('mm-kpi-val'), 'Strategy view must not render mm-kpi-val big numbers');
  assert.ok(!missionBody.includes('mm-wells'), 'Strategy view must not render mm-wells KPI wall');
  assert.ok(!missionBody.includes('Executive KPI Wells'), 'Executive KPI Wells comment/block must be removed');
});

test('MCP handler and ThoughtKnot server restore SqlCipherHttpAdapter from thoughtknot.json + sealed token and preserve SQLite3MC isolation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sc-restore-'));
  const vaultDir = path.join(tmpDir, 'vault');
  const cfgDir = path.join(tmpDir, 'cfg');
  fs.mkdirSync(vaultDir, { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });

  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  settingsStore.updateSettings({ sqlcipherUrl: 'http://127.0.0.1:8788' });
  settingsStore.setSecret('sqlcipherToken', 'test-sealed-token-xyz');

  const derivedPayload = {
    spend_plan: { currency: 'AUD', today_month: '2026-12', monthly_by_scenario: { base: [] } },
    assets: { currency: 'AUD', totals: { net_equity: 99000 }, items: [] },
  };
  const mockFetch = makeMockSqlCipherFetch(
    {
      goals: [{ id: 'g-live', payload: { title: 'Live Goal' }, etag: 'rev:1' }],
      outcomes: [{ id: 'o-live', payload: { title: 'Live Outcome' }, etag: 'rev:1' }],
    },
    derivedPayload,
  );

  const mcp = createStudioMcpHandler({
    vaultRoot: vaultDir,
    configPath: path.join(cfgDir, 'thoughtknot.json'),
    settingsStore,
    fetchImpl: mockFetch,
  });
  const srv = createStudioServer({
    vaultRoot: vaultDir,
    configDir: cfgDir,
    settingsStore,
    fetchImpl: mockFetch,
    autoLockMs: 0,
  });
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const isolated = createStudioServer({
    vaultRoot: path.join(tmpDir, 'vault-iso'),
    configDir: cfgDir,
    settingsStore,
    researchKeyHex,
    fetchImpl: () => {
      throw new Error('HTTP SQLCipher must not be called when researchKeyHex is explicitly supplied');
    },
    autoLockMs: 0,
  });

  try {
    // 1. MCP handler loads live stores + derived payload from HTTP SQLCipher adapter
    const snapRes = await mcp.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    const snap = snapRes.result.structuredContent;
    assert.equal(snap.sqlcipherConnected, true);
    assert.equal(snap.missionStores.goals.length, 1);
    assert.equal(snap.missionStores.goals[0].title, 'Live Goal');
    assert.equal(snap.derived.assets.totals.net_equity, 99000);
    assert.ok(snap.derived.spend_plan);

    // 2. HTTP-configured server exposes /api/sqlcipher/capabilities via the restored HTTP adapter.
    await new Promise((resolve, reject) => {
      srv.server.once('error', reject);
      srv.server.listen(0, '127.0.0.1', resolve);
    });
    const srvAddr = srv.server.address();
    const loginRes = await fetch(`http://127.0.0.1:${srvAddr.port}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: srv.accessSecret }),
    });
    assert.equal(loginRes.status, 200);
    const srvCookie = loginRes.headers.get('set-cookie').split(';')[0];
    const capsRes = await fetch(`http://127.0.0.1:${srvAddr.port}/api/sqlcipher/capabilities`, {
      headers: { cookie: srvCookie },
    });
    assert.equal(capsRes.status, 200);
    const srvCaps = await capsRes.json();
    assert.equal(srvCaps.adapter, 'sqlcipher-http');

    // 3. Connected local SQLCipher mission adapter (research.sqlite) is non-null and performs real CRUD + persistence.
    assert.equal(isolated.coordinator.researchDb?.isOpen(), true);
    assert.ok(isolated.coordinator.missionAdapter, 'Expected non-null SQLite3MC missionAdapter');
    const isoCaps = await isolated.coordinator.missionAdapter.capabilities();
    assert.equal(isoCaps.adapter, 'sqlite3mc');

    const created = await isolated.coordinator.missionAdapter.create({
      zone: 'research',
      store: 'goals',
      payload: { id: 'g-iso-rw', title: 'Persist SQLCipher Goal', status: 'active' },
      reason: 'test-rw',
    });
    assert.equal(created.itemId, 'g-iso-rw');
    const fetched = await isolated.coordinator.missionAdapter.get({
      zone: 'research',
      store: 'goals',
      id: 'g-iso-rw',
    });
    assert.equal(fetched?.payload?.title, 'Persist SQLCipher Goal');
    const listed = await isolated.coordinator.missionAdapter.list({ zone: 'research', store: 'goals' });
    assert.ok(listed.some((r) => r.itemId === 'g-iso-rw'));

    const patched = await isolated.coordinator.missionAdapter.patch({
      zone: 'research',
      store: 'goals',
      id: 'g-iso-rw',
      patch: { title: 'Updated SQLCipher Goal' },
      expectedEtag: created.etag,
      reason: 'test-patch',
    });
    assert.equal(patched.item?.payload?.title, 'Updated SQLCipher Goal');

    await new Promise((resolve) => isolated.server.close(resolve));
    const reopened = createStudioServer({
      vaultRoot: path.join(tmpDir, 'vault-iso'),
      configDir: cfgDir,
      settingsStore,
      researchKeyHex,
      autoLockMs: 0,
    });
    try {
      assert.ok(reopened.coordinator.missionAdapter, 'Reopened SQLite3MC missionAdapter must be non-null');
      const persisted = await reopened.coordinator.missionAdapter.get({
        zone: 'research',
        store: 'goals',
        id: 'g-iso-rw',
      });
      assert.equal(persisted?.payload?.title, 'Updated SQLCipher Goal');
      await reopened.coordinator.missionAdapter.remove({
        zone: 'research',
        store: 'goals',
        id: 'g-iso-rw',
        expectedEtag: persisted.etag,
        reason: 'test-remove',
      });
      const afterRemove = await reopened.coordinator.missionAdapter.get({
        zone: 'research',
        store: 'goals',
        id: 'g-iso-rw',
      });
      assert.equal(afterRemove, null);
    } finally {
      reopened.server.close();
    }
  } finally {
    mcp.close();
    srv.server.close();
    isolated.server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Guards: LIVE_MISSION_STORES contains only safe store names and edited files stay <= 390 lines without unsafe HTML sinks', () => {
  assert.ok(LIVE_MISSION_STORES.length > 0);
  for (const s of LIVE_MISSION_STORES) {
    assert.equal(typeof s, 'string', `LIVE_MISSION_STORES entry must be string, got ${typeof s}`);
    assert.match(s, /^[a-z0-9_]+$/, `Invalid store name in LIVE_MISSION_STORES: ${s}`);
  }
  for (const fp of [
    path.join(WEB_DIR, 'mm-dashboard-money.js'),
    path.join(WEB_DIR, 'mm-dashboard.js'),
    path.join(SRC_DIR, 'sqlcipher-adapter.mjs'),
    path.join(SRC_DIR, 'mcp-handlers.mjs'),
    path.join(SRC_DIR, 'mcp-html.mjs'),
    path.join(SRC_DIR, 'mcp-tools-schema.mjs'),
    path.join(SRC_DIR, 'server.mjs'),
  ]) {
    const text = fs.readFileSync(fp, 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${path.basename(fp)} has ${lines} lines (> 390)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${fp} uses unsafe sink`);
  }
});
