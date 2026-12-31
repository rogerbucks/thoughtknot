// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import '../web/known-names.js';

const WEB_DIR = path.resolve(new URL('../web', import.meta.url).pathname);
const SRC_DIR = path.resolve(new URL('../src', import.meta.url).pathname);

function readWeb(file) {
  return fs.readFileSync(path.join(WEB_DIR, file), 'utf8');
}

function stripBlockComments(src, open, close) {
  let out = '';
  let start = 0;
  while (start < src.length) {
    const openIdx = src.indexOf(open, start);
    if (openIdx === -1) {
      out += src.slice(start);
      break;
    }
    out += `${src.slice(start, openIdx)} `;
    const closeIdx = src.indexOf(close, openIdx + open.length);
    if (closeIdx === -1) break;
    start = closeIdx + close.length;
  }
  return out;
}

function stripCommentsForScan(src, ext) {
  if (ext === '.html') return stripBlockComments(src, '<!--', '-->');
  if (ext === '.css') return stripBlockComments(src, '/*', '*/');
  return stripBlockComments(src, '/*', '*/').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

function listFilesRecursive(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function makeFakeElement(tag = 'div') {
  const listeners = new Map();
  const attrs = new Map();
  return {
    tagName: tag.toUpperCase(),
    listeners,
    attrs,
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, ev = {}) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
  };
}

function loadChromeA11y() {
  const code = readWeb('mm-chrome.js');
  const win = {
    __TK_WORDS__: globalThis.__TK_WORDS__,
    localStorage: { getItem: () => '{}', setItem() {} },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
  };
  const doc = {
    readyState: 'loading',
    documentElement: {
      setAttribute() {},
      removeAttribute() {},
      style: { setProperty() {} },
    },
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    NodeFilter: { SHOW_TEXT: 4 },
    console,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    Set,
    Map,
    RegExp,
  });
  new vm.Script(code, { filename: 'mm-chrome.js' }).runInContext(ctx);
  return win.__TK_A11Y__;
}

test('stripCommentsForScan strips nested or unclosed HTML comments without leaving delimiters', () => {
  const sinkRe = /\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(/;
  const nested = stripCommentsForScan('<!-<!--hidden-->->', '.html');
  assert.equal(nested.includes('<!--'), false);
  assert.equal(nested.includes('-->'), false);

  const unclosed = stripCommentsForScan('<div><!-- unclosed', '.html');
  assert.equal(unclosed.includes('<!--'), false);

  assert.equal(sinkRe.test(stripCommentsForScan('<!-- el.innerHTML = x -->', '.html')), false);
  assert.equal(sinkRe.test(stripCommentsForScan('// el.innerHTML = x\nel.textContent = y;', '.js')), false);
  assert.equal(sinkRe.test(stripCommentsForScan('el.innerHTML/*comment*/= x;', '.js')), true);
});

test('web/ contains zero executable innerHTML, outerHTML, or insertAdjacentHTML calls', () => {
  const files = listFilesRecursive(WEB_DIR).filter((fp) => ['.js', '.mjs', '.html'].includes(path.extname(fp)));
  const hits = [];
  for (const fp of files) {
    const ext = path.extname(fp);
    const stripped = stripCommentsForScan(fs.readFileSync(fp, 'utf8'), ext);
    if (/\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(/.test(stripped)) {
      hits.push(path.relative(WEB_DIR, fp));
    }
  }
  assert.deepEqual(hits, [], `Unexpected HTML injection sinks in: ${hits.join(', ')}`);
});

test('CSS cleanup: @container mm-shell rules, single @media print block, no duplicate shell selectors, strong focus-visible', () => {
  const shellHtml = readWeb('mcp-shell.html');
  const chromeCss = readWeb('mm-chrome.css');
  const settingsCss = readWeb('settings-dialog.css');
  const stage2Css = readWeb('stage2.css');
  const stylesCss = readWeb('styles.css');
  const missionCss = readWeb('mission-theme.css');

  // @container mm-shell responsive rules for narrow panes
  const cqMatch = /@container\s+mm-shell\s*\(max-width:\s*540px\)\s*\{([\s\S]*?)\n\}/.exec(chromeCss);
  assert.ok(cqMatch, 'Expected @container mm-shell (max-width: 540px) block in mm-chrome.css');
  assert.match(cqMatch[1], /\.tl-row-btn\b/);
  assert.match(cqMatch[1], /\.kb-board\b/);
  assert.match(cqMatch[1], /\.wb-flow-svg\b[\s\S]*min-width:\s*0/);

  // Exactly 1 @media print block across mcp-shell.html + mm-chrome.css
  const shellPrints = (shellHtml.match(/@media\s+print\b/g) || []).length;
  const chromePrints = (chromeCss.match(/@media\s+print\b/g) || []).length;
  assert.equal(shellPrints + chromePrints, 1, `Expected 1 @media print block, got ${shellPrints + chromePrints}`);

  // No duplicated inline selectors in mcp-shell.html colliding with mm-chrome.css
  const inlineStyle = (/<style>([\s\S]*?)<\/style>/.exec(shellHtml) || [])[1] || '';
  const removedSelectors = [
    '.mm-zoom-body',
    '.mm-wrap',
    '.mm-card',
    '.mm-header-card',
    '.mm-icon-bar',
    '.mm-brand',
    '.mm-brand-icon',
    '.mm-icon-group',
    '.mm-icon-btn',
    '.mm-status-bar',
  ];
  for (const sel of removedSelectors) {
    const re = new RegExp(`${sel.replace('.', '\\.')}(?![\\w-])\\s*[{,]`);
    assert.equal(re.test(inlineStyle), false, `Expected duplicated inline selector ${sel} removed from mcp-shell.html`);
  }

  // Zero bare outline: none in touched CSS files
  for (const [name, css] of [
    ['mm-chrome.css', chromeCss],
    ['settings-dialog.css', settingsCss],
    ['stage2.css', stage2Css],
  ]) {
    assert.equal(/outline:\s*(?:none|0)\b/.test(css), false, `Expected no outline: none in ${name}`);
    assert.match(css, /:focus-visible/, `Expected :focus-visible styling in ${name}`);
  }

  // styles.css drops duplicated :root tokens already defined in mission-theme.css
  const stylesRoot = (/:root\s*\{([\s\S]*?)\}/.exec(stylesCss) || [])[1] || '';
  for (const tok of [
    '--bg:',
    '--panel:',
    '--border:',
    '--text:',
    '--muted:',
    '--accent:',
    '--ok:',
    '--warn:',
    '--danger:',
  ]) {
    assert.ok(missionCss.includes(tok), `Expected ${tok} in mission-theme.css`);
    assert.equal(stylesRoot.includes(tok), false, `Expected duplicated ${tok} removed from styles.css :root`);
  }
});

test('buildMcpAppHtml ships full accessibility semantics and keeps #hostAuthBar hidden in MCP App mode', () => {
  const html = buildMcpAppHtml({ mcpBridgeJs: '' });
  const mcpAppJs = readWeb('mcp-app.js');
  const indexHtml = readWeb('index.html');

  // #drawer dialog semantics + Escape close + focus return
  assert.match(html, /<aside[^>]*id="drawer"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="insHead"/);
  assert.match(mcpAppJs, /ev\.key === 'Escape' && el\.drawer && !el\.drawer\.hidden/);
  assert.match(mcpAppJs, /lastDrawerOpener/);

  // All 6 icon-only buttons carry aria-label
  for (const id of ['zoomOutBtn', 'zoomInBtn', 'btnCloseDrawer', 'filterPrevBtn', 'filterNextBtn', 'filterCloseBtn']) {
    const tagRe = new RegExp(`<button[^>]*id="${id}"[^>]*>`);
    const tag = (tagRe.exec(html) || [])[0] || '';
    assert.ok(tag, `Missing button #${id}`);
    assert.match(tag, /aria-label="[^"]+"/);
  }

  // Skip link + synced active view <h1>
  assert.match(html, /<a[^>]*class="skip-link"[^>]*href="#lensStage"[^>]*>Skip to content<\/a>/);
  assert.match(html, /<main[^>]*id="lensStage"[^>]*tabindex="-1"/);
  assert.match(html, /<h1[^>]*id="activeViewHeading"/);
  assert.match(mcpAppJs, /el\.activeViewHeading\.textContent\s*=/);

  // #hostAuthBar hidden by default in MCP App read-only mode & gated on __tkHostApi
  const hostBarTag = (/<div[^>]*id="hostAuthBar"[^>]*>/.exec(html) || [])[0] || '';
  assert.ok(hostBarTag, 'Missing #hostAuthBar');
  assert.match(hostBarTag, /\bhidden\b/);
  assert.match(mcpAppJs, /if \(!el\.hostAuthBar \|\| typeof window\.__tkHostApi !== 'function'\) return;/);

  // .mm-table scroll wrappers in mcp-app.js
  assert.match(mcpAppJs, /wrapTableScroll\(tbl,/);
  assert.match(readWeb('mm-chrome.css'), /\.mm-table-scroll\s*\{[^}]*overflow-x:\s*auto/);

  // index.html tier label updated to SQLCipher 4
  assert.ok(indexHtml.includes('Research (Tier 2 · SQLCipher 4)'));
  assert.equal(indexHtml.includes('Open JSON'), false);
});

test('window.__TK_A11Y__.makeActivatable enables keyboard role, tabindex, label, Enter/Space, and nested skip', () => {
  const a11y = loadChromeA11y();
  assert.equal(typeof a11y?.makeActivatable, 'function');

  const node = makeFakeElement('tr');
  let calls = 0;
  a11y.makeActivatable(node, 'Inspect goal Alpha', () => {
    calls += 1;
  });

  assert.equal(node.getAttribute('role'), 'button');
  assert.equal(node.getAttribute('tabindex'), '0');
  assert.equal(node.getAttribute('aria-label'), 'Inspect goal Alpha');

  // Enter on keydown activates
  let enterPrevented = false;
  node.dispatch('keydown', { key: 'Enter', target: node, preventDefault: () => (enterPrevented = true) });
  assert.equal(enterPrevented, true);
  assert.equal(calls, 1);

  // Space prevents scroll on keydown and activates on keyup
  let spacePrevented = false;
  node.dispatch('keydown', { key: ' ', target: node, preventDefault: () => (spacePrevented = true) });
  assert.equal(spacePrevented, true);
  assert.equal(calls, 1);
  node.dispatch('keyup', { key: ' ', target: node });
  assert.equal(calls, 2);

  // Click activates
  node.dispatch('click', { target: node });
  assert.equal(calls, 3);

  // Nested button event is skipped
  const nestedBtn = { closest: () => ({}) };
  node.dispatch('click', { target: nestedBtn });
  node.dispatch('keydown', { key: 'Enter', target: nestedBtn });
  assert.equal(calls, 3);
});

test('Guards: zero Studio user-visible copy regressions and src/ files stay <= 385 lines', () => {
  for (const file of ['index.html', 'mcp-shell.html']) {
    const html = readWeb(file);
    assert.equal(/\bStudio\b/.test(html), false, `Found "Studio" copy regression in web/${file}`);
  }
  const srcFiles = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.mjs'));
  for (const f of srcFiles) {
    const text = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 385, `src/${f} has ${lines} lines (> 385)`);
  }
});
