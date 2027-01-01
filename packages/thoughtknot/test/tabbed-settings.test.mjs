// Tests for unified tabbed, searchable Settings dialog (#3178) across /, /app, and MCP App.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { AppSettingsStore, buildAppSettingsStatus } from '../src/app-settings.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(PKG_DIR, 'web');

function makeClassList(el) {
  const set = new Set();
  return {
    add: (...names) => {
      for (const n of names) if (n) set.add(n);
      el.className = [...set].join(' ');
    },
    remove: (...names) => {
      for (const n of names) set.delete(n);
      el.className = [...set].join(' ');
    },
    toggle: (name, force) => {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      el.className = [...set].join(' ');
      return next;
    },
    contains: (name) => set.has(name),
  };
}

function createFakeDom() {
  const listenersByWin = new Map();
  let activeElement = null;

  class FakeElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.dataset = {};
      this.style = { setProperty: () => {} };
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.open = false;
      this.isConnected = true;
      this.type = '';
      this.id = '';
      this._text = '';
      this._className = '';
      this.classList = makeClassList(this);
      this._listeners = new Map();
      this.focused = false;
    }

    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val || '');
    }

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.children = [];
      this._text = String(val ?? '');
    }

    get ownerDocument() {
      return doc;
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }

    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatch(type, ev = {}) {
      const event = {
        type,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.propagationStopped = true;
        },
        target: this,
        ...ev,
      };
      for (const fn of this._listeners.get(type) || []) fn(event);
      if (type === 'keydown' && typeof this.onkeydown === 'function') this.onkeydown(event);
      if (type === 'input' && typeof this.oninput === 'function') this.oninput(event);
      if (type === 'click' && typeof this.onclick === 'function') this.onclick(event);
      return event;
    }
    focus() {
      activeElement = this;
      this.focused = true;
    }
    select() {}
    scrollIntoView() {}
    showModal() {
      this.open = true;
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.dispatch('close');
    }
    querySelectorAll(selector) {
      const out = [];
      const match = (el) => {
        if (selector === '[data-setting-item="true"]') return el.dataset.settingItem === 'true';
        if (selector === '[role="tab"]') return el.getAttribute('role') === 'tab';
        if (selector === '[role="tabpanel"]') return el.getAttribute('role') === 'tabpanel';
        if (selector === 'input[type="password"]') return el.tagName === 'INPUT' && el.type === 'password';
        if (selector.startsWith('#')) return el.id === selector.slice(1);
        if (selector.startsWith('.')) return el.className.split(/\s+/).includes(selector.slice(1));
        return el.tagName === selector.toUpperCase();
      };
      const walk = (node) => {
        for (const c of node.children) {
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const storage = new Map();
  const docEl = new FakeElement('html');
  const doc = {
    documentElement: docEl,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => docEl.querySelector(`#${id}`),
    get activeElement() {
      return activeElement;
    },
  };

  const win = {
    innerWidth: 1024,
    document: doc,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    matchMedia: () => ({ matches: false }),
    addEventListener: (type, fn) => {
      if (!listenersByWin.has(type)) listenersByWin.set(type, []);
      listenersByWin.get(type).push(fn);
    },
    dispatch: (type, ev = {}) => {
      const event = {
        type,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of listenersByWin.get(type) || []) fn(event);
      return event;
    },
    __TK_PASSKEYS__: {
      mountPasskeyManager: async (el) => {
        const marker = doc.createElement('div');
        marker.id = 'mounted-passkeys-marker';
        marker.textContent = 'Passkey Manager Mounted';
        el.appendChild(marker);
      },
    },
  };

  return { doc, win, FakeElement, getActiveElement: () => activeElement };
}

function loadSettingsDialogInVm(env) {
  Object.assign(env.win, PAGE_WORDS);
  const code = fs.readFileSync(path.join(WEB_DIR, 'settings-dialog.js'), 'utf8');
  const ctx = vm.createContext({
    window: env.win,
    document: env.doc,
    globalThis: env.win,
    localStorage: env.win.localStorage,
    AbortController,
    setInterval,
    clearInterval,
    console,
  });
  vm.runInContext(code, ctx, { filename: 'settings-dialog.js' });
  return env.win.__TK_SETTINGS_DIALOG__;
}

test('tabbed Settings HTML, CSS, and safety invariants across /, /app, and MCP App', () => {
  const mcpHtml = buildMcpAppHtml();
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const settingsJs = fs.readFileSync(path.join(WEB_DIR, 'settings-dialog.js'), 'utf8');
  const settingsViewJs = fs.readFileSync(path.join(WEB_DIR, 'settings-view.js'), 'utf8');
  const settingsCss = fs.readFileSync(path.join(WEB_DIR, 'settings-dialog.css'), 'utf8');

  // Unified dialog wired on both surfaces; cramped popover removed.
  assert.ok(!mcpHtml.includes('id="themeMenuPanel"'));
  assert.ok(mcpHtml.includes('id="settingsDialog"'));
  assert.ok(mcpHtml.includes('__TK_SETTINGS_DIALOG__'));
  assert.ok(indexHtml.includes('id="settings-dialog"'));
  assert.ok(indexHtml.includes('src="/settings-dialog.js"'));
  assert.ok(indexHtml.includes('href="/settings-dialog.css"'));
  assert.ok(indexHtml.includes('id="btn-settings"'));

  // All 5 category tabs defined.
  for (const label of [
    'Appearance',
    'General',
    'Workspace and backup',
    'Connectors & Endpoints',
    'Security & Secrets',
  ]) {
    assert.ok(settingsJs.includes(label), `Missing tab label: ${label}`);
  }

  // Existing controls preserved (#3174 floating note stack, #3194 passkeys, #3197 test connection).
  assert.ok(mcpHtml.includes('id="floatingActionStack"'));
  assert.ok(mcpHtml.includes('id="floatingNoteDialog"'));
  assert.ok(mcpHtml.includes('id="btnPasskeys"'));
  assert.ok(mcpHtml.includes('id="passkeysDialog"'));
  assert.ok(mcpHtml.includes('id="settingsConnList"'));
  assert.ok(settingsJs.includes('Test SQLCipher Connection'));
  assert.ok(settingsJs.includes('Test oMLX Connection'));
  assert.ok(settingsJs.includes('Test Fastmail Connection'));
  assert.ok(settingsJs.includes('mountPasskeyManager'));

  // Dialog CSS best practices: overscroll-behavior contain, responsive narrow pane, print hiding.
  assert.ok(settingsCss.includes('dialog:modal'));
  assert.ok(settingsCss.includes('dialog::backdrop'));
  assert.ok(settingsCss.includes('overscroll-behavior: contain'));
  assert.ok(settingsCss.includes('@media (max-width: 720px)'));
  assert.ok(settingsCss.includes('@media print'));

  // Zero unsafe DOM sinks and zero "Studio" branding in new Settings module/styles.
  for (const src of [settingsJs, settingsViewJs]) {
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(src), false);
    assert.equal(/\bStudio\b/.test(src), false, 'Settings UI copy must use ThoughtKnot, never Studio');
  }
  assert.equal(/\bStudio\b/.test(settingsCss), false);
});

test('ARIA tablist semantics, arrow-key navigation, Esc clearing search before close, and focus restore', () => {
  const env = createFakeDom();
  const mod = loadSettingsDialogInVm(env);
  const opener = env.doc.createElement('button');
  opener.id = 'btn-settings';
  const dialog = env.doc.createElement('dialog');
  env.doc.documentElement.append(opener, dialog);

  const ctrl = mod.createSettingsDialog({ dialog, openTrigger: opener, hostApi: null });
  opener.focus();
  ctrl.open({ opener });
  assert.equal(dialog.open, true);

  const rail = dialog.querySelector('.tk-settings-rail');
  const tabs = dialog.querySelectorAll('[role="tab"]');
  const panels = dialog.querySelectorAll('[role="tabpanel"]');
  assert.equal(rail.getAttribute('role'), 'tablist');
  assert.equal(tabs.length, 6);
  assert.equal(panels.length, 6);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(panels[0].hidden, false);
  assert.equal(panels[1].hidden, true);
  assert.equal(tabs[0].getAttribute('aria-controls'), panels[0].id);
  assert.equal(panels[0].getAttribute('aria-labelledby'), tabs[0].id);

  // ArrowRight -> Language, then General. End -> Security, Home -> Appearance, ArrowLeft wraps to Security.
  rail.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(ctrl.getState().activeTab, 'language');
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(panels[1].hidden, false);
  rail.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(ctrl.getState().activeTab, 'general');
  rail.dispatch('keydown', { key: 'End' });
  assert.equal(ctrl.getState().activeTab, 'security');
  rail.dispatch('keydown', { key: 'Home' });
  assert.equal(ctrl.getState().activeTab, 'appearance');
  rail.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(ctrl.getState().activeTab, 'security');
  // Where the page starts from the right, the next one is to the left.
  env.doc.documentElement.dir = 'rtl';
  rail.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(ctrl.getState().activeTab, 'appearance');
  rail.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(ctrl.getState().activeTab, 'security');
  env.doc.documentElement.dir = '';

  // '/' and Cmd+K focus search input.
  const search = dialog.querySelector('.tk-settings-search');
  dialog.dispatch('keydown', { key: '/', metaKey: false, ctrlKey: false });
  assert.equal(env.getActiveElement(), search);

  // First Esc clears active search without closing; second Esc closes & restores focus to opener.
  search.value = 'fastmail';
  search.dispatch('input');
  const cancelEv1 = dialog.dispatch('cancel');
  assert.equal(cancelEv1.defaultPrevented, true);
  assert.equal(search.value, '');
  assert.equal(dialog.open, true);

  const cancelEv2 = dialog.dispatch('cancel');
  assert.equal(cancelEv2.defaultPrevented, false);
  dialog.close();
  assert.equal(dialog.open, false);
  assert.equal(env.getActiveElement(), opener);
});

test('live cross-tab search filters by label, hint, keywords, section and shows empty state', () => {
  const env = createFakeDom();
  const mod = loadSettingsDialogInVm(env);

  // Pure helper checks.
  assert.equal(
    mod.matchesSearchQuery(
      { tabLabel: 'Appearance', section: 'Theme', label: 'Appearance Mode', hint: '', keywords: 'dark light' },
      'dark theme',
    ),
    true,
  );
  assert.equal(
    mod.matchesSearchQuery(
      { tabLabel: 'Security & Secrets', section: 'TLS', label: 'Local HTTPS', hint: 'pem cert', keywords: 'tls' },
      'fastmail',
    ),
    false,
  );

  const dialog = env.doc.createElement('dialog');
  const ctrl = mod.createSettingsDialog({ dialog, hostApi: null });
  ctrl.open();

  const search = dialog.querySelector('.tk-settings-search');
  const empty = dialog.querySelector('.tk-settings-empty');
  const securityPanel = dialog.querySelector('#tk-set-panel-security');
  const appearancePanel = dialog.querySelector('#tk-set-panel-appearance');

  search.value = 'keychain';
  search.dispatch('input');
  assert.equal(securityPanel.hidden, false);
  assert.equal(appearancePanel.hidden, true);
  assert.equal(empty.hidden, true);

  const securityTab = dialog.querySelector('#tk-set-tab-security');
  const hitCountEl = securityTab.querySelector('.tk-settings-tab-count');
  assert.equal(hitCountEl.hidden, false);
  assert.ok(Number(hitCountEl.textContent) >= 1);

  search.value = 'zzznomatch999';
  search.dispatch('input');
  assert.equal(empty.hidden, false);
  assert.ok(empty.textContent.includes('zzznomatch999'));

  ctrl.clearSearch();
  assert.equal(empty.hidden, true);
  assert.equal(search.value, '');
  assert.equal(appearancePanel.hidden, false);
  assert.equal(securityPanel.hidden, true);
});

test('host-vs-MCP secret boundary keeps secrets read-only in MCP and never exposes values or paths', async () => {
  // 1. MCP mode: zero password inputs, read-only indicators only.
  const mcpEnv = createFakeDom();
  const mcpMod = loadSettingsDialogInVm(mcpEnv);
  const mcpDialog = mcpEnv.doc.createElement('dialog');
  const mcpCtrl = mcpMod.createSettingsDialog({
    dialog: mcpDialog,
    hostApi: null,
    getReadOnlyStatus: () => ({
      locked: false,
      hasSealedFile: true,
      tlsConfigured: true,
      fastmailConfigured: true,
      sqlcipherConfigured: false,
      omlxConfigured: true,
      omlxUrl: 'http://127.0.0.1:8080/v1',
      fastmailMailbox: 'References',
    }),
  });
  mcpCtrl.open({ tab: 'security' });
  const mcpSecPanel = mcpDialog.querySelector('#tk-set-panel-security');
  assert.equal(mcpSecPanel.querySelectorAll('input[type="password"]').length, 0);
  assert.ok(mcpSecPanel.textContent.includes('never cross MCP'));
  assert.ok(mcpSecPanel.textContent.includes('Configured ✓'));

  // 1b. MCP mode with the key action: Change key runs it, shows progress, and survives a re-render (#3300).
  const keyEnv = createFakeDom();
  const keyDialog = keyEnv.doc.createElement('dialog');
  let finishChange = null;
  let calls = 0;
  const keyCtrl = loadSettingsDialogInVm(keyEnv).createSettingsDialog({
    dialog: keyDialog,
    getReadOnlyStatus: () => ({ fastmailConfigured: true }),
    changeFastmailKey: () => {
      calls += 1;
      return new Promise((resolve) => (finishChange = resolve));
    },
  });
  keyCtrl.open({ tab: 'security' });
  const keyBlock = () => keyDialog.querySelector('.tk-key-change');
  assert.equal(keyBlock().querySelector('button').textContent, 'Change key');
  keyBlock().querySelector('button').dispatch('click');
  keyCtrl.refreshReadOnlyStatus();
  keyBlock().querySelector('button').dispatch('click');
  assert.equal(calls, 1);
  assert.ok(keyBlock().textContent.includes('Look for the ThoughtKnot window'));
  finishChange({ ok: true, message: 'New Fastmail key saved.' });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(keyBlock().textContent.includes('New Fastmail key saved.'));
  assert.equal(keyDialog.querySelectorAll('input[type="password"]').length, 0);

  // 2. Host mode: full editable secrets, TLS inputs, Test Connection buttons, Passkeys mount.
  const hostEnv = createFakeDom();
  const hostMod = loadSettingsDialogInVm(hostEnv);
  const hostDialog = hostEnv.doc.createElement('dialog');
  const hostCtrl = hostMod.createSettingsDialog({
    dialog: hostDialog,
    hostApi: async (url) => {
      if (url === '/api/host/settings') {
        return {
          locked: false,
          tlsEnabled: true,
          settings: {
            vaultRoot: '~/.thoughtknot/vault',
            sqlcipherUrl: 'http://127.0.0.1:8788',
            omlxUrl: 'http://127.0.0.1:8080/v1',
            omlxStartupWaitSec: 30,
            fastmailMailbox: 'References',
            fastmailSessionUrl: 'https://api.fastmail.com/jmap/session',
            tlsCertPath: '',
            tlsKeyPath: '',
            stepInOnDoubleClick: true,
            tier1Markers: ['clinic'],
          },
          secrets: {
            fastmailToken: { configured: true, updatedAt: '2026-12-01T00:00:00.000Z' },
            sqlcipherToken: { configured: false, updatedAt: null },
            omlxApiKey: { configured: false, updatedAt: null },
          },
        };
      }
      return {};
    },
  });
  hostCtrl.open({ tab: 'security' });
  await new Promise((r) => setTimeout(r, 20));
  const hostSecPanel = hostDialog.querySelector('#tk-set-panel-security');
  assert.ok(hostSecPanel.querySelectorAll('input[type="password"]').length >= 3);
  assert.ok(hostSecPanel.querySelector('#mounted-passkeys-marker'));

  // 3. buildAppSettingsStatus never leaks secret values or local filesystem paths.
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-3178-cfg-'));
  const sentinelSecret = 'SUPER_SECRET_NEVER_CROSS_MCP_12345';
  try {
    const keyBuf = Buffer.alloc(32, 7);
    const store = new AppSettingsStore({
      configDir: cfgDir,
      keyProvider: { getKey: () => keyBuf, setKey: () => {} },
    });
    store.updateSettings({
      vaultRoot: '/srv/example/private-vault',
      tlsCertPath: '/srv/example/tls/cert.pem',
      tlsKeyPath: '/srv/example/tls/key.pem',
      stepInOnDoubleClick: true,
    });
    store.setSecret('fastmailToken', sentinelSecret);
    const status = buildAppSettingsStatus(store);
    const json = JSON.stringify(status);
    assert.equal(status.fastmailConfigured, true);
    assert.equal(status.hasSealedFile, true);
    assert.equal(status.tlsConfigured, true);
    assert.equal(status.stepInOnDoubleClick, true);
    assert.equal(json.includes(sentinelSecret), false);
    assert.equal(json.includes('/srv/example'), false);
  } finally {
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('Settings dialog hides obsolete SQLCipher daemon controls in default embedded mode and preserves legacy remote mode', async () => {
  // 1. Default embedded SQLCipher 4 mode (empty sqlcipherUrl, no sqlcipherToken).
  let savedPayload = null;
  const embeddedEnv = createFakeDom();
  const embeddedMod = loadSettingsDialogInVm(embeddedEnv);
  const embeddedDialog = embeddedEnv.doc.createElement('dialog');
  const embeddedCtrl = embeddedMod.createSettingsDialog({
    dialog: embeddedDialog,
    hostApi: async (url, opts) => {
      if (url === '/api/host/settings' && opts?.method === 'PUT') {
        savedPayload = opts.body;
        return {
          locked: false,
          tlsEnabled: false,
          settings: {
            vaultRoot: '',
            sqlcipherUrl: '',
            omlxUrl: 'http://127.0.0.1:8080/v1',
            omlxStartupWaitSec: 30,
            fastmailMailbox: 'References',
            fastmailSessionUrl: 'https://api.fastmail.com/jmap/session',
            tlsCertPath: '',
            tlsKeyPath: '',
            stepInOnDoubleClick: false,
            tier1Markers: [],
          },
          secrets: {
            fastmailToken: { configured: false, updatedAt: null },
            sqlcipherToken: { configured: false, updatedAt: null },
            omlxApiKey: { configured: false, updatedAt: null },
          },
        };
      }
      if (url === '/api/host/settings') {
        return {
          locked: false,
          tlsEnabled: false,
          settings: {
            vaultRoot: '',
            sqlcipherUrl: '',
            omlxUrl: 'http://127.0.0.1:8080/v1',
            omlxStartupWaitSec: 30,
            fastmailMailbox: 'References',
            fastmailSessionUrl: 'https://api.fastmail.com/jmap/session',
            tlsCertPath: '',
            tlsKeyPath: '',
            stepInOnDoubleClick: false,
            tier1Markers: [],
          },
          secrets: {
            fastmailToken: { configured: false, updatedAt: null },
            sqlcipherToken: { configured: false, updatedAt: null },
            omlxApiKey: { configured: false, updatedAt: null },
          },
        };
      }
      return {};
    },
  });
  embeddedCtrl.open({ tab: 'connectors' });
  await new Promise((r) => setTimeout(r, 20));
  const embConn = embeddedDialog.querySelector('#tk-set-panel-connectors');
  const embSec = embeddedDialog.querySelector('#tk-set-panel-security');
  assert.equal(embConn.querySelector('#settings-sqlcipher-url'), null);
  assert.equal(embConn.textContent.includes('Test SQLCipher Connection'), false);
  assert.ok(embConn.textContent.includes('Embedded SQLCipher 4 (active locally)'));
  assert.equal(embSec.textContent.includes('SQLCipher Daemon Bearer Token'), false);
  assert.equal(embSec.querySelectorAll('input[type="password"]').length, 3); // fastmail, omlx, custom

  // Save in embedded mode must not include sqlcipherUrl or write :8788.
  const mailboxInp = embConn.querySelector('#settings-fastmail-mailbox');
  mailboxInp.value = 'Bills';
  mailboxInp.dispatch('input');
  const saveBtn = embeddedDialog.querySelectorAll('button').find((b) => b.textContent === 'Save Encrypted Settings');
  saveBtn.dispatch('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(savedPayload);
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayload.settings, 'sqlcipherUrl'), false);

  // 2. Existing sqlcipherToken still renders even with empty sqlcipherUrl so it can be cleared.
  const tokEnv = createFakeDom();
  const tokMod = loadSettingsDialogInVm(tokEnv);
  const tokDialog = tokEnv.doc.createElement('dialog');
  const tokCtrl = tokMod.createSettingsDialog({
    dialog: tokDialog,
    hostApi: async (url) =>
      url === '/api/host/settings'
        ? {
            locked: false,
            tlsEnabled: false,
            settings: { sqlcipherUrl: '', omlxUrl: 'http://127.0.0.1:8080/v1', fastmailMailbox: 'References' },
            secrets: {
              fastmailToken: { configured: false, updatedAt: null },
              sqlcipherToken: { configured: true, updatedAt: '2026-12-01T00:00:00.000Z' },
              omlxApiKey: { configured: false, updatedAt: null },
            },
          }
        : {},
  });
  tokCtrl.open({ tab: 'security' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(tokDialog.querySelector('#settings-sqlcipher-url'), null);
  assert.ok(tokDialog.querySelector('#tk-set-panel-security').textContent.includes('SQLCipher Daemon Bearer Token'));

  // 3. Explicit legacy remote sqlcipherUrl renders URL input, test button, token row, and persists on save.
  let legacySavedPayload = null;
  const legacyEnv = createFakeDom();
  const legacyMod = loadSettingsDialogInVm(legacyEnv);
  const legacyDialog = legacyEnv.doc.createElement('dialog');
  const legacyCtrl = legacyMod.createSettingsDialog({
    dialog: legacyDialog,
    hostApi: async (url, opts) => {
      if (url === '/api/host/settings' && opts?.method === 'PUT') {
        legacySavedPayload = opts.body;
        return {
          locked: false,
          tlsEnabled: false,
          settings: { ...opts.body.settings },
          secrets: {
            fastmailToken: { configured: false, updatedAt: null },
            sqlcipherToken: { configured: false, updatedAt: null },
            omlxApiKey: { configured: false, updatedAt: null },
          },
        };
      }
      return {
        locked: false,
        tlsEnabled: false,
        settings: {
          sqlcipherUrl: 'http://127.0.0.1:8788',
          omlxUrl: 'http://127.0.0.1:8080/v1',
          fastmailMailbox: 'References',
        },
        secrets: {
          fastmailToken: { configured: false, updatedAt: null },
          sqlcipherToken: { configured: false, updatedAt: null },
          omlxApiKey: { configured: false, updatedAt: null },
        },
      };
    },
  });
  legacyCtrl.open({ tab: 'connectors' });
  await new Promise((r) => setTimeout(r, 20));
  const legConn = legacyDialog.querySelector('#tk-set-panel-connectors');
  const legUrl = legConn.querySelector('#settings-sqlcipher-url');
  assert.ok(legUrl);
  assert.equal(legUrl.value, 'http://127.0.0.1:8788');
  assert.ok(legConn.textContent.includes('Test SQLCipher Connection'));
  assert.ok(legacyDialog.querySelector('#tk-set-panel-security').textContent.includes('SQLCipher Daemon Bearer Token'));
  legUrl.dispatch('input');
  const legSaveBtn = legacyDialog.querySelectorAll('button').find((b) => b.textContent === 'Save Encrypted Settings');
  legSaveBtn.dispatch('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(legacySavedPayload.settings.sqlcipherUrl, 'http://127.0.0.1:8788');

  // 4. Read-only MCP connectors summary uses Database / Embedded SQLCipher 4 label when empty.
  const roEnv = createFakeDom();
  const roMod = loadSettingsDialogInVm(roEnv);
  const roDialog = roEnv.doc.createElement('dialog');
  const connList = roEnv.doc.createElement('div');
  const roCtrl = roMod.createSettingsDialog({
    dialog: roDialog,
    hostApi: null,
    existingNodes: { connList },
    getReadOnlyStatus: () => ({ sqlcipherUrl: '', omlxUrl: 'http://127.0.0.1:8080/v1', fastmailMailbox: 'References' }),
  });
  roCtrl.open({ tab: 'connectors' });
  const roConn = roDialog.querySelector('#tk-set-panel-connectors');
  assert.ok(roConn.textContent.includes('Database'));
  assert.ok(roConn.textContent.includes('Embedded SQLCipher 4'));
});

test('Security offers to set up private notes only until that is done, and not over unsaved changes', async () => {
  const env = createFakeDom();
  const dialog = env.doc.createElement('dialog');
  let started = 0;
  let setUp = () => (started += 1);
  const ctrl = loadSettingsDialogInVm(env).createSettingsDialog({
    dialog,
    hostApi: async () => ({ locked: false, source: 'keychain', hasSealedFile: true, settings: {} }),
    getPrivateSetup: () => setUp,
  });
  const button = () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Set up Private');
  const settle = () => new Promise((r) => setTimeout(r, 10));
  ctrl.open({ tab: 'security' });
  await settle();
  const field = dialog.querySelectorAll('input').find((i) => i.placeholder?.includes('thoughtknot-cert.pem'));
  field.value = '/made/up.pem';
  field.dispatch('input');
  button().dispatch('click');
  assert.equal(started, 0);
  assert.equal(dialog.open, true);
  assert.ok(dialog.textContent.includes('Save your changes first.'));

  ctrl.close();
  ctrl.open({ tab: 'security' });
  await settle();
  button().dispatch('click');
  assert.equal(started, 1);
  assert.equal(dialog.open, false);

  setUp = null;
  ctrl.open({ tab: 'security' });
  await settle();
  assert.equal(button(), undefined);
});

test('the page loads the word lists before the scripts that use them, and app.js after those', () => {
  const html = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script ([^>]*)src="\/([^"]+)"/g)].map(([, how, file]) => ({ how, file }));
  const placeOf = (file) => scripts.findIndex((one) => one.file === file);
  const users = scripts.filter(({ file }) =>
    fs.readFileSync(path.join(WEB_DIR, file), 'utf8').includes('__TK_WORDS__.wordsFor('),
  );
  assert.ok(users.length >= 7, 'the scripts with words are in the page');
  assert.match(scripts[placeOf('words.js')].how, /type="module"/);
  for (const { how, file } of users) {
    // A module waits for the page. A script without `defer` would run before it and stop.
    assert.match(how, /\bdefer\b/, file);
    assert.ok(placeOf(file) > placeOf('words.js') && placeOf(file) < placeOf('app.js'), file);
  }
});
