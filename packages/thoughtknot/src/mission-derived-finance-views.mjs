// Pure builders and proof-checked rollups for live `*calc:*` finance views.
import { CALC_KINDS, CALC_PRESETS } from '../web/calc-source.js';
import * as fin from './mission-derived-finance.mjs';
import * as m from './mission-derived-math.mjs';
import { Refusal } from './schema.mjs';

const VALID_PRESETS = new Set(['base', 'stress', 'lean', 'custom']);
const PCT_MAX = 500;
const trustOf = (r) => r.trust_status || 'not checked';
const firstPresent = (...vals) => vals.find((v) => v !== undefined && v !== null && String(v).trim() !== '');

const wfStep = (id, label, amount, delta, balance, isTotal = false) => ({
  id,
  label,
  amount,
  delta,
  balance,
  value: isTotal ? balance : delta,
  ...(isTotal ? { isTotal: true } : {}),
});

const pRow = (id, label, kind, amount, src, extra) => ({
  id,
  label,
  ...(kind ? { kind } : {}),
  amount,
  currency: src.currency,
  trust_status: trustOf(src),
  ...extra,
});

function parsePctBound(val, fallback, name) {
  if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) return fallback;
  const n = typeof val === 'boolean' || typeof val === 'object' ? NaN : Number(val);
  if (!Number.isFinite(n) || n < 0 || n > PCT_MAX) {
    throw new Refusal('schema', `${name} must be a finite number between 0 and ${PCT_MAX}.`);
  }
  return n;
}

/** Validates and resolves what-if preset and ongoing/one-off percentage multipliers (0..500). */
export function resolveCalcPreset({ preset = null, ongoingPct = null, oneOffPct = null } = {}) {
  if (preset != null && preset !== '' && !VALID_PRESETS.has(preset)) {
    throw new Refusal('schema', `Invalid finance calc preset: ${String(preset)}`);
  }
  const base = CALC_PRESETS.find((p) => p.id === preset) || CALC_PRESETS[0];
  const oPct = parsePctBound(ongoingPct, base.ongoingPct, 'ongoingPct');
  const xPct = parsePctBound(oneOffPct, base.oneOffPct, 'oneOffPct');
  const matched = CALC_PRESETS.find((p) => p.ongoingPct === oPct && p.oneOffPct === xPct);
  return { activePreset: matched ? matched.id : 'custom', ongoingPct: oPct, oneOffPct: xPct };
}

/** Resolves a contract's annualised amount, treating blank/whitespace strings as missing. */
export function contractAnnualAmount(c) {
  const monthly = firstPresent(c.monthly_fixed_max, c.monthly_fixed_min);
  const val = firstPresent(c.cost, c.annual_cost, c.amount);
  return m.round2(val !== undefined ? val : monthly !== undefined ? m.num(monthly) * 12 : 0);
}

function wrapProof(kind, ctx, built) {
  const { currency, presetMeta } = ctx;
  const { hasData, warn, byCur, trust, label, title, total, summary, rows, chart, proofRows, proofExtra } = built;
  const meta = {
    preset: presetMeta.activePreset,
    ongoing_pct: presetMeta.ongoingPct,
    one_off_pct: presetMeta.oneOffPct,
    currency,
    mixed_currency_warning: warn,
    trust_summary: trust,
  };
  return {
    kind,
    has_data: hasData,
    ...meta,
    by_currency: byCur,
    headline: { label, amount: total, currency },
    summary,
    rows,
    chart,
    proof: { title, ...meta, ...proofExtra, total, rows: proofRows },
  };
}

function buildAssetsCalcView(ctx) {
  const raw = ctx.stores.assets || [];
  const assets = fin.computeAssetsRollup(raw, ctx.currency);
  const rows = assets.items.filter((i) => i.currency === ctx.currency);
  const proofRows = rows.map((i) => {
    const extra = { category: i.category, gross_value: i.gross_value, debt: i.debt, liquid: i.liquid };
    return pRow(i.id, i.title, null, i.net_equity, i, extra);
  });
  const { gross, debt, net_equity: total } = assets.totals;
  const chart = {
    style: 'bars',
    items: proofRows.map((r) => ({
      id: r.id,
      label: r.label,
      value: r.amount,
      gross_value: r.gross_value,
      debt: r.debt,
    })),
  };
  const summary = {
    gross_value: gross,
    total_debt: debt,
    net_equity: total,
    liquid_cash: assets.liquid_cash,
    count: rows.length,
  };
  const [hasData, warn, byCur, trust] = [
    raw.length > 0,
    assets.mixed_currency_warning,
    assets.by_currency,
    assets.trust_summary,
  ];
  const [label, title] = ['Net equity', 'Net equity proof'];
  return { hasData, warn, byCur, trust, label, title, total, summary, rows, chart, proofRows };
}

function contractStatusMeta(daysUntilExpiry, expiringSoon) {
  const expired = daysUntilExpiry !== null && daysUntilExpiry < 0;
  const status = expired ? 'expired' : expiringSoon ? 'expiring_soon' : 'active';
  const statusLabel = expired ? 'Expired' : expiringSoon ? 'Expiring soon' : 'Active';
  return { expired, status, status_label: statusLabel };
}

function buildContractsCalcView(ctx) {
  const raw = ctx.stores.contracts || [];
  const contracts = fin.computeContractsRollup(raw, ctx.currency, ctx.now, ctx.today);
  const byCur = {};
  for (const c of contracts.items) {
    const b = byCur[c.currency] || { total: 0, count: 0, expiring_soon: 0 };
    b.total = m.fromCents(m.toCents(b.total) + m.toCents(contractAnnualAmount(c)));
    b.count += 1;
    if (c.expiring_soon) b.expiring_soon += 1;
    byCur[c.currency] = b;
  }
  const rows = contracts.items
    .filter((c) => c.currency === ctx.currency)
    .map((c) => ({
      ...c,
      ...contractStatusMeta(c.days_until_expiry, c.expiring_soon),
      amount: contractAnnualAmount(c),
      trust_status: trustOf(c),
    }));
  const proofRows = rows.map((c) => {
    const extra = {
      category: c.category,
      counterparty: c.counterparty,
      end_date: c.end_date,
      days_until_expiry: c.days_until_expiry,
      expiring_soon: c.expiring_soon,
      expired: c.expired,
      status: c.status,
      status_label: c.status_label,
    };
    return pRow(c.id, c.title, c.status_label, c.amount, c, extra);
  });
  const total = m.sumMoney(proofRows.map((r) => r.amount));
  const warn = m.buildMixedCurrencyWarning(ctx.currency, Object.keys(byCur));
  const summary = {
    total,
    count: rows.length,
    expiring_soon_count: rows.filter((c) => c.expiring_soon).length,
    expired_count: rows.filter((c) => c.expired).length,
  };
  const chart = {
    style: 'bars',
    items: proofRows.map((r) => ({ id: r.id, label: r.label, value: r.amount, expiring_soon: r.expiring_soon })),
  };
  const [hasData, trust, label, title] = [
    raw.length > 0,
    contracts.trust_summary,
    'Annual contract value',
    'Contracts value proof',
  ];
  return { hasData, warn, byCur, trust, label, title, total, summary, rows, chart, proofRows };
}

function buildSpend12mCalcView(ctx) {
  const { spend_ongoing: ongoingRows = [], spend_one_off: oneOffRows = [] } = ctx.stores;
  const [ongoingFactor, oneOffFactor] = [ctx.presetMeta.ongoingPct / 100, ctx.presetMeta.oneOffPct / 100];
  const spendPlan = fin.computeSpendPlan({ ...ctx, ongoingRows, oneOffRows, assetsRollup: null });
  const s12 = fin.computeSpend12m({ ...ctx, spendPlan, ongoingFactor, oneOffFactor });
  const months12 = Array.from({ length: 12 }, (_, i) => m.addMonths(spendPlan.today_month, i));
  const proofRows = [];
  for (const l of spendPlan.ongoing_lines) {
    if (l.inflow || l.currency !== ctx.currency) continue;
    const months = fin.countActiveMonths(l, months12);
    if (months === 0) continue;
    const extra = { category: l.category || 'Ongoing', months, monthly: l.monthly };
    proofRows.push(pRow(l.id, l.label, 'ongoing', m.round2(l.monthly * ongoingFactor * months), l, extra));
  }
  for (const l of spendPlan.one_off_lines) {
    if (l.inflow || l.currency !== ctx.currency) continue;
    const offset = m.monthsBetween(spendPlan.today_month, l.month || spendPlan.today_month);
    if (offset < 0 || offset >= 12) continue;
    const extra = { category: l.category || 'One-off', month: l.month };
    proofRows.push(pRow(l.id, l.label, 'one-off', m.round2(l.amount * oneOffFactor), l, extra));
  }
  const summary = {
    total_observed: s12.total_observed,
    ongoing_annual: s12.ongoing_annual,
    one_off_12m: s12.one_off_12m,
    one_off_beyond_horizon: s12.one_off_beyond_horizon,
    theme_count: s12.themes.length,
  };
  const categories = s12.themes.map((t) => ({
    label: t.theme,
    total: t.total_observed,
    monthly_avg: t.monthly_avg,
    txns: t.txns,
  }));
  const chart = {
    style: 'stacked',
    label: `12-month spend by theme (${ctx.currency})`,
    caption: '12-month spend by theme',
    categories,
    negativeCategories: categories.filter((c) => c.total < 0),
  };
  const [hasData, warn, byCur, trust] = [
    ongoingRows.length + oneOffRows.length > 0,
    s12.mixed_currency_warning,
    s12.by_currency,
    s12.trust_summary,
  ];
  const [label, title, total, rows] = ['12-month spend', '12-month spend proof', s12.total_observed, s12.themes];
  return { hasData, warn, byCur, trust, label, title, total, summary, rows, chart, proofRows };
}

function buildCashflowCalcView(ctx) {
  const { assets: assetRows = [], spend_ongoing: ongoingRows = [], spend_one_off: oneOffRows = [] } = ctx.stores;
  const [ongoingFactor, oneOffFactor] = [ctx.presetMeta.ongoingPct / 100, ctx.presetMeta.oneOffPct / 100];
  const assets = fin.computeAssetsRollup(assetRows, ctx.currency);
  const customScenario =
    ctx.presetMeta.activePreset === 'custom' ? { id: 'custom', label: 'Custom', ongoingFactor, oneOffFactor } : null;
  const spendPlan = fin.computeSpendPlan({ ...ctx, ongoingRows, oneOffRows, assetsRollup: assets, customScenario });
  const rows = spendPlan.monthly_by_scenario[ctx.presetMeta.activePreset] || [];
  const total = rows.at(-1)?.closing_cash ?? spendPlan.opening_cash;
  const windowMonths = rows.map((r) => r.month);
  const proofRows = assets.items
    .filter((i) => i.currency === ctx.currency && i.liquid)
    .map((i) => pRow(i.id, `Opening: ${i.title}`, 'opening', i.net_equity, i));
  for (const l of spendPlan.ongoing_lines) {
    if (l.currency !== ctx.currency) continue;
    const months = fin.countActiveMonths(l, windowMonths);
    if (months === 0) continue;
    const amount = l.inflow
      ? m.round2(l.monthly * months)
      : m.fromCents(-m.toCents(l.monthly * ongoingFactor * months));
    proofRows.push(pRow(l.id, l.label, l.inflow ? 'income' : 'ongoing', amount, l, { months }));
  }
  for (const l of spendPlan.one_off_lines) {
    if (l.currency !== ctx.currency) continue;
    const offset = m.monthsBetween(spendPlan.today_month, l.month || spendPlan.today_month);
    if (offset < 0 || offset >= m.PROJECTION_MAX_MONTHS) continue;
    const amount = l.inflow ? l.amount : m.fromCents(-m.toCents(l.amount * oneOffFactor));
    proofRows.push(pRow(l.id, l.label, l.inflow ? 'income' : 'one-off', amount, l, { month: l.month }));
  }
  const beyondLines = spendPlan.beyond_horizon_lines || [];
  const beyondHorizonLines = beyondLines.map((l) => {
    const amount = l.inflow ? l.amount : m.fromCents(-m.toCents(l.amount * oneOffFactor));
    return pRow(l.id, l.label, l.inflow ? 'income' : 'one-off (60+ months)', amount, l, { month: l.month });
  });
  const beyondHorizonOut = m.sumMoney(
    beyondLines.filter((l) => !l.inflow).map((l) => m.round2(l.amount * oneOffFactor)),
  );
  const diffCents = m.toCents(total) - proofRows.reduce((acc, r) => acc + m.toCents(r.amount), 0);
  const roundingSrc = { currency: ctx.currency, trust_status: 'official' };
  if (diffCents !== 0)
    proofRows.push(pRow('cent-rounding', 'Monthly cent rounding', 'rounding', m.fromCents(diffCents), roundingSrc));
  const cashIn = m.sumMoney(rows.map((r) => r.cash_in));
  const ongoingOut = m.sumMoney(rows.map((r) => r.ongoing));
  const oneOffOut = m.sumMoney(rows.map((r) => r.one_off));
  const afterIn = m.toCents(spendPlan.opening_cash) + m.toCents(cashIn);
  const afterOut = afterIn - m.toCents(ongoingOut);
  const warn = m.buildMixedCurrencyWarning(ctx.currency, [
    ...Object.keys(assets.by_currency),
    ...Object.keys(spendPlan.by_currency),
  ]);
  const windowLabel = `Months 0–${Math.max(0, rows.length - 1)} (within 60-month horizon)`;
  const summary = {
    opening_cash: spendPlan.opening_cash,
    cash_in: cashIn,
    ongoing_out: ongoingOut,
    one_off_out: oneOffOut,
    one_off_beyond_horizon: beyondHorizonOut,
    beyond_horizon_total: beyondHorizonOut,
    beyond_horizon_count: beyondHorizonLines.length,
    window_label: windowLabel,
    closing_cash: total,
    min_closing_cash: m.round2(rows.reduce((acc, r) => Math.min(acc, r.closing_cash), spendPlan.opening_cash)),
    crunch_months: rows.filter((r) => r.crunch).map((r) => r.month),
    horizon_months: rows.length,
  };
  const chart = {
    style: 'waterfall',
    label: `Cashflow waterfall (${ctx.currency})`,
    caption: 'Cashflow waterfall steps',
    steps: [
      wfStep('opening', 'Opening cash', spendPlan.opening_cash, spendPlan.opening_cash, spendPlan.opening_cash, true),
      wfStep('cash-in', 'Cash in', cashIn, cashIn, m.fromCents(afterIn)),
      wfStep('ongoing-out', 'Ongoing out', ongoingOut, m.fromCents(-m.toCents(ongoingOut)), m.fromCents(afterOut)),
      wfStep('one-off-out', 'One-off out', oneOffOut, m.fromCents(-m.toCents(oneOffOut)), total),
      wfStep('closing', 'Closing cash', total, total, total, true),
    ],
  };
  const hasData = assetRows.length + ongoingRows.length + oneOffRows.length > 0;
  const trust = fin.summarizeTrust([...assetRows, ...ongoingRows, ...oneOffRows]);
  const proofExtra = {
    window_label: `Months 0–${Math.max(0, rows.length - 1)} (items beyond 60 months excluded from closing cash)`,
    beyond_horizon_total: beyondHorizonOut,
    beyond_horizon_lines: beyondHorizonLines,
  };
  const [byCur, label, title] = [spendPlan.by_currency, 'Closing cash', 'Cashflow projection proof'];
  return { hasData, warn, byCur, trust, label, title, total, summary, rows, chart, proofRows, proofExtra };
}

/** Computes a single live `*calc:<kind>` finance view with full proof rows matching total to the exact cent. */
export function computeFinanceCalcView(opts = {}) {
  const kind = opts.kind;
  if (!CALC_KINDS.includes(kind)) throw new Refusal('schema', `Invalid finance calc kind: ${String(kind)}`);
  const stores = opts.stores || {};
  const currency =
    m.normCurrency(opts.currency, '') ||
    m.normCurrency(opts.primaryCurrency, '') ||
    fin.detectCurrency(stores, m.normCurrency(opts.fallback || opts.fallbackCurrency, 'AUD'));
  const ctx = {
    stores,
    currency,
    today: opts.today ?? null,
    now: opts.now || new Date(),
    horizonMonths: opts.horizonMonths ?? 24,
    cashFloor: opts.cashFloor ?? 0,
    presetMeta: resolveCalcPreset(opts),
  };
  const builders = {
    assets: buildAssetsCalcView,
    contracts: buildContractsCalcView,
    spend_12m: buildSpend12mCalcView,
    cashflow: buildCashflowCalcView,
  };
  return wrapProof(kind, ctx, builders[kind](ctx));
}
