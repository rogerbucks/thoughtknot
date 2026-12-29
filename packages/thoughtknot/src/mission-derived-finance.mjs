// Pure, zero-dependency finance rollups for ThoughtKnot derived Mission payloads (#3188).
// Computes assets balance sheet, multi-month cashflow projection, 12m spend, and contracts expiry.

const DAY_MS = 86_400_000;
const LIQUID_RE = /cash|bank|savings|offset|liquid|deposit|everyday|checking|current/i;
const INFLOW_RE = /^(income|inflow|revenue|sale|salary|dividend|proceeds)$/i;

const num = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const addMonths = (ym, delta) => {
  const [y, m] = String(ym).split('-').map(Number);
  return monthKey(new Date(Date.UTC(y, m - 1 + delta, 1)));
};
const monthsBetween = (a, b) => {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

/** Unwraps either normalized records ({ id, ...fields }) or SQLCipher envelopes ({ itemId, payload }). */
export function unwrapMissionRecord(row) {
  if (!row || typeof row !== 'object') return null;
  const base = row.payload && typeof row.payload === 'object' ? row.payload : row;
  return { ...base, id: String(row.itemId || row.item_id || row.id || base.id || '') };
}

/** Detects the primary currency from live finance records, defaulting to AUD. */
export function detectCurrency(stores, fallback = 'AUD') {
  for (const name of ['assets', 'spend_ongoing', 'spend_one_off', 'contracts']) {
    for (const raw of stores[name] || []) {
      const r = unwrapMissionRecord(raw);
      if (r && typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency)) return r.currency;
    }
  }
  return fallback;
}

function extractMonth(rec) {
  for (const key of ['month', 'due_month', 'target_month', 'date', 'due_date', 'target_date', 'when']) {
    const val = rec[key];
    if (typeof val === 'string' && /^\d{4}-\d{2}/.test(val)) return val.slice(0, 7);
  }
  return null;
}

const isInflow = (rec) =>
  rec.is_income === true ||
  rec.inflow === true ||
  INFLOW_RE.test(String(rec.direction || '')) ||
  INFLOW_RE.test(String(rec.type || '')) ||
  INFLOW_RE.test(String(rec.kind || ''));

function toMonthlyAmount(rec) {
  if (rec.monthly_amount !== undefined) return num(rec.monthly_amount);
  if (rec.amount_monthly !== undefined) return num(rec.amount_monthly);
  if (rec.monthly_forecast !== undefined) return num(rec.monthly_forecast);
  const amt = num(
    rec.amount ?? rec.forecast ?? rec.budget ?? rec.monthly_max ?? rec.monthly_min ?? rec.monthly_fixed_max ?? 0,
  );
  const cad = String(rec.cadence || rec.frequency || 'monthly').toLowerCase();
  if (cad.includes('week')) return amt * (52 / 12);
  if (cad.includes('fortnight') || cad.includes('biweek')) return amt * (26 / 12);
  if (cad.includes('quarter')) return amt / 3;
  if (cad.includes('semi') || cad.includes('half')) return amt / 6;
  if (cad.includes('annual') || cad.includes('year')) return amt / 12;
  return amt;
}

function isLiquidAsset(rec) {
  if (typeof rec.liquid === 'boolean') return rec.liquid;
  if (typeof rec.is_liquid === 'boolean') return rec.is_liquid;
  const tier = String(rec.liquidity_tier || rec.liquidity || '').toLowerCase();
  if (tier === 'liquid' || tier === 'cash') return true;
  if (tier === 'illiquid' || tier === 'locked') return false;
  return LIQUID_RE.test(`${rec.category || ''} ${rec.kind || ''} ${rec.type || ''}`);
}

/** Computes assets balance sheet rollup (gross, debt, net_equity, liquid_cash). */
export function computeAssetsRollup(rawAssets = [], currency = 'AUD') {
  const items = rawAssets
    .map(unwrapMissionRecord)
    .filter(Boolean)
    .map((a) => {
      const grossValue = round2(a.gross_value ?? a.value ?? a.balance ?? a.amount ?? 0);
      const debt = round2(a.debt ?? a.liability ?? a.residual ?? a.balance_owed ?? 0);
      const netEquity = round2(a.net_equity !== undefined ? num(a.net_equity) : grossValue - debt);
      return {
        ...a,
        title: a.title || a.name || a.id,
        category: a.category || a.kind || 'Other',
        currency: a.currency || currency,
        gross_value: grossValue,
        debt,
        net_equity: netEquity,
        liquid: isLiquidAsset(a),
      };
    });
  const gross = round2(items.reduce((s, a) => s + a.gross_value, 0));
  const debt = round2(items.reduce((s, a) => s + a.debt, 0));
  const netEquity = round2(items.reduce((s, a) => s + a.net_equity, 0));
  const liquidCash = round2(items.filter((a) => a.liquid).reduce((s, a) => s + a.net_equity, 0));
  return {
    currency,
    items,
    liquid_cash: liquidCash,
    totals: { gross, debt, net_equity: netEquity, gross_value: gross, total_debt: debt },
  };
}

function normalizeOngoingLines(rawRows) {
  return rawRows
    .map(unwrapMissionRecord)
    .filter((r) => r && r.active !== false && r.status !== 'archived' && r.status !== 'cancelled')
    .map((r) => {
      const monthly = round2(Math.abs(toMonthlyAmount(r)));
      return {
        ...r,
        label: r.title || r.name || r.label || r.id,
        cadence: r.cadence || r.frequency || 'monthly',
        budget: round2(r.budget ?? monthly),
        forecast: round2(r.forecast ?? monthly),
        variance: round2(num(r.forecast ?? monthly) - num(r.budget ?? monthly)),
        monthly,
        inflow: isInflow(r),
        startMonth: extractMonth({ month: r.start_month || r.start_date }) || null,
        endMonth: extractMonth({ month: r.end_month || r.end_date }) || null,
        status: r.status || 'active',
      };
    });
}

function normalizeOneOffLines(rawRows, todayMonth) {
  return rawRows
    .map(unwrapMissionRecord)
    .filter((r) => r && r.status !== 'archived' && r.status !== 'cancelled')
    .map((r) => {
      const amount = round2(Math.abs(num(r.amount ?? r.forecast ?? r.budget ?? r.value ?? 0)));
      return {
        ...r,
        label: r.title || r.name || r.label || r.id,
        cadence: 'one-off',
        budget: round2(r.budget ?? amount),
        forecast: round2(r.forecast ?? amount),
        variance: round2(num(r.forecast ?? amount) - num(r.budget ?? amount)),
        amount,
        month: extractMonth(r) || todayMonth,
        inflow: isInflow(r),
        status: r.status || 'planned',
      };
    });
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
  let running = round2(openingCash);
  for (let i = 0; i < totalMonths; i += 1) {
    const month = addMonths(todayMonth, i);
    const active = ongoingLines.filter(
      (ln) => (!ln.startMonth || month >= ln.startMonth) && (!ln.endMonth || month <= ln.endMonth),
    );
    const oneOffs = oneOffLines.filter((ln) => ln.month === month);
    const cashIn = round2(
      active.filter((l) => l.inflow).reduce((s, l) => s + l.monthly, 0) +
        oneOffs.filter((l) => l.inflow).reduce((s, l) => s + l.amount, 0),
    );
    const ongoing = round2(active.filter((l) => !l.inflow).reduce((s, l) => s + l.monthly, 0) * ongoingFactor);
    const oneOff = round2(oneOffs.filter((l) => !l.inflow).reduce((s, l) => s + l.amount, 0) * oneOffFactor);
    const totalOut = round2(ongoing + oneOff);
    const netDelta = round2(cashIn - totalOut);
    running = round2(running + netDelta);
    const events = oneOffs.map((ln) => ({
      id: ln.id,
      title: ln.label,
      amount: ln.inflow ? ln.amount : -round2(ln.amount * oneOffFactor),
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
      cash_in: cashIn,
      ongoing,
      one_off: oneOff,
      total_out: totalOut,
      net_delta: netDelta,
      closing_cash: running,
      crunch: running < floor,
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
  horizonMonths = 24,
  cashFloor = 0,
}) {
  const todayMonth = monthKey(now instanceof Date ? now : new Date(now));
  const ongoingLines = normalizeOngoingLines(ongoingRows);
  const oneOffLines = normalizeOneOffLines(oneOffRows, todayMonth);
  let totalMonths = Math.max(12, Number(horizonMonths) || 24);
  for (const ln of oneOffLines) {
    const diff = monthsBetween(todayMonth, ln.month);
    if (diff >= totalMonths && diff < 60) totalMonths = diff + 1;
  }
  const openingCash = round2(assetsRollup?.liquid_cash ?? 0);
  const scenarios = [
    { id: 'base', label: 'Base', ongoing_factor: 1.0, one_off_factor: 1.0, cash_floor: cashFloor },
    { id: 'stress', label: 'Stress (+15%)', ongoing_factor: 1.15, one_off_factor: 1.1, cash_floor: cashFloor },
    { id: 'lean', label: 'Lean (-15%)', ongoing_factor: 0.85, one_off_factor: 1.0, cash_floor: cashFloor },
  ];
  const monthlyByScenario = {};
  for (const sc of scenarios) {
    monthlyByScenario[sc.id] = projectScenarioMonths({
      ongoingLines,
      oneOffLines,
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
      baseline_delta: round2(r.closing_cash - baseRows[i].closing_cash),
    }));
  }
  const minClosing = baseRows.reduce((m, r) => Math.min(m, r.closing_cash), openingCash);
  const totalOngoingMonthly = round2(ongoingLines.filter((l) => !l.inflow).reduce((s, l) => s + l.monthly, 0));
  const totalOneOff = round2(oneOffLines.filter((l) => !l.inflow).reduce((s, l) => s + l.amount, 0));
  const endCash = baseRows.length ? baseRows[baseRows.length - 1].closing_cash : openingCash;
  return {
    currency,
    today_month: todayMonth,
    opening_cash: openingCash,
    cash_floor: cashFloor,
    min_closing_cash: round2(minClosing),
    monthly_ongoing_total: totalOngoingMonthly,
    one_off_total: totalOneOff,
    crunch_months: baseRows.filter((r) => r.crunch).map((r) => r.month),
    scenarios,
    monthly_by_scenario: monthlyByScenario,
    ongoing_lines: ongoingLines,
    one_off_lines: oneOffLines,
    variance_tasks: [...ongoingLines, ...oneOffLines]
      .filter((l) => Math.abs(l.variance) > 0)
      .map((l) => ({ id: l.id, label: l.label, variance: l.variance, status: l.status })),
    assumptions: scenarios.map((sc) => ({
      id: `sc-${sc.id}`,
      label: sc.label,
      ongoing_factor: sc.ongoing_factor,
      one_off_factor: sc.one_off_factor,
    })),
    change_log: [],
    cash_waterfall: {
      liquid_today_aud: openingCash,
      post_beck_pool_aud: null,
      uk_post_setup_reserve_aud: round2(endCash),
      uk_post_setup_reserve_gbp: null,
      stages: [
        { id: 'opening', label: 'Liquid Cash Today', delta: openingCash, balance: openingCash },
        {
          id: 'ongoing-12m',
          label: '12m Ongoing Outflow',
          delta: -round2(totalOngoingMonthly * 12),
          balance: round2(openingCash - totalOngoingMonthly * 12),
        },
        {
          id: 'one-offs',
          label: 'Planned One-Offs',
          delta: -totalOneOff,
          balance: round2(openingCash - totalOngoingMonthly * 12 - totalOneOff),
        },
      ],
    },
  };
}

/** Computes trailing/annualized 12-month spend rollup grouped by category theme. */
export function computeSpend12m({ spendPlan, currency = 'AUD' }) {
  const ongoingOut = (spendPlan?.ongoing_lines || []).filter((l) => !l.inflow);
  const oneOffOut = (spendPlan?.one_off_lines || []).filter((l) => !l.inflow);
  const themeMap = new Map();
  const addTheme = (theme, amount, count = 1) => {
    const key = String(theme || 'General');
    const cur = themeMap.get(key) || { theme: key, txns: 0, total_observed: 0 };
    cur.txns += count;
    cur.total_observed = round2(cur.total_observed + amount);
    themeMap.set(key, cur);
  };
  for (const l of ongoingOut) addTheme(l.category || 'Ongoing', round2(l.monthly * 12), 12);
  for (const l of oneOffOut) addTheme(l.category || 'One-off', l.amount, 1);
  const themes = [...themeMap.values()]
    .map((t) => ({ ...t, monthly_avg: round2(t.total_observed / 12) }))
    .sort((a, b) => b.total_observed - a.total_observed);
  return {
    currency,
    total_observed: round2(themes.reduce((s, t) => s + t.total_observed, 0)),
    ongoing_annual: round2(ongoingOut.reduce((s, l) => s + l.monthly * 12, 0)),
    one_off_12m: round2(oneOffOut.reduce((s, l) => s + l.amount, 0)),
    themes,
    sources: [],
    transactions: [],
  };
}

/** Computes contracts rollup and flags contracts expiring within the next 90 days. */
export function computeContractsRollup(rawContracts = [], currency = 'AUD', now = new Date()) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const items = rawContracts
    .map(unwrapMissionRecord)
    .filter(Boolean)
    .map((c) => {
      const endRaw = c.end_date || c.renewal_date || c.expiry_date || c.expires_at || null;
      const endMs = endRaw ? Date.parse(String(endRaw)) : Number.NaN;
      const daysUntilExpiry = Number.isFinite(endMs) ? Math.floor((endMs - nowMs) / DAY_MS) : null;
      return {
        ...c,
        title: c.title || c.name || c.id,
        category: c.category || c.kind || 'Other',
        currency: c.currency || currency,
        end_date: endRaw,
        days_until_expiry: daysUntilExpiry,
        expiring_soon: daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 90,
      };
    });
  return { currency, items, expiring_soon: items.filter((c) => c.expiring_soon) };
}
