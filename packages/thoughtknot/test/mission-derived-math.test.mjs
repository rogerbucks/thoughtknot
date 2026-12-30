// Regression tests for Mission finance math, currency segregation, rounding, and public-key scrub (#3210).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeAssetsRollup,
  computeContractsRollup,
  computeSpend12m,
  computeSpendPlan,
  extractMonth,
  round2,
  toMonthlyAmount,
} from '../src/mission-derived-finance.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);

test('toMonthlyAmount checks fortnight/biweekly before week and converts cadences accurately', () => {
  assert.equal(round2(toMonthlyAmount({ amount: 1000, cadence: 'fortnightly' })), round2((1000 * 26) / 12));
  assert.equal(round2(toMonthlyAmount({ amount: 1000, cadence: 'biweekly' })), round2((1000 * 26) / 12));
  assert.equal(round2(toMonthlyAmount({ amount: 1000, cadence: 'bi-weekly' })), round2((1000 * 26) / 12));
  assert.equal(round2(toMonthlyAmount({ amount: 1000, cadence: 'every 2 weeks' })), round2((1000 * 26) / 12));
  assert.equal(round2(toMonthlyAmount({ amount: 1000, cadence: 'weekly' })), round2((1000 * 52) / 12));
  assert.equal(round2(toMonthlyAmount({ amount: 3000, cadence: 'quarterly' })), 1000);
  assert.equal(round2(toMonthlyAmount({ amount: 6000, cadence: 'semi-annual' })), 1000);
  assert.equal(round2(toMonthlyAmount({ amount: 12000, cadence: 'annual' })), 1000);
  // Biweekly must be half of weekly, never double-counted as weekly.
  assert.equal(
    round2(toMonthlyAmount({ amount: 600, cadence: 'biweekly' }) * 2),
    round2(toMonthlyAmount({ amount: 600, cadence: 'weekly' })),
  );
});

test('mixed currencies are segregated into by_currency with warning and never summed 1:1', () => {
  const stores = {
    assets: [
      { id: 'a-aud', title: 'AUD Cash', category: 'Bank', currency: 'AUD', gross_value: 10000, liquid: true },
      { id: 'a-gbp', title: 'GBP Cash', category: 'Bank', currency: 'GBP', gross_value: 5000, liquid: true },
      { id: 'a-usd', title: 'USD Bond', category: 'Investment', currency: 'USD', gross_value: 3000, liquid: false },
    ],
    spend_ongoing: [
      { id: 'o-aud', title: 'Rent', currency: 'AUD', cadence: 'monthly', amount: 1000 },
      { id: 'o-gbp', title: 'UK Sub', currency: 'GBP', cadence: 'monthly', amount: 200 },
    ],
    spend_one_off: [
      { id: 'x-aud', title: 'Repair', currency: 'AUD', month: '2027-02', amount: 500 },
      { id: 'x-usd', title: 'US Fee', currency: 'USD', month: '2027-02', amount: 400 },
    ],
  };

  const assets = computeAssetsRollup(stores.assets, 'AUD');
  assert.equal(assets.totals.gross, 10000);
  assert.equal(assets.liquid_cash, 10000);
  assert.equal(assets.by_currency.GBP.gross, 5000);
  assert.equal(assets.by_currency.USD.gross, 3000);
  assert.match(assets.mixed_currency_warning, /GBP.*USD/);

  const d = computeMissionDerived(stores, { today: '2026-12-01', currency: 'AUD', horizonMonths: 12 });
  assert.equal(d.spend_plan.monthly_ongoing_total, 1000);
  assert.equal(d.spend_plan.one_off_total, 500);
  assert.equal(d.spend_plan.by_currency.GBP.monthly_ongoing_out, 200);
  assert.equal(d.spend_plan.by_currency.USD.one_off_out, 400);
  assert.match(d.spend_plan.mixed_currency_warning, /GBP.*USD/);

  assert.equal(d.spend_12m.ongoing_annual, 12000);
  assert.equal(d.spend_12m.one_off_12m, 500);
  assert.equal(d.spend_12m.by_currency.GBP.ongoing_annual, 2400);
  assert.equal(d.spend_12m.by_currency.USD.one_off_12m, 400);
  assert.match(d.spend_12m.mixed_currency_warning, /GBP.*USD/);
});

test('one_off_12m filters strictly to [0, 12) months and exposes one_off_beyond_horizon past 60m', () => {
  const assets = computeAssetsRollup([{ id: 'cash', gross_value: 50000, liquid: true }], 'AUD');
  const spendPlan = computeSpendPlan({
    assetsRollup: assets,
    currency: 'AUD',
    today: '2026-12-01',
    oneOffRows: [
      { id: 'past', title: 'Past Expense', month: '2026-10', amount: 111 },
      { id: 'm0', title: 'This Month', month: '2026-12', amount: 200 },
      { id: 'm11', title: 'Month 11', month: '2027-11', amount: 300 },
      { id: 'm12', title: 'Month 12', month: '2027-12', amount: 400 },
      { id: 'm60', title: 'Month 60', month: '2031-12', amount: 9000 },
      { id: 'm72', title: 'Month 72', month: '2032-12', amount: 1000 },
    ],
  });

  assert.equal(spendPlan.one_off_total, 900); // m0 + m11 + m12 (inside [0, 60))
  assert.equal(spendPlan.one_off_beyond_horizon, 10000); // m60 + m72
  assert.deepEqual(
    spendPlan.beyond_horizon_lines.map((l) => l.id),
    ['m60', 'm72'],
  );

  const s12 = computeSpend12m({ spendPlan, currency: 'AUD' });
  assert.equal(s12.one_off_12m, 500); // strictly m0 (200) + m11 (300)
  assert.equal(s12.one_off_beyond_horizon, 10000);
  assert.equal(s12.total_observed, 500);
});

test('integer-cent rounding, signed credits/refunds, strict month validation, and explicit today without UTC drift', () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(-1.005), -1.01);
  assert.equal(round2(35.855), 35.86);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.ok(Object.is(round2(-0), 0));

  assert.equal(extractMonth({ month: '2026-00' }), null);
  assert.equal(extractMonth({ month: '2026-13' }), null);
  assert.equal(extractMonth({ date: '2026-02-31' }), null);
  assert.equal(extractMonth({ date: '2026-02-29' }), null);
  assert.equal(extractMonth({ date: '2024-02-29' }), '2024-02');
  assert.equal(extractMonth({ date: '2026-12-01T23:59:59+11:00' }), '2026-12');

  const assets = computeAssetsRollup([{ id: 'cash', gross_value: 1000, liquid: true }], 'AUD');
  const sp = computeSpendPlan({
    assetsRollup: assets,
    currency: 'AUD',
    today: '2026-12-01',
    horizonMonths: 12,
    ongoingRows: [
      { id: 'exp', title: 'Base Bill', cadence: 'monthly', amount: 100.1 },
      { id: 'rebate', title: 'Monthly Rebate', cadence: 'monthly', amount: -20.05 },
    ],
    oneOffRows: [{ id: 'refund', title: 'Hardware Refund', month: '2026-12', amount: -50 }],
  });
  assert.equal(sp.today_month, '2026-12');
  assert.equal(sp.monthly_ongoing_total, 80.05);
  assert.equal(sp.monthly_by_scenario.base[0].one_off, -50);
  assert.equal(sp.monthly_by_scenario.base[0].total_out, 30.05);
  assert.equal(sp.monthly_by_scenario.base[0].closing_cash, 969.95);
  assert.equal(sp.monthly_by_scenario.base[0].events[0].amount, 50);

  const contracts = computeContractsRollup(
    [{ id: 'c-1', title: 'Plan', end_date: '2026-12-31' }],
    'AUD',
    undefined,
    '2026-12-01',
  );
  assert.equal(contracts.items[0].days_until_expiry, 30);
  assert.equal(contracts.items[0].expiring_soon, true);
});

test('schedule sorts blank dates last, people join matches id or case-insensitive name/title, and cashFloor is configurable', () => {
  const d = computeMissionDerived(
    {
      assets: [{ id: 'a1', gross_value: 5000, liquid: true }],
      spend_ongoing: [{ id: 'o1', cadence: 'monthly', amount: 200 }],
      schedule: [
        { id: 'm-blank-1', title: 'Unscheduled A' },
        { id: 'm-late', title: 'Late', date: '2027-06-01' },
        { id: 'm-early', title: 'Early', date: '2027-01-15' },
        { id: 'm-blank-2', title: 'Unscheduled B', date: '' },
      ],
      people: [
        { id: 'p-1', name: 'Alice' },
        { id: 'p-2', title: 'Ops Lead' },
      ],
      goals: [
        { id: 'g-id', title: 'By ID', owner: 'p-1' },
        { id: 'g-name', title: 'By Name', owner: 'alice' },
        { id: 'g-title', title: 'By Title', owner: 'OPS LEAD' },
      ],
    },
    { today: '2026-12-01', horizonMonths: 12, cashFloor: 4500 },
  );

  assert.deepEqual(
    d.schedule.milestones.map((m) => m.id),
    ['m-early', 'm-late', 'm-blank-1', 'm-blank-2'],
  );

  const ownerEdges = d.connection_atlas.lenses.people.edges;
  assert.deepEqual(
    ownerEdges.map((e) => [e.from, e.to]),
    [
      ['g-id', 'p-1'],
      ['g-name', 'p-1'],
      ['g-title', 'p-2'],
    ],
  );

  assert.equal(d.spend_plan.cash_floor, 4500);
  // Month 0: 4800, Month 1: 4600, Month 2: 4400 (< 4500 crunch!)
  assert.ok(d.spend_plan.crunch_months.includes('2027-02'));
  assert.ok(!d.spend_plan.crunch_months.includes('2027-01'));
  assert.equal(d.lenses.scenario_assumptions[2].lean_mode, 'Active');
  assert.ok('reserve_pool' in d.spend_plan.cash_waterfall);
  assert.ok('post_milestone_reserve' in d.spend_plan.cash_waterfall);
  assert.ok('secondary_reserve' in d.spend_plan.cash_waterfall);
});

test('no removed scenario-specific rollup keys remain in src/ or web/', () => {
  // Construct legacy key patterns dynamically so retired names are not repeated verbatim.
  const retired = [
    ['lean', 'uk'].join('_'),
    ['post', 'be' + 'ck', 'pool', 'aud'].join('_'),
    ['uk', 'post', 'setup', 'reserve', 'aud'].join('_'),
    ['uk', 'post', 'setup', 'reserve', 'gbp'].join('_'),
  ];
  for (const dir of [path.join(PKG_DIR, 'src'), path.join(PKG_DIR, 'web')]) {
    for (const file of fs.readdirSync(dir)) {
      if (!/\.(mjs|js|html)$/.test(file)) continue;
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const key of retired) {
        assert.equal(text.includes(key), false, `Found retired key in ${dir}/${file}`);
      }
    }
  }
});
