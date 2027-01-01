import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import '../web/known-names.js';
import { buildMcpAppHtml, readKeychainSecret } from '../src/mcp-html.mjs';
import {
  BUILTIN_VIEWS,
  getContextModes,
  getLensLabels,
  getViewDef,
  listViews,
  registerView,
} from '../src/view-registry.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');
const WEB_DIR = path.resolve(THIS_DIR, '..', 'web');

const EXPECTED_VIEW_IDS = [
  'dashboard',
  'mission',
  'plan',
  'finance',
  'governance',
  'research',
  'references',
  'watchers',
  'publisher',
];

function makeFakeDoc() {
  const mkNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      children: [],
      parentNode: null,
      style: {},
      hidden: false,
      textContent: '',
      className: '',
      value: '',
      type: '',
      open: false,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (name, force) => {
          const on = force === undefined ? !classes.has(name) : Boolean(force);
          if (on) classes.add(name);
          else classes.delete(name);
          return on;
        },
        contains: (name) => classes.has(name),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      appendChild: (child) => {
        if (child) {
          child.parentNode = node;
          node.children.push(child);
        }
        return child;
      },
      append: (...items) => items.forEach((it) => node.appendChild(it)),
      prepend: (child) => {
        if (child) {
          child.parentNode = node;
          node.children.unshift(child);
        }
      },
      addEventListener: (type, fn) => {
        const list = listeners.get(type) || [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatch: (type, ev = {}) => {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }),
      setPointerCapture: () => {},
      querySelector: () => null,
    };
    return node;
  };
  return {
    createElement: (tag) => mkNode(tag),
    createElementNS: (_ns, tag) => mkNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

test('BUILTIN_VIEWS defines all 9 top-level views with expected metadata', () => {
  assert.equal(BUILTIN_VIEWS.length, 9);
  assert.deepEqual(
    BUILTIN_VIEWS.map((v) => v.id),
    EXPECTED_VIEW_IDS,
  );
  for (const v of BUILTIN_VIEWS) {
    assert.ok(v.buttonId && v.label && v.icon, `view ${v.id} missing display metadata`);
    assert.equal(typeof v.researchScoped, 'boolean');
    assert.equal(typeof v.publishable, 'boolean');
    assert.equal(typeof v.supportsNotes, 'boolean');
    assert.ok(Array.isArray(v.stores));
    assert.ok(['workspace', 'research', 'system'].includes(v.group));
  }
  assert.equal(getViewDef('research')?.researchScoped, true);
  assert.equal(getViewDef('dashboard')?.researchScoped, false);
  assert.equal(getViewDef('publisher')?.supportsNotes, false);
  assert.equal(getViewDef('publisher')?.title, 'Publish current mode in context');
  assert.deepEqual(getViewDef('watchers')?.stores, ['recipes', 'items', 'sources', 'risks']);
  assert.equal(getViewDef('missing'), null);
  assert.equal(listViews({ researchScoped: true }).length, 1);
  assert.equal(listViews({ publishable: true }).length, 6);
});

test('registerView dynamically updates listViews, getContextModes, and getLensLabels', () => {
  const beforeCount = listViews().length;
  assert.throws(() => registerView({ id: 'Bad Id', label: 'X', icon: '!' }), TypeError);
  assert.throws(() => registerView({ id: 'valid', group: 'nope' }), TypeError);

  const custom = registerView({
    id: 'synthesis',
    label: 'Synthesis',
    icon: '🧩',
    researchScoped: true,
    publishable: true,
    supportsNotes: true,
    stores: ['items', 'sources'],
    group: 'research',
  });
  assert.equal(custom.buttonId, 'lensSynthesis');
  assert.equal(listViews().length, beforeCount + 1);
  assert.equal(getViewDef('synthesis')?.label, 'Synthesis');
  assert.ok(getContextModes().some(([id, lbl]) => id === 'synthesis' && lbl === '🧩 Synthesis'));
  assert.equal(getLensLabels().synthesis, 'Synthesis');
  assert.equal(getLensLabels().review, 'Review');
  assert.equal(getLensLabels().history, 'History');
});

test('buildMcpAppHtml inlines window.__TK_VIEW_REGISTRY__ and executes cleanly in VM', () => {
  const html = buildMcpAppHtml();
  assert.equal(html.includes('{{VIEW_REGISTRY_JS}}'), false, 'placeholder must be replaced');
  assert.ok(html.includes('window.__TK_VIEW_REGISTRY__'), 'must inline __TK_VIEW_REGISTRY__');
  assert.ok(
    html.indexOf('window.__TK_VIEW_REGISTRY__') < html.indexOf('const VIEW_REG = window.__TK_VIEW_REGISTRY__'),
    'view registry must be inlined before mcp-app.js',
  );

  const start = html.indexOf('<script>\n    (function () {\n// Declarative View Registry');
  assert.ok(start >= 0, 'inlined view-registry script block must be present');
  const scriptEnd = html.indexOf('</script>', start);
  const scriptSrc = html.slice(html.indexOf('>', start) + 1, scriptEnd);
  const sandbox = { window: {} };
  vm.runInNewContext(scriptSrc, sandbox);
  const reg = sandbox.window.__TK_VIEW_REGISTRY__;
  assert.ok(reg);
  assert.equal(reg.BUILTIN_VIEWS.length, 9);
  assert.equal(reg.listViews().length, 9);
  reg.registerView({
    id: 'briefings',
    label: 'Briefings',
    icon: '🗂',
    publishable: true,
    group: 'workspace',
  });
  assert.equal(reg.listViews().length, 10);
  assert.ok(reg.getContextModes().some(([id]) => id === 'briefings'));
  assert.equal(reg.getLensLabels().briefings, 'Briefings');
});

test('buildMcpAppHtml caches HTML, invalidates on bridge/mtime change, and omits empty bridge script tag', () => {
  const emptyA = buildMcpAppHtml({ mcpBridgeJs: '' });
  const emptyB = buildMcpAppHtml({ mcpBridgeJs: '   \n  ' });
  assert.equal(emptyA, emptyB, 'repeated empty-bridge calls must return cached HTML');
  assert.equal(/<script>\s*<\/script>/.test(emptyA), false, 'empty bridge <script></script> must be omitted');

  const withBridge1 = buildMcpAppHtml({ mcpBridgeJs: 'window.__TEST_BRIDGE__ = 1;' });
  const withBridge2 = buildMcpAppHtml({ mcpBridgeJs: 'window.__TEST_BRIDGE__ = 2;' });
  assert.notEqual(withBridge1, emptyA);
  assert.notEqual(withBridge1, withBridge2);
  assert.ok(withBridge1.includes('window.__TEST_BRIDGE__ = 1;'));
  assert.ok(withBridge2.includes('window.__TEST_BRIDGE__ = 2;'));
  assert.equal(buildMcpAppHtml({ mcpBridgeJs: 'window.__TEST_BRIDGE__ = 1;' }), withBridge1);

  const tmpWeb = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-html-cache-'));
  try {
    fs.copyFileSync(path.join(WEB_DIR, 'mcp-shell.html'), path.join(tmpWeb, 'mcp-shell.html'));
    fs.mkdirSync(path.join(tmpWeb, 'fonts'), { recursive: true });
    fs.writeFileSync(path.join(tmpWeb, 'fonts', 'ArbuxSans-Variable.woff2'), Buffer.from('font-v1'));
    fs.writeFileSync(path.join(tmpWeb, 'mm-chrome.js'), '// v1\n');
    const first = buildMcpAppHtml({ webDir: tmpWeb });
    assert.ok(first.includes('// v1'));
    assert.ok(first.includes(Buffer.from('font-v1').toString('base64')));
    const cached = buildMcpAppHtml({ webDir: tmpWeb });
    assert.equal(cached, first);

    const fp = path.join(tmpWeb, 'mm-chrome.js');
    fs.writeFileSync(fp, '// v2 hot reload\n');
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(fp, future, future);
    const reloaded = buildMcpAppHtml({ webDir: tmpWeb });
    assert.notEqual(reloaded, first);
    assert.ok(reloaded.includes('// v2 hot reload'));

    // A file that is reached only by an import is watched too, with no list to add it to
    fs.writeFileSync(
      path.join(tmpWeb, 'ink-anywhere.js'),
      "import { n } from './deep-part.js';\nexport const m = n;\n",
    );
    fs.writeFileSync(path.join(tmpWeb, 'deep-part.js'), "export const n = 'part one';\n");
    assert.ok(buildMcpAppHtml({ webDir: tmpWeb }).includes('part one'));
    fs.writeFileSync(path.join(tmpWeb, 'deep-part.js'), "export const n = 'part two, changed';\n");
    assert.ok(buildMcpAppHtml({ webDir: tmpWeb }).includes('part two, changed'));

    // Changing a font file invalidates _fontCssCache immediately via mtime/size key
    const fontPath = path.join(tmpWeb, 'fonts', 'ArbuxSans-Variable.woff2');
    fs.writeFileSync(fontPath, Buffer.from('font-v2-updated'));
    fs.utimesSync(fontPath, future, future);
    const reloadedFont = buildMcpAppHtml({ webDir: tmpWeb });
    assert.ok(reloadedFont.includes(Buffer.from('font-v2-updated').toString('base64')));
    assert.equal(reloadedFont.includes(Buffer.from('font-v1').toString('base64')), false);
  } finally {
    fs.rmSync(tmpWeb, { recursive: true, force: true });
  }

  // Invalid Keychain identifiers return '' without executing security CLI
  assert.equal(readKeychainSecret('not-thoughtknot', 'master-key'), '');
  assert.equal(readKeychainSecret('thoughtknot\n-w', 'master-key'), '');
  assert.equal(readKeychainSecret('thoughtknot-ok', 'bad account;id'), '');
});

test('mm-stage6 and floating-note-composer derive views dynamically from __TK_VIEW_REGISTRY__', () => {
  const doc = makeFakeDoc();
  const win = {
    __TK_WORDS__: globalThis.__TK_WORDS__,
    __TK_VIEW_REGISTRY__: {
      getContextModes: () => [
        ['custom', '🧪 Custom Mode'],
        ['all', '🌐 Full Mission'],
      ],
      getLensLabels: () => ({
        custom: 'Custom Lens',
        review: 'Review',
      }),
    },
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    globalThis: { window: win, document: doc },
    Math,
    Date,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    Set,
    Map,
    decodeURIComponent,
  });
  vm.runInContext(fs.readFileSync(path.join(WEB_DIR, 'mm-stage6.js'), 'utf8'), ctx);
  const card = win.__TK_STAGE6__.renderPublishControlsCard({
    publishContext: 'custom',
    backLens: 'custom',
  });
  const flattenText = (n) => [n.textContent || '', ...(n.children || []).map(flattenText)].join(' ');
  assert.ok(flattenText(card).includes('🧪 Custom Mode'), 'mm-stage6 must use registry getContextModes()');

  vm.runInContext(fs.readFileSync(path.join(WEB_DIR, 'floating-note-composer.js'), 'utf8'), ctx);
  const noteCtx = win.__TK_FLOATING_NOTE__.resolveNoteContext({
    lens: 'custom',
    activeTopic: 'workspace-main',
    topics: [{ id: 'workspace-main', name: 'General' }],
  });
  assert.equal(noteCtx.label, 'Custom Lens', 'floating-note-composer must use registry getLensLabels()');
});

test('globalInkOverlay divides pointer coords by active UI zoom', () => {
  const doc = makeFakeDoc();
  const overlay = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  let activeZoom = 1.5;
  const win = {
    ...PAGE_WORDS,
    __TK_UI_PREFS__: {
      getPrefs: () => ({ uiZoom: activeZoom }),
    },
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    globalThis: { window: win, document: doc },
    Math,
    Date,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    Set,
    Map,
  });
  vm.runInContext(fs.readFileSync(path.join(WEB_DIR, 'mcp-stage2-host.js'), 'utf8'), ctx);

  const host = win.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
    doc,
    callTool: async () => ({ structuredContent: { ok: true, data: {} } }),
    getLens: () => 'dashboard',
    getTopic: () => 'workspace-main',
    setStatus: () => {},
    els: {
      globalInkOverlay: overlay,
      globalInkBar: doc.createElement('div'),
      btnGlobalInk: doc.createElement('button'),
    },
  });

  host.toggleGlobalInk(true);
  overlay.dispatch('pointerdown', {
    clientX: 250,
    clientY: 200,
    pointerId: 1,
    preventDefault: () => {},
    stopPropagation: () => {},
  });
  overlay.dispatch('pointermove', { clientX: 400, clientY: 350 });

  const preview = overlay.children.find((c) => c.getAttribute('stroke-dasharray') === '4 3');
  assert.ok(preview, 'live stroke preview path must be rendered');
  assert.equal(preview.getAttribute('d'), 'M100,100 L200,200', 'coords must be divided by zoom 1.5');
});

test('mcp-app.js and chrome perf/cleanup guards stay intact', () => {
  const mcpApp = fs.readFileSync(path.join(WEB_DIR, 'mcp-app.js'), 'utf8');
  const stage6 = fs.readFileSync(path.join(WEB_DIR, 'mm-stage6.js'), 'utf8');
  const composer = fs.readFileSync(path.join(WEB_DIR, 'floating-note-composer.js'), 'utf8');
  const chrome = fs.readFileSync(path.join(WEB_DIR, 'mm-chrome.js'), 'utf8');
  const stage2Host = fs.readFileSync(path.join(WEB_DIR, 'mcp-stage2-host.js'), 'utf8');
  const viewReg = fs.readFileSync(path.join(SRC_DIR, 'view-registry.mjs'), 'utf8');
  const mcpHtml = fs.readFileSync(path.join(SRC_DIR, 'mcp-html.mjs'), 'utf8');

  // Performance & registry wiring checks
  assert.ok(mcpApp.includes('function renderLiveStroke()'), 'renderLiveStroke helper must exist');
  const moveStart = mcpApp.indexOf('el.ink.onpointermove');
  const moveEnd = mcpApp.indexOf('el.ink.onpointerup', moveStart);
  const moveBlock = mcpApp.slice(moveStart, moveEnd);
  assert.ok(moveBlock.includes('renderLiveStroke()'), 'pointermove must use renderLiveStroke()');
  assert.equal(moveBlock.includes('renderCanvas()'), false, 'pointermove must not rebuild full canvas');
  assert.equal(mcpApp.includes('themeSelect'), false, 'dead #themeSelect references must be removed');
  assert.ok(mcpApp.includes('window.__TK_VIEW_REGISTRY__'), 'mcp-app.js must wire __TK_VIEW_REGISTRY__');
  assert.ok(mcpApp.includes('window.__TK_REFRESH_FILTER__'), 'renderAll must refresh floating filter');
  assert.ok(chrome.includes('window.__TK_REFRESH_FILTER__'), 'mm-chrome.js must expose __TK_REFRESH_FILTER__');
  assert.ok(stage2Host.includes('window.__TK_UI_PREFS__?.getPrefs?.().uiZoom'), 'stage2-host must read uiZoom');

  // Line caps & safety guards
  assert.ok(viewReg.trimEnd().split('\n').length <= 260, 'view-registry.mjs must be <= 260 lines');
  assert.ok(mcpHtml.trimEnd().split('\n').length <= 385, 'mcp-html.mjs must be <= 385 lines');

  for (const [name, src] of [
    ['view-registry.mjs', viewReg],
    ['mcp-html.mjs', mcpHtml],
    ['mcp-app.js', mcpApp],
    ['mm-stage6.js', stage6],
    ['floating-note-composer.js', composer],
    ['mm-chrome.js', chrome],
    ['mcp-stage2-host.js', stage2Host],
  ]) {
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(src), false, `${name} uses unsafe sink`);
  }
  assert.equal(/\bStudio\b/.test(viewReg), false, 'view-registry.mjs must not contain Studio copy');
  assert.equal(/\bStudio\b/.test(composer), false, 'floating-note-composer.js must not contain Studio copy');
});
