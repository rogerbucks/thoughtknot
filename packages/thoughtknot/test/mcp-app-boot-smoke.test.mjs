// Boot and render smoke tests executing real web/mcp-app.js (assembled via buildMcpAppHtml)
// and web/app.js in a lightweight fake DOM/VM over fixture rollups.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import os from 'node:os';
import vm from 'node:vm';
import { windowPass, withWindowPass } from '../src/app-window.mjs';
import { extractInlineScripts } from '../scripts/ui-smoke-check.mjs';
import { choiceName } from '../web/known-names.js';
import { useRegion } from '../web/region.js';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { createPageKeeping } from '../web/page-keeping.js';
import { createSaveNow } from '../web/save-now.js';
import * as privateLock from '../web/private-lock.js';
import { allResearch, whyFailed } from '../web/common-words.js';
import * as newCards from '../web/new-cards.js';
import { wordsFor } from '../web/words.js';
import * as recordPage from '../web/record-page.js';
import * as researchScope from '../web/research-scope.js';
import { showVersion } from '../web/app-version.js';
import { createUnsent } from '../web/unsent-files.js';
import { createOwnSaves } from '../web/own-saves.js';
import { shortLine } from '../web/short-line.js';

const PKG_DIR = path.resolve(import.meta.dirname, '..');
const WEB_DIR = path.join(PKG_DIR, 'web');

function makeClassList(el) {
  const tokens = () =>
    String(el.className || '')
      .split(/\s+/)
      .filter(Boolean);
  const save = (arr) => {
    el.className = Array.from(new Set(arr)).join(' ');
  };
  return {
    add: (...names) => save([...tokens(), ...names]),
    remove: (...names) => save(tokens().filter((t) => !names.includes(t))),
    contains: (name) => tokens().includes(name),
    toggle: (name, force) => {
      const has = tokens().includes(name);
      const next = force === undefined ? !has : Boolean(force);
      if (next && !has) save([...tokens(), name]);
      if (!next && has) save(tokens().filter((t) => t !== name));
      return next;
    },
  };
}

function makeFakeElement(tag = 'div', id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    id,
    className: '',
    _text: '',
    title: '',
    type: '',
    value: '',
    placeholder: '',
    tabIndex: 0,
    colSpan: 1,
    rows: 4,
    scrollLeft: 0,
    scrollTop: 0,
    scrollWidth: 0,
    scrollHeight: 0,
    clientWidth: 800,
    clientHeight: 600,
    selectionStart: 0,
    selectionEnd: 0,
    hidden: false,
    disabled: false,
    open: false,
    selected: false,
    checked: false,
    dataset: {},
    parentNode: null,
    style: {
      cssText: '',
      setProperty() {},
      removeProperty() {},
      getPropertyValue: () => '',
    },
    children: [],
    get textContent() {
      return el._text;
    },
    set textContent(v) {
      el._text = v === null || v === undefined ? '' : String(v);
      el.children = [];
    },
    get firstChild() {
      return el.children[0] || null;
    },
    get lastChild() {
      return el.children[el.children.length - 1] || null;
    },
    get parentElement() {
      return el.parentNode;
    },
    get options() {
      return el.children.filter((c) => c.tagName === 'OPTION');
    },
    append(...nodes) {
      for (const n of nodes) {
        if (n !== null && n !== undefined && n !== false) el.appendChild(n);
      }
    },
    prepend(...nodes) {
      for (const n of nodes.reverse()) {
        if (n !== null && n !== undefined && n !== false) {
          if (typeof n === 'object') n.parentNode = el;
          el.children.unshift(n);
        }
      }
    },
    appendChild(child) {
      if (child && typeof child === 'object') {
        if (child.tagName === '#FRAGMENT') {
          for (const ch of child.children.slice()) el.appendChild(ch);
          return child;
        }
        child.parentNode = el;
      }
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      const idx = el.children.indexOf(ref);
      if (idx === -1) return el.appendChild(child);
      if (child && typeof child === 'object') child.parentNode = el;
      el.children.splice(idx, 0, child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) {
        el.children.splice(idx, 1);
        if (child && typeof child === 'object') child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
        el.parentNode.removeChild(el);
      }
    },
    replaceChildren(...nodes) {
      el.children = [];
      el._text = '';
      el.append(...nodes);
    },
    setAttribute(k, v) {
      const key = String(k).toLowerCase();
      const val = String(v);
      attrs.set(key, val);
      if (key === 'id') el.id = val;
      if (key === 'class') el.className = val;
      if (key === 'hidden') el.hidden = true;
      if (key === 'viewbox') {
        const parts = val
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        if (parts.length === 4 && parts.every(Number.isFinite)) {
          el.viewBox = { baseVal: { x: parts[0], y: parts[1], width: parts[2], height: parts[3] } };
        }
      }
    },
    getAttribute(k) {
      const key = String(k).toLowerCase();
      if (key === 'id') return el.id || null;
      return attrs.has(key) ? attrs.get(key) : null;
    },
    hasAttribute(k) {
      const key = String(k).toLowerCase();
      if (key === 'hidden') return Boolean(el.hidden);
      return attrs.has(key);
    },
    removeAttribute(k) {
      const key = String(k).toLowerCase();
      attrs.delete(key);
      if (key === 'hidden') el.hidden = false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev = {}) {
      const evt = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
      if (evt.type === 'click' && typeof el.onclick === 'function') el.onclick(evt);
      for (const fn of listeners.get(evt.type) || []) fn(evt);
      return true;
    },
    click() {
      el.dispatchEvent({ type: 'click' });
    },
    focus() {},
    blur() {},
    scrollIntoView() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0 }),
    getClientRects: () => [],
    closest: () => null,
    contains: (other) => {
      if (other === el) return true;
      for (const ch of el.children) {
        if (ch && typeof ch === 'object' && typeof ch.contains === 'function' && ch.contains(other)) return true;
      }
      return false;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const visit = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node !== el) {
          if (sel.startsWith('#') && node.id === sel.slice(1)) out.push(node);
          else if (sel.startsWith('.') && node.classList?.contains(sel.slice(1))) out.push(node);
          else if (node.tagName === String(sel).toUpperCase()) out.push(node);
        }
        for (const ch of node.children || []) visit(ch);
      };
      visit(el);
      return out;
    },
    cloneNode() {
      return makeFakeElement(el.tagName, '');
    },
  };
  el.classList = makeClassList(el);
  return el;
}

function registerHtmlElements(html, byId, body) {
  const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const [, tag, attrsText, id] = m;
    if (byId.has(id)) continue;
    const node = makeFakeElement(tag, id);
    if (/\bhidden\b/.test(attrsText)) node.hidden = true;
    byId.set(id, node);
    body.appendChild(node);
  }
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  const parts = [];
  if (node.textContent) parts.push(String(node.textContent));
  for (const ch of node.children || []) parts.push(collectText(ch));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function createFakeBrowserContext(html, { bridgeGlobals = {} } = {}) {
  const byId = new Map();
  const body = makeFakeElement('body', '');
  registerHtmlElements(html, byId, body);

  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => storage.delete(k),
  };

  const doc = {
    readyState: 'complete',
    activeElement: null,
    documentElement: makeFakeElement('html', ''),
    head: makeFakeElement('head', ''),
    body,
    createElement: (tag) => makeFakeElement(tag, ''),
    createElementNS: (_ns, tag) => {
      const node = makeFakeElement(tag, '');
      node.viewBox = { baseVal: { x: 0, y: 0, width: 800, height: 600 } };
      return node;
    },
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt ?? ''), children: [] }),
    createDocumentFragment: () => makeFakeElement('#fragment', ''),
    createTreeWalker: () => ({ nextNode: () => null }),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : body.querySelector(sel)),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };

  const pendingRaf = [];
  const win = {
    document: doc,
    localStorage,
    sessionStorage: localStorage,
    navigator: { clipboard: { writeText: async () => {} } },
    location: { origin: 'http://127.0.0.1:8787', href: 'http://127.0.0.1:8787/app', pathname: '/app', search: '' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (cb) => {
      pendingRaf.push(cb);
      return pendingRaf.length;
    },
    cancelAnimationFrame: (id) => {
      if (id >= 1 && id <= pendingRaf.length) pendingRaf[id - 1] = null;
    },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    print() {},
    confirm: () => true,
    ...bridgeGlobals,
  };
  win.window = win;
  win.self = win;

  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    localStorage,
    sessionStorage: localStorage,
    navigator: win.navigator,
    location: win.location,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    HTMLElement: function HTMLElement() {},
    SVGElement: function SVGElement() {},
    Event: function Event(type) {
      this.type = type;
    },
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    AbortController,
    URL,
    URLSearchParams,
    console,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    JSON,
    Set,
    Map,
    WeakMap,
    WeakSet,
    RegExp,
    Date,
    Intl,
    Error,
    TypeError,
    RangeError,
    Symbol,
    Promise,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    structuredClone,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    setInterval: win.setInterval,
    clearInterval: win.clearInterval,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
  });

  const flushRaf = () => {
    const queue = pendingRaf.splice(0, pendingRaf.length);
    for (const cb of queue) {
      if (typeof cb === 'function') cb(0);
    }
  };
  return { win, doc, byId, body, ctx, flushRaf };
}

function makeFixtureSnapshot() {
  const missionStores = {
    goals: [{ id: 'g1', title: 'Ship Unified Boot Smoke', status: 'active', hill_pos: 60, owner: 'Team' }],
    outcomes: [
      { id: 'o1', title: 'Zero Blank Views', status: 'on_track', level: 'primary', target_date: '2027-04-01' },
    ],
    now: [{ id: 'n1', title: 'Verify Finance Rollup', status: 'open', owner: 'Team' }],
    risks: [{ id: 'r1', title: 'Silent UI Regression', severity: 'high', status: 'open' }],
    issues: [{ id: 'i1', title: 'Missing Gate Row', severity: 'medium', status: 'open' }],
    situations: [{ id: 'sit1', title: 'Renewal Review', severity: 'warn', status: 'active' }],
    assets: [{ id: 'a1', name: 'Checking', value: 15000, debt: 0, liquid: true, currency: 'AUD' }],
    spend_ongoing: [{ id: 's1', title: 'Internet', monthly: 90, currency: 'AUD' }],
    spend_one_off: [{ id: 'x1', title: 'Desk', amount: 600, due: '2027-01', currency: 'AUD' }],
    contracts: [{ id: 'c1', title: 'Fiber Contract', vendor: 'TelCo', renewal_date: '2027-02-01', currency: 'AUD' }],
    schedule: [{ id: 'gate1', title: 'Go-Live Gate', kind: 'gate', target_date: '2027-03-01', status: 'planned' }],
  };
  const derived = computeMissionDerived(missionStores, { today: '2026-12-01', currency: 'AUD', horizonMonths: 12 });
  return {
    zone: 'research',
    activeTopic: 'workspace-main',
    setupStatus: { needsSetup: false, issues: [] },
    sqlcipherConfigured: true,
    sqlcipherConnected: true,
    sqlcipherError: '',
    backupStatus: { count: 1, latest: 'snap-1' },
    appSettingsStatus: { omlxConfigured: false, fastmailConfigured: false, fastmailMailbox: 'References' },
    derived,
    missionStores,
    topics: [{ id: 'workspace-main', name: 'General', rev: 1 }],
    items: [{ id: 'it1', topic: 'workspace-main', name: 'Research Note', trust_status: 'not checked' }],
    relations: [],
    boardels: [],
    goals: missionStores.goals,
    outcomes: missionStores.outcomes,
    now: missionStores.now,
    risks: missionStores.risks,
    issues: missionStores.issues,
    questions: [{ id: 'q1', topic: 'workspace-main', question: 'Check boot smoke?', priority: 'high' }],
    sources: [],
    comments: [],
    feeds: [],
    files: [],
    decisions: [{ id: 'd1', title: 'Add Boot Smoke Test', status: 'proposed', decided_at: '2026-12-01' }],
    pagePresets: [],
    watchers: [{ id: 'w1', name: 'Release Watcher', kind: 'watcher', enabled: true }],
    watcherTemplates: [],
    pages: [],
    journal: [],
  };
}

test('mcp-app.js boots cleanly, unhides #hostAuthBar with __tkHostApi, and renders non-blank Finance/Proof/Cashflow/Contracts/Gates', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const scripts = extractInlineScripts(html);
  assert.ok(scripts.length > 5, 'Expected assembled MCP App inline scripts');

  const hostApiCalls = [];
  const { win, byId, body, ctx, flushRaf } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async () => ({ structuredContent: makeFixtureSnapshot() }),
      __tkHostApi: async (url) => {
        hostApiCalls.push(url);
        return { privateVault: { initialised: false, unlocked: false }, pendingConfirms: 0 };
      },
    },
  });

  // Execute every inline script assembled into the real MCP App HTML in DOM order.
  for (let i = 0; i < scripts.length; i += 1) {
    new vm.Script(scripts[i], { filename: `mcp-app-inline-${i}.js` }).runInContext(ctx);
  }
  await Promise.resolve();

  // #hostAuthBar must unhide when window.__tkHostApi is defined.
  assert.equal(byId.get('hostAuthBar').hidden, false, '#hostAuthBar must unhide when __tkHostApi is present');
  assert.ok(hostApiCalls.includes('/api/status'), 'Expected initHostAuthBar() to probe /api/status');
  assert.equal(typeof win.__tkStudioUpdate, 'function', 'Expected mcp-app.js to register window.__tkStudioUpdate');

  // Feed fixture snapshot produced by real computeMissionDerived().
  win.__tkStudioUpdate(makeFixtureSnapshot());
  const stage = byId.get('lensStage');

  // Dashboard renders non-blank content.
  assert.match(collectText(stage), /Zero Blank Views|Ship Unified Boot Smoke/);

  // Finance renders non-blank cashflow, ongoing/one-off spend, assets, contracts with vendor fallback, and Reserve Pool.
  byId.get('lensFinance').click();
  const finText = collectText(stage);
  assert.match(finText, /Desk/, 'Finance must render one-off spend row');
  assert.match(finText, /Internet/, 'Finance must render ongoing spend row');
  assert.match(finText, /Contracts & Payment Terms \(1\)/, 'Finance must render Contracts section');
  assert.match(finText, /1 expiring/, 'Finance Contracts summary row must report expiring contract');
  assert.match(finText, /Reserve Pool/, 'Finance Deep must render Reserve Pool');

  // Expanding the collapsed Contracts category row must reveal the contract title and vendor fallback.
  const contractsSection = stage
    .querySelectorAll('section')
    .find((s) => collectText(s).includes('Contracts & Payment Terms'));
  assert.ok(contractsSection, 'Expected Contracts section element');
  const contractRow = contractsSection.querySelectorAll('tr').find((r) => collectText(r).includes('▸ Other'));
  assert.ok(contractRow && typeof contractRow.onclick === 'function', 'Expected expandable Contracts category row');
  contractRow.onclick();
  assert.match(collectText(stage), /Fiber Contract \(TelCo\)/, 'Expanded Contracts row must render title and vendor');

  // Proof Inspector renders non-blank provenance rows over fixture proof_registry.
  assert.equal(typeof win.__TK_PROOF__?.openProof, 'function');
  win.__TK_PROOF__.openProof('kpi-net-equity');
  const proofText = collectText(body);
  assert.match(proofText, /Gross Assets/);
  assert.match(proofText, /15,000/);

  // Governance renders non-blank cashflow_gates rows.
  byId.get('lensGovernance').click();
  const govText = collectText(stage);
  assert.match(govText, /Go-Live Gate/, 'Governance must render cashflow_gates title');
  assert.match(govText, /2027-03-01/, 'Governance must render cashflow_gates target_date');

  // Remaining primary lenses render non-blank content with zero uncaught errors.
  for (const btnId of ['lensMission', 'lensPlan', 'lensResearch', 'lensReferences', 'lensWatchers', 'lensPublisher']) {
    byId.get(btnId).click();
    assert.ok(collectText(stage).length > 0, `Expected non-blank stage after clicking #${btnId}`);
  }
  flushRaf();
});

test('mcp-app.js keeps #hostAuthBar hidden when window.__tkHostApi is absent (MCP host mode)', () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const scripts = extractInlineScripts(html);
  const { byId, ctx } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async () => ({ structuredContent: makeFixtureSnapshot() }),
    },
  });
  for (let i = 0; i < scripts.length; i += 1) {
    new vm.Script(scripts[i], { filename: `mcp-app-nohost-${i}.js` }).runInContext(ctx);
  }
  assert.equal(byId.get('hostAuthBar').hidden, true, '#hostAuthBar must stay hidden without __tkHostApi');
});

test('beside an assistant, a link opens the named note, uses the set address, and a check refreshes the app', async (t) => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-window-'));
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true }));
  const html = withWindowPass(buildMcpAppHtml({ mcpBridgeJs: '' }), configDir);
  const passes = [];
  const snap = { ...makeFixtureSnapshot(), runtime: { version: '1.0.0', appAddress: 'http://localhost:9100' } };
  const { win, byId, ctx } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async (_name, args) => {
        passes.push(args.window_pass);
        return { structuredContent: snap };
      },
    },
  });
  win.location.search = '?note=it1';
  const onReady = [];
  win.addEventListener = (type, fn) => type === 'DOMContentLoaded' && onReady.push(fn);
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-link-${i}.js` }).runInContext(ctx),
  );
  win.__tkStudioUpdate(snap);

  let options = null;
  const opened = [];
  win.__TK_STAGE2_WORKSPACE__ = {
    createStage2Workspace: (opts) => {
      options = opts;
      return { load: async () => {}, focusContainer: async (id) => opened.push(id), hide() {}, render() {} };
    },
  };
  for (const fn of onReady) fn();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(opened, ['it1']);
  assert.equal(options.host.checkUrl('a b'), 'http://localhost:9100/app?note=a%20b');

  snap.runtime = { version: '1.0.1', mode: 'test', ship: 4, appAddress: '' };
  passes.length = 0;
  await options.host.onChecked();
  assert.deepEqual([...new Set(passes)], [windowPass(configDir)], 'the window says that it is the user’s');
  assert.equal(byId.get('appVersionBadge').textContent, 'TEST · Ship 4');
  assert.equal(options.host.checkUrl('a'), '');
});

test('beside an assistant, the Publisher page shows the goals, outcomes and pages of the chosen topic only (#3884)', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const snap = makeFixtureSnapshot();
  snap.topics = ['garden', 'kitchen'].map((id) => ({ id, name: id, rev: 1 }));
  for (const key of ['goals', 'outcomes'])
    snap.missionStores[key] = [
      { id: `${key}-g`, title: `Garden ${key}`, topic: 'garden' },
      { id: `${key}-k`, title: `Kitchen ${key}`, topic: 'kitchen' },
      { id: `${key}-n`, title: `Any ${key}` },
    ];
  snap.pages = [
    { id: 'shared', title: 'Shared page', topic: 'default' },
    { id: 'own', title: 'Garden page', topic: 'garden' },
  ];
  const { win, byId, ctx } = createFakeBrowserContext(html, {
    bridgeGlobals: { __tkStudioCallTool: async () => ({ structuredContent: snap }) },
  });
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-publish-${i}.js` }).runInContext(ctx),
  );
  win.__tkStudioUpdate(snap);
  byId.get('lensMission').click();
  byId.get('lensPublisher').click();
  const shown = async (topic) => {
    byId.get('topicSelect').value = topic;
    byId.get('topicSelect').onchange();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return collectText(byId.get('lensStage'));
  };
  assert.equal(byId.get('researchAreaWrap').hidden, false, 'the topic can be chosen here');
  const kitchen = await shown('kitchen');
  for (const words of [/Kitchen goals/, /Kitchen outcomes/, /Any goals/]) assert.match(kitchen, words);
  assert.doesNotMatch(kitchen, /Garden (?:goals|outcomes)/);
  const garden = await shown('garden');
  assert.match(garden, /Garden page/);
  assert.doesNotMatch(garden, /Kitchen/);
  assert.match(await shown('kitchen'), /Kitchen goals/, 'the page of the other topic does not stay');
});

const signedOut = { ok: false, status: 401, json: async () => ({ code: 'auth', error: 'Sign in required' }) };

/** Runs the real web/app.js signed out, then answers its later requests with `respond`. */
async function bootWebApp(indexHtml, respond, { first = async () => signedOut, language, kept = {} } = {}) {
  let appSrc = fs.readFileSync(path.join(WEB_DIR, 'app.js'), 'utf8');
  appSrc = appSrc.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '');
  const { win, byId, ctx } = createFakeBrowserContext(indexHtml);
  win.__TK_LANGUAGE__ = language;
  for (const [key, value] of Object.entries(kept)) win.sessionStorage.setItem(key, value);
  const seen = {};
  ctx.routeConnector = () => [];
  Object.assign(ctx, researchScope, recordPage, newCards, { allResearch, whyFailed, choiceName, wordsFor });
  ctx.bindCanvasKeys = () => {};
  ctx.createUndoMenus = (options) => {
    seen.undo = options;
    return { sync() {} };
  };
  ctx.shortLine = shortLine;
  ctx.createOwnSaves = createOwnSaves;
  ctx.attachContainerNav = () => {};
  ctx.collectTopicContainers = () => [];
  ctx.renderContainersAndNarrativesSection = () => {};
  ctx.listPlaceableElements = () => [];
  ctx.renderNoteContainerActions = () => makeFakeElement();
  Object.assign(ctx, privateLock, { unsent: createUnsent(), showVersion });
  ctx.buildLivePublisherModel = () => ({});
  ctx.renderPublisherPage = () => {};
  ctx.bindSettingsScreen = () => {};
  ctx.startShell = () => {};
  ctx.closePalette = () => {};
  ctx.createQuickButtons = () => ({ show() {} });
  ctx.createPageKeeping = createPageKeeping;
  ctx.createSaveNow = createSaveNow;
  ctx.sayWhatLocks = async () => {};
  ctx.createRecover = () => ({ open() {}, addTo: () => () => {} });
  ctx.createPrivateSetup = (options) => {
    seen.setup = options;
    return { open() {}, showsKey: () => null };
  };
  ctx.EventSource = class {
    addEventListener() {}
    close() {}
  };
  ctx.createStage2Workspace = (options) => {
    seen.options = options;
    seen.workspace = {
      openSlashPalette() {},
      load: async () => {},
      async leaveVault() {},
      unsavedIn: () => [],
      enterVault() {},
      privateClosed() {},
      hide() {},
      stopDrawing() {},
    };
    return seen.workspace;
  };
  ctx.keepState = (state, calls) => {
    Object.assign(seen, { state, calls });
  };
  ctx.fetch = first;
  vm.runInContext(fs.readFileSync(path.join(WEB_DIR, 'space-address.js'), 'utf8'), ctx);
  const run = new vm.Script(
    `(async () => {\n${appSrc}\nkeepState(state, { openRecord, showFields, createNoteAt, reverseConnector, newCards, chooseArea });\n})()`,
    {
      filename: 'web-app-boot.js',
    },
  );
  await run.runInContext(ctx);
  await new Promise((resolve) => setTimeout(resolve, 0));
  ctx.fetch = respond;
  return { byId, ctx, ...seen };
}

test('in the browser app, a check refreshes the copies the other screens save from', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { state, options } = await bootWebApp(indexHtml, async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({ records: String(url).includes('/items') ? [{ id: 'it1', topic: 'garden', rev: 2 }] : [] }),
  }));
  Object.assign(state, { activeTopic: 'garden', researchScope: 'garden', items: [{ id: 'it1', rev: 1 }] });
  await options.host.onChecked();
  assert.equal(state.items[0].rev, 2);
});

test('in the browser app, choosing a topic draws the Publisher page of that topic (#3884)', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const of = (kind) => ['garden', 'kitchen'].map((topic) => ({ id: `${topic}-${kind}`, topic }));
  const stored = { goals: of('goal'), risks: of('risk'), pages: [{ id: 'own', topic: 'garden' }] };
  const { byId, ctx, state, calls } = await bootWebApp(indexHtml, async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({ records: stored[String(url).split('/collections/')[1]] ?? [] }),
  }));
  const drawn = [];
  ctx.buildLivePublisherModel = ({ goals, risks }) => drawn.push([...goals, ...risks].map((one) => one.id));
  ctx.buildCuratedPublisherModel = ({ page }) => drawn.push(page.id);
  const topics = ['garden', 'kitchen'].map((id) => ({ id, name: id }));
  Object.assign(state, {
    topics,
    surface: 'publisher',
    researchScope: '*',
    activeTopic: 'garden',
    activePageId: 'own',
  });
  const press = async (name) => {
    await calls.chooseArea(name);
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  await press('kitchen');
  assert.deepEqual(drawn.at(-1), ['kitchen-goal', 'kitchen-risk']);
  assert.equal(state.activePageId, null);
  await press('garden');
  assert.equal(drawn.at(-1), 'own');
  assert.ok(byId.get('publisher-wrap'));
});

test('after private notes were closed, the page opens where the user was and says why', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const answer = async (url) => {
    const records = url.endsWith('/collections/topics') ? [{ id: 'garden', name: 'Garden', rev: 1 }] : [];
    return { ok: true, status: 200, json: async () => ({ records, privateVault: {} }) };
  };
  const kept = (why) => ({ 'tk-after-private': JSON.stringify({ why, area: 'garden', isInNotes: true }) });
  const { byId, state } = await bootWebApp(indexHtml, answer, {
    first: answer,
    language: { connect: async () => {} },
    kept: kept('locked'),
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual([state.researchScope, state.surface], ['garden', 'stage2']);
  assert.match(byId.get('status-strip').textContent, /vault is locked/);

  const ended = await bootWebApp(indexHtml, answer, { kept: kept('ended') });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(ended.byId.get('status-strip').textContent, /signed out/);
});

test('at the press on Lock, private notes go out of sight before a slow file is stored', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  let unlocked = true;
  const asked = [];
  let refuses = false;
  const answer = async (url) => {
    const isLock = String(url).endsWith('/api/host/vault/lock');
    if (isLock) asked.push(url);
    if (isLock && refuses) return { ok: false, status: 500, json: async () => ({ error: 'The disk is full.' }) };
    if (isLock) unlocked = false;
    return {
      ok: true,
      status: 200,
      json: async () => ({ records: [], privateVault: { initialised: true, unlocked } }),
    };
  };
  const { byId, state, ctx } = await bootWebApp(indexHtml, answer, {
    first: answer,
    language: { connect: async () => {} },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const covers = () => ctx.document.body.children.filter((el) => el.className === 'tk-closing').length;
  assert.equal(state.privateStatus.unlocked, true);
  // In Research nothing private is on the screen, so nothing is hidden.
  Object.assign(state, { zone: 'private', authenticated: true });
  refuses = true;
  await byId.get('btn-vault-lock').onclick();
  assert.deepEqual([covers(), asked.length], [1, 1], 'it stays covered when it could not be locked');
  const all = (el) => [el, ...el.children.flatMap(all)];
  const inCover = all(ctx.document.body.children.find((el) => el.className === 'tk-closing'));
  assert.ok(inCover.some((el) => el.textContent === 'Private is still open. The disk is full.'));
  inCover.find((el) => el.textContent === 'Show my notes').onclick();
  assert.equal(covers(), 0);
  assert.match(byId.get('status-strip').textContent, /disk is full/);
  refuses = false;
  const isSent = ctx.unsent.begin(ctx.document, { isPrivate: true });
  const locking = byId.get('btn-vault-lock').onclick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual([covers(), asked.length], [1, 1], 'it is hidden, and still waits for the file');
  assert.ok('tkCovered' in ctx.document.body.dataset);
  isSent();
  await locking;
  assert.deepEqual([covers(), asked.length], [0, 2]);
  assert.equal('tkCovered' in ctx.document.body.dataset, false);
});

test('browser app: Sign Out asks first about a private to-do that was typed and not added', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const asked = [];
  const answer = async (url) => {
    asked.push(String(url));
    return { ok: true, status: 200, json: async () => ({ records: [], privateVault: {} }) };
  };
  const { byId, state, ctx, workspace } = await bootWebApp(indexHtml, answer, { first: answer });
  await new Promise((resolve) => setTimeout(resolve, 20));
  workspace.unsavedIn = (base, part) => (base === '/api/core/private/' && part === 'toDoDrafts' ? ['Dig'] : []);
  state.authenticated = true;
  await byId.get('btn-auth').onclick();
  const all = (el) => [el, ...el.children.flatMap(all)];
  assert.ok(all(ctx.document.body).some((el) => el.textContent === 'Sign out anyway'));
  assert.ok(!asked.some((url) => url.endsWith('/api/auth/logout')), 'nobody is signed out yet');
});

test('browser app: the set-up does not say Private when its notes did not come', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  let isGone = false;
  const answer = async (url) => {
    if (isGone && String(url).includes('/api/zones/private/')) throw new TypeError('Failed to fetch');
    const privateVault = { initialised: true, unlocked: true };
    return { ok: true, status: 200, json: async () => ({ records: [], privateVault }) };
  };
  const { state, setup } = await bootWebApp(indexHtml, answer, { first: answer });
  await new Promise((resolve) => setTimeout(resolve, 20));
  isGone = true;
  await assert.rejects(setup.onOpened(), /Private did not open/);
  assert.ok(state);
});

test('a late answer for one vault does not show in the other', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const late = [];
  const answer = async (url) => {
    const isItems = url.endsWith('/zones/research/collections/items') || url.includes('/research/collections/items?');
    if (isItems) await new Promise((resolve) => late.push(resolve));
    const records = url.includes('/collections/') ? [{ id: 'garden', name: 'Garden', topic: 'garden', rev: 1 }] : [];
    return { ok: true, status: 200, json: async () => ({ records, privateVault: { initialised: true } }) };
  };
  const language = { connect: async () => {} };
  const { byId, ctx, state, workspace } = await bootWebApp(indexHtml, answer, { language });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
  workspace.load = async () => {};
  Object.assign(state, { zone: 'private', items: [{ id: 'secret' }] });
  byId.get('zone-select').value = 'research';
  const done = byId.get('zone-select').onchange();
  assert.ok(ctx.document.body.classList.contains('is-changing-vault'), 'nothing is in sight while it goes');
  await done;
  assert.equal(state.items.length, 0, 'the lists are empty');
  assert.equal(ctx.document.body.classList.contains('is-changing-vault'), false);
  await wait();
  assert.equal(late.length, 1, 'the notes of research are on their way');
  byId.get('zone-select').value = 'private';
  byId.get('zone-select').onchange();
  await wait();
  late.forEach((answer) => answer());
  await wait();
  assert.equal(state.items.length, 0);
  assert.match(byId.get('status-strip').textContent, /Private vault is locked/);
});

test('words read from a drawing are not saved when the vault was switched', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  for (const isSwitched of [false, true]) {
    const saved = [];
    let atModel = null;
    const { byId, ctx, state } = await bootWebApp(indexHtml, async (url, opts) => {
      if (url.includes('/ai/ocr')) await new Promise((resolve) => (atModel = resolve));
      if (opts?.method === 'PUT') saved.push(url);
      return { ok: true, status: 200, json: async () => ({ records: [], ocrText: 'private words' }) };
    });
    const drawing = { id: 'd1', topic: 'garden', pts: [[0, 0], [9, 9]] }; // prettier-ignore
    Object.assign(state, { zone: 'private', activeTopic: 'garden', boardels: [drawing], selectedId: 'd1' });
    const pen = new Proxy({}, { get: () => () => {}, set: () => true });
    ctx.document.createElement = () => ({ getContext: () => pen, toDataURL: () => 'data:' });
    const running = byId.get('btn-ocr-ink').onclick();
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (isSwitched) state.zone = 'research';
    atModel();
    await running;
    assert.equal(saved.length > 0, !isSwitched, `saved: ${saved}`);
    assert.ok(saved.every((url) => url.includes('/zones/private/')));
  }
});

test('leaving Private for Research loads the notes again, and their details do not stay on the other screens', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId, state, options, workspace } = await bootWebApp(indexHtml, async () => ({
    ok: true,
    status: 200,
    json: async () => ({ records: [] }),
  }));
  let loads = 0;
  workspace.load = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    options.inspectorEl.textContent = 'From the notes';
  };
  Object.assign(state, { zone: 'private', surface: 'research', selectedReviewRecord: { id: 'p1' } });
  byId.get('zone-select').value = 'research';
  byId.get('zone-select').onchange();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(loads, 1);
  assert.equal(state.selectedReviewRecord, null);
  assert.notEqual(options.inspectorEl.textContent, 'From the notes');
});

test('each change of vault empties the note screen first, and then loads the notes', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const answer = { records: [], privateVault: { initialised: true, unlocked: true } };
  const { byId, state, options, workspace } = await bootWebApp(indexHtml, async () => ({
    ok: true,
    status: 200,
    json: async () => answer,
  }));
  Object.assign(state, { privateStatus: answer.privateVault, zone: 'research', surface: 'stage2' });
  const seen = [];
  workspace.leaveVault = async () => seen.push(`leaves ${options.getZone()}`);
  workspace.enterVault = () => seen.push(`enters ${options.getZone()}`);
  workspace.load = async () => seen.push(`loads ${options.getZone()}`);
  for (const zone of ['private', 'research']) {
    byId.get('zone-select').value = zone;
    byId.get('zone-select').onchange();
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.deepEqual(seen, [
    ...['leaves research', 'enters private', 'loads private'],
    ...['leaves private', 'enters research', 'loads research'],
  ]);
});

test('an Undo that is still going belongs to the vault it began in, and choosing that vault again changes nothing', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const answer = { records: [], privateVault: { initialised: true, unlocked: true } };
  const respond = async () => ({ ok: true, status: 200, json: async () => answer });
  const { byId, state, workspace } = await bootWebApp(indexHtml, respond, { language: { connect: async () => {} } });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
  const choose = (zone) => {
    byId.get('zone-select').value = zone;
    return byId.get('zone-select').onchange();
  };
  Object.assign(state, { privateStatus: answer.privateVault, zone: 'research' });
  let finish = null;
  const entry = { label: 'one', undo: () => new Promise((resolve) => (finish = resolve)) };
  Object.assign(state, { undoStack: [entry], redoStack: [] });
  byId.get('btn-undo').onclick();
  await choose('private');
  await wait();
  finish();
  await wait();
  assert.equal(state.undoStack.length + state.redoStack.length, 0, 'nothing of it is in the other vault');
  await choose('research');
  assert.ok(state.redoStack.length === 1 && state.redoStack[0] === entry);

  // The user thinks better of it while the first vault is still saving.
  let go = null;
  workspace.leaveVault = () => new Promise((resolve) => (go = resolve));
  const redoStack = [];
  Object.assign(state, { redoStack, selectedId: 'now' });
  const done = choose('private');
  byId.get('zone-select').value = 'research';
  go();
  await done;
  await wait();
  assert.ok(state.zone === 'research' && state.redoStack === redoStack && state.selectedId === 'now');
});

test('both apps ask for the language settings, each in its own way', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const asked = [];
  const answer = async (url, { body } = {}) => {
    asked.push([url, body]);
    return { ok: true, status: 200, json: async () => ({ records: [], region: {}, privateVault: {} }) };
  };
  const links = [];
  const language = { connect: async (link) => links.push(link) };
  await bootWebApp(indexHtml, answer, { language });
  assert.equal(links.length, 0, 'not before the user is signed in');
  await bootWebApp(indexHtml, answer, { first: answer, language });
  assert.ok(links.length > 0);
  await links[0].call({ region: { clock: '24' } });
  assert.deepEqual(asked.at(-1), ['/api/host/language', '{"region":{"clock":"24"}}']);

  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const tools = [];
  const { win, ctx } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async (name) => {
        tools.push(name);
        return { structuredContent: makeFixtureSnapshot() };
      },
    },
  });
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-language-${i}.js` }).runInContext(ctx),
  );
  win.__tkStudioUpdate(makeFixtureSnapshot());
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(tools.includes('thoughtknot_app_language'));
});

test('another language changes the top bar and the text of the page at once, in both apps', async (t) => {
  t.after(() => useRegion({}));
  const isMarked = (el) => assert.match(el.textContent, /\[.*[áéíóúý].*\]/, el.id);
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const status = { records: [], region: {}, privateVault: { initialised: false, unlocked: false } };
  const answer = async () => ({ ok: true, status: 200, json: async () => status });
  const links = [];
  const { byId } = await bootWebApp(indexHtml, answer, {
    first: answer,
    language: { connect: async (link) => links.push(link) },
  });
  assert.equal(byId.get('btn-auth').textContent, '🚪 Sign Out');
  useRegion({ language: 'en-XA' });
  links[0].redraw();
  for (const id of ['btn-auth', 'btn-vault-lock', 'zone-badge', 'btn-undo', 'btn-redo']) isMarked(byId.get(id));

  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  let settings = null;
  const pane = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async (name) => ({
        structuredContent: name === 'thoughtknot_app_language' ? await settings : makeFixtureSnapshot(),
      }),
      __tkHostApi: async () => status,
    },
  });
  let answerWith;
  settings = new Promise((resolve) => (answerWith = resolve));
  const cancel = makeFakeElement('button');
  cancel.setAttribute('data-say-title', 'cancel');
  cancel.setAttribute('title', 'Cancel');
  const { document: doc } = pane.win;
  const find = doc.querySelectorAll;
  doc.querySelectorAll = (q) => (q === '[data-say-title]' ? [cancel] : find.call(doc, q));
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-words-${i}.js` }).runInContext(pane.ctx),
  );
  pane.win.__tkStudioUpdate({ ...makeFixtureSnapshot(), sqlcipherConnected: false });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.match(pane.byId.get('btnReview').textContent, /Review/);
  answerWith({ region: { language: 'en-XA' }, ai: { on: false, zone: false }, note: '' });
  await new Promise((resolve) => setTimeout(resolve, 10));
  for (const id of ['btnReview', 'btnHistory', 'dbBadge', 'hostAuthBtn', 'settingsVaultMeta', 'status'])
    isMarked(pane.byId.get(id));
  assert.match(cancel.getAttribute('title'), /^\[Çáñçél/);
});

test('a workspace without private notes offers no Private button, and one still to set up has it in Settings, in both apps', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  for (const { isOff, initialised } of [{ isOff: true }, { isOff: false }, { isOff: false, initialised: true }]) {
    const privateVault = { initialised: initialised === true, unlocked: false, isOff };
    const status = { records: [], region: {}, privateVault };
    const answer = async () => ({ ok: true, status: 200, json: async () => status });
    const { byId } = await bootWebApp(indexHtml, answer, { first: answer, language: { connect: async () => {} } });
    assert.equal(byId.get('btn-vault-lock').hidden, !initialised);
    byId.get('zone-select').value = 'private';
    byId.get('zone-select').onchange();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const says = byId.get('status-strip').textContent;
    assert.match(says, isOff ? /has no private notes/ : initialised ? /is locked/ : /not set up yet\. Open Settings/);

    const pane = createFakeBrowserContext(html, {
      bridgeGlobals: {
        __tkStudioCallTool: async () => ({ structuredContent: makeFixtureSnapshot() }),
        __tkHostApi: async () => status,
      },
    });
    extractInlineScripts(html).forEach((src, i) =>
      new vm.Script(src, { filename: `mcp-app-private-${i}.js` }).runInContext(pane.ctx),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(pane.byId.get('hostVaultBtn').hidden, !initialised);
  }
});

test('web/app.js boot path executes cleanly against web/index.html IDs with zero uncaught errors', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId } = await bootWebApp(indexHtml, async () => signedOut);
  const statusText = byId.get('status-strip').textContent;
  assert.match(statusText, /Sign in/i, `Expected sign-in status after unauthenticated boot, got "${statusText}"`);
});

test('the panel of a record saves only what the user changed, says when it was refused, and saves a new one at once', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const snap = makeFixtureSnapshot();
  const goal = {
    id: 'g-1',
    topic: snap.topics[0].id,
    title: 'Ship',
    status: 'active',
    trust_status: 'working',
    rev: 1,
  };
  Object.assign(snap, { goals: [goal] });
  const noFinance = { assets: [], contracts: [], spend_ongoing: [], spend_one_off: [] };
  Object.assign(snap, noFinance);
  snap.missionStores = { ...snap.missionStores, goals: [goal], ...noFinance };
  const saves = [];
  let refusal = null;
  const { win, byId, ctx, flushRaf } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async (name, args) => {
        if (name === 'thoughtknot_app_save') {
          if (refusal) return { isError: true, content: [{ type: 'text', text: refusal }] };
          saves.push(structuredClone(args));
        }
        return { structuredContent: structuredClone(snap) };
      },
    },
  });
  for (const [i, script] of extractInlineScripts(html).entries()) {
    new vm.Script(script, { filename: `mcp-app-wire-${i}.js` }).runInContext(ctx);
  }
  win.__tkStudioUpdate(structuredClone(snap));
  flushRaf();
  const rest = () => new Promise((resolve) => setTimeout(resolve, 20));
  await rest();
  const all = (el) => [el, ...(el.children ?? []).flatMap(all)];
  const find = (from, is) => all(from).find(is);
  const button = (from, words) => find(from, (el) => el.tagName === 'BUTTON' && collectText(el).includes(words));
  const sign = () => find(byId.get('saveSignSlot'), (el) => el.dataset?.k === 'save-sign').dataset.state;
  const panel = byId.get('insBody');
  const box = (key) => find(panel, (el) => el.dataset?.fieldKey === key);
  const type = (key, value) => {
    box(key).value = value;
    box(key).dispatchEvent({ type: 'input' });
  };
  const save = async () => {
    button(panel, 'Save to SQLCipher').click();
    await rest();
  };
  byId.get('lensMission').click();
  find(byId.get('lensStage'), (el) => el.getAttribute?.('aria-label') === 'Inspect goals Ship').click();
  type('title', 'Ship it');
  assert.equal(sign(), 'waiting');

  // Another window changed something else meanwhile. That stays, and only the title is saved.
  Object.assign(goal, { status: 'done', rev: 5 });
  refusal = 'The vault is locked.';
  await save();
  assert.deepEqual([sign(), saves.length, box('title').value], ['failed', 0, 'Ship it']);
  refusal = null;
  await save();
  const [{ collection, record }] = saves;
  assert.deepEqual([collection, record.title, record.status, record.rev], ['goals', 'Ship it', 'done', 6]);
  assert.equal(sign(), 'saved');

  byId.get('lensFinance').click();
  await rest();
  button(byId.get('lensStage'), '+ Asset').click();
  await save();
  assert.deepEqual([saves.length, saves[1]?.collection, sign()], [2, 'assets', 'saved'], 'at the first press');
});

test('browser app: a press near the top edge of a note on the whiteboard keeps it selected (#3906)', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId, state } = await bootWebApp(indexHtml, async () => ({
    ...{ ok: true, status: 200 },
    json: async () => ({ records: [] }),
  }));
  const canvas = byId.get('canvas-wrap');
  const press = (from, to) => {
    canvas.dispatchEvent({ type: 'pointerdown', target: from });
    canvas.dispatchEvent({ type: 'click', target: to });
  };
  const buttons = ['btn-open-note', 'btn-delete-selected'].map((id) => byId.get(id));
  state.items = [{ id: 'n1', name: 'Test', topic: 'garden' }];
  state.selectedId = 'n1';
  press({ id: 'n1' }, canvas);
  assert.equal(state.selectedId, 'n1', 'the press began on the note');
  press(canvas, canvas);
  assert.equal(state.selectedId, null, 'a press on the empty whiteboard lets go');
  // A button that comes and goes can add a row, and then the note moves away from the mouse.
  assert.deepEqual(
    buttons.map((one) => [one.disabled, Boolean(one.hidden)]),
    [
      [true, false],
      [true, false],
    ],
  );
});

test('browser app: a note pressed in Research opens in the note screen, and Back returns there (#3675)', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const answer = async (url) => ({
    ...{ ok: true, status: 200 },
    json: async () => (/\/nodes\/f1$/.test(url) ? { node: { id: 'f1' } } : { records: [] }),
  });
  const { byId, ctx, state, calls, workspace, options } = await bootWebApp(indexHtml, answer);
  const opened = [];
  let ended = 0;
  Object.assign(workspace, {
    focusContainer: (...args) => opened.push(args),
    load: async () => {},
    forgetWay() {},
    // While the notes are still in sight.
    stopDrawing: () => (ended += byId.get('stage2-wrap').hidden ? 0 : 1),
  });
  const research = byId.get('research-wrap');
  Object.assign(byId.get('btn-view-research'), { textContent: '🔬 Research' }).click();
  ended = 0;
  research.scrollTo = ({ top }) => (research.wentTo = top);
  research.scrollTop = 320;
  await calls.openRecord('items', { id: 'f1', name: 'Clay soil' });
  const [[id, , from]] = opened;
  assert.deepEqual([id, state.surface, from.title], ['f1', 'stage2', 'Research']);
  assert.equal(Boolean(state.isRecordPage), false);
  from.run();
  assert.deepEqual([state.surface, research.wentTo], ['research', 320]);
  assert.equal(ended, 1, 'the pen is put away when the notes are left');

  await calls.openRecord('questions', { id: 'q1', question: 'Which tomato?' });
  assert.deepEqual([opened.length, state.isRecordPage, byId.get('btn-record-back').hidden], [1, true, false]);
  assert.match(byId.get('inspector-title').textContent, /Which tomato/);
  byId.get('btn-record-back').click();
  assert.deepEqual([state.surface, state.isRecordPage], ['research', false]);
  calls.showFields('questions', { id: 'q1', question: 'Which tomato?' });
  byId.get('btn-view-review').click();
  assert.deepEqual([state.surface, state.isRecordPage], ['review', false], 'another screen closes the page');

  const late = calls.openRecord('items', { id: 'f1' });
  byId.get('btn-view-canvas').click();
  await late;
  assert.deepEqual([opened.length, state.surface], [1, 'canvas'], 'a slow answer opens nothing over another screen');
  state.items = [{ id: 'f1', name: 'Clay soil', topic: 'garden' }];
  state.selectedId = 'f1';
  byId.get('btn-open-note').click();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual([opened.length, opened[1][0]], [2, 'f1']);

  workspace.getActiveContainerId = () => 'f1';
  const rows = options.host.menu();
  Object.assign(state, { activeTopic: null });
  // The boxes are made as the page opens, so they are not among the ids of the file.
  const inPage = (id, from = byId.get('inspector-body')) =>
    from.id === id ? from : (from.children ?? []).reduce((found, one) => found ?? inPage(id, one), null);
  ctx.document.getElementById = (id) => byId.get(id) ?? inPage(id);
  await rows.find((row) => row.label === 'All fields of this note').run();
  assert.equal(state.isRecordPage, true);
  assert.equal(inPage('ins-name').value, 'Clay soil');
});

test('Antigravity app: a finding opens in the note screen and a question as a page, and neither at the side (#3675)', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const snap = makeFixtureSnapshot();
  const topic = snap.topics[0].id;
  Object.assign(snap, {
    runtime: { version: '1.0.0' },
    items: [{ id: 'f1', topic, name: 'Clay soil', trust_status: 'not checked', rev: 1 }],
    questions: [{ id: 'q1', topic, question: 'Which tomato?', rev: 1 }],
  });
  const { win, byId, ctx, flushRaf } = createFakeBrowserContext(html, {
    bridgeGlobals: { __tkStudioCallTool: async () => ({ structuredContent: structuredClone(snap) }) },
  });
  for (const [i, script] of extractInlineScripts(html).entries()) {
    new vm.Script(script, { filename: `mcp-app-front-${i}.js` }).runInContext(ctx);
  }
  const opened = [];
  let made = null;
  let forgot = 0;
  win.__TK_STAGE2_WORKSPACE__ = {
    createStage2Workspace: (given) => ({
      ...((made = given), { getActiveContainerId: () => 'f1', forgetWay: () => (forgot += 1) }),
      api: async () => ({ node: { id: 'f1' } }),
      load: async () => {},
      focusContainer: (...args) => opened.push(args),
    }),
  };
  win.__tkStudioUpdate(structuredClone(snap));
  flushRaf();
  byId.get('lensResearch').click();
  const all = (el) => [el, ...(el.children ?? []).flatMap(all)];
  const press = (label) =>
    all(byId.get('lensStage'))
      .find((el) => el.getAttribute?.('aria-label') === label)
      .click();
  press('Inspect finding Clay soil');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual([opened[0][0], opened[0][2].title, byId.get('drawer').hidden], ['f1', 'Research', true]);
  // Its fields lie over the screen, and Back returns to the note as it was, with the same way out.
  await made.host.menu().find((row) => row.label === 'All fields of this note').run(); // prettier-ignore
  assert.equal(byId.get('drawer').hidden, false);
  byId.get('btnCloseDrawer').click();
  assert.deepEqual([byId.get('notesOverlayDialog').open, opened.length, forgot], [true, 1, 0]);
  byId.get('notesOverlayDialog').close();
  win.__TK_OPEN_NOTES_OVERLAY__();
  assert.equal(forgot, 1, 'opened by its button, the notes have no screen to go back to');
  byId.get('notesOverlayDialog').close();

  press('Inspect question Which tomato?');
  assert.equal(byId.get('drawer').hidden, false);
  assert.match(byId.get('insHead').textContent, /Which tomato/);
  byId.get('lensDashboard').click();
  assert.equal(byId.get('drawer').hidden, true, 'another screen closes the page');
  const [first] = all(byId.get('lensStage')).find((el) => el.className === 'mm-dash-grid').children;
  assert.match(collectText(first), /Latest notes/, 'the notes come first on the Dashboard (#3754)');

  byId.get('lensResearch').click();
  const before = opened.length;
  press('Inspect finding Clay soil');
  byId.get('lensDashboard').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(opened.length, before, 'a slow answer opens nothing over another screen');
});

test('the browser app opens on Notes, and does not count the notes of one screen as all of them', async () => {
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const asked = [];
  const answer = async (url) => {
    asked.push(url);
    return { ok: true, status: 200, json: async () => ({ records: [], privateVault: {} }) };
  };
  const { byId, state } = await bootWebApp(indexHtml, answer, {
    first: answer,
    language: { connect: async () => {} },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(state.surface, 'stage2');
  assert.deepEqual([byId.get('stage2-wrap').hidden, byId.get('canvas-wrap').hidden], [false, true]);
  assert.doesNotMatch(byId.get('status-strip').textContent, /0 notes/);
  assert.ok(!asked.some((url) => url.includes('/collections/watchers')), 'there is no such list to ask for');
});

test('in the Antigravity app, signing in while something is saved changes the sign-in button too', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  let isSignedIn = false;
  const pane = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async () => ({ structuredContent: makeFixtureSnapshot() }),
      __tkHostApi: async () => {
        if (!isSignedIn) throw new Error('Sign in first.');
        return { privateVault: { initialised: false, unlocked: false } };
      },
    },
  });
  const heard = {};
  pane.win.addEventListener = (type, fn) => void (heard[type] ??= []).push(fn);
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-sign-in-${i}.js` }).runInContext(pane.ctx),
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(pane.byId.get('hostAuthBtn').textContent, /Sign In/);
  isSignedIn = true;
  heard['tk-signed-in'].forEach((fn) => fn());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(pane.byId.get('hostAuthBtn').textContent, /Sign Out/);
});

test('in the Antigravity app, signing out lets go of the open note, and the next sign-in reads the notes again', async () => {
  let isBusy = true;
  let isHalfTyped = true;
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const pane = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async () => ({ structuredContent: makeFixtureSnapshot() }),
      __tkHostApi: async (url) => {
        if (url === '/api/auth/logout' && isBusy)
          throw Object.assign(new Error('The server is busy.'), { code: 'aborted' });
        return { privateVault: { initialised: false, unlocked: false } };
      },
    },
  });
  const did = [];
  const heard = {};
  pane.win.addEventListener = (type, fn) => void (heard[type] ??= []).push(fn);
  const mark = (name, out) => async () => (did.push(name), out);
  const host = {
    loadNotes: mark('read'),
    getCachedNodes: () => [],
    getNotes: () => ({
      unsavedIn: (base, part) => (isHalfTyped && base === '/api/core/private/' && part === 'toDoDrafts' ? ['Dig'] : []),
      leaveVault: mark('leave'),
      enterVault: mark('empty'),
    }),
    closeNotesOverlay: mark('close'),
  };
  const all = new Proxy(host, { get: (of, name) => of[name] ?? (() => undefined) });
  const stub = { createUnifiedStage2Host: () => all, createMcpCoreApi: () => async () => ({}) };
  // The real one is loaded by a script of the page, which can't replace this one.
  Object.defineProperty(pane.win, '__TK_MCP_STAGE2_HOST__', { get: () => stub, set() {} });
  extractInlineScripts(html).forEach((src, i) =>
    new vm.Script(src, { filename: `mcp-app-sign-out-${i}.js` }).runInContext(pane.ctx),
  );
  const rest = () => new Promise((resolve) => setTimeout(resolve, 10));
  await rest();
  pane.byId.get('lensResearch').click();
  await rest();
  assert.deepEqual(did, ['read']);
  await pane.byId.get('hostAuthBtn').onclick();
  assert.deepEqual(did, ['read'], 'a to-do that was typed and not added is asked about first');
  isHalfTyped = false;
  await pane.byId.get('hostAuthBtn').onclick();
  assert.deepEqual(did.splice(1), ['leave'], 'still signed in, so the notes stay');
  assert.match(pane.byId.get('hostAuthBtn').textContent, /Sign Out/);
  assert.match(pane.byId.get('status').textContent, /The server is busy/);
  isBusy = false;
  await pane.byId.get('hostAuthBtn').onclick();
  await rest();
  assert.deepEqual(did, ['read', 'leave', 'close', 'empty'], 'nothing is read while nobody is signed in');
  heard['tk-signed-in'].forEach((fn) => fn());
  await rest();
  assert.deepEqual(did.slice(4), ['read']);
});

test('a new note on the whiteboard is stored, named, undone at once, and kept when the server did not get it', async () => {
  const puts = [];
  let isDown = false;
  const respond = async (url, init = {}) => {
    const { method = 'GET' } = init;
    if (method === 'PUT' && String(url).includes('/items')) {
      if (isDown) throw new Error('no answer');
      puts.push(JSON.parse(init.body));
    }
    return { ok: true, status: 200, json: async () => ({ records: [], zones: [], items: [] }) };
  };
  const html = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId, state, calls } = await bootWebApp(html, respond);
  Object.assign(state, { authenticated: true, items: [], activeTopic: 'made-up' });

  await calls.createNoteAt(100, 100);
  assert.equal(state.items.length, 1);
  const type = async (words) => {
    const { names } = calls.newCards;
    const rec = names.of();
    const title = makeFakeElement();
    names.place(rec.id, title);
    title.children[0].value = words;
    names.end();
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  await type('Made-up plan');
  assert.equal(state.items[0].name, 'Made-up plan');
  assert.equal(puts.at(-1).name, 'Made-up plan');
  assert.equal(state.undoStack.length, 1, 'the note and its name are one step');
  assert.equal(calls.newCards.isBusy(), false);

  isDown = true;
  await calls.createNoteAt(400, 400);
  await type('Typed offline');
  assert.equal(state.items.length, 1, 'what is not stored is not among the notes');
  assert.equal(calls.newCards.addTo(state.items)[1].name, 'Typed offline', 'and it stays on the whiteboard');
  assert.match(byId.get('status-strip').textContent, /"Typed offline" was not saved/);
  assert.equal(calls.newCards.isBusy(), true, 'closing the page asks first');

  isDown = false;
  await calls.newCards.sendAgain();
  assert.equal(state.items[1].name, 'Typed offline');
  assert.equal(calls.newCards.isBusy(), false);
});

test('the whiteboard takes several changes at once, keeps the names, and says why it stopped (#3938)', async () => {
  const kept = new Map();
  let refused = null;
  const respond = async (url, { method = 'GET', body } = {}) => {
    const id = String(url).split('/').at(-1).split('?')[0];
    if (method === 'DELETE' && id === refused) throw new Error('no answer');
    if (method === 'DELETE') kept.delete(id);
    if (method === 'PUT') kept.set(id, JSON.parse(body));
    const records = String(url).includes('/items') ? [...kept.values()] : [];
    return { ok: true, status: 200, json: async () => ({ records, zones: [], items: [] }) };
  };
  const html = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId, state, calls, undo } = await bootWebApp(html, respond);
  Object.assign(state, { authenticated: true, items: [], activeTopic: 'made-up' });
  for (const name of ['One', 'Two', 'Three']) {
    await calls.createNoteAt(100, 100);
    const { names } = calls.newCards;
    const title = makeFakeElement();
    names.place(names.of().id, title);
    title.children[0].value = name;
    names.end();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const labels = (kind) => Array.from(undo.stacks()[kind], (one) => one.label);
  const named = () => [...kept.values()].map((one) => one.name);
  assert.deepEqual(labels('undo'), ['Create note "One"', 'Create note "Two"', 'Create note "Three"']);
  await undo.take('undo', 2);
  assert.deepEqual(named(), ['One']);
  assert.match(byId.get('status-strip').textContent, /Undid 2 changes\./);
  assert.deepEqual(labels('redo'), ['Create note "Three"', 'Create note "Two"']);
  await undo.take('redo', 2);
  assert.deepEqual(named(), ['One', 'Two', 'Three']);
  refused = [...kept.keys()][1];
  await undo.take('undo', 3);
  assert.deepEqual(named(), ['One', 'Two']);
  assert.match(byId.get('status-strip').textContent, /Undid 1 change\. It stopped at: Create note "Two"\. .*no answer/);
  assert.deepEqual(labels('undo'), ['Create note "One"', 'Create note "Two"'], 'what failed can be tried again');
  refused = null;
  await undo.take('undo', 2);
  assert.deepEqual(named(), []);
  await undo.take('redo', 3);
  assert.deepEqual(named(), ['One', 'Two', 'Three']);
});

test('the whiteboard takes several changes of one record, and never saves over someone else (#3938)', async () => {
  const fault = { code: 'aborted', error: 'Stale save' };
  let kept = { id: 'r1', label: 'feeds', from: 'a', to: 'b', rev: 1 };
  let whileSaving = null;
  const respond = async (url, { method = 'GET', body } = {}) => {
    const isLink = String(url).includes('/relations');
    if (method === 'PUT' && isLink) {
      const sent = JSON.parse(body);
      if (sent.rev <= kept.rev) return { ok: false, status: 409, json: async () => fault };
      kept = sent;
      whileSaving?.();
    }
    return { ok: true, status: 200, json: async () => ({ records: isLink ? [kept] : [], zones: [], items: [] }) };
  };
  const html = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const { byId, state, calls, undo } = await bootWebApp(html, respond);
  Object.assign(state, { authenticated: true, activeTopic: 'made-up' });
  const said = () => byId.get('status-strip').textContent;
  const left = () => [state.undoStack.length, state.redoStack.length];
  for (let i = 0; i < 3; i += 1) await calls.reverseConnector(kept);
  assert.deepEqual([kept.from, kept.rev], ['b', 4]);
  await undo.take('undo', 3);
  assert.match(said(), /^Undid 3 changes\.$/);
  assert.deepEqual([kept.from, kept.rev, ...left()], ['a', 7, 0, 3]);
  await undo.take('redo', 2);
  assert.deepEqual([kept.from, kept.rev, ...left()], ['a', 9, 2, 1]);

  // Someone else changes it, and then this page does. Only its own newest change can be taken back.
  kept = { ...kept, label: 'theirs', rev: kept.rev + 1 };
  await calls.reverseConnector(kept);
  await undo.take('undo', 3);
  assert.deepEqual([kept.from, kept.label], ['a', 'theirs']);
  assert.match(said(), /^Undid 1 change\. It stopped at: .*changed somewhere else/);
  assert.equal(state.undoStack.length, 1, 'the one that can never be taken is not in the way');

  // The user goes to the other vault during the first of two. No name of this one is shown there.
  state.undoStack = [];
  await calls.reverseConnector(kept);
  await calls.reverseConnector(kept);
  whileSaving = () => (state.undoStack = []);
  await undo.take('undo', 2);
  assert.match(said(), /^Undid 1 change\.$/);
});

test('Antigravity app: finance that was left out says so, and does not look empty (#3584)', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const snap = { ...makeFixtureSnapshot(), isFinanceLeftOut: true };
  const { win, byId, ctx, flushRaf } = createFakeBrowserContext(html, {
    bridgeGlobals: { __tkStudioCallTool: async () => ({ structuredContent: structuredClone(snap) }) },
  });
  for (const [i, script] of extractInlineScripts(html).entries()) {
    new vm.Script(script, { filename: `mcp-app-money-${i}.js` }).runInContext(ctx);
  }
  win.__tkStudioUpdate(structuredClone(snap));
  flushRaf();
  byId.get('lensFinance').click();
  const words = collectText(byId.get('lensStage'));
  assert.match(words, /Finance isn't included here/);
  assert.doesNotMatch(words, /Add your first spend line|\+ Asset/);
});

test('Strategy Horizon Objectives shelf picks prerequisites, promotes idempotently without duplicates, and clears on sign-out (#4000)', async () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const base = makeFixtureSnapshot();
  const outcomes = [{ id: 'm-1', code: 'M1', title: 'Primary Milestone', status: 'done', rev: 1, etag: 'rev:1' }];
  const objectives = [
    {
      id: 'obj-trip',
      topic: 'workspace-main',
      title: 'Post-Milestone Break',
      summary: 'Secret horizon summary that must vanish on sign-out.',
      status: 'waiting',
      depends_on: ['M1'],
      rev: 1,
      etag: 'rev:1',
    },
  ];
  let failObjectiveSaveOnce = true;
  const savedCalls = [];
  const makeSnap = () => ({
    ...base,
    outcomes: structuredClone(outcomes),
    objectives: structuredClone(objectives),
    missionStores: {
      ...base.missionStores,
      outcomes: structuredClone(outcomes),
      objectives: structuredClone(objectives),
    },
  });

  const { win, byId, ctx, flushRaf } = createFakeBrowserContext(html, {
    bridgeGlobals: {
      __tkStudioCallTool: async (name, args) => {
        if (name === 'thoughtknot_app_save') {
          savedCalls.push({ collection: args.collection, record: structuredClone(args.record) });
          if (args.collection === 'outcomes') {
            outcomes.push({ ...args.record, etag: 'rev:1' });
          } else if (args.collection === 'objectives') {
            if (failObjectiveSaveOnce) {
              failObjectiveSaveOnce = false;
              return { isError: true, content: [{ type: 'text', text: 'Conflict: stale objective etag' }] };
            }
            const idx = objectives.findIndex((o) => o.id === args.record.id);
            if (idx >= 0) objectives[idx] = { ...args.record, rev: 2, etag: 'rev:2' };
            else objectives.push({ ...args.record, rev: 1, etag: 'rev:1' });
          }
        }
        return { structuredContent: makeSnap() };
      },
      __tkHostApi: async (url) => {
        if (url === '/api/auth/logout') return { ok: true };
        return { authenticated: true, privateVault: { initialised: false, unlocked: false }, pendingConfirms: 0 };
      },
    },
  });
  for (const [i, script] of extractInlineScripts(html).entries()) {
    new vm.Script(script, { filename: `mcp-app-obj-${i}.js` }).runInContext(ctx);
  }
  const rest = () => new Promise((resolve) => setTimeout(resolve, 10));
  await rest();
  win.__tkStudioUpdate(makeSnap());
  flushRaf();

  byId.get('lensMission').click();
  const stage = byId.get('lensStage');
  assert.match(collectText(stage), /Horizon Objectives/);
  assert.match(collectText(stage), /Post-Milestone Break/);

  // Picker test: unpicking a prerequisite that was stored as mission code `'M1'` removes `'M1'` cleanly (no ghost token),
  // and picking it again links canonical ID `'m-1'`.
  failObjectiveSaveOnce = false;
  const findPickerBtn = () =>
    stage.querySelectorAll('button').find((b) => collectText(b).includes('M1 · Primary Milestone'));
  const unpickBtn = findPickerBtn();
  assert.ok(unpickBtn, 'Expected M1 prerequisite toggle button in Horizon shelf');
  await unpickBtn.onclick();
  await rest();
  assert.deepEqual([...objectives[0].depends_on], [], 'Unpicking code-based prerequisite must empty depends_on');
  const repickBtn = findPickerBtn();
  assert.ok(repickBtn, 'Expected M1 prerequisite toggle button after unpicking');
  await repickBtn.onclick();
  await rest();
  assert.deepEqual([...objectives[0].depends_on], ['m-1'], 'Re-picking prerequisite stores canonical record ID');
  failObjectiveSaveOnce = true;

  // 1st click on Promote: outcome saves, objective save fails once -> surfaces error in status, outcome created once.
  const findPromoteBtn = () =>
    stage.querySelectorAll('button').find((b) => collectText(b).includes('Promote to Mission'));
  const btn1 = findPromoteBtn();
  assert.ok(btn1, 'Expected Promote to Mission button on Strategy');
  await btn1.onclick();
  await rest();
  assert.match(byId.get('status').textContent, /Conflict: stale objective etag/);
  assert.equal(outcomes.filter((o) => o.id === 'outcome-trip').length, 1);

  // 2nd click (retry): skips duplicate outcome creation, updates objective cleanly without computed display keys!
  const btn2 = findPromoteBtn();
  assert.ok(btn2, 'Objective remains promotable after transient failure');
  await btn2.onclick();
  await rest();
  assert.equal(
    savedCalls.filter((c) => c.collection === 'outcomes').length,
    1,
    'Retry must not save duplicate outcomes records',
  );
  const objSave = savedCalls.findLast((c) => c.collection === 'objectives');
  assert.equal('prerequisites' in objSave.record, false, 'Saved objective must not include display prerequisites');
  assert.equal(objSave.record.status, 'promoted');
  assert.equal(objSave.record.promoted_outcome_id, 'outcome-trip');

  // Sign-out must clear state.objectives even when missionStores is reset!
  await byId.get('hostAuthBtn').onclick();
  await rest();
  flushRaf();
  assert.doesNotMatch(collectText(stage), /Post-Milestone Break|Secret horizon summary/);
});
