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
export { computeFinanceCalcView } from './mission-derived-finance-views.mjs';

const LIQUID_RE = /cash|bank|savings|offset|liquid|deposit|everyday|checking|current/i;
const addCents = (a, b) => fromCents(toCents(a) + toCents(b));
const scale = (v, f) => (f === 1 ? v : round2(v * f));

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

/** Summarizes record verification counts without filtering out unchecked records. */
export function summarizeTrust(rawRows = []) {
  const records = rawRows.map(unwrapMissionRecord).filter(Boolean);
  const checked = records.filter((rec) => rec.trust_status === 'official').length;
  return { checked, not_checked: records.length - checked, total: records.length };
}

/** Counts how many months in the given YYYY-MM array fall within the line's active window. */
export function countActiveMonths(line, months) {
  return months.filter((ym) => (!line.startMonth || ym >= line.startMonth) && (!line.endMonth || ym <= line.endMonth))
    .length;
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
    b.gross = addCents(b.gross, item.gross_value);
    b.debt = addCents(b.debt, item.debt);
    b.net_equity = addCents(b.net_equity, item.net_equity);
    if (item.liquid) b.liquid_cash = addCents(b.liquid_cash, item.net_equity);
    b.count += 1;
    byCurrency[item.currency] = b;
  }
  const p = byCurrency[primaryCur] || { gross: 0, debt: 0, net_equity: 0, liquid_cash: 0 };
  return {
    currency: primaryCur,
    items,
    by_currency: byCurrency,
    mixed_currency_warning: buildMixedCurrencyWarning(primaryCur, Object.keys(byCurrency)),
    liquid_cash: p.liquid_cash,
    trust_summary: summarizeTrust(rawAssets),
    totals: { gross: p.gross, debt: p.debt, net_equity: p.net_equity, gross_value: p.gross, total_debt: p.debt },
  };
}

function projectScenarioMonths(opts) {
  const { ongoingLines, oneOffLines, openingCash, todayMonth, totalMonths, ongoingFactor, oneOffFactor, floor } = opts;
  if (!Number.isFinite(ongoingFactor) || ongoingFactor < 0 || !Number.isFinite(oneOffFactor) || oneOffFactor < 0) {
    throw new RangeError('Scenario factors must be finite non-negative numbers.');
  }
  const rows = [];
  let runningCents = toCents(openingCash);
  const floorCents = toCents(floor);
  const bill = (id, label, kind, amount) => ({ id, label, kind, amount });
  for (let i = 0; i < totalMonths; i += 1) {
    const month = addMonths(todayMonth, i);
    const active = ongoingLines.filter(
      (l) => (!l.startMonth || month >= l.startMonth) && (!l.endMonth || month <= l.endMonth),
    );
    const oneOffs = oneOffLines.filter((l) => l.month === month);
    const cashInCents =
      active.filter((l) => l.inflow).reduce((s, l) => s + toCents(l.monthly), 0) +
      oneOffs.filter((l) => l.inflow).reduce((s, l) => s + toCents(l.amount), 0);
    const ongoingScaled = sumMoney(active.filter((l) => !l.inflow).map((l) => l.monthly)) * ongoingFactor;
    const oneOffScaled = sumMoney(oneOffs.filter((l) => !l.inflow).map((l) => l.amount)) * oneOffFactor;
    if (!Number.isFinite(ongoingScaled) || !Number.isFinite(oneOffScaled)) {
      throw new RangeError('Scenario projection overflow.');
    }
    const ongoingCents = toCents(ongoingScaled);
    const oneOffCents = toCents(oneOffScaled);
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
      ...active.map((l) =>
        bill(l.id, l.label, l.inflow ? 'income' : 'ongoing', l.inflow ? l.monthly : round2(l.monthly * ongoingFactor)),
      ),
      ...oneOffs.map((l) =>
        bill(l.id, l.label, l.inflow ? 'income' : 'one-off', l.inflow ? l.amount : round2(l.amount * oneOffFactor)),
      ),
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
export function computeSpendPlan(opts = {}) {
  const {
    ongoingRows = [],
    oneOffRows = [],
    assetsRollup,
    currency = 'AUD',
    now = new Date(),
    today = null,
    horizonMonths = 24,
    cashFloor = 0,
    customScenario = null,
  } = opts;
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
  if (customScenario && typeof customScenario === 'object') {
    const ongoingFactor = Number(customScenario.ongoingFactor);
    const oneOffFactor = Number(customScenario.oneOffFactor);
    if (
      Number.isFinite(ongoingFactor) &&
      ongoingFactor >= 0 &&
      ongoingFactor <= 5 &&
      Number.isFinite(oneOffFactor) &&
      oneOffFactor >= 0 &&
      oneOffFactor <= 5
    ) {
      scenarios.push({
        id: customScenario.id || 'custom',
        label: customScenario.label || 'Custom',
        ongoing_factor: ongoingFactor,
        one_off_factor: oneOffFactor,
        cash_floor: safeFloor,
      });
    }
  }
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
    trust_summary: summarizeTrust([...ongoingRows, ...oneOffRows]),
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
export function computeSpend12m(opts = {}) {
  const { spendPlan, currency = 'AUD', today = null, now = null, ongoingFactor = 1, oneOffFactor = 1 } = opts;
  const primaryCur = normCurrency(currency || spendPlan?.currency, 'AUD');
  const todayMonth = spendPlan?.today_month || resolveTodayMonth(today, now || new Date());
  const safeOngoing = Number.isFinite(Number(ongoingFactor)) && Number(ongoingFactor) >= 0 ? Number(ongoingFactor) : 1;
  const safeOneOff = Number.isFinite(Number(oneOffFactor)) && Number(oneOffFactor) >= 0 ? Number(oneOffFactor) : 1;
  const months12 = Array.from({ length: 12 }, (_, i) => addMonths(todayMonth, i));
  const empty = { ongoing_annual: 0, one_off_12m: 0, one_off_beyond_horizon: 0, total_observed: 0 };
  const byCurrency = {};
  const ensure = (cur) => byCurrency[cur] || (byCurrency[cur] = { ...empty });
  const themeMap = new Map();
  const addTheme = (theme, amount, count = 1) => {
    const key = String(theme || 'General');
    const cur = themeMap.get(key) || { theme: key, txns: 0, total_observed: 0 };
    cur.txns += count;
    cur.total_observed = addCents(cur.total_observed, amount);
    themeMap.set(key, cur);
  };
  for (const l of (spendPlan?.ongoing_lines || []).filter((r) => !r.inflow)) {
    const cur = normCurrency(l.currency, primaryCur);
    const activeMonths = countActiveMonths(l, months12);
    if (activeMonths === 0) continue;
    const annual = scale(l.monthly, safeOngoing === 1 ? activeMonths : safeOngoing * activeMonths);
    const b = ensure(cur);
    b.ongoing_annual = addCents(b.ongoing_annual, annual);
    b.total_observed = addCents(b.total_observed, annual);
    if (cur === primaryCur) addTheme(l.category || 'Ongoing', annual, activeMonths);
  }
  for (const l of (spendPlan?.one_off_lines || []).filter((r) => !r.inflow)) {
    const cur = normCurrency(l.currency, primaryCur);
    const offset = monthsBetween(todayMonth, l.month || todayMonth);
    const scaledAmount = scale(l.amount, safeOneOff);
    const b = ensure(cur);
    if (offset >= 0 && offset < 12) {
      b.one_off_12m = addCents(b.one_off_12m, scaledAmount);
      b.total_observed = addCents(b.total_observed, scaledAmount);
      if (cur === primaryCur) addTheme(l.category || 'One-off', scaledAmount, 1);
    } else if (offset >= PROJECTION_MAX_MONTHS) {
      b.one_off_beyond_horizon = addCents(b.one_off_beyond_horizon, scaledAmount);
    }
  }
  const primary = byCurrency[primaryCur] || { ...empty };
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
    trust_summary:
      spendPlan?.trust_summary ??
      summarizeTrust([...(spendPlan?.ongoing_lines || []), ...(spendPlan?.one_off_lines || [])]),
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
        expired: daysUntilExpiry !== null && daysUntilExpiry < 0,
        expiring_soon: daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 90,
      };
    });
  return {
    currency: primaryCur,
    items,
    expiring_soon: items.filter((c) => c.expiring_soon),
    trust_summary: summarizeTrust(rawContracts),
  };
}
