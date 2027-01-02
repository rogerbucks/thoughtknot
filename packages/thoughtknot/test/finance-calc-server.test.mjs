// proves: security_contract
// Live finance calculation views (*calc:*), math proof invariants, HTTP route, and MCP/leave-out boundaries.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { updateViewOverride } from '../src/core-repo-crud.mjs';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { aboutOf, assertSource, dropSourced } from '../src/core-view-source.mjs';
import { languageSettings } from '../src/language-settings.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { resolveMcpScope } from '../src/mcp-scope.mjs';
import {
  computeAssetsRollup,
  computeFinanceCalcView,
  computeSpend12m,
  computeSpendPlan,
  summarizeTrust,
  unwrapMissionRecord,
} from '../src/mission-derived-finance.mjs';
import { contractAnnualAmount } from '../src/mission-derived-finance-views.mjs';
import { sumMoney } from '../src/mission-derived-math.mjs';
import { Refusal } from '../src/schema.mjs';
import { createStudioServer } from '../src/server.mjs';
import { handleCoreFinanceRoutes } from '../src/server-core-finance-routes.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { CALC_KINDS, CALC_PRESETS, calcOf, isCalc, readCalc } from '../web/calc-source.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const HUMAN = { actorKind: 'human', actorId: 'human' };

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seedFinanceNodes(repo) {
  const save = (kind, id, title, content, { topic = 'garden', trust_status = 'not checked' } = {}) => {
    const created = repo.createNode(
      {
        id,
        role: 'element',
        kind,
        title,
        topic,
        trust_status: 'not checked',
        content_json: { id, title, ...content },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      },
      HUMAN,
    );
    if (trust_status === 'official') {
      return repo.updateNode(
        created.id,
        created.rev,
        { trust_status: 'official' },
        { ...HUMAN, confirmDigest: computeConfirmDigest(created) },
      );
    }
    return created;
  };

  save(
    'assets',
    'asset-cash',
    'Everyday Bank',
    { category: 'Bank', currency: 'AUD', gross_value: 20000, debt: 0, liquid: true },
    { trust_status: 'official' },
  );
  save(
    'assets',
    'asset-home',
    'Home Equity',
    { category: 'Property', currency: 'AUD', gross_value: 100000, debt: 40000, liquid: false },
    { trust_status: 'not checked' },
  );
  save('assets', 'asset-usd', 'USD Reserve', {
    category: 'Bank',
    currency: 'USD',
    gross_value: 5000,
    debt: 0,
    liquid: true,
  });

  save(
    'spend_ongoing',
    'out-rent',
    'Rent',
    { currency: 'AUD', cadence: 'monthly', amount: 1500.33 },
    { trust_status: 'official' },
  );
  save('spend_ongoing', 'out-power', 'Power', { currency: 'AUD', cadence: 'weekly', amount: 45.55 });
  save('spend_ongoing', 'in-salary', 'Salary', { currency: 'AUD', cadence: 'monthly', amount: 2200, inflow: true });

  save('spend_one_off', 'one-laptop', 'Laptop', { currency: 'AUD', month: '2027-02', amount: 1200.45 });
  save('spend_one_off', 'one-gbp', 'UK Fee', { currency: 'GBP', month: '2027-03', amount: 300 });

  save(
    'contracts',
    'ctr-isp',
    'Fiber ISP',
    { counterparty: 'FiberCo', currency: 'AUD', cost: 1200, end_date: '2027-02-15' },
    { trust_status: 'official' },
  );
  save('contracts', 'ctr-ins', 'Insurance', {
    counterparty: 'SafeCo',
    currency: 'AUD',
    monthly_fixed_max: 110.25,
    end_date: '2028-01-01',
  });
}

test('calc-source and core-view-source allow valid *calc:, reject bad *calc:/app:options, and keep *calc: on dropSourced', (t) => {
  assert.deepEqual(CALC_KINDS, ['cashflow', 'spend_12m', 'assets', 'contracts']);
  assert.equal(CALC_PRESETS.length, 3);

  for (const kind of CALC_KINDS) {
    const src = calcOf(kind);
    assert.equal(src, `*calc:${kind}`);
    assert.equal(isCalc(src), true);
    assert.deepEqual(readCalc(src), { kind });
    assert.equal(aboutOf(src), null);
  }
  assert.equal(calcOf('bad'), null);
  assert.equal(isCalc('bills'), false);
  for (const bad of ['*calc:', '*calc:bad', '*calc:cashflow@garden', '*calc:CASHFLOW', 'cashflow', null, 42]) {
    assert.equal(readCalc(bad), null, String(bad));
  }
  assert.equal(aboutOf('*live:risks@garden'), 'garden');
  assert.equal(aboutOf('bills'), 'bills');

  const dir = makeTempDir(t, 'tk-calc-source-');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  t.after(() => coordinator.close());
  const { researchDb: studioDb, researchRepo: repo } = coordinator;

  repo.createNode({ id: 'garden', role: 'container', kind: 'topics', title: 'Garden', topic: 'garden' }, HUMAN);
  repo.createNode({ id: 'plan', role: 'container', kind: 'note', title: 'Plan', topic: 'garden' }, HUMAN);
  repo.createNode({ id: 'bills', role: 'container', kind: 'note', title: 'Bills', topic: 'garden' }, HUMAN);

  for (const kind of CALC_KINDS) {
    const from = calcOf(kind);
    assert.doesNotThrow(() =>
      assertSource(studioDb.db, { noteId: 'plan', ownerId: 'app:view', deltas: { v: 1, from } }),
    );
    assert.doesNotThrow(() =>
      assertSource(studioDb.db, { noteId: 'plan', ownerId: 'app:draft', deltas: { v: 1, from } }),
    );
  }

  for (const ownerId of ['app:view', 'app:draft']) {
    for (const bad of ['*calc:bad', '*calc:', '*calc:cashflow@garden']) {
      assert.throws(
        () => assertSource(studioDb.db, { noteId: 'plan', ownerId, deltas: { v: 1, from: bad } }),
        (err) => err instanceof Refusal && err.code === 'not_found',
      );
    }
  }

  assert.throws(
    () =>
      assertSource(studioDb.db, { noteId: 'plan', ownerId: 'app:options', deltas: { v: 1, from: '*calc:cashflow' } }),
    (err) => err instanceof Refusal && err.code === 'schema',
  );
  assert.throws(
    () =>
      repo.createViewOverride(
        {
          target_container_id: 'plan',
          owner_id: 'app:options',
          persistence: 'saved',
          deltas_json: { from: '*calc:cashflow' },
        },
        HUMAN,
      ),
    (err) => err instanceof Refusal && err.code === 'schema',
  );

  const calcView = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:view',
      persistence: 'saved',
      name: 'Live Cashflow',
      deltas_json: { v: 1, from: '*calc:cashflow' },
    },
    HUMAN,
  );
  const calcDraft = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:draft',
      persistence: 'saved',
      deltas_json: { v: 1, of: calcView.id, from: '*calc:spend_12m' },
    },
    HUMAN,
  );
  const noteView = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:view',
      persistence: 'saved',
      name: 'Bills View',
      deltas_json: { v: 1, from: 'bills' },
    },
    HUMAN,
  );
  const liveTopicView = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:view',
      persistence: 'saved',
      name: 'Topic Risks',
      deltas_json: { v: 1, from: '*live:risks@garden' },
    },
    HUMAN,
  );

  dropSourced(studioDb.db, ['bills', 'garden', '*calc:cashflow', '*calc:spend_12m']);
  const remaining = studioDb.db
    .prepare('SELECT id FROM view_overrides WHERE deleted_at IS NULL ORDER BY id')
    .pluck()
    .all();
  assert.deepEqual(remaining, [calcDraft.id, calcView.id].sort());
  assert.equal(remaining.includes(noteView.id), false);
  assert.equal(remaining.includes(liveTopicView.id), false);

  // Deleting a note and emptying the Bin preserves *calc: views as well.
  repo.softDeleteNode('bills', repo.getNode('bills').rev, HUMAN);
  const asAt = studioDb.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  const binDir = makeTempDir(t, 'tk-calc-bin-');
  emptyBin(studioDb, { asAt, zoneDir: binDir, blobsDir: path.join(binDir, 'blobs') }, HUMAN);
  const afterBin = studioDb.db
    .prepare('SELECT id FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL')
    .pluck()
    .all('app:view');
  assert.deepEqual(afterBin, [calcView.id]);
});

test('mission-derived-finance & math: unwrapMissionRecord, summarizeTrust, customScenario, spend12m scaling, and computeFinanceCalcView', () => {
  const wrappedOuter = { itemId: 'a1', trust_status: 'official', payload: { title: 'Cash', gross_value: 100 } };
  const wrappedInner = {
    itemId: 'a2',
    trust_status: 'not checked',
    payload: { title: 'Bond', trust_status: 'official' },
  };
  const flat = { id: 'a3', title: 'Flat', trust_status: 'not checked' };

  assert.equal(unwrapMissionRecord(wrappedOuter).trust_status, 'official');
  assert.equal(unwrapMissionRecord(wrappedOuter).id, 'a1');
  assert.equal(unwrapMissionRecord(wrappedInner).trust_status, 'official');
  assert.equal(unwrapMissionRecord(flat).trust_status, 'not checked');

  assert.deepEqual(summarizeTrust([wrappedOuter, wrappedInner, flat, { id: 'a4' }]), {
    checked: 2,
    not_checked: 2,
    total: 4,
  });

  const baseStores = {
    assets: [
      {
        itemId: 'a1',
        trust_status: 'official',
        payload: { title: 'AUD Cash', category: 'Bank', currency: 'AUD', gross_value: 15000, debt: 0, liquid: true },
      },
      {
        itemId: 'a2',
        trust_status: 'not checked',
        payload: {
          title: 'Home',
          category: 'Property',
          currency: 'AUD',
          gross_value: 80000,
          debt: 30000,
          liquid: false,
        },
      },
      {
        itemId: 'a3',
        trust_status: 'official',
        payload: { title: 'USD Cash', category: 'Bank', currency: 'USD', gross_value: 2000, debt: 0, liquid: true },
      },
    ],
    spend_ongoing: [
      {
        itemId: 'o1',
        trust_status: 'official',
        payload: { title: 'Rent', currency: 'AUD', cadence: 'monthly', amount: 1234.56 },
      },
      {
        itemId: 'o2',
        trust_status: 'not checked',
        payload: { title: 'Groceries', currency: 'AUD', cadence: 'weekly', amount: 111.11 },
      },
      {
        itemId: 'o3',
        trust_status: 'official',
        payload: { title: 'Side Income', currency: 'AUD', cadence: 'monthly', amount: 900, inflow: true },
      },
    ],
    spend_one_off: [
      {
        itemId: 'x1',
        trust_status: 'not checked',
        payload: { title: 'Laptop', currency: 'AUD', month: '2027-02', amount: 1500.55 },
      },
      {
        itemId: 'x2',
        trust_status: 'official',
        payload: { title: 'GBP Fee', currency: 'GBP', month: '2027-03', amount: 400 },
      },
    ],
    contracts: [
      {
        itemId: 'c1',
        trust_status: 'official',
        payload: { title: 'Fiber', counterparty: 'FiberCo', currency: 'AUD', cost: 1200, end_date: '2027-02-01' },
      },
      {
        itemId: 'c2',
        trust_status: 'not checked',
        payload: {
          title: 'Cover',
          counterparty: 'SafeCo',
          currency: 'AUD',
          monthly_fixed_max: 85.5,
          end_date: '2028-02-01',
        },
      },
      {
        itemId: 'c3',
        trust_status: 'official',
        payload: { title: 'US SaaS', counterparty: 'CloudCo', currency: 'USD', cost: 300, end_date: '2027-09-01' },
      },
    ],
  };

  const assetsRollup = computeAssetsRollup(baseStores.assets, 'AUD');
  const sp = computeSpendPlan({
    ongoingRows: baseStores.spend_ongoing,
    oneOffRows: baseStores.spend_one_off,
    assetsRollup,
    currency: 'AUD',
    today: '2027-01-01',
    horizonMonths: 12,
    customScenario: { id: 'custom', label: 'Custom', ongoingFactor: 1.25, oneOffFactor: 0.5 },
  });
  assert.ok(sp.scenarios.some((s) => s.id === 'custom' && s.ongoing_factor === 1.25 && s.one_off_factor === 0.5));
  assert.equal(sp.monthly_by_scenario.custom.length, 12);
  assert.equal(sp.monthly_by_scenario.custom[1].one_off, Math.round(1500.55 * 0.5 * 100) / 100);
  assert.notEqual(sp.monthly_by_scenario.custom[11].baseline_delta, 0);

  const s12Base = computeSpend12m({ spendPlan: sp, currency: 'AUD', ongoingFactor: 1, oneOffFactor: 1 });
  const s12Scaled = computeSpend12m({ spendPlan: sp, currency: 'AUD', ongoingFactor: 1.15, oneOffFactor: 1.1 });
  assert.ok(s12Scaled.ongoing_annual > s12Base.ongoing_annual);
  assert.equal(s12Scaled.one_off_12m, 1650.61);

  // All 4 kinds across Base/Stress/Lean/custom presets + cent-exact proof sums + mixed currency warning.
  for (const kind of CALC_KINDS) {
    for (const presetOpts of [
      { preset: 'base', expectPreset: 'base', expectOngoing: 100, expectOneOff: 100 },
      { preset: 'stress', expectPreset: 'stress', expectOngoing: 115, expectOneOff: 110 },
      { preset: 'lean', expectPreset: 'lean', expectOngoing: 85, expectOneOff: 100 },
      {
        preset: 'custom',
        ongoingPct: 120,
        oneOffPct: 50,
        expectPreset: 'custom',
        expectOngoing: 120,
        expectOneOff: 50,
      },
      { ongoingPct: 90, oneOffPct: 105, expectPreset: 'custom', expectOngoing: 90, expectOneOff: 105 },
    ]) {
      const calc = computeFinanceCalcView({
        kind,
        stores: baseStores,
        currency: 'AUD',
        today: '2027-01-01',
        horizonMonths: 12,
        ...presetOpts,
      });
      assert.equal(calc.kind, kind);
      assert.equal(calc.has_data, true);
      assert.equal(calc.currency, 'AUD');
      assert.equal(calc.preset, presetOpts.expectPreset);
      assert.equal(calc.ongoing_pct, presetOpts.expectOngoing);
      assert.equal(calc.one_off_pct, presetOpts.expectOneOff);
      assert.ok(calc.mixed_currency_warning, `${kind} should flag mixed currencies`);
      assert.equal(
        sumMoney(calc.proof.rows.map((r) => r.amount)),
        calc.proof.total,
        `${kind}/${presetOpts.expectPreset} proof rows must sum to exact cent`,
      );
      assert.equal(calc.headline.amount, calc.proof.total);
    }
  }

  // Trust status differences update trust_summary without changing any computed numbers.
  const flipTrust = (rows, trust_status) =>
    rows.map((r) => ({ ...r, trust_status, payload: { ...r.payload, trust_status } }));
  const allUncheckedStores = {
    assets: flipTrust(baseStores.assets, 'not checked'),
    spend_ongoing: flipTrust(baseStores.spend_ongoing, 'not checked'),
    spend_one_off: flipTrust(baseStores.spend_one_off, 'not checked'),
    contracts: flipTrust(baseStores.contracts, 'not checked'),
  };
  for (const kind of CALC_KINDS) {
    const mixed = computeFinanceCalcView({ kind, stores: baseStores, currency: 'AUD', today: '2027-01-01' });
    const unchecked = computeFinanceCalcView({
      kind,
      stores: allUncheckedStores,
      currency: 'AUD',
      today: '2027-01-01',
    });
    assert.ok(mixed.trust_summary.checked > 0);
    assert.equal(unchecked.trust_summary.checked, 0);
    assert.equal(unchecked.trust_summary.not_checked, unchecked.trust_summary.total);
    assert.equal(mixed.headline.amount, unchecked.headline.amount);
    assert.deepEqual(mixed.summary, unchecked.summary);
    assert.equal(mixed.proof.total, unchecked.proof.total);
  }

  assert.throws(() => computeFinanceCalcView({ kind: 'bad', stores: baseStores }), /Invalid finance calc kind/);
  assert.throws(
    () => computeFinanceCalcView({ kind: 'cashflow', stores: baseStores, preset: 'bad' }),
    /Invalid finance calc preset/,
  );
  for (const badPct of [-1, 501, 1e308, Infinity, NaN]) {
    assert.throws(
      () => computeFinanceCalcView({ kind: 'cashflow', stores: baseStores, ongoingPct: badPct }),
      (err) => err instanceof Refusal && err.code === 'schema' && /ongoingPct/.test(err.message),
      `ongoingPct=${String(badPct)}`,
    );
    assert.throws(
      () => computeFinanceCalcView({ kind: 'spend_12m', stores: baseStores, oneOffPct: badPct }),
      (err) => err instanceof Refusal && err.code === 'schema' && /oneOffPct/.test(err.message),
      `oneOffPct=${String(badPct)}`,
    );
  }

  // Finding 1, 2, 6, 7: waterfall values/labels, spend_12m labels & negativeCategories,
  // 60+ month horizon clarity, expired contracts, blank cost fallback, and no circular import.
  const finSource = fs.readFileSync(
    path.resolve(new URL('../src/mission-derived-finance.mjs', import.meta.url).pathname),
    'utf8',
  );
  assert.equal(finSource.includes('server-core-finance-routes'), false);

  assert.equal(contractAnnualAmount({ cost: '', annual_cost: 2400 }), 2400);
  assert.equal(contractAnnualAmount({ cost: '   ', annual_cost: 1800 }), 1800);
  assert.equal(contractAnnualAmount({ cost: '', annual_cost: ' ', amount: 900 }), 900);
  assert.equal(contractAnnualAmount({ cost: '', monthly_fixed_max: 50 }), 600);
  assert.equal(contractAnnualAmount({ cost: 0, annual_cost: 999 }), 0);

  const edgeStores = {
    assets: [{ id: 'a1', title: 'Bank', currency: 'AUD', gross_value: 10000, debt: 0, liquid: true }],
    spend_ongoing: [{ id: 'o1', title: 'Rent', currency: 'AUD', category: 'Housing', cadence: 'monthly', amount: 500 }],
    spend_one_off: [
      { id: 'x-neg', title: 'Refund', currency: 'AUD', category: 'Rebates', month: '2027-02', amount: -250 },
      { id: 'x-60', title: 'Far Out', currency: 'AUD', category: 'Capex', month: '2032-06', amount: 4000 },
    ],
    contracts: [
      { id: 'c-old', title: 'Old Lease', currency: 'AUD', cost: '', annual_cost: 1500, end_date: '2026-12-01' },
      { id: 'c-soon', title: 'Soon Lease', currency: 'AUD', cost: 1200, end_date: '2027-02-01' },
      { id: 'c-ok', title: 'Long Lease', currency: 'AUD', cost: 2400, end_date: '2029-01-01' },
    ],
  };

  const cfCalc = computeFinanceCalcView({ kind: 'cashflow', stores: edgeStores, currency: 'AUD', today: '2027-01-01' });
  assert.equal(cfCalc.chart.label, 'Cashflow waterfall (AUD)');
  assert.equal(cfCalc.chart.caption, 'Cashflow waterfall steps');
  assert.equal(cfCalc.chart.steps[0].isTotal, true);
  assert.equal(cfCalc.chart.steps[0].value, 10000);
  assert.ok(cfCalc.chart.steps[2].value < 0);
  assert.equal(cfCalc.chart.steps[4].isTotal, true);
  assert.equal(cfCalc.chart.steps[4].value, cfCalc.headline.amount);
  assert.equal(cfCalc.summary.one_off_beyond_horizon, 4000);
  assert.equal(cfCalc.summary.beyond_horizon_total, 4000);
  assert.equal(cfCalc.proof.beyond_horizon_lines.length, 1);
  assert.equal(cfCalc.proof.beyond_horizon_lines[0].kind, 'one-off (60+ months)');
  assert.equal(sumMoney(cfCalc.proof.rows.map((r) => r.amount)), cfCalc.proof.total);

  const s12Calc = computeFinanceCalcView({
    kind: 'spend_12m',
    stores: edgeStores,
    currency: 'AUD',
    today: '2027-01-01',
  });
  assert.equal(s12Calc.chart.label, '12-month spend by theme (AUD)');
  assert.equal(s12Calc.chart.caption, '12-month spend by theme');
  assert.deepEqual(
    s12Calc.chart.negativeCategories.map((c) => [c.label, c.total]),
    [['Rebates', -250]],
  );

  const ctrCalc = computeFinanceCalcView({
    kind: 'contracts',
    stores: edgeStores,
    currency: 'AUD',
    today: '2027-01-01',
  });
  const byId = Object.fromEntries(ctrCalc.rows.map((r) => [r.id, r]));
  assert.equal(byId['c-old'].amount, 1500);
  assert.equal(byId['c-old'].expired, true);
  assert.equal(byId['c-old'].status, 'expired');
  assert.equal(byId['c-old'].status_label, 'Expired');
  assert.equal(byId['c-soon'].status_label, 'Expiring soon');
  assert.equal(byId['c-ok'].status_label, 'Active');
});

test('GET /api/core/research/finance/calc HTTP works for signed-in user and validates params', async (t) => {
  const dir = makeTempDir(t, 'tk-calc-http-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'calc-http-secret-0123456789';
  const configDir = path.join(dir, 'config');
  fs.mkdirSync(configDir, { recursive: true });
  languageSettings(configDir, {
    region: { currency: 'GBP', financeCurrency: 'AUD' },
    device: { language: 'en-AU', timeZone: 'Australia/Brisbane' },
  });

  const srv = createStudioServer({
    spaces: null,
    vaultRoot: path.join(dir, 'vault'),
    configDir,
    accessSecret,
    researchKeyHex,
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.server.close(resolve)));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  seedFinanceNodes(srv.coordinator.researchRepo);

  const unauth = await fetch(`${baseUrl}/api/core/research/finance/calc?kind=cashflow`);
  assert.equal(unauth.status, 403);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: accessSecret }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  for (const kind of CALC_KINDS) {
    const res = await fetch(`${baseUrl}/api/core/research/finance/calc?kind=${kind}&preset=stress&today=2027-01-01`, {
      headers: { cookie },
    });
    assert.equal(res.status, 200, kind);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.calc.kind, kind);
    assert.equal(body.calc.currency, 'AUD');
    assert.equal(body.calc.preset, 'stress');
    assert.equal(sumMoney(body.calc.proof.rows.map((r) => r.amount)), body.calc.proof.total);
    assert.ok(body.calc.trust_summary.checked > 0);
  }

  const customRes = await fetch(
    `${baseUrl}/api/core/research/finance/calc?kind=cashflow&preset=custom&ongoingPct=95&oneOffPct=50&cashFloor=5000&today=2027-01-01`,
    { headers: { cookie } },
  );
  assert.equal(customRes.status, 200);
  const customBody = await customRes.json();
  assert.equal(customBody.calc.preset, 'custom');
  assert.equal(customBody.calc.ongoing_pct, 95);
  assert.equal(customBody.calc.one_off_pct, 50);
  assert.equal(sumMoney(customBody.calc.proof.rows.map((r) => r.amount)), customBody.calc.proof.total);

  for (const badQs of [
    'kind=bad',
    'kind=cashflow&preset=nope',
    'kind=cashflow&ongoingPct=-5',
    'kind=cashflow&ongoingPct=501',
    'kind=cashflow&ongoingPct=1e308',
    'kind=cashflow&oneOffPct=501',
    'kind=cashflow&oneOffPct=1e308',
    'kind=cashflow&cashFloor=abc',
  ]) {
    const badRes = await fetch(`${baseUrl}/api/core/research/finance/calc?${badQs}`, { headers: { cookie } });
    assert.equal(badRes.status, 400, badQs);
  }
});

test('MCP dispatch and leaveOut: user window succeeds on /finance/calc; AI without finance and external AI cannot reach /finance/calc or *calc: views/options/revisions', async (t) => {
  const dir = makeTempDir(t, 'tk-calc-mcp-');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const vaultRoot = path.join(dir, 'vault');
  const configDir = path.join(dir, 'config');
  const configPath = path.join(configDir, 'studio.json');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex });
  const handler = createStudioMcpHandler({ vaultRoot, coordinator, configPath });
  t.after(() => {
    handler.close();
    coordinator.close();
  });

  const { researchDb, researchRepo: repo } = coordinator;
  repo.createNode({ id: 'garden', role: 'container', kind: 'topics', title: 'Garden', topic: 'garden' }, HUMAN);
  repo.createNode({ id: 'plan', role: 'container', kind: 'note', title: 'Plan', topic: 'garden' }, HUMAN);
  seedFinanceNodes(repo);

  const calcView = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:view',
      persistence: 'saved',
      name: 'Secret Calc Cashflow',
      deltas_json: { v: 1, from: '*calc:cashflow' },
    },
    HUMAN,
  );
  const customCalc = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:custom',
      persistence: 'saved',
      name: 'Custom Calc Slot',
      deltas_json: { v: 1, preset: 'stress', source: '*calc:spend_12m' },
    },
    HUMAN,
  );
  const nameOnlyCalc = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:custom',
      persistence: 'saved',
      name: 'Saved *calc:cashflow snapshot',
      deltas_json: { v: 1, zoom: 2 },
    },
    HUMAN,
  );
  const plainOpt = repo.createViewOverride(
    {
      target_container_id: 'plan',
      owner_id: 'app:options',
      persistence: 'saved',
      deltas_json: { zoom: 1 },
    },
    HUMAN,
  );
  updateViewOverride(
    researchDb,
    customCalc.id,
    customCalc.rev,
    { deltas_json: { v: 1, source: '*calc:assets' } },
    HUMAN,
  );

  const pass = windowPass(configDir);
  const call = (name, args, opts = {}) =>
    handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, opts);

  // 1. User window succeeds on GET /finance/calc via both createStudioMcpHandler and dispatchMcpCoreRequest.
  const winCalc = await call(
    'thoughtknot_core_request',
    { path: '/finance/calc?kind=cashflow&today=2027-01-01', window_pass: pass },
    {},
  );
  assert.equal(winCalc.result.structuredContent.ok, true);
  assert.equal(winCalc.result.structuredContent.status, 200);
  assert.equal(winCalc.result.structuredContent.data.calc.kind, 'cashflow');
  assert.equal(
    sumMoney(winCalc.result.structuredContent.data.calc.proof.rows.map((r) => r.amount)),
    winCalc.result.structuredContent.data.calc.proof.total,
  );

  const directWindow = await dispatchMcpCoreRequest(
    1,
    { path: '/finance/calc?kind=assets' },
    { isAppWindow: true, coordinator },
  );
  assert.equal(directWindow.result.structuredContent.ok, true);
  assert.equal(directWindow.result.structuredContent.data.calc.kind, 'assets');

  // 2. Direct AI dispatch to /finance/calc is rejected with 404 (not in OPEN_TO_ASSISTANTS) and route guard throws forbidden.
  const directAi = await dispatchMcpCoreRequest(
    2,
    { path: '/finance/calc?kind=cashflow' },
    { isAppWindow: false, coordinator },
  );
  assert.equal(directAi.result.structuredContent.ok, false);
  assert.equal(directAi.result.structuredContent.status, 404);

  await assert.rejects(
    () =>
      handleCoreFinanceRoutes({
        req: {},
        res: {},
        method: 'GET',
        rest: '/finance/calc',
        url: new URL('http://127.0.0.1/api/core/research/finance/calc?kind=cashflow'),
        studioDb: researchDb,
        actorCtxFrom: () => ({ actorKind: 'ai', actorId: 'mcp' }),
      }),
    (err) => err instanceof Refusal && err.code === 'forbidden',
  );

  // 3. AI assistant without finance gets 404/forbidden on /finance/calc and cannot read/write/list/infer *calc: views, app:custom, or revisions.
  const LEFT = { leaveOut: ['finance'] };
  const aiCalc = await call('thoughtknot_core_request', { path: '/finance/calc?kind=cashflow' }, LEFT);
  assert.equal(aiCalc.result.isError, true);

  for (const at of [
    '/view-overrides',
    '/view-overrides?owner_id=app:view',
    '/view-overrides?owner_id=app:custom',
    '/revisions?limit=500',
    '/history?limit=50',
  ]) {
    const res = await call('thoughtknot_core_request', { path: at }, LEFT);
    const serialized = JSON.stringify(res);
    assert.doesNotMatch(serialized, /\*calc:|Secret Calc Cashflow/, at);
    assert.equal(serialized.includes(calcView.id), false, at);
    assert.equal(serialized.includes(nameOnlyCalc.id), false, at);
  }

  for (const owner_id of ['app:view', 'app:draft', 'app:options', 'app:custom']) {
    for (const deltas_json of [{ from: '*calc:cashflow' }, JSON.stringify({ source: '*calc:cashflow' })]) {
      const postRes = await call(
        'thoughtknot_core_request',
        { method: 'POST', path: '/view-overrides', body: { target_container_id: 'plan', owner_id, deltas_json } },
        LEFT,
      );
      assert.equal(postRes.result.isError, true, `${owner_id} POST`);
    }
  }

  const patchPlain = await call(
    'thoughtknot_core_request',
    {
      method: 'PATCH',
      path: `/view-overrides/${plainOpt.id}`,
      body: { expected_rev: plainOpt.rev, patch: { deltas_json: JSON.stringify({ source: '*calc:cashflow' }) } },
    },
    LEFT,
  );
  assert.equal(patchPlain.result.isError, true);
  assert.equal(
    researchDb.db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?').pluck().get(plainOpt.id),
    JSON.stringify({ zoom: 1 }),
  );

  // Also test reading/updating/deleting the hidden app:custom row directly yields no leak and leaves it untouched.
  const customBefore = researchDb.db
    .prepare('SELECT deltas_json FROM view_overrides WHERE id = ?')
    .pluck()
    .get(customCalc.id);
  const patchCustom = await call(
    'thoughtknot_core_request',
    {
      method: 'PATCH',
      path: `/view-overrides/${customCalc.id}`,
      body: { expected_rev: 2, patch: { deltas_json: { v: 2 } } },
    },
    LEFT,
  );
  assert.equal(patchCustom.result.structuredContent?.ok ?? false, false);
  assert.equal(
    researchDb.db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?').pluck().get(customCalc.id),
    customBefore,
  );

  const queryCalc = await call(
    'thoughtknot_core_query',
    { query: { where: [{ field: 'deltas_json', op: 'has', value: '*calc:cashflow' }] } },
    LEFT,
  );
  assert.equal(queryCalc.result.isError, true);

  // 4. External AI is refused on /finance/calc and *calc: views.
  const vaultId = researchDb.meta().vault_id;
  const extScope = resolveMcpScope({
    profile: 'external-research',
    topics: 'garden',
    vaultRoot,
    expectVaultId: vaultId,
    clientId: 'ext-calc-test',
  });
  const extHandler = createStudioMcpHandler({
    scope: extScope,
    researchKeyHex: keyHex,
    configPath: path.join(dir, 'missing.json'),
  });
  t.after(() => extHandler.close());

  for (const args of [
    { path: '/finance/calc?kind=cashflow' },
    { path: '/view-overrides?owner_id=app:view' },
    { path: '/view-overrides?owner_id=app:custom' },
  ]) {
    const extRes = await extHandler.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_core_request', arguments: args },
    });
    assert.equal(extRes.error?.code, -32602);
  }
});

test('dispatchMcpCoreRequest forwards appSettings so financeCurrency overrides detected asset currency', async (t) => {
  const dir = makeTempDir(t, 'tk-calc-appset-');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const appConfigDir = path.join(dir, 'config');
  languageSettings(appConfigDir, { region: { financeCurrency: 'EUR' } });

  const coordinator = new StudioSqliteCoordinator({
    vaultRoot: path.join(dir, 'vault'),
    ownerRole: 'server',
    keyHex,
  });
  t.after(() => coordinator.close());

  coordinator.researchRepo.createNode(
    {
      id: 'asset-usd-only',
      role: 'element',
      kind: 'assets',
      title: 'USD Checking',
      topic: 'garden',
      trust_status: 'not checked',
      content_json: { id: 'asset-usd-only', title: 'USD Checking', currency: 'USD', gross_value: 5000, liquid: true },
      properties_json: { _mission_store: 'assets', _legacy_collection: 'assets' },
    },
    HUMAN,
  );

  const res = await dispatchMcpCoreRequest(
    1,
    { path: '/finance/calc?kind=assets' },
    { isAppWindow: true, coordinator, appSettings: { configDir: appConfigDir } },
  );
  assert.equal(res.result.structuredContent.ok, true);
  assert.equal(res.result.structuredContent.data.calc.currency, 'EUR');
});
