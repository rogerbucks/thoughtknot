// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { isStage2UnavailableError, renderStage2Unavailable, setStage2ChromeHidden } from '../web/stage2-fallback.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';

function makeClassList(el) {
  const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
  const save = (set) => {
    el.className = [...set].join(' ');
  };
  return {
    add: (...names) => {
      const s = tokens();
      for (const n of names) if (n) s.add(n);
      save(s);
    },
    remove: (...names) => {
      const s = tokens();
      for (const n of names) s.delete(n);
      save(s);
    },
    contains: (name) => tokens().has(name),
    toggle: (name, force) => {
      const s = tokens();
      const next = typeof force === 'boolean' ? force : !s.has(name);
      if (next) s.add(name);
      else s.delete(name);
      save(s);
      return next;
    },
  };
}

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
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        return child;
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
    };
    el.classList = makeClassList(el);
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

function collectText(node) {
  if (!node) return '';
  let out = node.textContent || '';
  for (const child of node.children || []) out += collectText(child);
  return out;
}

function findByClass(root, cls) {
  const hits = [];
  const walk = (n) => {
    if (!n) return;
    if ((n.className || '').split(/\s+/).includes(cls)) hits.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return hits;
}

const readWeb = (file) => fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');

test('Fix 1: [hidden] panels cannot be overridden by flex/grid display rules', () => {
  const stylesCss = readWeb('styles.css');
  const stage2Css = readWeb('stage2.css');
  assert.match(stylesCss, /\[hidden\]\s*\{[^}]*display:\s*none\s*!important\s*;/);
  assert.match(stage2Css, /\.stage2-wrap\[hidden\]\s*\{[^}]*display:\s*none\s*;/);
});

test('Fix 2: Stage 2 renders in-panel 503 fallback with Retry and Back to Ideate buttons', async () => {
  assert.equal(isStage2UnavailableError(Object.assign(new Error('closed'), { status: 503 })), true);
  assert.equal(isStage2UnavailableError(Object.assign(new Error('boom'), { code: 'unavailable' })), true);
  assert.equal(isStage2UnavailableError(new Error('Research Tier 2 SQLite3MC database is not open.')), true);
  assert.equal(isStage2UnavailableError(new Error('Validation error')), false);

  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const statuses = [];
  let retries = 0;
  let backs = 0;
  const err = Object.assign(new Error('Research Tier 2 SQLite3MC database is not open.'), {
    status: 503,
    code: 'unavailable',
  });

  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl: null,
    getZone: () => 'research',
    api: async () => {
      retries += 1;
      throw err;
    },
    setStatus: (msg) => statuses.push(msg),
    onBackToIdeate: () => {
      backs += 1;
    },
  });

  await ws.load();
  const body = findByClass(hostEl, 'tk-stage2-body')[0];
  const fallback = findByClass(body, 'tk-stage2-unavailable')[0];
  assert.ok(fallback, 'fallback notice should render inside .tk-stage2-body');
  assert.equal(fallback.getAttribute('role'), 'status');
  const text = collectText(fallback);
  assert.match(text, /THOUGHTKNOT_RESEARCH_KEY/);
  assert.match(text, /SQLite3MC/);
  assert.ok(findByClass(hostEl, 'tk-stage2-bar')[0].hidden, 'empty stage2 toolbar should hide on 503');

  const retryBtn = findByClass(fallback, 'tk-stage2-retry')[0];
  const backBtn = findByClass(fallback, 'tk-stage2-back')[0];
  assert.ok(retryBtn && backBtn);
  assert.equal(retryBtn.textContent, 'Try again');
  assert.equal(backBtn.textContent, 'Go back');

  const callsBeforeRetry = retries;
  retryBtn.onclick();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(retries > callsBeforeRetry, 'Retry button should trigger another load attempt');

  backBtn.onclick();
  assert.equal(backs, 1, 'Back to Ideate button should call onBackToIdeate');
  assert.ok(statuses.some((m) => /Your notes could not be opened/.test(m)));

  // Direct unit check on renderStage2Unavailable + chrome toggle.
  const target = doc.createElement('div');
  renderStage2Unavailable({ doc, targetEl: target, error: err });
  assert.equal(findByClass(target, 'tk-stage2-unavailable').length, 1);
  const fakeUi = { toolbar: doc.createElement('div'), phoneBar: doc.createElement('div') };
  setStage2ChromeHidden(fakeUi, true);
  assert.equal(fakeUi.toolbar.hidden, true);
  setStage2ChromeHidden(fakeUi, false);
  assert.equal(fakeUi.toolbar.hidden, false);
});

test('Fix 3: Narrow viewport layout relaxes fixed body height and keeps canvas usable', () => {
  const stylesCss = readWeb('styles.css');
  assert.match(stylesCss, /@media\s*\(max-width:\s*960px\)[\s\S]*body\s*\{[\s\S]*height:\s*auto/);
  assert.match(stylesCss, /@media\s*\(max-width:\s*960px\)[\s\S]*overflow-y:\s*auto/);
  assert.match(stylesCss, /@media\s*\(max-width:\s*960px\)[\s\S]*\.canvas-wrap\s*\{[\s\S]*min-height:\s*360px/);
  assert.match(stylesCss, /@media\s*\(max-width:\s*960px\)[\s\S]*\.canvas-toolbar\s*\{[\s\S]*flex-wrap:\s*nowrap/);
  assert.match(stylesCss, /@media\s*\(max-width:\s*960px\)[\s\S]*overflow-x:\s*auto/);
});

test('Fix 4: Private Vault form uses novalidate and visible #vault-error alert for short passphrases', () => {
  const indexHtml = readWeb('index.html');
  const appJs = readWeb('app.js');
  assert.match(indexHtml, /<form[^>]*id="vault-form"[^>]*novalidate/);
  assert.match(indexHtml, /id="vault-error"[^>]*role="alert"[^>]*hidden/);
  assert.match(appJs, /passphrase\.length\s*<\s*14/);
  assert.match(appJs, /Passphrase must be at least 14 characters\./);
  assert.match(appJs, /el\.vaultPass\.addEventListener\('input',\s*\(\)\s*=>\s*setVaultError\(''\)\)/);
});

test('Fix 5: Successful loadZone updates status strip after sign-in', () => {
  const appJs = readWeb('app.js');
  assert.match(appJs, /showing: '\{label\} notes · \{topicLabel\}\.'/);
  assert.match(appJs, /setStatus\(say\('showing', \{ label, topicLabel \}\)\)/);
});

test('Fix 6: Private locked status message matches Set up Private vs Unlock Private button label', () => {
  const appJs = readWeb('app.js');
  assert.match(appJs, /state\.privateStatus\.initialised \? say\('unlockPrivate'\) : say\('setUp'\)/);
  assert.match(appJs, /unlockPrivate: 'Unlock Private',\n\s*setUp: 'Set up Private',/);
  assert.match(appJs, /Private notes are not set up yet\. Open Settings, then Security, and press "\{actionLabel\}"/);
  assert.match(appJs, /Private vault is locked\. Use "\{actionLabel\}"/);
});

test('Fix 7: Accessibility & polish — ink aria-pressed, float clearance, inline checkbox, zone undo snapshot', () => {
  const appJs = readWeb('app.js');
  const publisherCss = readWeb('publisher.css');
  const settingsJs = readWeb('settings-dialog.js');
  const settingsCss = readWeb('settings-dialog.css');
  const stylesCss = readWeb('styles.css');

  // #tool-ink aria-pressed sync in setTool, Escape handling, and view switches.
  assert.match(appJs, /inkBtn\.setAttribute\('aria-pressed',\s*name === 'ink' \? 'true' : 'false'\)/);
  assert.match(readWeb('canvas-keys.js'), /ev\.key === 'Escape'/);
  assert.match(appJs, /bindCanvasKeys\(window, \{[^}]*select: \(\) => \{\s*setTool\('select'\)/);
  assert.match(appJs, /!isPub && !isStage2 && !isResearch && !isReview && state\.tool === 'ink' \? 'true' : 'false'/);

  // Magazine Brief float clearance so card borders/headings do not overlap floated Canvas Ink.
  assert.match(publisherCss, /data-preset='magazine-brief'[^}]*\.tk-pub-flow\s*\{[^}]*display:\s*flow-root/);
  assert.match(
    publisherCss,
    /data-preset='magazine-brief'[^}]*:not\(\[data-span='float-right'\]\):not\(\[data-span='float-left'\]\)\s*\{[^}]*display:\s*flow-root/,
  );

  // App Settings checkbox row renders inline.
  assert.match(settingsJs, /tk-settings-checkbox/);
  assert.match(settingsCss, /\.tk-settings-checkbox\s*\{[^}]*display:\s*inline-flex[^}]*align-items:\s*center/);
  assert.match(stylesCss, /\.settings-checkbox\s*\{[^}]*flex-direction:\s*row[^}]*align-items:\s*center/);

  // Zone switching preserves Research workspace and Undo stack when Private is locked.
  assert.match(appJs, /saveZoneSnapshot\(prevZone\)/);
  assert.match(appJs, /restoreZoneSnapshot\(nextZone\)/);
});

test('Guards: stage2-fallback.js and stage2-workspace.js stay <= 390 lines with no unsafe HTML sinks', () => {
  for (const rel of ['stage2-fallback.js', 'stage2-workspace.js']) {
    const text = readWeb(rel);
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${rel} has ${lines} lines (> 390)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${rel} uses unsafe sink`);
  }
});
