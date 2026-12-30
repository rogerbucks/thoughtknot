// Pure, zero-dependency finance rollups for ThoughtKnot derived Mission payloads (#3188, #3210).
// Computes assets balance sheet, multi-month cashflow projection, 12m spend, and contracts expiry.

import {
  PROJECTION_MAX_MONTHS,
  addMonths,
  buildCashWaterfall,
  buildMixedCurrencyWarning,
  diffCalendarDays,
  extractMonth,
  fromCents,
  monthsBetween,
  normCurrency,
  normalizeOneOffLines,
  normalizeOngoingLines,
  num,
  resolveTodayDate,
  resolveTodayMonth,
  round2,
  sumMoney,
  summarizeSpendByCurrency,
  toCents,
  toMonthlyAmount,
  unwrapMissionRecord,
} from './mission-derived-math.mjs';

export { extractMonth, round2, toMonthlyAmount, unwrapMissionRecord };

const LIQUID_RE = /cash|bank|savings|offset|liquid|deposit|everyday|checking|current/i;

/** Detects the primary currency from live finance records, defaulting to AUD. */
export function detectCurrency(stores, fallback = 'AUD') {
  for (const name of ['assets', 'spend_ongoing', 'spend_one_off', 'contracts']) {
    for (const raw of stores[name] || []) {
      const r = unwrapMissionRecord(raw);
      if (r && typeof r.currency === 'string' && /^[A-Z]{3}$/i.test(r.currency.trim())) {
        return r.currency.trim().toUpperCase();
      }
    }
  }
  return normCurrency(fallback, 'AUD');
}

function isLiquidAsset(rec) {
  if (typeof rec.liquid === 'boolean') return rec.liquid;
  if (typeof rec.is_liquid === 'boolean') return rec.is_liquid;
  const tier = String(rec.liquidity_tier || rec.liquidity || '').toLowerCase();
  if (tier === 'liquid' || tier === 'cash') return true;
  if (tier === 'illiquid' || tier === 'locked') return false;
  return LIQUID_RE.test(`${rec.category || ''} ${rec.kind || ''} ${rec.type || ''}`);
}

/** Computes assets balance sheet rollup with mixed-currency segregation. */
export function computeAssetsRollup(rawAssets = [], currency = 'AUD') {
  const primaryCur = normCurrency(currency, 'AUD');
  const items = rawAssets
    .map(unwrapMissionRecord)
    .filter(Boolean)
    .map((a) => {
      const grossValue = round2(a.gross_value ?? a.value ?? a.balance ?? a.amount ?? 0);
      const debt = round2(a.debt ?? a.liability ?? a.residual ?? a.balance_owed ?? 0);
      const netEquity = round2(
        a.net_equity !== undefined ? num(a.net_equity) : fromCents(toCents(grossValue) - toCents(debt)),
      );
      return {
        ...a,
        title: a.title || a.name || a.id,
        category: a.category || a.kind || 'Other',
        currency: normCurrency(a.currency, primaryCur),
        gross_value: grossValue,
        debt,
        net_equity: netEquity,
        liquid: isLiquidAsset(a),
      };
    });
  const byCurrency = {};
  for (const item of items) {
    const b = byCurrency[item.currency] || { gross: 0, debt: 0, net_equity: 0, liquid_cash: 0, count: 0 };
    b.gross = fromCents(toCents(b.gross) + toCents(item.gross_value));
    b.debt = fromCents(toCents(b.debt) + toCents(item.debt));
    b.net_equity = fromCents(toCents(b.net_equity) + toCents(item.net_equity));
    if (item.liquid) b.liquid_cash = fromCents(toCents(b.liquid_cash) + toCents(item.net_equity));
    b.count += 1;
    byCurrency[item.currency] = b;
  }
  const primary = byCurrency[primaryCur] || { gross: 0, debt: 0, net_equity: 0, liquid_cash: 0 };
  return {
    currency: primaryCur,
    items,
    by_currency: byCurrency,
    mixed_currency_warning: buildMixedCurrencyWarning(primaryCur, Object.keys(byCurrency)),
    liquid_cash: primary.liquid_cash,
    totals: {
      gross: primary.gross,
      debt: primary.debt,
      net_equity: primary.net_equity,
      gross_value: primary.gross,
      total_debt: primary.debt,
    },
  };
}

function projectScenarioMonths({
  ongoingLines,
  oneOffLines,
  openingCash,
  todayMonth,
  totalMonths,
  ongoingFactor,
  oneOffFactor,
  floor,
}) {
  const rows = [];
  let runningCents = toCents(openingCash);
  const floorCents = toCents(floor);
  for (let i = 0; i < totalMonths; i += 1) {
    const month = addMonths(todayMonth, i);
    const active = ongoingLines.filter(
      (ln) => (!ln.startMonth || month >= ln.startMonth) && (!ln.endMonth || month <= ln.endMonth),
    );
    const oneOffs = oneOffLines.filter((ln) => ln.month === month);
    const cashInCents =
      active.filter((l) => l.inflow).reduce((s, l) => s + toCents(l.monthly), 0) +
      oneOffs.filter((l) => l.inflow).reduce((s, l) => s + toCents(l.amount), 0);
    const ongoingCents = toCents(sumMoney(active.filter((l) => !l.inflow).map((l) => l.monthly)) * ongoingFactor);
    const oneOffCents = toCents(sumMoney(oneOffs.filter((l) => !l.inflow).map((l) => l.amount)) * oneOffFactor);
    const totalOutCents = ongoingCents + oneOffCents;
    const netDeltaCents = cashInCents - totalOutCents;
    runningCents += netDeltaCents;
    const events = oneOffs.map((ln) => ({
      id: ln.id,
      title: ln.label,
      amount: ln.inflow ? ln.amount : fromCents(-toCents(ln.amount * oneOffFactor)),
      direction: ln.inflow ? 'inflow' : 'outflow',
      category: ln.category || 'one-off',
    }));
    const bills = [
      ...active.map((l) => ({
        id: l.id,
        label: l.label,
        kind: l.inflow ? 'income' : 'ongoing',
        amount: l.inflow ? l.monthly : round2(l.monthly * ongoingFactor),
      })),
      ...oneOffs.map((l) => ({
        id: l.id,
        label: l.label,
        kind: l.inflow ? 'income' : 'one-off',
        amount: l.inflow ? l.amount : round2(l.amount * oneOffFactor),
      })),
    ];
    rows.push({
      month,
      year: month.slice(0, 4),
      type: i === 0 ? 'current' : 'projected',
      cash_in: fromCents(cashInCents),
      ongoing: fromCents(ongoingCents),
      one_off: fromCents(oneOffCents),
      total_out: fromCents(totalOutCents),
      net_delta: fromCents(netDeltaCents),
      closing_cash: fromCents(runningCents),
      crunch: runningCents < floorCents,
      events,
      bills,
      milestone: oneOffs.map((l) => l.label).join(' · ') || '',
      baseline_delta: 0,
    });
  }
  return rows;
}

/** Computes multi-scenario monthly cashflow projection, crunch flags, and cash waterfall summary. */
export function computeSpendPlan({
  ongoingRows = [],
  oneOffRows = [],
  assetsRollup,
  currency = 'AUD',
  now = new Date(),
  today = null,
  horizonMonths = 24,
  cashFloor = 0,
}) {
  const primaryCur = normCurrency(currency, 'AUD');
  const todayMonth = resolveTodayMonth(today, now);
  const safeFloor = round2(num(cashFloor, 0));
  const ongoingLines = normalizeOngoingLines(ongoingRows, primaryCur);
  const oneOffLines = normalizeOneOffLines(oneOffRows, todayMonth, primaryCur);
  const primaryOngoing = ongoingLines.filter((l) => l.currency === primaryCur);
  const primaryOneOff = oneOffLines.filter((l) => l.currency === primaryCur);
  const oneOffInHorizon = primaryOneOff.filter((ln) => {
    const diff = monthsBetween(todayMonth, ln.month);
    return diff >= 0 && diff < PROJECTION_MAX_MONTHS;
  });
  const beyondHorizonLines = primaryOneOff.filter((ln) => monthsBetween(todayMonth, ln.month) >= PROJECTION_MAX_MONTHS);
  let totalMonths = Math.max(12, Math.min(PROJECTION_MAX_MONTHS, num(horizonMonths, 24)));
  for (const ln of oneOffInHorizon) {
    const diff = monthsBetween(todayMonth, ln.month);
    if (diff >= totalMonths) totalMonths = diff + 1;
  }
  const openingCash = round2(assetsRollup?.liquid_cash ?? 0);
  const scenarios = [
    { id: 'base', label: 'Base', ongoing_factor: 1.0, one_off_factor: 1.0, cash_floor: safeFloor },
    { id: 'stress', label: 'Stress (+15%)', ongoing_factor: 1.15, one_off_factor: 1.1, cash_floor: safeFloor },
    { id: 'lean', label: 'Lean (-15%)', ongoing_factor: 0.85, one_off_factor: 1.0, cash_floor: safeFloor },
  ];
  const monthlyByScenario = {};
  for (const sc of scenarios) {
    monthlyByScenario[sc.id] = projectScenarioMonths({
      ongoingLines: primaryOngoing,
      oneOffLines: oneOffInHorizon,
      openingCash,
      todayMonth,
      totalMonths,
      ongoingFactor: sc.ongoing_factor,
      oneOffFactor: sc.one_off_factor,
      floor: sc.cash_floor,
    });
  }
  const baseRows = monthlyByScenario.base;
  for (const sc of scenarios) {
    if (sc.id === 'base') continue;
    monthlyByScenario[sc.id] = monthlyByScenario[sc.id].map((r, i) => ({
      ...r,
      baseline_delta: fromCents(toCents(r.closing_cash) - toCents(baseRows[i].closing_cash)),
    }));
  }
  const minClosing = baseRows.reduce((m, r) => Math.min(m, r.closing_cash), openingCash);
  const totalOngoingMonthly = sumMoney(primaryOngoing.filter((l) => !l.inflow).map((l) => l.monthly));
  const totalOneOff = sumMoney(oneOffInHorizon.filter((l) => !l.inflow).map((l) => l.amount));
  const oneOffBeyond = sumMoney(beyondHorizonLines.filter((l) => !l.inflow).map((l) => l.amount));
  const endCash = baseRows.length ? baseRows[baseRows.length - 1].closing_cash : openingCash;
  const byCurrency = summarizeSpendByCurrency(ongoingLines, oneOffLines);
  return {
    currency: primaryCur,
    today_month: todayMonth,
    opening_cash: openingCash,
    cash_floor: safeFloor,
    min_closing_cash: round2(minClosing),
    monthly_ongoing_total: totalOngoingMonthly,
    one_off_total: totalOneOff,
    one_off_beyond_horizon: oneOffBeyond,
    beyond_horizon_lines: beyondHorizonLines,
    by_currency: byCurrency,
    mixed_currency_warning: buildMixedCurrencyWarning(primaryCur, Object.keys(byCurrency)),
    crunch_months: baseRows.filter((r) => r.crunch).map((r) => r.month),
    scenarios,
    monthly_by_scenario: monthlyByScenario,
    ongoing_lines: ongoingLines,
    one_off_lines: oneOffLines,
    variance_tasks: [...ongoingLines, ...oneOffLines]
      .filter((l) => Math.abs(l.variance) > 0)
      .map((l) => ({ id: l.id, label: l.label, variance: l.variance, currency: l.currency, status: l.status })),
    assumptions: scenarios.map((sc) => ({
      id: `sc-${sc.id}`,
      label: sc.label,
      ongoing_factor: sc.ongoing_factor,
      one_off_factor: sc.one_off_factor,
    })),
    change_log: [],
    cash_waterfall: buildCashWaterfall({ openingCash, totalOngoingMonthly, totalOneOff, endCash }),
  };
}

/** Computes annualized 12-month spend rollup grouped by theme and segregated by currency. */
export function computeSpend12m({ spendPlan, currency = 'AUD', today = null, now = null }) {
  const primaryCur = normCurrency(currency || spendPlan?.currency, 'AUD');
  const todayMonth = spendPlan?.today_month || resolveTodayMonth(today, now || new Date());
  const ongoingOut = (spendPlan?.ongoing_lines || []).filter((l) => !l.inflow);
  const oneOffOut = (spendPlan?.one_off_lines || []).filter((l) => !l.inflow);
  const byCurrency = {};
  const ensure = (cur) =>
    byCurrency[cur] ||
    (byCurrency[cur] = { ongoing_annual: 0, one_off_12m: 0, one_off_beyond_horizon: 0, total_observed: 0 });
  const themeMap = new Map();
  const addTheme = (theme, amount, count = 1) => {
    const key = String(theme || 'General');
    const cur = themeMap.get(key) || { theme: key, txns: 0, total_observed: 0 };
    cur.txns += count;
    cur.total_observed = fromCents(toCents(cur.total_observed) + toCents(amount));
    themeMap.set(key, cur);
  };
  for (const l of ongoingOut) {
    const cur = normCurrency(l.currency, primaryCur);
    let activeMonths = 0;
    for (let i = 0; i < 12; i += 1) {
      const ym = addMonths(todayMonth, i);
      if ((!l.startMonth || ym >= l.startMonth) && (!l.endMonth || ym <= l.endMonth)) activeMonths += 1;
    }
    if (activeMonths === 0) continue;
    const annual = round2(l.monthly * activeMonths);
    const b = ensure(cur);
    b.ongoing_annual = fromCents(toCents(b.ongoing_annual) + toCents(annual));
    b.total_observed = fromCents(toCents(b.total_observed) + toCents(annual));
    if (cur === primaryCur) addTheme(l.category || 'Ongoing', annual, activeMonths);
  }
  for (const l of oneOffOut) {
    const cur = normCurrency(l.currency, primaryCur);
    const offset = monthsBetween(todayMonth, l.month || todayMonth);
    const b = ensure(cur);
    if (offset >= 0 && offset < 12) {
      b.one_off_12m = fromCents(toCents(b.one_off_12m) + toCents(l.amount));
      b.total_observed = fromCents(toCents(b.total_observed) + toCents(l.amount));
      if (cur === primaryCur) addTheme(l.category || 'One-off', l.amount, 1);
    } else if (offset >= PROJECTION_MAX_MONTHS) {
      b.one_off_beyond_horizon = fromCents(toCents(b.one_off_beyond_horizon) + toCents(l.amount));
    }
  }
  const primary = byCurrency[primaryCur] || {
    ongoing_annual: 0,
    one_off_12m: 0,
    one_off_beyond_horizon: 0,
    total_observed: 0,
  };
  const themes = [...themeMap.values()]
    .map((t) => ({ ...t, monthly_avg: round2(t.total_observed / 12) }))
    .sort((a, b) => b.total_observed - a.total_observed);
  return {
    currency: primaryCur,
    total_observed: primary.total_observed,
    ongoing_annual: primary.ongoing_annual,
    one_off_12m: primary.one_off_12m,
    one_off_beyond_horizon: primary.one_off_beyond_horizon,
    by_currency: byCurrency,
    mixed_currency_warning: buildMixedCurrencyWarning(primaryCur, Object.keys(byCurrency)),
    themes,
    sources: [],
    transactions: [],
  };
}

/** Computes contracts rollup and flags contracts expiring within the next 90 days. */
export function computeContractsRollup(rawContracts = [], currency = 'AUD', now = new Date(), today = null) {
  const primaryCur = normCurrency(currency, 'AUD');
  const todayIso = resolveTodayDate(today, now);
  const items = rawContracts
    .map(unwrapMissionRecord)
    .filter(Boolean)
    .map((c) => {
      const endRaw = c.end_date || c.renewal_date || c.expiry_date || c.expires_at || null;
      const daysUntilExpiry = endRaw ? diffCalendarDays(todayIso, endRaw) : null;
      return {
        ...c,
        title: c.title || c.name || c.id,
        counterparty: c.counterparty || c.vendor || '',
        vendor: c.vendor || c.counterparty || '',
        category: c.category || c.kind || 'Other',
        currency: normCurrency(c.currency, primaryCur),
        end_date: endRaw,
        days_until_expiry: daysUntilExpiry,
        expiring_soon: daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 90,
      };
    });
  return { currency: primaryCur, items, expiring_soon: items.filter((c) => c.expiring_soon) };
}
