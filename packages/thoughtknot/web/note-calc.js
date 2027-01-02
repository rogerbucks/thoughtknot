// Live finance calculation view renderer (`*calc:<kind>`).

import { readCalc } from './calc-source.js';
import { mixedCurrencyBanner } from './money-groups.js';
import { openCalcProof, syncCalcProofPanel } from './note-calc-panel.js';
import {
  buildCalcControls,
  buildCalcTable,
  renderBeyondHorizon,
  renderCalcChart,
  renderCurrencyTable,
  sanitizeMixedWarning,
} from './note-calc-parts.js';
import { barButton, mk } from './note-screen-menus.js';
import { calcHere } from './note-views.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

export { calcHere };

const say = wordsFor('noteCalc', {
  noResult: 'No result yet',
  financeExcluded: "Finance isn't included here.",
  loadError: 'Could not load this calculation right now.',
  retry: 'Retry',
  showWhy: 'Show me why',
  trustSummary: 'Checked: {checked} · Not checked: {notChecked} · Total: {total}',
  checked: 'Checked',
  notChecked: 'Not checked',
  crunch: 'Crunch',
  ok: 'OK',
  expiringSoon: 'Expiring soon',
  expired: 'Expired',
  active: 'Active',
  liquid: 'Liquid',
  locked: 'Locked',
  blank: '—',
  sumOpeningCash: 'Opening cash',
  sumCashIn: 'Cash in',
  sumOngoingOut: 'Ongoing out',
  sumOneOffOut: 'One-off out',
  sumOneOff60Plus: 'One-off (60+ months)',
  sumClosingCash: 'Closing cash',
  sumMinClosing: 'Lowest closing',
  sumHorizon: 'Horizon (months)',
  sumCrunchMonths: 'Crunch months',
  sumSpend12m: '12-month spend',
  sumOngoingAnnual: 'Ongoing (annual)',
  sumOneOff12m: 'One-off (12m)',
  sumOneOffBeyond: 'One-off (later)',
  sumCategories: 'Categories',
  sumGross: 'Gross assets',
  sumDebt: 'Total debt',
  sumNetEquity: 'Net equity',
  sumLiquidCash: 'Liquid cash',
  sumItems: 'Items',
  sumAnnualTotal: 'Annual total',
  sumContracts: 'Contracts',
  sumExpiring: 'Expiring soon',
  capCashflow: 'Monthly cashflow projection',
  capSpend12m: '12-month spend by category',
  capAssets: 'Assets and net equity',
  capContracts: 'Contracts and expiry',
  colMonth: 'Month',
  colCashIn: 'Cash in',
  colOngoing: 'Ongoing',
  colOneOff: 'One-off',
  colClosing: 'Closing cash',
  colStatus: 'Status',
  colCategory: 'Category',
  colTxns: 'Items',
  colMonthlyAvg: 'Monthly avg',
  colTotal: '12m total',
  colAsset: 'Asset',
  colGross: 'Gross value',
  colDebt: 'Debt',
  colNetEquity: 'Net equity',
  colLiquidity: 'Liquidity',
  colTrust: 'Trust',
  colContract: 'Contract',
  colCounterparty: 'Counterparty',
  colEndDate: 'End date',
  colAnnual: 'Annual amount',
});

const SUMMARY_SPEC = Object.freeze({
  cashflow:
    'opening_cash:sumOpeningCash:m cash_in:sumCashIn:m ongoing_out:sumOngoingOut:m one_off_out:sumOneOffOut:m one_off_beyond_horizon:sumOneOff60Plus:m closing_cash:sumClosingCash:m min_closing_cash:sumMinClosing:m horizon_months:sumHorizon:n crunch_months:sumCrunchMonths:c',
  spend_12m:
    'total_observed:sumSpend12m:m ongoing_annual:sumOngoingAnnual:m one_off_12m:sumOneOff12m:m one_off_beyond_horizon:sumOneOffBeyond:m theme_count:sumCategories:n',
  assets:
    'gross_value:sumGross:m total_debt:sumDebt:m net_equity:sumNetEquity:m liquid_cash:sumLiquidCash:m count:sumItems:n',
  contracts: 'total:sumAnnualTotal:m count:sumContracts:n expiring_soon_count:sumExpiring:n',
});

/** Clears cached live calculation payloads and cancels pending control debounce timers. */
export function clearCalcState(local) {
  local.calcPayloads?.clear?.();
  if (local.calcControls) {
    for (const ctrl of local.calcControls.values()) ctrl?.cancel?.();
    local.calcControls.clear?.();
  }
}

function renderSummary(doc, calc, r, cur) {
  const specs = (SUMMARY_SPEC[calc.kind] ?? '').split(' ').filter(Boolean);
  const dl = mk(doc, 'dl', 'tk-dash-totals tk-calc-summary');
  const summary = calc.summary ?? {};
  for (const spec of specs) {
    const [prop, labelKey, fmt] = spec.split(':');
    const raw = summary[prop];
    const text =
      fmt === 'c'
        ? r.number(Array.isArray(raw) ? raw.length : (raw ?? 0))
        : raw == null
          ? say('blank')
          : fmt === 'm'
            ? r.money(raw, cur)
            : r.number(raw);
    const tile = dl.appendChild(mk(doc, 'div', 'tk-dash-total'));
    tile.append(mk(doc, 'dt', '', say(labelKey)), mk(doc, 'dd', '', text));
  }
  return dl;
}

function contractStatusKey(row) {
  const days = row.days_until_expiry;
  if (
    row.expired ||
    row.status === 'expired' ||
    (days != null && days !== '' && Number.isFinite(Number(days)) && Number(days) < 0)
  ) {
    return 'expired';
  }
  if (row.expiring_soon || row.status === 'expiring_soon') return 'expiringSoon';
  return 'active';
}

function tableSpec(calc, r, cur) {
  const m = (v) => r.money(v ?? 0, cur);
  const blank = (v) => v || say('blank');
  const title = (row) => blank(row.title || row.id);
  const tStatus = (row) => say(row.trust_status === 'official' ? 'checked' : 'notChecked');
  const defs = {
    cashflow: [
      'capCashflow',
      ['colMonth', 'colCashIn', 'colOngoing', 'colOneOff', 'colClosing', 'colStatus'],
      [1, 2, 3, 4],
      (row) => [
        row.month,
        m(row.cash_in),
        m(row.ongoing),
        m(row.one_off),
        m(row.closing_cash),
        say(row.crunch ? 'crunch' : 'ok'),
      ],
    ],
    spend_12m: [
      'capSpend12m',
      ['colCategory', 'colTxns', 'colMonthlyAvg', 'colTotal'],
      [1, 2, 3],
      (row) => [blank(row.theme), r.number(row.txns ?? 0), m(row.monthly_avg), m(row.total_observed)],
    ],
    assets: [
      'capAssets',
      ['colAsset', 'colCategory', 'colGross', 'colDebt', 'colNetEquity', 'colLiquidity', 'colTrust'],
      [2, 3, 4],
      (row) => [
        title(row),
        blank(row.category),
        m(row.gross_value),
        m(row.debt),
        m(row.net_equity),
        say(row.liquid ? 'liquid' : 'locked'),
        tStatus(row),
      ],
    ],
    contracts: [
      'capContracts',
      ['colContract', 'colCounterparty', 'colEndDate', 'colAnnual', 'colStatus', 'colTrust'],
      [3],
      (row) => [
        title(row),
        blank(row.counterparty),
        blank(row.end_date),
        m(row.amount),
        say(contractStatusKey(row)),
        tStatus(row),
      ],
    ],
  };
  const [captionKey, cols, numList, mapRow] = defs[calc.kind] ?? defs.contracts;
  return {
    caption: say(captionKey),
    cols: cols.map((k) => say(k)),
    numCols: new Set(numList),
    body: (calc.rows ?? []).map(mapRow),
  };
}

function renderTable(doc, calc, r, cur) {
  const { caption, cols, numCols, body } = tableSpec(calc, r, cur);
  return buildCalcTable(doc, 'tk-calc-table', caption, cols, numCols, body);
}

function renderCalcPayload(ctx, resultsEl, { status, calc = null, onRetry = null }) {
  const { doc } = ctx;
  resultsEl.textContent = '';

  if (status === 'error') {
    const box = mk(doc, 'div', 'tk-calc-error');
    box.setAttribute('role', 'status');
    box.append(
      mk(doc, 'p', 'tk-nm-note', say('loadError')),
      barButton(doc, { key: 'calc-retry', label: say('retry'), text: say('retry'), run: onRetry }),
    );
    resultsEl.append(box);
    syncCalcProofPanel(ctx, null);
    return;
  }

  if (status === 'excluded') {
    resultsEl.append(mk(doc, 'p', 'tk-nm-note tk-calc-excluded', say('financeExcluded')));
    syncCalcProofPanel(ctx, null);
    return;
  }

  if (status !== 'ok' || !calc?.has_data) {
    resultsEl.append(mk(doc, 'p', 'tk-nm-note tk-calc-empty', say('noResult')));
    syncCalcProofPanel(ctx, null);
    return;
  }

  const r = region();
  const cur = calc.currency || 'AUD';
  const head = mk(doc, 'div', 'tk-calc-head');
  const headline = head.appendChild(mk(doc, 'div', 'tk-calc-headline'));
  headline.append(
    mk(doc, 'span', 'tk-calc-headline-label', calc.headline?.label ?? ''),
    mk(doc, 'strong', 'tk-calc-headline-value', r.money(calc.headline?.amount ?? 0, calc.headline?.currency || cur)),
  );
  const whyBtn = barButton(doc, {
    key: 'calc-why',
    label: say('showWhy'),
    text: say('showWhy'),
    menu: true,
    run: (btn) => openCalcProof(ctx, calc.proof, btn),
  });
  whyBtn.dataset.panel = 'calc-why';
  head.append(whyBtn);
  const ts = calc.trust_summary ?? {};
  const trustLine = mk(
    doc,
    'p',
    'tk-calc-trust-summary',
    say('trustSummary', {
      checked: r.number(ts.checked ?? 0),
      notChecked: r.number(ts.not_checked ?? 0),
      total: r.number(ts.total ?? 0),
    }),
  );
  resultsEl.append(head, trustLine);
  if (calc.mixed_currency_warning) {
    resultsEl.append(mixedCurrencyBanner(doc, sanitizeMixedWarning(calc.mixed_currency_warning)));
  }
  resultsEl.append(renderSummary(doc, calc, r, cur));
  const curTable = renderCurrencyTable(doc, calc, r);
  if (curTable) resultsEl.append(curTable);
  const chartEl = renderCalcChart(doc, calc, r, cur);
  if (chartEl) resultsEl.appendChild(mk(doc, 'div', 'tk-calc-chart')).append(chartEl);
  const beyondEl = renderBeyondHorizon(doc, calc, r, cur);
  if (beyondEl) resultsEl.append(beyondEl);
  resultsEl.append(renderTable(doc, calc, r, cur));
  syncCalcProofPanel(ctx, calc.proof);
}

/** Renders the live finance calculation view into `host`, preserving controls/focus across updates. */
export async function renderCalcView(ctx, activeNode, host) {
  const { doc, local } = ctx;
  const calcSource = calcHere(local, activeNode?.id);
  const parsed = readCalc(calcSource);
  if (!host || !parsed) return;

  const { kind } = parsed;
  local.calcExplorer ??= new Map();
  local.calcPayloads ??= new Map();
  local.calcControls ??= new Map();
  const stateKey = `${activeNode.id}|${calcSource}`;
  let state = local.calcExplorer.get(stateKey);
  if (!state) local.calcExplorer.set(stateKey, (state = { preset: 'base', ongoingPct: 100, oneOffPct: 100 }));

  let view = host.querySelector?.('.tk-calc-view');
  const isSame = view && view.dataset.calcSource === calcSource && view.dataset.nodeId === activeNode.id;

  const refreshResults = async () => {
    const resultsEl = view?.querySelector?.('.tk-calc-results');
    if (!view?.isConnected || !resultsEl?.isConnected) return;
    const isLeftOut =
      typeof local.isFinanceLeftOut === 'function' ? local.isFinanceLeftOut() : Boolean(local.isFinanceLeftOut);
    if (isLeftOut) {
      renderCalcPayload(ctx, resultsEl, { status: 'excluded' });
      return;
    }
    const base = ctx.coreBase();
    const seq = Number(view.dataset.calcSeq || 0) + 1;
    view.dataset.calcSeq = String(seq);
    const qs = `kind=${encodeURIComponent(kind)}&preset=${encodeURIComponent(state.preset)}&ongoingPct=${state.ongoingPct}&oneOffPct=${state.oneOffPct}`;
    const cacheKey = `${base}|${qs}`;
    if (local.calcPayloads.has(cacheKey)) {
      renderCalcPayload(ctx, resultsEl, { status: 'ok', calc: local.calcPayloads.get(cacheKey) });
      return;
    }
    const read = ctx.userApi() ?? ctx.api;
    if (!read) {
      renderCalcPayload(ctx, resultsEl, { status: 'error', onRetry: () => void refreshResults() });
      return;
    }
    let calc = null;
    let err = null;
    try {
      calc = (await read(`${base}/finance/calc?${qs}`))?.calc ?? null;
    } catch (caught) {
      err = caught;
    }
    if (Number(view.dataset.calcSeq) !== seq || ctx.coreBase() !== base || !view?.isConnected || !resultsEl.isConnected)
      return;
    if (err) {
      const isForbidden = err?.status === 403 || err?.code === 'forbidden';
      renderCalcPayload(ctx, resultsEl, {
        status: isForbidden ? 'excluded' : 'error',
        onRetry: () => void refreshResults(),
      });
      return;
    }
    if (calc) local.calcPayloads.set(cacheKey, calc);
    renderCalcPayload(ctx, resultsEl, { status: calc?.has_data ? 'ok' : 'empty', calc });
  };

  if (!isSame) {
    local.calcControls.get(stateKey)?.cancel?.();
    local.calcControls.delete(stateKey);
    host.textContent = '';
    view = mk(doc, 'div', 'tk-calc-view');
    view.dataset.calcSource = calcSource;
    view.dataset.nodeId = activeNode.id;
    if (kind === 'cashflow' || kind === 'spend_12m') {
      const built = buildCalcControls(doc, activeNode.id, state, () => void refreshResults());
      local.calcControls.set(stateKey, built);
      view.append(built.controls);
    }
    view.append(mk(doc, 'div', 'tk-calc-results'));
    host.append(view);
  }

  await refreshResults();
}
