// UI tests for live finance calculation views (*calc:*), Proof panel, stacked/waterfall charts, mixed-currency scoping,
// and / + buildMcpAppHtml() bundle parity.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { stage2JsModules } from '../src/mcp-stage2-bundle.mjs';
import { CALC_KINDS } from '../web/calc-source.js';
import { chartRows } from '../web/note-chart-style.js';
import { saveOptions } from '../web/note-options.js';
import { renderWaterfallChart } from '../web/note-waterfall.js';
import { region } from '../web/region.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(THIS_DIR, '..');
const SRC_DIR = path.join(PKG_DIR, 'src');
const WEB_DIR = path.join(PKG_DIR, 'web');
const HUMAN = { actorKind: 'human', actorId: 'human' };

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 40));
  await untilQuiet();
};

const waitDebounce = async () => {
  await new Promise((resolve) => setTimeout(resolve, 210));
  await untilQuiet();
};

const isoDaysFromNow = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

function seedFinanceNodes(repo) {
  const save = (kind, id, title, content, { trust_status = 'not checked' } = {}) => {
    const created = repo.createNode(
      {
        id,
        role: 'element',
        kind,
        title,
        topic: 'garden',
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

  save('spend_one_off', 'one-laptop', 'Laptop', {
    currency: 'AUD',
    month: isoDaysFromNow(30).slice(0, 7),
    amount: 1200.45,
  });
  save('spend_one_off', 'one-gbp', 'UK Fee', {
    currency: 'GBP',
    month: isoDaysFromNow(60).slice(0, 7),
    amount: 300,
  });

  save(
    'contracts',
    'ctr-isp',
    'Fiber ISP',
    { counterparty: 'FiberCo', currency: 'AUD', cost: 1200, end_date: isoDaysFromNow(30) },
    { trust_status: 'official' },
  );
  save('contracts', 'ctr-ins', 'Insurance', {
    counterparty: 'SafeCo',
    currency: 'AUD',
    monthly_fixed_max: 110.25,
    end_date: '2099-01-01',
  });
}

async function openDataFrom(fx) {
  if (fx.byKey('view-name')) {
    fx.byKey('view-name').onkeydown({ key: 'Enter' });
    await settle();
  }
  await fx.click(fx.byKey('view-menu'));
  await fx.click(fx.byKey('view-data-from'));
  await settle();
}

async function pickCalcKind(fx, kind) {
  await openDataFrom(fx);
  await fx.click(fx.byKey(`from-calc-${kind}`));
  await settle();
}

function assertSemanticTable(fx, table, { expectFoot = false } = {}) {
  assert.ok(table, 'expected semantic table');
  const caption = table.querySelector('caption');
  assert.ok(caption && caption.textContent.trim().length > 0, 'table needs non-empty <caption>');
  const thead = table.querySelector('thead');
  const colHeaders = fx.all(thead).filter((el) => el.tagName === 'TH' && el.getAttribute('scope') === 'col');
  assert.ok(colHeaders.length > 0, 'table needs <th scope="col"> in <thead>');
  const tbody = table.querySelector('tbody');
  const rows = fx.all(tbody).filter((el) => el.tagName === 'TR');
  assert.ok(rows.length > 0, 'table needs body rows');
  const rowHeaders = fx.all(tbody).filter((el) => el.tagName === 'TH' && el.getAttribute('scope') === 'row');
  assert.equal(rowHeaders.length, rows.length, 'each body row needs <th scope="row">');
  if (expectFoot) {
    const tfoot = table.querySelector('tfoot');
    assert.ok(tfoot && fx.all(tfoot).some((el) => el.tagName === 'TR'), 'table needs <tfoot>');
  }
}

test('empty finance stores show "No result yet", assistant & left-out show excluded, and assistant dataLine renders plain text', async (t) => {
  const fx = await openRealScreen(t, 'jobs');

  await openDataFrom(fx);
  const panelText = fx.panel('data-from');
  assert.match(panelText, /Finance rollups/);
  for (const kind of CALC_KINDS) assert.ok(fx.byKey(`from-calc-${kind}`), `missing from-calc-${kind}`);

  await fx.click(fx.byKey('from-calc-cashflow'));
  await settle();

  const [calcView] = fx.db.db
    .prepare(
      "SELECT * FROM view_overrides WHERE owner_id = 'app:view' AND target_container_id = 'jobs' AND deleted_at IS NULL",
    )
    .all();
  assert.ok(calcView, 'showFrom creates a saved *calc: view');
  assert.equal(JSON.parse(calcView.deltas_json).from, '*calc:cashflow');
  assert.equal(fx.hostEl.querySelector('.tk-calc-empty')?.textContent, 'No result yet');

  // "Open ..." is omitted on *calc: views because they have no source note to navigate to.
  await openDataFrom(fx);
  assert.equal(fx.byKey('data-from-open'), undefined);
  await fx.pressKey('Escape', { ctrlKey: false });

  // Seed finance records, then open as an assistant window (403/forbidden on /finance/calc).
  seedFinanceNodes(fx.repo);
  const assistantFx = await openRealScreen(t, 'jobs', { from: fx, assistant: true });
  await assistantFx.click(assistantFx.byKey(`view-${calcView.id}`));
  await settle();

  assert.equal(assistantFx.hostEl.querySelector('.tk-calc-excluded')?.textContent, "Finance isn't included here.");
  assert.equal(assistantFx.hostEl.querySelector('.tk-calc-empty'), null);
  const subline = assistantFx.ws.inner().ui.subline;
  assert.match(assistantFx.words(subline), /Data from: Cashflow projection/);
  assert.equal(assistantFx.byKey('data-from'), undefined, 'assistant dataLine renders plain text with no goTo button');
  assert.ok(
    assistantFx
      .all(subline)
      .some((el) => el.tagName === 'SPAN' && el.textContent.includes('Data from: Cashflow projection')),
  );

  // When Finance is left out locally (boolean or getter function), the view also shows .tk-calc-excluded.
  fx.ws.inner().local.isFinanceLeftOut = true;
  fx.ws.inner().local.calcPayloads?.clear?.();
  fx.ws.inner().renderStage();
  await settle();
  assert.equal(fx.hostEl.querySelector('.tk-calc-excluded')?.textContent, "Finance isn't included here.");

  let leftOut = false;
  fx.ws.inner().local.isFinanceLeftOut = () => leftOut;
  fx.ws.inner().local.calcPayloads?.clear?.();
  fx.ws.inner().renderStage();
  await settle();
  assert.equal(fx.hostEl.querySelector('.tk-calc-excluded'), null);
  assert.ok(fx.hostEl.querySelector('.tk-calc-headline-value'));

  leftOut = true;
  fx.ws.inner().local.calcPayloads?.clear?.();
  fx.ws.inner().renderStage();
  await settle();
  assert.equal(fx.hostEl.querySelector('.tk-calc-excluded')?.textContent, "Finance isn't included here.");

  // createStage2Workspace wires host.isFinanceLeftOut onto local.isFinanceLeftOut.
  const hostEl = fx.doc.createElement('div');
  const wsWithGetter = createStage2Workspace({
    doc: fx.doc,
    hostEl,
    inspectorEl: fx.doc.createElement('div'),
    getZone: () => 'research',
    api: async () => ({}),
    setStatus: () => {},
    host: { isFinanceLeftOut: () => leftOut },
  });
  assert.equal(typeof wsWithGetter.inner().local.isFinanceLeftOut, 'function');
  assert.equal(wsWithGetter.inner().local.isFinanceLeftOut(), true);
});

test('all 4 *calc: kinds render headline, trust summary, summary tiles, expected chart, and semantic table', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  seedFinanceNodes(fx.repo);

  const expectedChart = {
    cashflow: (el) => el.querySelector('.tk-wf-svg'),
    spend_12m: (el) => el.querySelector('.tk-stacked-svg'),
    assets: (el) => el.querySelector('.tk-layout-chart')?.querySelector('.tk-chart-bars'),
    contracts: (el) => el.querySelector('.tk-layout-chart')?.querySelector('.tk-chart-bars'),
  };

  for (const kind of CALC_KINDS) {
    await pickCalcKind(fx, kind);
    const view = fx.hostEl.querySelector('.tk-calc-view');
    assert.ok(view, `${kind}: missing .tk-calc-view`);
    assert.equal(view.dataset.calcSource, `*calc:${kind}`);

    const headline = view.querySelector('.tk-calc-headline-value')?.textContent ?? '';
    assert.match(headline, /\d/, `${kind}: expected numeric headline`);

    const trust = view.querySelector('.tk-calc-trust-summary')?.textContent ?? '';
    assert.match(trust, /Checked: \d+ · Not checked: \d+ · Total: \d+/, `${kind}: expected trust summary`);

    const tiles = view.querySelector('.tk-calc-summary')?.querySelectorAll('.tk-dash-total') ?? [];
    assert.ok(tiles.length >= 3, `${kind}: expected summary tiles`);

    const chartWrap = view.querySelector('.tk-calc-chart');
    assert.ok(chartWrap && expectedChart[kind](chartWrap), `${kind}: expected matching chart`);
    if (kind === 'cashflow') {
      const wfSvg = chartWrap.querySelector('.tk-wf-svg');
      assert.equal(wfSvg.getAttribute('aria-label'), 'Cashflow waterfall (AUD)');
      assert.equal(wfSvg.querySelector('title')?.textContent, 'Cashflow waterfall (AUD)');
      assert.equal(
        chartWrap.querySelector('.tk-wf-table')?.querySelector('caption')?.textContent,
        'Cashflow waterfall steps',
      );
      const signs = chartWrap.querySelectorAll('.tk-wf-sign').map((el) => el.textContent);
      assert.ok(signs.includes('+') && signs.includes('−') && signs.includes('='), `got signs ${signs}`);
      const wfRows = chartWrap
        .querySelector('.tk-wf-table')
        .querySelector('tbody')
        .querySelectorAll('tr')
        .map((tr) => [tr.querySelector('th')?.textContent, ...tr.querySelectorAll('td').map((td) => td.textContent)]);
      for (const label of ['Cash in', 'Ongoing out', 'One-off out']) {
        const row = wfRows.find((r) => r[0] === label);
        assert.ok(row, `missing waterfall row ${label}`);
        assert.match(row[1], /[1-9]/, `${label} change must be non-zero: ${row[1]}`);
        assert.match(row[2], /\d/, `${label} balance must be formatted: ${row[2]}`);
      }
      // Opening total step must seed the running balance for subsequent delta steps.
      const r = region();
      const wfCheck = renderWaterfallChart(fx.doc, {
        label: 'Cashflow check',
        caption: 'Cashflow check',
        currency: 'AUD',
        steps: [
          { label: 'Opening cash', value: 20000, isTotal: true },
          { label: 'Ongoing out', value: -18000 },
          { label: 'One-off out', value: -1200 },
          { label: 'Closing cash', value: 800, isTotal: true },
        ],
      });
      const checkRows = wfCheck
        .querySelector('.tk-wf-table')
        .querySelector('tbody')
        .querySelectorAll('tr')
        .map((tr) => [tr.querySelector('th')?.textContent, ...tr.querySelectorAll('td').map((td) => td.textContent)]);
      assert.equal(checkRows.find((x) => x[0] === 'Ongoing out')?.[2], r.money(2000, 'AUD'));
      assert.equal(checkRows.find((x) => x[0] === 'One-off out')?.[2], r.money(800, 'AUD'));
    }
    if (kind === 'spend_12m') {
      const stSvg = chartWrap.querySelector('.tk-stacked-svg');
      assert.equal(stSvg.getAttribute('aria-label'), '12-month spend by theme (AUD)');
      assert.equal(stSvg.querySelector('title')?.textContent, '12-month spend by theme (AUD)');
      assert.equal(
        chartWrap.querySelector('.tk-stacked-table')?.querySelector('caption')?.textContent,
        '12-month spend by theme',
      );
    }

    assertSemanticTable(fx, view.querySelector('.tk-calc-table'));
  }

  // Negative category on spend_12m and expired contract on contracts are shown rather than dropped/mislabeled.
  fx.repo.createNode(
    {
      id: 'one-refund',
      role: 'element',
      kind: 'spend_one_off',
      title: 'Tax Rebate',
      topic: 'garden',
      trust_status: 'not checked',
      content_json: {
        id: 'one-refund',
        title: 'Tax Rebate',
        category: 'Rebates',
        currency: 'AUD',
        month: isoDaysFromNow(15).slice(0, 7),
        amount: -350,
      },
      properties_json: { _mission_store: 'spend_one_off', _legacy_collection: 'spend_one_off' },
    },
    HUMAN,
  );
  fx.repo.createNode(
    {
      id: 'ctr-expired',
      role: 'element',
      kind: 'contracts',
      title: 'Expired Plan',
      topic: 'garden',
      trust_status: 'not checked',
      content_json: { id: 'ctr-expired', title: 'Expired Plan', currency: 'AUD', cost: 400, end_date: '2020-01-01' },
      properties_json: { _mission_store: 'contracts', _legacy_collection: 'contracts' },
    },
    HUMAN,
  );
  await pickCalcKind(fx, 'spend_12m');
  assert.match(fx.hostEl.querySelector('.tk-stacked-negatives')?.textContent ?? '', /Rebates/);
  const negTable = fx.hostEl.querySelector('.tk-stacked-negatives-table');
  assertSemanticTable(fx, negTable);
  assert.match(fx.words(negTable), /Rebates.*350/);
  await pickCalcKind(fx, 'contracts');
  const expiredRow = fx.hostEl
    .querySelector('.tk-calc-table')
    .querySelector('tbody')
    .querySelectorAll('tr')
    .find((tr) => fx.words(tr).includes('Expired Plan'));
  assert.ok(expiredRow, 'expected row for Expired Plan');
  const expiredRowText = fx.words(expiredRow);
  assert.match(expiredRowText, /\bExpired\b/);
  assert.doesNotMatch(expiredRowText, /\bActive\b/);
});

test('what-if presets and custom % preserve input focus and write nothing to view_overrides or nodes', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  seedFinanceNodes(fx.repo);

  const calcRequests = [];
  fx.before = async (method, at) => {
    if (at.includes('/finance/calc')) calcRequests.push({ method, at });
  };

  await pickCalcKind(fx, 'cashflow');
  assert.equal(calcRequests.length, 1);

  const snapshotDb = () => ({
    overrides: fx.db.db
      .prepare('SELECT id, rev, owner_id, deltas_json, deleted_at FROM view_overrides ORDER BY id')
      .all(),
    nodes: fx.db.db
      .prepare('SELECT id, rev, title, content_json, properties_json, deleted_at FROM nodes ORDER BY id')
      .all(),
  });
  const beforeExplore = snapshotDb();

  assert.equal(fx.byKey('calc-preset-base').getAttribute('aria-pressed'), 'true');
  assert.equal(fx.byKey('calc-preset-stress').getAttribute('aria-pressed'), 'false');
  assert.equal(fx.byKey('calc-preset-lean').getAttribute('aria-pressed'), 'false');

  await fx.click(fx.byKey('calc-preset-stress'));
  assert.equal(fx.byKey('calc-preset-stress').getAttribute('aria-pressed'), 'true');
  assert.equal(fx.byKey('calc-preset-base').getAttribute('aria-pressed'), 'false');
  assert.match(calcRequests.at(-1).at, /preset=stress&ongoingPct=115&oneOffPct=110/);
  const stressHeadline = fx.hostEl.querySelector('.tk-calc-headline-value').textContent;

  await fx.click(fx.byKey('calc-preset-lean'));
  assert.equal(fx.byKey('calc-preset-lean').getAttribute('aria-pressed'), 'true');
  assert.match(calcRequests.at(-1).at, /preset=lean&ongoingPct=85&oneOffPct=100/);
  const leanHeadline = fx.hostEl.querySelector('.tk-calc-headline-value').textContent;
  assert.notEqual(stressHeadline, leanHeadline);

  await fx.click(fx.byKey('calc-preset-base'));
  assert.equal(fx.byKey('calc-preset-base').getAttribute('aria-pressed'), 'true');

  // Custom % validates bounds, debounces rapid typing (180ms), flushes on Enter/blur, and preserves focus.
  const ongoing = fx.byKey('calc-ongoing');
  const oneOff = fx.byKey('calc-one-off');
  assert.equal(ongoing.getAttribute('min'), '0');
  assert.equal(ongoing.getAttribute('max'), '500');
  assert.equal(oneOff.getAttribute('min'), '0');
  assert.equal(oneOff.getAttribute('max'), '500');

  ongoing.focus();
  assert.equal(fx.doc.activeElement, ongoing);
  const countBeforeInvalid = calcRequests.length;
  for (const bad of ['501', '-1', '']) {
    ongoing.value = bad;
    ongoing.oninput();
    assert.equal(ongoing.getAttribute('aria-invalid'), 'true');
    const hint = ongoing.parentNode.querySelector('.tk-calc-range-hint');
    assert.equal(hint.hidden, false);
    assert.equal(hint.textContent, 'Enter a percentage from 0 to 500%.');
  }
  await waitDebounce();
  assert.equal(calcRequests.length, countBeforeInvalid, 'invalid values must not trigger calc requests');

  // Rapid typing coalesces into 1 debounced request at 180ms.
  const countBeforeRapid = calcRequests.length;
  for (const val of ['120', '125', '130']) {
    ongoing.value = val;
    ongoing.oninput();
  }
  assert.equal(ongoing.hasAttribute('aria-invalid'), false);
  assert.equal(ongoing.parentNode.querySelector('.tk-calc-range-hint').hidden, true);
  assert.equal(calcRequests.length, countBeforeRapid, 'rapid typing must wait for 180ms debounce');
  await waitDebounce();
  assert.equal(calcRequests.length, countBeforeRapid + 1);
  assert.equal(fx.doc.activeElement, ongoing, 'ongoing % input must keep focus across re-render');
  assert.equal(fx.byKey('calc-preset-base').getAttribute('aria-pressed'), 'false');
  assert.match(calcRequests.at(-1).at, /preset=custom&ongoingPct=130&oneOffPct=100/);

  // Enter flushes immediately without waiting 180ms.
  const countBeforeEnter = calcRequests.length;
  ongoing.value = '140';
  ongoing.oninput();
  ongoing.onkeydown({ key: 'Enter' });
  await settle();
  assert.equal(calcRequests.length, countBeforeEnter + 1);
  assert.match(calcRequests.at(-1).at, /preset=custom&ongoingPct=140&oneOffPct=100/);

  // Blur flushes immediately without waiting 180ms.
  oneOff.focus();
  assert.equal(fx.doc.activeElement, oneOff);
  const countBeforeBlur = calcRequests.length;
  oneOff.value = '60';
  oneOff.oninput();
  oneOff.onblur();
  await settle();
  assert.equal(calcRequests.length, countBeforeBlur + 1);
  assert.match(calcRequests.at(-1).at, /preset=custom&ongoingPct=140&oneOffPct=60/);

  // Preset click clears invalid input hints and cancels pending timers.
  ongoing.value = '999';
  ongoing.oninput();
  assert.equal(ongoing.getAttribute('aria-invalid'), 'true');
  await fx.click(fx.byKey('calc-preset-base'));
  assert.equal(ongoing.hasAttribute('aria-invalid'), false);
  assert.equal(ongoing.value, '100');

  assert.deepEqual(snapshotDb(), beforeExplore, 'what-if exploration must not write to view_overrides or nodes');
});

test('"Show me why" panel shows proof rows, Escape returns focus, and *calc: toolbar/floats keep/omit exact controls', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  seedFinanceNodes(fx.repo);
  fx.ws.inner().openNote('jobs');
  await settle();
  await pickCalcKind(fx, 'cashflow');

  // Top bar & floats on *calc: keep navigation/view controls and omit item-editing/layout controls.
  for (const key of ['more', 'view-first', 'back', 'help', 'everything']) {
    assert.ok(fx.byKey(key), `expected control ${key} to stay on *calc: view`);
  }
  for (const key of ['layout', 'options', 'present', 'add', 'new-note']) {
    assert.equal(fx.byKey(key), undefined, `expected control ${key} to be omitted on *calc: view`);
  }

  const whyBtn = fx.byKey('calc-why');
  assert.ok(whyBtn);
  assert.equal(whyBtn.dataset.panel, 'calc-why');
  await fx.click(whyBtn);
  assert.equal(fx.isOpen('calc-why'), true);

  const panelEl = fx.hostEl.querySelector('.tk-nm-calc-why');
  assertSemanticTable(fx, panelEl.querySelector('.tk-calc-proof-table'), { expectFoot: true });
  const checked = panelEl.querySelectorAll('.tk-calc-trust.is-checked');
  const unchecked = panelEl.querySelectorAll('.tk-calc-trust.is-unchecked');
  assert.ok(checked.length > 0 && checked.every((el) => el.textContent === 'Checked'));
  assert.ok(unchecked.length > 0 && unchecked.every((el) => el.textContent === 'Not checked'));

  // Recalculating while "Show me why" is open refreshes proof rows in place without closing.
  const beforeProofTotal = panelEl.querySelector('.tk-calc-proof-total')?.textContent;
  await fx.click(fx.byKey('calc-preset-stress'));
  assert.equal(fx.isOpen('calc-why'), true, 'open calc-why panel stays open on recalculation');
  assert.match(panelEl.querySelector('.tk-calc-proof-meta')?.textContent ?? '', /Stress \(\+15%\)/);
  assert.notEqual(panelEl.querySelector('.tk-calc-proof-total')?.textContent, beforeProofTotal);

  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.isOpen('calc-why'), false);
  assert.equal(fx.doc.activeElement?.dataset?.k, 'calc-why', 'Escape must return focus to calc-why button');
  assert.equal(fx.doc.activeElement, fx.byKey('calc-why'), 'Escape must return focus to calc-why button');
});

test('HTTP/bridge failures show .tk-calc-error + Retry without caching, and Retry recovers', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  seedFinanceNodes(fx.repo);
  let shouldFail = true;
  fx.before = async (_method, at) => {
    if (at.includes('/finance/calc') && shouldFail) throw new Error('network down');
  };

  await pickCalcKind(fx, 'cashflow');
  const errBox = fx.hostEl.querySelector('.tk-calc-error');
  assert.ok(errBox, 'expected .tk-calc-error on HTTP failure');
  assert.match(fx.words(errBox), /Could not load this calculation right now\./);
  assert.equal(fx.ws.inner().local.calcPayloads?.size ?? 0, 0, 'errors must not be cached');

  const retryBtn = fx.byKey('calc-retry');
  assert.ok(retryBtn, 'expected calc-retry button');
  shouldFail = false;
  await fx.click(retryBtn);
  await settle();

  assert.equal(fx.hostEl.querySelector('.tk-calc-error'), null);
  assert.match(fx.hostEl.querySelector('.tk-calc-headline-value')?.textContent ?? '', /\d/);
  assertSemanticTable(fx, fx.hostEl.querySelector('.tk-calc-table'));
});

test('mixed-currency tables and 60+ month beyond-horizon items render cleanly without raw by_currency', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  seedFinanceNodes(fx.repo);
  fx.repo.createNode(
    {
      id: 'one-far-future',
      role: 'element',
      kind: 'spend_one_off',
      title: 'Roof Replacement',
      topic: 'garden',
      trust_status: 'not checked',
      content_json: {
        id: 'one-far-future',
        title: 'Roof Replacement',
        currency: 'AUD',
        month: isoDaysFromNow(2000).slice(0, 7),
        amount: 25000,
      },
      properties_json: { _mission_store: 'spend_one_off', _legacy_collection: 'spend_one_off' },
    },
    HUMAN,
  );

  for (const kind of ['cashflow', 'spend_12m', 'assets']) {
    await pickCalcKind(fx, kind);
    const curTable = fx.hostEl.querySelector('.tk-calc-currency-table');
    assertSemanticTable(fx, curTable);
    const curCodes = curTable
      .querySelector('tbody')
      .querySelectorAll('th')
      .filter((el) => el.getAttribute('scope') === 'row')
      .map((el) => el.textContent);
    assert.equal(curCodes[0], 'AUD', `${kind}: primary currency AUD must be first`);
    assert.ok(curCodes.length > 1, `${kind}: expected multiple currencies`);
    if (kind === 'spend_12m') {
      assert.match(fx.words(curTable), /One-off \(60\+ months\)/);
      assert.doesNotMatch(fx.words(curTable), /One-off \(later\)/);
    }
    assert.doesNotMatch(fx.words(fx.hostEl), /by_currency/i, `${kind}: raw by_currency must not appear in DOM`);

    await fx.click(fx.byKey('calc-why'));
    assert.doesNotMatch(fx.panel('calc-why'), /by_currency/i, `${kind}: raw by_currency must not appear in calc-why`);
    await fx.pressKey('Escape', { ctrlKey: false });
  }

  await pickCalcKind(fx, 'cashflow');
  const beyondWrap = fx.hostEl.querySelector('.tk-calc-beyond-horizon');
  assert.ok(beyondWrap, 'expected .tk-calc-beyond-horizon in cashflow view');
  const beyondTable = beyondWrap.querySelector('.tk-calc-beyond-table');
  assertSemanticTable(fx, beyondTable);
  assert.equal(beyondTable.querySelector('caption')?.textContent, 'One-off (60+ months)');
  assert.match(fx.words(beyondTable), /Roof Replacement/);
});

test('stacked and waterfall charts on regular notes render accessible SVGs, patterns, signs, tables, and mixed-currency scoping', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const makeField = async (name, kind, extra = {}) => {
    const { choices, ...settings } = extra;
    const { field } = await fx.api('/api/core/research/fields', {
      method: 'POST',
      body: { name, kind, ...(choices ? { choices } : {}), settings },
    });
    return field;
  };
  const amtField = await makeField('Amount', 'money', { currencyFromItem: true, currency: 'AUD' });
  const catField = await makeField('Category', 'choice', {
    choices: [
      { id: 'ops', name: 'Ops' },
      { id: 'travel', name: 'Travel' },
    ],
  });

  // Add a third item in jobs so we have positive AUD, negative AUD (for waterfall minus), and USD (excluded).
  const created = await fx.api('/api/core/research/nodes', {
    method: 'POST',
    body: {
      id: 'trip',
      role: 'element',
      kind: 'note',
      title: 'Trip',
      topic: 'garden',
      content_json: { currency: 'USD' },
    },
  });
  await fx.api('/api/core/research/placements', {
    method: 'POST',
    body: { parent_id: 'jobs', child_id: created.node.id, order_idx: 2 },
  });

  const setItem = async (id, amount, category, currency) => {
    const node = fx.repo.getNode(id);
    await fx.api(`/api/core/research/nodes/${id}`, {
      method: 'PATCH',
      body: {
        expected_rev: node.rev,
        patch: {
          content_json: { currency },
        },
      },
    });
    const updated = fx.repo.getNode(id);
    await fx.api('/api/core/research/fields/values', {
      method: 'POST',
      body: {
        changes: [
          {
            node_id: id,
            expected_rev: updated.rev,
            set: { [amtField.id]: amount, [catField.id]: category },
          },
        ],
      },
    });
  };
  await setItem('gate', 250, 'ops', 'AUD');
  await setItem('seeds', -75, 'travel', 'AUD');
  await setItem('trip', 500, 'travel', 'USD');

  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'chart' });
  await fx.ws.load();
  await settle();

  // Verify chartRows exposes stacked & waterfall options on regular chart notes.
  const menuBody = fx.doc.createElement('div');
  chartRows(fx.doc, menuBody, {
    measures: { style: 'stacked', stackBy: catField.id },
    fields: [amtField, catField],
    set: async () => {},
  });
  for (const k of ['chart-bars', 'chart-line', 'chart-flow', 'chart-stacked', 'chart-waterfall']) {
    assert.ok(menuBody.querySelector(`[data-k="${k}"]`), `chartRows missing ${k}`);
  }

  // Stacked chart on regular note with mixed-currency scoping (AUD kept, USD excluded).
  await saveOptions(fx.ws.inner(), 'jobs', () => ({
    measures: { size: amtField.id, style: 'stacked', stackBy: catField.id },
  }));
  await settle();

  const stackedWarn = fx.hostEl.querySelector('.tk-mixed-currency-warning');
  assert.ok(stackedWarn, 'stacked chart should render mixed-currency warning');
  assert.equal(stackedWarn.getAttribute('role'), 'status');
  assert.match(stackedWarn.textContent, /AUD.*USD|USD.*AUD/);

  const stackedSvg = fx.hostEl.querySelector('.tk-stacked-svg');
  assert.ok(stackedSvg, 'expected .tk-stacked-svg');
  assert.equal(stackedSvg.getAttribute('role'), 'img');
  assert.ok(stackedSvg.getAttribute('aria-label'));
  assert.ok(stackedSvg.querySelector('title')?.textContent);
  assert.ok(stackedSvg.querySelectorAll('pattern').length > 0);
  assert.ok(fx.hostEl.querySelectorAll('.tk-stacked-legend-item').length > 0);
  assertSemanticTable(fx, fx.hostEl.querySelector('.tk-stacked-table'), { expectFoot: true });

  // Waterfall chart on regular note with +, −, = sign markers and mixed-currency scoping.
  await saveOptions(fx.ws.inner(), 'jobs', () => ({
    measures: { size: amtField.id, style: 'waterfall', wfBy: null },
  }));
  await settle();

  const wfWarn = fx.hostEl.querySelector('.tk-mixed-currency-warning');
  assert.ok(wfWarn, 'waterfall chart should render mixed-currency warning');
  assert.equal(wfWarn.getAttribute('role'), 'status');

  const wfSvg = fx.hostEl.querySelector('.tk-wf-svg');
  assert.ok(wfSvg, 'expected .tk-wf-svg');
  assert.equal(wfSvg.getAttribute('role'), 'img');
  assert.ok(wfSvg.getAttribute('aria-label'));
  assert.ok(wfSvg.querySelector('title')?.textContent);
  assert.equal(wfSvg.querySelectorAll('pattern').length, 3);
  const signs = fx.hostEl.querySelectorAll('.tk-wf-sign').map((el) => el.textContent);
  assert.ok(signs.includes('+') && signs.includes('−') && signs.includes('='), `expected +, −, = signs, got ${signs}`);
  assert.ok(fx.hostEl.querySelectorAll('.tk-wf-legend-item').length === 3);
  const wfTable = fx.hostEl.querySelector('.tk-wf-table');
  assertSemanticTable(fx, wfTable);
  assert.doesNotMatch(fx.words(wfTable), /\bTrip\b/, 'USD item must be excluded from primary-currency waterfall');
});

test('/ and buildMcpAppHtml() bundle parity, old /app Finance cards intact, and src/mcp-html.mjs <= 385 lines', () => {
  const mcpHtmlLines = fs.readFileSync(path.join(SRC_DIR, 'mcp-html.mjs'), 'utf8').trimEnd().split('\n').length;
  assert.ok(mcpHtmlLines <= 385, `src/mcp-html.mjs has ${mcpHtmlLines} lines (> 385)`);

  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  assert.match(indexHtml, /\/layout-measures\.css/);
  const stage2Modules = stage2JsModules(WEB_DIR);
  for (const mod of [
    'calc-source.js',
    'note-calc-parts.js',
    'note-calc.js',
    'note-calc-panel.js',
    'note-stacked.js',
    'note-waterfall.js',
  ]) {
    assert.ok(stage2Modules.includes(mod), `stage2JsModules missing ${mod}`);
  }

  const measuresCss = fs.readFileSync(path.join(WEB_DIR, 'layout-measures.css'), 'utf8');
  for (const selector of [
    '.tk-calc-head',
    '.tk-calc-headline-value',
    '.tk-calc-trust-summary',
    '.tk-calc-chart',
    '.tk-calc-trust',
    '&.is-checked',
    '.tk-calc-input',
  ]) {
    assert.ok(measuresCss.includes(selector), `layout-measures.css missing ${selector}`);
  }
  assert.match(measuresCss, /@media \(max-width: 768px\), \(pointer: coarse\)[\s\S]*\.tk-calc-input[\s\S]*16px/);

  const html = buildMcpAppHtml({ mcpBridgeJs: 'window.__tkStudioCallTool = async () => ({});' });
  for (const snippet of [
    './calc-source.js',
    './note-calc-parts.js',
    './note-calc.js',
    './note-calc-panel.js',
    './note-stacked.js',
    './note-waterfall.js',
    'layout-measures.css',
    'renderFinanceSuite',
    'renderFinanceDeepSection',
    'renderFinanceSummaryCard',
    'createUnifiedStage2Host',
    'thoughtknot_core_request',
    'window_pass',
  ]) {
    assert.ok(html.includes(snippet), `buildMcpAppHtml() missing ${snippet}`);
  }
});
