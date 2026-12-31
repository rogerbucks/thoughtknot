// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import {
  STAGE2_CSS_FILES,
  STAGE2_JS_ENTRIES,
  buildStage2CssBundle,
  buildStage2JsBundle,
  stage2JsModules,
} from '../src/mcp-stage2-bundle.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const WEB_DIR = path.resolve(new URL('../web', import.meta.url).pathname);
const SRC_DIR = path.resolve(new URL('../src', import.meta.url).pathname);

function makeFakeDoc() {
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      type: '',
      hidden: false,
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        return el.attrs[k] ?? null;
      },
      removeAttribute(k) {
        delete el.attrs[k];
      },
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      prepend(child) {
        child.parentNode = el;
        el.children.unshift(child);
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll() {
        return [];
      },
      querySelector() {
        return null;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    };
    el.classList = {
      add: (...names) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        for (const n of names) if (n) s.add(n);
        el.className = [...s].join(' ');
      },
      remove: (...names) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        for (const n of names) s.delete(n);
        el.className = [...s].join(' ');
      },
      contains: (name) => (el.className || '').split(/\s+/).includes(name),
      toggle: (name, force) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        const next = typeof force === 'boolean' ? force : !s.has(name);
        if (next) s.add(name);
        else s.delete(name);
        el.className = [...s].join(' ');
        return next;
      },
    };
    return el;
  }
  return {
    activeElement: null,
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), parentNode: null }),
    addEventListener() {},
    removeEventListener() {},
  };
}

function dispatchHttp(server, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'localhost:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      res.headers = { ...res.headers, ...hdrs };
      return res;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
    };
    server.emit('request', req, res);
  });
}

test('Stage 2–4 inline bundler produces valid JS/CSS and instantiates workspace + ink controller', () => {
  const css = buildStage2CssBundle(WEB_DIR);
  for (const file of STAGE2_CSS_FILES) assert.ok(css.includes(`/* ${file} */`), `missing CSS ${file}`);
  assert.ok(css.includes('.tk-stage2-bar'));
  assert.ok(css.includes('.tk-focus-ribbon'));
  assert.ok(css.includes('.tk-mm-unified'));

  const bundle = buildStage2JsBundle(WEB_DIR);
  const hostJs = fs.readFileSync(path.join(WEB_DIR, 'mcp-stage2-host.js'), 'utf8');
  assert.ok(stage2JsModules(WEB_DIR).length >= 20);

  const fakeDoc = makeFakeDoc();
  const win = { addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({
    window: win,
    globalThis: { window: win, document: fakeDoc },
    document: fakeDoc,
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    Map,
    Set,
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
  });
  new vm.Script(bundle, { filename: 'stage2-bundle.js' }).runInContext(ctx);
  new vm.Script(hostJs, { filename: 'mcp-stage2-host.js' }).runInContext(ctx);

  assert.equal(typeof win.__TK_STAGE2_WORKSPACE__.createStage2Workspace, 'function');
  assert.equal(typeof win.__TK_INK_ANYWHERE__.createGlobalInkController, 'function');
  assert.equal(typeof win.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host, 'function');

  const ws = win.__TK_STAGE2_WORKSPACE__.createStage2Workspace({
    doc: fakeDoc,
    hostEl: fakeDoc.createElement('div'),
    inspectorEl: fakeDoc.createElement('aside'),
    getZone: () => 'research',
    api: async () => ({}),
    setStatus: () => {},
  });
  assert.equal(typeof ws.load, 'function');
  assert.equal(typeof ws.toggleInkDrawMode, 'function');
  assert.equal(typeof ws.updateNodeBlocks, 'function');
});

test('buildMcpAppHtml ships floating Note composer, unified action stack, Notes overlay, and Stage 2–4 bundle', () => {
  const html = buildMcpAppHtml();
  assert.ok(!html.includes('id="lensCanvas"'), 'Expected Containers & Notes removed from top nav');
  assert.ok(!html.includes('id="btnGlobalInk"'), 'Expected Ink Review removed from top header');
  assert.ok(!html.includes('Ideate &amp; Ink'));
  assert.ok(html.includes('id="floatingActionStack"'));
  assert.ok(html.includes('id="btnFloatingNote"'));
  assert.ok(html.includes('id="btnFloatingInk"') && html.includes('data-global-ink-tool="true"'));
  assert.ok(html.includes('id="floatingNoteDialog"'));
  assert.ok(html.includes('id="notesOverlayDialog"'));
  assert.ok(html.includes('All Notes &amp; Containers'));
  assert.ok(html.includes('id="canvasModeBar"'));
  assert.ok(html.includes('id="mcpStage2Wrap"'));
  assert.ok(html.includes('id="globalInkOverlay"'));
  assert.ok(html.includes('.tk-stage2-bar'));
  assert.ok(html.includes('.tk-focus-ribbon'));
  assert.ok(html.includes('.tk-mm-unified'));
  assert.ok(html.includes('__TK_STAGE2_WORKSPACE__'));
  assert.ok(html.includes('__TK_MCP_STAGE2_HOST__'));
  assert.ok(html.includes('__TK_FLOATING_NOTE__'));
});

test('studio_core_request bridges Tier 2 Stage 2–4 Core API and strictly blocks private/ & traversal', async () => {
  const dirNoKey = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-core-nokey-'));
  const dirWithKey = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-core-key-'));
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const hNoKey = createStudioMcpHandler({ vaultRoot: dirNoKey, configPath: path.join(dirNoKey, 'none.json') });
  const hKey = createStudioMcpHandler({
    vaultRoot: dirWithKey,
    configPath: path.join(dirWithKey, 'none.json'),
    researchKeyHex,
  });

  try {
    // 1. Without SQLite3MC key -> structured 503 unavailable (not uncaught error).
    const unavail = await hNoKey.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_core_request', arguments: { method: 'GET', path: '/nodes?limit=10' } },
    });
    assert.equal(unavail.result.structuredContent.ok, false);
    assert.equal(unavail.result.structuredContent.status, 503);
    assert.equal(unavail.result.structuredContent.code, 'unavailable');

    // 2. Privacy guards refuse private zone and path traversal.
    const privZone = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_core_request', arguments: { zone: 'private', path: '/nodes' } },
    });
    assert.ok(privZone.error, 'MCP dispatcher must reject private zone');

    for (const badPath of ['../private/nodes', '/private/nodes', '/api/core/private/nodes', '/%2e%2e/private/nodes']) {
      const r = await hKey.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'thoughtknot_core_request', arguments: { path: badPath } },
      });
      assert.equal(r.result.structuredContent.ok, false);
      assert.equal(r.result.structuredContent.status, 403);
      assert.equal(r.result.structuredContent.code, 'forbidden');
    }

    // 3. Round-trip CRUD + tags + object-attached ink against open research.sqlite.
    const mkContainer = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_request',
        arguments: {
          method: 'POST',
          path: '/nodes',
          body: { role: 'container', kind: 'page', title: 'Unified Page', topic: 'workspace-main' },
        },
      },
    });
    assert.equal(mkContainer.result.structuredContent.ok, true, JSON.stringify(mkContainer.result.structuredContent));
    const pageId = mkContainer.result.structuredContent.data.node.id;

    const mkNote = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_request',
        arguments: {
          method: 'POST',
          path: '/nodes',
          body: { role: 'element', kind: 'note', title: 'Shared Note', topic: 'workspace-main' },
        },
      },
    });
    assert.equal(mkNote.result.structuredContent.ok, true, JSON.stringify(mkNote.result.structuredContent));
    const noteId = mkNote.result.structuredContent.data.node.id;

    const tagRes = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_request',
        arguments: { method: 'POST', path: `/nodes/${noteId}/tags`, body: { tags: ['unified'] } },
      },
    });
    assert.equal(tagRes.result.structuredContent.ok, true);

    const inkRes = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_request',
        arguments: {
          method: 'POST',
          path: '/ink/annotate',
          body: {
            target_id: noteId,
            anchor_space: 'element',
            strokes: [
              {
                coord_unit: 'norm',
                path_json: [
                  [0.1, 0.2],
                  [0.8, 0.7],
                ],
              },
            ],
          },
        },
      },
    });
    assert.equal(inkRes.result.structuredContent.ok, true);

    const listNodes = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'thoughtknot_core_request', arguments: { method: 'GET', path: '/nodes?limit=20' } },
    });
    assert.equal(listNodes.result.structuredContent.ok, true);
    const ids = listNodes.result.structuredContent.data.nodes.map((n) => n.id);
    assert.ok(ids.includes(pageId) && ids.includes(noteId));

    const getInk = await hKey.handleRequest({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'thoughtknot_core_request', arguments: { method: 'GET', path: `/ink/for-target/${noteId}` } },
    });
    assert.equal(getInk.result.structuredContent.ok, true);
    assert.ok((getInk.result.structuredContent.data.strokes || []).length >= 1);
  } finally {
    hNoKey.close();
    hKey.close();
    fs.rmSync(dirNoKey, { recursive: true, force: true });
    fs.rmSync(dirWithKey, { recursive: true, force: true });
  }
});

test('/studio HTTP route serves unified Stage 2–4 UI and /api/thoughtknot/rpc executes studio_core_request', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-unified-srv-'));
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const { server, accessSecret } = createStudioServer({
    spaces: null,
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    autoLockMs: 0,
    researchKeyHex,
  });
  try {
    const rootHtml = await dispatchHttp(server, { url: '/' });
    assert.equal(rootHtml.status, 200);
    assert.ok(rootHtml.text.includes('id="link-unified-app"'));
    assert.ok(rootHtml.text.includes('href="/app"'));

    const studioHtml = await dispatchHttp(server, { url: '/app' });
    assert.equal(studioHtml.status, 200);
    assert.ok(!studioHtml.text.includes('id="lensCanvas"'));
    assert.ok(studioHtml.text.includes('id="btnFloatingNote"'));
    assert.ok(studioHtml.text.includes('id="btnFloatingInk"'));
    assert.ok(studioHtml.text.includes('id="notesOverlayDialog"'));
    assert.ok(studioHtml.text.includes('__TK_STAGE2_WORKSPACE__'));
    assert.ok(studioHtml.text.includes('__TK_FLOATING_NOTE__'));
    assert.ok(studioHtml.text.includes('<link rel="manifest" href="/manifest.json" />'));
    assert.ok(studioHtml.text.includes('<meta name="apple-mobile-web-app-capable" content="yes" />'));
    assert.ok(!buildMcpAppHtml().includes('<link rel="manifest"'));

    const manifestRes = await dispatchHttp(server, { url: '/manifest.json' });
    assert.equal(manifestRes.status, 200);
    const manifestJson = manifestRes.json();
    assert.equal(manifestJson.start_url, '/app');
    assert.equal(manifestJson.scope, '/');

    const loginRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = loginRes.headers['set-cookie'].split(';')[0];
    const { csrf } = loginRes.json();

    const rpcRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/thoughtknot/rpc',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: { name: 'thoughtknot_core_request', arguments: { method: 'GET', path: '/nodes?limit=20' } },
    });
    assert.equal(rpcRes.status, 200);
    assert.equal(rpcRes.json().structuredContent.ok, true);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the app bundle finds its modules by their imports, each after what it needs', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bundle-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  for (const name of STAGE2_JS_ENTRIES) write(name, 'export const here = 1;\n');
  write('stage2-workspace.js', "import {\n  deep,\n} from './middle.js';\nexport const top = deep;\n");
  write('middle.js', "import { base } from './base.js';\nexport const deep = base;\n");
  write('base.js', 'export const base = 7;\n');

  const found = stage2JsModules(dir);
  assert.deepEqual(found.slice(-3), ['base.js', 'middle.js', 'stage2-workspace.js']);
  assert.equal(new Set(found).size, found.length);
  const ctx = vm.createContext({ window: {} });
  new vm.Script(buildStage2JsBundle(dir)).runInContext(ctx);
  assert.equal(ctx.window.__TK_STAGE2_WORKSPACE__.top, 7);

  write('base.js', "import { deep } from './middle.js';\nexport const base = deep;\n");
  assert.throws(() => stage2JsModules(dir), /circle: stage2-workspace\.js -> middle\.js -> base\.js -> middle\.js/);
  fs.rmSync(path.join(dir, 'base.js'));
  assert.throws(() => stage2JsModules(dir), /middle\.js needs base\.js, which is missing/);
});

test('Guards: new and edited Stage 2–4 MCP bridge files stay <= 390 lines without unsafe HTML sinks', () => {
  const files = [
    path.join(SRC_DIR, 'mcp-core-dispatch.mjs'),
    path.join(SRC_DIR, 'mcp-stage2-bundle.mjs'),
    path.join(SRC_DIR, 'mcp-tool-dispatch.mjs'),
    path.join(SRC_DIR, 'mcp-tools-schema.mjs'),
    path.join(SRC_DIR, 'mcp-html.mjs'),
    path.join(WEB_DIR, 'mcp-stage2-host.js'),
  ];
  for (const fp of files) {
    const text = fs.readFileSync(fp, 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${path.basename(fp)} has ${lines} lines (> 390)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${fp} uses unsafe sink`);
  }
});
