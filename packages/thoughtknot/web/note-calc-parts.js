// Shared UI helpers for live finance calculation views (`*calc:<kind>`).

import { CALC_PRESETS } from './calc-source.js';
import { renderChartLayout } from './container-render-views.js';
import { barButton, mk } from './note-screen-menus.js';
import { renderStackedChart } from './note-stacked.js';
import { renderWaterfallChart } from './note-waterfall.js';
import { wordsFor } from './words.js';

const DEBOUNCE_MS = 180;

const say = wordsFor('noteCalcParts', {
  perCurrencyListed: 'Per-currency totals are listed below.',
  perCurrencyWords: 'per-currency totals',
  presetBase: 'Base',
  presetStress: 'Stress (+15%)',
  presetLean: 'Lean (-15%)',
  ongoingLabel: 'Ongoing %',
  ongoingHint: 'Percent of current ongoing spend (100 is unchanged).',
  oneOffLabel: 'One-off %',
  oneOffHint: 'Percent of planned one-off items (100 is unchanged).',
  rangeHint: 'Enter a percentage from 0 to 500%.',
  capByCurrency: 'Totals by currency',
  capBeyondHorizon: 'One-off (60+ months)',
  beyondHorizonNote: {
    one: '{count} item falls after 60 months and is excluded from closing cash ({amount}).',
    other: '{count} items fall after 60 months and are excluded from closing cash ({amount}).',
  },
  colCurrency: 'Currency',
  colGross: 'Gross value',
  colDebt: 'Debt',
  colNetEquity: 'Net equity',
  colLiquidCash: 'Liquid cash',
  colItems: 'Items',
  colAnnual: 'Annual amount',
  colContracts: 'Contracts',
  colExpiring: 'Expiring soon',
  colOngoingAnnual: 'Ongoing (annual)',
  colOneOff12m: 'One-off (12m)',
  colOneOffBeyond: 'One-off (60+ months)',
  colTotal12m: '12m total',
  colMonthlyIn: 'Monthly inflow',
  colMonthlyOut: 'Monthly ongoing',
  colOneOffIn: 'One-off in',
  colOneOffOut: 'One-off out',
  colItem: 'Item',
  colMonth: 'Month',
  colAmount: 'Amount',
  blank: '—',
});

const PRESET_LABEL = Object.freeze({ base: 'presetBase', stress: 'presetStress', lean: 'presetLean' });

/** Replaces raw `by_currency` field names in backend mixed-currency warnings with plain English. */
export function sanitizeMixedWarning(warning) {
  if (!warning) return '';
  return String(warning)
    .replace(/;\s*see\s+by_currency\.?/gi, `. ${say('perCurrencyListed')}`)
    .replace(/\bby_currency\b/gi, say('perCurrencyWords'));
}

function buildNumberField(doc, safeId, slug, labelKey, hintKey, value) {
  const id = `tk-calc-${slug}-${safeId}`;
  const hintId = `tk-calc-${slug}-hint-${safeId}`;
  const rangeId = `tk-calc-${slug}-range-${safeId}`;
  const wrap = mk(doc, 'div', 'tk-calc-field');
  const lbl = mk(doc, 'label', 'tk-calc-label', say(labelKey));
  lbl.setAttribute('for', id);
  const input = mk(doc, 'input', 'tk-calc-input');
  Object.assign(input, { id, type: 'number', min: '0', max: '500', step: '1', value: String(value) });
  input.setAttribute('min', '0');
  input.setAttribute('max', '500');
  input.setAttribute('step', '1');
  input.dataset.k = `calc-${slug}`;
  input.setAttribute('aria-describedby', `${hintId} ${rangeId}`);
  const hint = Object.assign(mk(doc, 'span', 'tk-calc-hint', say(hintKey)), { id: hintId });
  const rangeHint = Object.assign(mk(doc, 'span', 'tk-calc-range-hint', ''), { id: rangeId, hidden: true });
  rangeHint.setAttribute('role', 'status');
  rangeHint.setAttribute('hidden', '');
  wrap.append(lbl, input, hint, rangeHint);
  return { wrap, input, rangeHint };
}

function setCalcFieldError(entry, invalid) {
  if (invalid) {
    entry.input.setAttribute('aria-invalid', 'true');
    entry.rangeHint.textContent = say('rangeHint');
    entry.rangeHint.hidden = false;
    entry.rangeHint.removeAttribute('hidden');
  } else {
    entry.input.removeAttribute('aria-invalid');
    entry.rangeHint.textContent = '';
    entry.rangeHint.hidden = true;
    entry.rangeHint.setAttribute('hidden', '');
  }
}

function applyCalcFieldInput(field, entry, state, syncUi, onInvalid) {
  const raw = String(entry.input.value ?? '').trim();
  const val = raw === '' ? NaN : Number(raw);
  if (!Number.isFinite(val) || val < 0 || val > 500) {
    onInvalid();
    setCalcFieldError(entry, true);
    return { valid: false, changed: false };
  }
  setCalcFieldError(entry, false);
  const changed = val !== state[field];
  state[field] = val;
  const matched = CALC_PRESETS.find((p) => p.ongoingPct === state.ongoingPct && p.oneOffPct === state.oneOffPct);
  state.preset = matched ? matched.id : 'custom';
  syncUi();
  return { valid: true, changed };
}

/** Builds preset buttons and validated/debounced percentage inputs for what-if exploration. */
export function buildCalcControls(doc, nodeId, state, onUpdate) {
  const controls = mk(doc, 'div', 'tk-calc-controls');
  const presets = controls.appendChild(mk(doc, 'div', 'tk-calc-presets'));
  const buttons = new Map();
  const fields = new Map();
  let timer = null;
  let dirty = false;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const syncUi = () => {
    for (const [id, btn] of buttons) btn.setAttribute('aria-pressed', state.preset === id ? 'true' : 'false');
    for (const [field, entry] of fields) {
      if (doc.activeElement !== entry.input && !entry.input.hasAttribute?.('aria-invalid')) {
        entry.input.value = String(state[field]);
      }
    }
  };

  for (const p of CALC_PRESETS) {
    const label = say(PRESET_LABEL[p.id]);
    const btn = barButton(doc, {
      key: `calc-preset-${p.id}`,
      label,
      text: label,
      pressed: state.preset === p.id,
      run: () => {
        cancel();
        dirty = false;
        for (const entry of fields.values()) setCalcFieldError(entry, false);
        Object.assign(state, { preset: p.id, ongoingPct: p.ongoingPct, oneOffPct: p.oneOffPct });
        syncUi();
        onUpdate();
      },
    });
    buttons.set(p.id, btn);
    presets.append(btn);
  }

  const resetPending = () => {
    cancel();
    dirty = false;
  };
  const flush = () => {
    resetPending();
    onUpdate();
  };

  const safeId = String(nodeId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const inputs = controls.appendChild(mk(doc, 'div', 'tk-calc-inputs'));
  for (const [slug, field, labelKey, hintKey] of [
    ['ongoing', 'ongoingPct', 'ongoingLabel', 'ongoingHint'],
    ['one-off', 'oneOffPct', 'oneOffLabel', 'oneOffHint'],
  ]) {
    const entry = buildNumberField(doc, safeId, slug, labelKey, hintKey, state[field]);
    entry.input.oninput = () => {
      const res = applyCalcFieldInput(field, entry, state, syncUi, resetPending);
      if (!res.valid) return;
      dirty = dirty || res.changed;
      cancel();
      timer = setTimeout(flush, DEBOUNCE_MS);
    };
    entry.input.onkeydown = (ev) => {
      if (ev?.key !== 'Enter') return;
      const res = applyCalcFieldInput(field, entry, state, syncUi, resetPending);
      if (res.valid && (timer !== null || dirty || res.changed)) flush();
    };
    entry.input.onblur = () => {
      const res = applyCalcFieldInput(field, entry, state, syncUi, resetPending);
      if (res.valid && (timer !== null || dirty || res.changed)) flush();
    };
    fields.set(field, entry);
    inputs.append(entry.wrap);
  }

  return { controls, syncUi, cancel };
}

/** Builds a scrollable semantic table with `<caption>`, `<th scope="col">`, and `<th scope="row">`. */
export function buildCalcTable(doc, cls, caption, cols, numCols, bodyRows) {
  const numSet = numCols instanceof Set ? numCols : new Set(numCols);
  const scroll = mk(doc, 'div', 'tk-t-scroll');
  const table = scroll.appendChild(mk(doc, 'table', `tk-t ${cls}`));
  table.append(mk(doc, 'caption', '', caption));
  const headRow = table.appendChild(mk(doc, 'thead', '')).appendChild(mk(doc, 'tr', ''));
  for (const [i, colText] of cols.entries()) {
    const th = headRow.appendChild(mk(doc, 'th', numSet.has(i) ? 'is-number' : '', colText));
    th.setAttribute('scope', 'col');
  }
  const tbody = table.appendChild(mk(doc, 'tbody', ''));
  for (const cells of bodyRows) {
    const tr = tbody.appendChild(mk(doc, 'tr', ''));
    for (const [i, text] of cells.entries()) {
      const cell = tr.appendChild(mk(doc, i === 0 ? 'th' : 'td', numSet.has(i) ? 'is-number' : '', text));
      if (i === 0) cell.setAttribute('scope', 'row');
    }
  }
  return scroll;
}

/** Renders per-currency rollup totals when records span multiple currencies (primary currency first). */
export function renderCurrencyTable(doc, calc, r) {
  const byCur = calc?.by_currency ?? {};
  const primary = calc?.currency || 'AUD';
  const codes = Object.keys(byCur).sort((a, b) => (a === primary ? -1 : b === primary ? 1 : a.localeCompare(b, 'en')));
  if (codes.length <= 1) return null;

  const specs = {
    assets: [
      ['colCurrency', 'colGross', 'colDebt', 'colNetEquity', 'colLiquidCash', 'colItems'],
      [1, 2, 3, 4, 5],
      (cur, b) => [
        cur,
        r.money(b.gross ?? 0, cur),
        r.money(b.debt ?? 0, cur),
        r.money(b.net_equity ?? 0, cur),
        r.money(b.liquid_cash ?? 0, cur),
        r.number(b.count ?? 0),
      ],
    ],
    contracts: [
      ['colCurrency', 'colAnnual', 'colContracts', 'colExpiring'],
      [1, 2, 3],
      (cur, b) => [cur, r.money(b.total ?? 0, cur), r.number(b.count ?? 0), r.number(b.expiring_soon ?? 0)],
    ],
    spend_12m: [
      ['colCurrency', 'colOngoingAnnual', 'colOneOff12m', 'colOneOffBeyond', 'colTotal12m'],
      [1, 2, 3, 4],
      (cur, b) => [
        cur,
        r.money(b.ongoing_annual ?? 0, cur),
        r.money(b.one_off_12m ?? 0, cur),
        r.money(b.one_off_beyond_horizon ?? 0, cur),
        r.money(b.total_observed ?? 0, cur),
      ],
    ],
    cashflow: [
      ['colCurrency', 'colMonthlyIn', 'colMonthlyOut', 'colOneOffIn', 'colOneOffOut', 'colItems'],
      [1, 2, 3, 4, 5],
      (cur, b) => [
        cur,
        r.money(b.monthly_ongoing_in ?? 0, cur),
        r.money(b.monthly_ongoing_out ?? 0, cur),
        r.money(b.one_off_in ?? 0, cur),
        r.money(b.one_off_out ?? 0, cur),
        r.number((b.ongoing_count ?? 0) + (b.one_off_count ?? 0)),
      ],
    ],
  };

  const [colKeys, numCols, mapRow] = specs[calc.kind] ?? specs.contracts;
  return buildCalcTable(
    doc,
    'tk-calc-currency-table',
    say('capByCurrency'),
    colKeys.map((k) => say(k)),
    numCols,
    codes.map((cur) => mapRow(cur, byCur[cur] ?? {})),
  );
}

/** Surfaces cashflow one-off items scheduled beyond the 60-month projection window. */
export function renderBeyondHorizon(doc, calc, r, cur) {
  const lines = calc?.proof?.beyond_horizon_lines;
  if (calc?.kind !== 'cashflow' || !Array.isArray(lines) || lines.length === 0) return null;
  const wrap = mk(doc, 'div', 'tk-calc-beyond-horizon');
  const total = calc.proof?.beyond_horizon_total ?? calc.summary?.one_off_beyond_horizon ?? 0;
  wrap.append(
    mk(
      doc,
      'p',
      'tk-nm-note tk-calc-beyond-note',
      say('beyondHorizonNote', { count: lines.length, amount: r.money(total, cur) }),
    ),
  );
  const rows = lines.map((ln) => [
    ln.label || ln.id || say('blank'),
    ln.month || say('blank'),
    r.money(ln.amount ?? 0, ln.currency || cur),
  ]);
  wrap.append(
    buildCalcTable(
      doc,
      'tk-calc-beyond-table',
      say('capBeyondHorizon'),
      [say('colItem'), say('colMonth'), say('colAmount')],
      [2],
      rows,
    ),
  );
  return wrap;
}

/** Renders the chart for a `*calc:*` view (stacked, waterfall, or bar list). */
export function renderCalcChart(doc, calc, r, cur) {
  const { chart } = calc;
  if (!chart) return null;
  if (chart.style === 'stacked') return renderStackedChart(doc, { ...chart, currency: cur }, { currency: cur });
  if (chart.style === 'waterfall') return renderWaterfallChart(doc, { ...chart, currency: cur }, { currency: cur });
  if (chart.style !== 'bars') return null;
  const points = (chart.items ?? []).map((it) => ({
    label: it.label ?? '',
    value: Number(it.value ?? 0),
    text: r.money(it.value ?? 0, cur),
  }));
  return renderChartLayout(
    doc,
    { points, maxVal: Math.max(...points.map((p) => Math.abs(p.value)), 1) },
    { callbacks: {} },
  );
}
