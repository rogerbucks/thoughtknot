// Round-trip regression tests for R2-2: #3228 field parity, strict dates, start/endMonth spend_12m,
// Proof/Finance/Gates UI contracts, bridge script order, light/dark tokens, and UX/a11y guards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  computeAssetsRollup,
  computeContractsRollup,
  computeSpend12m,
  computeSpendPlan,
  extractMonth,
  toMonthlyAmount,
} from '../src/mission-derived-finance.mjs';
import { diffCalendarDays } from '../src/mission-derived-math.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { draftMissionFromResearch } from '../src/mission-generator.mjs';
import { getTypeDef } from '../src/type-registry.mjs';
import '../web/known-names.js';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);
const WEB_DIR = path.join(PKG_DIR, 'web');
const SRC_DIR = path.join(PKG_DIR, 'src');

const readWeb = (f) => fs.readFileSync(path.join(WEB_DIR, f), 'utf8');

function makeDomNode(tag = 'div') {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  return {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    type: '',
    value: '',
    placeholder: '',
    tabIndex: 0,
    colSpan: 1,
    dataset: {},
    style: { cssText: '', setProperty() {} },
    children,
    append(...nodes) {
      for (const n of nodes) if (n) children.push(n);
    },
    appendChild(n) {
      if (n) children.push(n);
      return n;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, ev = {}) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  let out = node.textContent ? String(node.textContent) : '';
  for (const ch of node.children || []) out += ' ' + collectText(ch);
  return out;
}

function makeSandboxWindow() {
  const doc = {
    readyState: 'loading',
    activeElement: null,
    documentElement: { setAttribute() {}, removeAttribute() {}, style: { setProperty() {} } },
    body: makeDomNode('body'),
    createElement: (tag) => makeDomNode(tag),
    createElementNS: (_ns, tag) => makeDomNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), children: [] }),
    createDocumentFragment: () => makeDomNode('#fragment'),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const win = {
    __TK_REGION__: globalThis.__TK_REGION__,
    __TK_WORDS__: globalThis.__TK_WORDS__,
    localStorage: { getItem: () => '{}', setItem() {} },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    __TK_RERENDER__: () => {},
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    console,
    Date,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    Set,
    Map,
    RegExp,
    Intl,
    Promise,
  });
  return { win, doc, ctx };
}

test('#3228: type-registry-defs fields match mission-derived math for spend_ongoing, spend_one_off, assets, contracts', () => {
  const ongoingKeys = new Set(getTypeDef('spend_ongoing').fields.map((f) => f.key));
  for (const k of ['monthly', 'cadence', 'start_month', 'end_month', 'inflow']) {
    assert.ok(ongoingKeys.has(k), `spend_ongoing missing ${k}`);
  }
  const assetKeys = new Set(getTypeDef('assets').fields.map((f) => f.key));
  assert.ok(assetKeys.has('debt') && assetKeys.has('liquid'), 'assets must expose debt and liquid');
  const contractKeys = new Set(getTypeDef('contracts').fields.map((f) => f.key));
  assert.ok(contractKeys.has('vendor') && contractKeys.has('counterparty') && contractKeys.has('end_date'));

  assert.equal(toMonthlyAmount({ monthly: 450 }), 450);
  assert.equal(extractMonth({ due: '2027-04' }), '2027-04');
  assert.equal(extractMonth({ due: '2027-05-12' }), '2027-05');

  const d = computeMissionDerived(
    {
      assets: [{ id: 'a1', name: 'Bank', value: 10000, debt: 2000, liquid: true, currency: 'AUD' }],
      spend_ongoing: [{ id: 's1', title: 'Hosting', monthly: 250, currency: 'AUD' }],
      spend_one_off: [{ id: 'x1', title: 'Laptop', amount: 1200, due: '2027-03-10', currency: 'AUD' }],
      contracts: [{ id: 'c1', title: 'ISP', vendor: 'FiberCo', renewal_date: '2027-01-15', currency: 'AUD' }],
    },
    { today: '2026-12-01', currency: 'AUD', horizonMonths: 12 },
  );
  assert.equal(d.assets.liquid_cash, 8000);
  assert.equal(d.spend_plan.monthly_ongoing_total, 250);
  assert.equal(d.spend_plan.one_off_lines[0].month, '2027-03');
  assert.equal(d.contracts.items[0].counterparty, 'FiberCo');
  assert.equal(d.contracts.items[0].vendor, 'FiberCo');
  assert.equal(d.contracts.items[0].expiring_soon, true);
});

test('strict date validation rejects non-ISO rollover dates like 2026/02/31', () => {
  assert.equal(diffCalendarDays('2026-12-01', '2026/02/31'), null);
  assert.equal(diffCalendarDays('2026/02/31', '2026-12-01'), null);
  assert.equal(diffCalendarDays('2026-12-01', '2026-02-31'), null);
  assert.equal(diffCalendarDays('2026-12-01', '2026-12-31'), 30);

  const contracts = computeContractsRollup(
    [{ id: 'c-bad', title: 'Invalid Date', end_date: '2026/02/31' }],
    'AUD',
    undefined,
    '2026-12-01',
  );
  assert.equal(contracts.items[0].days_until_expiry, null);
  assert.equal(contracts.items[0].expiring_soon, false);
});

test('computeSpend12m honors startMonth and endMonth on ongoing lines', () => {
  const assets = computeAssetsRollup([{ id: 'cash', value: 50000, liquid: true }], 'AUD');
  const spendPlan = computeSpendPlan({
    assetsRollup: assets,
    currency: 'AUD',
    today: '2026-12-01',
    ongoingRows: [
      { id: 'full', title: 'Full Year', monthly: 100, currency: 'AUD' },
      { id: 'window', title: '3 Months Only', monthly: 200, start_month: '2027-01', end_month: '2027-03' },
      { id: 'ended', title: 'Already Ended', monthly: 500, end_month: '2026-11' },
      { id: 'future', title: 'Next Year', monthly: 400, start_month: '2028-01' },
    ],
  });
  const s12 = computeSpend12m({ spendPlan, currency: 'AUD' });
  // full: 12 * 100 = 1200; window: 3 * 200 = 600; ended: 0; future: 0 => 1800
  assert.equal(s12.ongoing_annual, 1800);
  assert.equal(s12.total_observed, 1800);
});

test('Phase C2 live regressions: BRIDGE_JS loads before APP_JS and styles.css uses light/dark paired tokens', () => {
  const shell = readWeb('mcp-shell.html');
  const bridgeIdx = shell.indexOf('{{BRIDGE_JS}}');
  const appIdx = shell.indexOf('{{APP_JS}}');
  assert.ok(bridgeIdx >= 0 && appIdx >= 0, 'Expected both {{BRIDGE_JS}} and {{APP_JS}} in mcp-shell.html');
  assert.ok(bridgeIdx < appIdx, '{{BRIDGE_JS}} must load before {{APP_JS}}');

  const styles = readWeb('styles.css');
  assert.match(styles, /--panel-alt:\s*var\(--tk-well\)/);
  assert.match(styles, /--card:\s*var\(--tk-card\)/);
  assert.match(styles, /--card-selected:\s*var\(--tk-brand\)/);
  assert.equal(styles.includes('#0b1220'), false);
  assert.equal(styles.includes('#1e293b'), false);
  assert.match(styles, /\.btn-primary\s*\{[^}]*background:\s*var\(--tk-brand\);[^}]*color:\s*var\(--tk-on-brand\);/);
  assert.match(styles, /\.btn-warn\s*\{[^}]*background:\s*var\(--tk-warn\);[^}]*color:\s*var\(--tk-card\);/);
  assert.match(styles, /\.btn-danger\s*\{[^}]*color:\s*#fff;/);
});

test('UI <-> derived contract rendering for Proof, Finance, Finance Deep, and Gates produces non-blank output', () => {
  const { win, ctx } = makeSandboxWindow();
  for (const f of ['mm-proof-inspector.js', 'mm-finance.js', 'mm-finance-deep.js', 'mm-governance-deep.js']) {
    new vm.Script(readWeb(f), { filename: f }).runInContext(ctx);
  }
  const derived = computeMissionDerived(
    {
      assets: [{ id: 'a1', name: 'Checking', value: 15000, debt: 0, liquid: true, currency: 'AUD' }],
      spend_ongoing: [{ id: 's1', title: 'Internet', monthly: 90, currency: 'AUD' }],
      spend_one_off: [{ id: 'x1', title: 'Desk', amount: 600, due: '2027-01', currency: 'AUD' }],
      contracts: [{ id: 'c1', title: 'Fiber Contract', vendor: 'TelCo', renewal_date: '2027-02-01', currency: 'AUD' }],
      schedule: [{ id: 'g1', title: 'Go-Live Gate', kind: 'gate', target_date: '2027-03-01', status: 'planned' }],
    },
    { today: '2026-12-01', currency: 'AUD', horizonMonths: 12 },
  );

  // Proof Inspector reads label/value fallback
  win.__TK_PROOF__.setRegistry(derived.proof_registry);
  win.__TK_PROOF__.openProof('kpi-net-equity');
  const peek = ctx.document.body.children[0];
  const peekText = collectText(peek);
  assert.match(peekText, /Gross Assets/);
  assert.match(peekText, /15,000/);

  // Finance Suite renders cashflow, assets, and contracts with vendor fallback
  const finEl = win.__TK_FINANCE__.renderFinanceSuite({ derived });
  const finText = collectText(finEl);
  assert.match(finText, /Desk/);
  assert.match(finText, /Contracts & Payment Terms/);

  // Finance Deep uses neutral labels and no hardcoded GBP / Post-Sale Pool
  const fdEl = win.__TK_FINANCE_DEEP__.renderFinanceDeepSection({ derived });
  const fdText = collectText(fdEl);
  assert.equal(fdText.includes('Post-Sale Pool'), false);
  assert.match(fdText, /Reserve Pool/);
  assert.match(fdText, /Internet/);

  // Governance Deep reads cashflow_gates gate/window fallback
  const gdEl = win.__TK_GOV_DEEP__.renderGovernanceDeepCards({ derived });
  const gdText = collectText(gdEl);
  assert.match(gdText, /Go-Live Gate/);
  assert.match(gdText, /2027-03-01/);
});

test('UX/a11y/security guards: spaceDown guard, stage6 back label, SVG data URL blocked, and generic names', () => {
  const { win, ctx } = makeSandboxWindow();
  new vm.Script(readWeb('mm-chrome.js'), { filename: 'mm-chrome.js' }).runInContext(ctx);
  const el = makeDomNode('tr');
  let fired = 0;
  win.__TK_A11Y__.makeActivatable(el, 'Row', () => {
    fired += 1;
  });
  // Stray Space keyup without prior keydown must NOT fire
  el.dispatch('keyup', { key: ' ', target: el });
  assert.equal(fired, 0);
  // Proper keydown + keyup fires once
  el.dispatch('keydown', { key: ' ', target: el, preventDefault() {} });
  el.dispatch('keyup', { key: ' ', target: el });
  assert.equal(fired, 1);

  // mm-stage6 back label resolves non-publishable view labels
  win.__TK_VIEW_REGISTRY__ = {
    getContextModes: () => [['dashboard', '📊 Dashboard']],
    getLensLabels: () => ({ dashboard: 'Dashboard', references: 'References' }),
  };
  new vm.Script(readWeb('mm-stage6.js'), { filename: 'mm-stage6.js' }).runInContext(ctx);
  const pubCard = win.__TK_STAGE6__.renderPublishControlsCard({
    publishContext: 'dashboard',
    backLens: 'references',
    onBack() {},
  });
  assert.match(collectText(pubCard), /← Back to References/);

  // data:image/svg+xml blocked in multimedia-block-view.js
  const mmv = readWeb('multimedia-block-view.js');
  assert.match(mmv, /if\s*\(\/\^data:image\\\/svg\\\+xml\/i\.test\(trimmed\)\)\s*return false;/);

  // Public-repo name scrub in mission-generator output
  const bundle = draftMissionFromResearch({
    topic: 't1',
    items: [{ id: 'i1', name: 'Fact', trust_status: 'official', topic: 't1' }],
    questions: [{ id: 'q1', question: 'Open?', topic: 't1' }],
  });
  assert.equal(bundle.goals[0].properties.owner, '');
  assert.equal(bundle.risks[0].properties.owner, '');

  // Line counts on modified src/ files stay <= 385
  for (const name of [
    'type-registry-defs.mjs',
    'mission-derived-math.mjs',
    'mission-derived-finance.mjs',
    'mission-generator.mjs',
  ]) {
    const lines = fs.readFileSync(path.join(SRC_DIR, name), 'utf8').trimEnd().split('\n').length;
    assert.ok(lines <= 385, `src/${name} has ${lines} lines (> 385)`);
  }
});
