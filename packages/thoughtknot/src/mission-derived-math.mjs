// Pure rounding, currency, date/month validation, and spend-line helpers for Mission finance rollups (#3210).

export const DAY_MS = 86_400_000;
export const PROJECTION_MAX_MONTHS = 60;
const INFLOW_RE = /^(income|inflow|revenue|sale|salary|dividend|proceeds)$/i;

/** Parses finite numeric input safely, returning fallback for empty/non-finite values. */
export const num = (v, fb = 0) => {
  if (v === null || v === undefined || v === '') return fb;
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
};

/** Converts a numeric currency amount to integer cents using symmetric half-away-from-zero rounding. */
export function toCents(n) {
  const v = num(n, 0);
  if (v === 0) return 0;
  const scaled = Math.abs(v) * (1 + 2 * Number.EPSILON) * 100;
  if (!Number.isFinite(scaled)) return 0;
  return (v < 0 ? -1 : 1) * Math.round(scaled);
}

/** Converts integer cents back to a decimal currency amount without negative zero. */
export const fromCents = (c) => (c === 0 ? 0 : c / 100);

/** Rounds a numeric amount to 2 decimal places via integer cents. */
export const round2 = (n) => fromCents(toCents(n));

/** Sums an array of numeric amounts in integer cents to prevent floating-point drift. */
export const sumMoney = (values) => fromCents(values.reduce((acc, v) => acc + toCents(v), 0));

/** Unwraps either normalized records ({ id, ...fields }) or SQLCipher envelopes ({ itemId, payload }). */
export function unwrapMissionRecord(row) {
  if (!row || typeof row !== 'object') return null;
  const base = row.payload && typeof row.payload === 'object' ? row.payload : row;
  const trustStatus = base.trust_status ?? row.trust_status;
  return {
    ...base,
    ...(trustStatus !== undefined ? { trust_status: trustStatus } : {}),
    id: String(row.itemId || row.item_id || row.id || base.id || ''),
  };
}

/** Normalizes an ISO-4217 3-letter currency code, falling back cleanly when invalid. */
export function normCurrency(val, fallback = 'AUD') {
  const s = String(val || '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : fallback;
}

/** Validates a real Gregorian calendar year/month/day triple. */
export function isValidYmd(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Parses a strict YYYY-MM string (optionally YYYY-MM-DD), rejecting invalid months like 00 or 13. */
export function parseValidMonth(val) {
  if (typeof val !== 'string') return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:$|[T\s])/.exec(val.trim());
  if (!m) return null;
  const [year, month] = [Number(m[1]), Number(m[2])];
  if (month < 1 || month > 12) return null;
  if (m[3] !== undefined && !isValidYmd(year, month, Number(m[3]))) return null;
  return `${m[1]}-${m[2]}`;
}

/** Parses a strict YYYY-MM-DD string, rejecting impossible calendar dates like 2026-02-31. */
export function parseValidDate(val) {
  if (typeof val !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(val.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidYmd(year, month, day) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Extracts the first valid YYYY-MM month from standard mission date/month fields. */
export function extractMonth(rec) {
  if (!rec || typeof rec !== 'object') return null;
  for (const key of ['month', 'due', 'due_month', 'target_month', 'date', 'due_date', 'target_date', 'when']) {
    const parsed = parseValidMonth(rec[key]);
    if (parsed) return parsed;
  }
  return null;
}

export const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export const dateKey = (d) => `${monthKey(d)}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** Resolves YYYY-MM from an explicit calendar `today` string without UTC drift, or from `now`. */
export function resolveTodayMonth(today, now = new Date()) {
  const fromToday = typeof today === 'string' ? parseValidMonth(today) : null;
  if (fromToday) return fromToday;
  const fromNowStr = typeof now === 'string' ? parseValidMonth(now) : null;
  if (fromNowStr) return fromNowStr;
  const dt = today instanceof Date ? today : now instanceof Date ? now : new Date(now);
  return Number.isFinite(dt.getTime()) ? monthKey(dt) : monthKey(new Date());
}

/** Resolves YYYY-MM-DD from an explicit calendar `today` string without UTC drift, or from `now`. */
export function resolveTodayDate(today, now = new Date()) {
  const fromToday = typeof today === 'string' ? parseValidDate(today) : null;
  if (fromToday) return fromToday;
  const fromNowStr = typeof now === 'string' ? parseValidDate(now) : null;
  if (fromNowStr) return fromNowStr;
  const dt = today instanceof Date ? today : now instanceof Date ? now : new Date(now);
  return Number.isFinite(dt.getTime()) ? dateKey(dt) : dateKey(new Date());
}

/** Computes whole calendar days from strict YYYY-MM-DD/Date `start` to `end` without rollover or timezone shift. */
export function diffCalendarDays(startVal, endVal) {
  const toUtcDayMs = (v) => {
    if (v instanceof Date) {
      return Number.isFinite(v.getTime()) ? Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()) : null;
    }
    const iso = typeof v === 'string' ? parseValidDate(v) : null;
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const sMs = toUtcDayMs(startVal);
  const eMs = toUtcDayMs(endVal);
  return sMs !== null && eMs !== null ? Math.round((eMs - sMs) / DAY_MS) : null;
}

export const addMonths = (ym, delta) => {
  const [y, m] = String(ym).split('-').map(Number);
  return monthKey(new Date(Date.UTC(y, m - 1 + delta, 1)));
};

export const monthsBetween = (a, b) => {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

/** Converts an ongoing record's cadence amount to a monthly equivalent (signed, preserves credits/refunds). */
export function toMonthlyAmount(rec) {
  if (rec.monthly !== undefined && rec.monthly !== null && rec.monthly !== '') return num(rec.monthly);
  if (rec.monthly_amount !== undefined) return num(rec.monthly_amount);
  if (rec.amount_monthly !== undefined) return num(rec.amount_monthly);
  if (rec.monthly_forecast !== undefined) return num(rec.monthly_forecast);
  const amt = num(
    rec.amount ?? rec.forecast ?? rec.budget ?? rec.monthly_max ?? rec.monthly_min ?? rec.monthly_fixed_max ?? 0,
  );
  const cad = String(rec.cadence || rec.frequency || 'monthly')
    .toLowerCase()
    .replace(/[-\s]+/g, '');
  // Check fortnight / biweek / 2week BEFORE week so biweekly amounts are never double-counted.
  if (cad.includes('fortnight') || cad.includes('biweek') || cad.includes('2week')) return amt * (26 / 12);
  if (cad.includes('week')) return amt * (52 / 12);
  if (cad.includes('quarter')) return amt / 3;
  if (cad.includes('semi') || cad.includes('half')) return amt / 6;
  if (cad.includes('annual') || cad.includes('year')) return amt / 12;
  return amt;
}

/** Builds a mixed-currency warning when records exist outside the primary currency. */
export function buildMixedCurrencyWarning(primaryCur, seenCurrencies) {
  const others = [...new Set(seenCurrencies)].filter((c) => c !== primaryCur).sort();
  if (!others.length) return null;
  return `Mixed currencies detected (${[primaryCur, ...others].join(', ')}): excluded non-${primaryCur} records from primary totals; see by_currency.`;
}

const isInflow = (rec) =>
  rec.is_income === true ||
  rec.inflow === true ||
  INFLOW_RE.test(String(rec.direction || '')) ||
  INFLOW_RE.test(String(rec.type || '')) ||
  INFLOW_RE.test(String(rec.kind || ''));

/** Normalizes ongoing recurring records while preserving signed refunds/credits. */
export function normalizeOngoingLines(rawRows, primaryCur) {
  return rawRows
    .map(unwrapMissionRecord)
    .filter((r) => r && r.active !== false && r.status !== 'archived' && r.status !== 'cancelled')
    .map((r) => {
      const monthly = round2(toMonthlyAmount(r));
      const budget = round2(r.budget ?? monthly);
      const forecast = round2(r.forecast ?? monthly);
      return {
        ...r,
        currency: normCurrency(r.currency, primaryCur),
        label: r.title || r.name || r.label || r.id,
        cadence: r.cadence || r.frequency || 'monthly',
        budget,
        forecast,
        variance: fromCents(toCents(forecast) - toCents(budget)),
        monthly,
        inflow: isInflow(r),
        startMonth: extractMonth({ month: r.start_month || r.start_date }) || null,
        endMonth: extractMonth({ month: r.end_month || r.end_date }) || null,
        status: r.status || 'active',
      };
    });
}

/** Normalizes one-off records while preserving signed refunds/credits. */
export function normalizeOneOffLines(rawRows, todayMonth, primaryCur) {
  return rawRows
    .map(unwrapMissionRecord)
    .filter((r) => r && r.status !== 'archived' && r.status !== 'cancelled')
    .map((r) => {
      const amount = round2(num(r.amount ?? r.forecast ?? r.budget ?? r.value ?? 0));
      const budget = round2(r.budget ?? amount);
      const forecast = round2(r.forecast ?? amount);
      return {
        ...r,
        currency: normCurrency(r.currency, primaryCur),
        label: r.title || r.name || r.label || r.id,
        cadence: 'one-off',
        budget,
        forecast,
        variance: fromCents(toCents(forecast) - toCents(budget)),
        amount,
        month: extractMonth(r) || todayMonth,
        inflow: isInflow(r),
        status: r.status || 'planned',
      };
    });
}

/** Aggregates ongoing and one-off spend totals segregated by currency. */
export function summarizeSpendByCurrency(ongoingLines, oneOffLines) {
  const byCurrency = {};
  const ensure = (cur) =>
    byCurrency[cur] ||
    (byCurrency[cur] = {
      monthly_ongoing_in: 0,
      monthly_ongoing_out: 0,
      one_off_in: 0,
      one_off_out: 0,
      ongoing_count: 0,
      one_off_count: 0,
    });
  for (const ln of ongoingLines) {
    const b = ensure(ln.currency);
    b.ongoing_count += 1;
    if (ln.inflow) b.monthly_ongoing_in = fromCents(toCents(b.monthly_ongoing_in) + toCents(ln.monthly));
    else b.monthly_ongoing_out = fromCents(toCents(b.monthly_ongoing_out) + toCents(ln.monthly));
  }
  for (const ln of oneOffLines) {
    const b = ensure(ln.currency);
    b.one_off_count += 1;
    if (ln.inflow) b.one_off_in = fromCents(toCents(b.one_off_in) + toCents(ln.amount));
    else b.one_off_out = fromCents(toCents(b.one_off_out) + toCents(ln.amount));
  }
  return byCurrency;
}

/** Builds generic scenario cash waterfall summary in integer cents. */
export function buildCashWaterfall({ openingCash, totalOngoingMonthly, totalOneOff, endCash }) {
  const openCents = toCents(openingCash);
  const ongoing12mCents = toCents(totalOngoingMonthly * 12);
  const oneOffCents = toCents(totalOneOff);
  return {
    liquid_today_aud: openingCash,
    reserve_pool: null,
    post_milestone_reserve: round2(endCash),
    secondary_reserve: null,
    stages: [
      { id: 'opening', label: 'Liquid Cash Today', delta: openingCash, balance: openingCash },
      {
        id: 'ongoing-12m',
        label: '12m Ongoing Outflow',
        delta: fromCents(-ongoing12mCents),
        balance: fromCents(openCents - ongoing12mCents),
      },
      {
        id: 'one-offs',
        label: 'Planned One-Offs',
        delta: fromCents(-oneOffCents),
        balance: fromCents(openCents - ongoing12mCents - oneOffCents),
      },
    ],
  };
}

/** Resolves goal owners against people records by id OR case-insensitive name/title. */
export function buildOwnerEdges(people, goals) {
  const byId = new Map();
  const byLabel = new Map();
  for (const p of people) {
    const pid = String(p.id || '').trim();
    if (!pid) continue;
    byId.set(pid, pid);
    for (const lbl of [p.name, p.title]) {
      const k = String(lbl || '')
        .trim()
        .toLowerCase();
      if (k && !byLabel.has(k)) byLabel.set(k, pid);
    }
  }
  const out = [];
  for (const g of goals) {
    for (const raw of Array.isArray(g.owner) ? g.owner : g.owner ? [g.owner] : []) {
      const s = String(raw || '').trim();
      if (s) out.push({ from: g.id, to: byId.get(s) || byLabel.get(s.toLowerCase()) || s, label: 'owner' });
    }
  }
  return out;
}
