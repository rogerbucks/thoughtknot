import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { normaliseWatcherRecord } from '../src/watcher-config.mjs';
import '../web/known-names.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function createFakeDom() {
  const makeEl = (tag) => {
    const el = {
      tagName: tag,
      className: '',
      textContent: '',
      value: '',
      type: '',
      min: '',
      max: '',
      step: '',
      disabled: false,
      checked: false,
      required: false,
      readOnly: false,
      selected: false,
      style: {},
      children: [],
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) this.appendChild(n);
      },
    };
    return el;
  };
  return { createElement: makeEl };
}

function loadWatchersUi() {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'web', 'mm-watchers.js'), 'utf8');
  const document = createFakeDom();
  const window = { __TK_WORDS__: globalThis.__TK_WORDS__ };
  const sandbox = { window, document, Date, Object, Array, String, Number, Boolean, Math, JSON };
  vm.runInNewContext(src, sandbox, { filename: 'mm-watchers.js' });
  return { api: window.__TK_WATCHERS__, document };
}

function walk(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children || []) walk(child, predicate, out);
  return out;
}

function findButton(root, labelPart) {
  return walk(root, (n) => n.tagName === 'button' && String(n.textContent).includes(labelPart))[0] || null;
}

function findFieldControl(form, labelText) {
  const label = walk(form, (n) => n.tagName === 'label' && n.children?.[0]?.textContent === labelText)[0];
  return label ? label.children[1] : null;
}

test('Watchers form renders trust_level and working_ttl_days defaults and toggles disabled dynamically', () => {
  const { api, document } = loadWatchersUi();
  let root = document.createElement('div');
  const ctx = {
    activeTopic: 'topic-alpha',
    watchers: [],
    templates: [],
    items: [],
    sources: [],
    risks: [],
    callTool: async () => ({}),
    onSnapshot: async () => {},
    setStatus: () => {},
    onRerender: () => {
      root = document.createElement('div');
      api.renderWatchersLens(root, ctx);
    },
  };

  api.renderWatchersLens(root, ctx);
  const newBtn = findButton(root, '+ New Watcher');
  assert.ok(newBtn, 'Expected + New Watcher button');
  newBtn.onclick();

  const form = walk(root, (n) => n.tagName === 'form')[0];
  assert.ok(form, 'Expected watcher form');

  const trustSel = findFieldControl(form, 'Capture Trust Level');
  const ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  assert.ok(trustSel && trustSel.tagName === 'select', 'Expected trust_level select');
  assert.ok(ttlInp && ttlInp.tagName === 'input', 'Expected working_ttl_days input');

  assert.deepEqual(
    trustSel.children.map((o) => ({ value: o.value, text: o.textContent, selected: o.selected })),
    [
      { value: 'not checked', text: 'Not Checked (Review Inbox)', selected: true },
      { value: 'working', text: 'Working · Trusted (Auto-Fade)', selected: false },
    ],
  );
  assert.equal(trustSel.value, 'not checked');
  assert.equal(ttlInp.type, 'number');
  assert.equal(ttlInp.min, '1');
  assert.equal(ttlInp.max, '365');
  assert.equal(ttlInp.step, '1');
  assert.equal(ttlInp.value, '30');
  assert.equal(ttlInp.disabled, true);

  trustSel.value = 'working';
  trustSel.onchange();
  assert.equal(ttlInp.disabled, false);

  trustSel.value = 'not checked';
  trustSel.onchange();
  assert.equal(ttlInp.disabled, true);
});

test('Watchers form submits trust_level and clamped working_ttl_days cleanly', async () => {
  const savedCalls = [];
  const statuses = [];
  const { api, document } = loadWatchersUi();
  let root = document.createElement('div');
  const ctx = {
    activeTopic: 'topic-alpha',
    watchers: [],
    templates: [],
    items: [],
    sources: [],
    risks: [],
    callTool: async (name, args) => {
      savedCalls.push({ name, args });
      return {};
    },
    onSnapshot: async () => {},
    setStatus: (msg) => statuses.push(msg),
    onRerender: () => {
      root = document.createElement('div');
      api.renderWatchersLens(root, ctx);
    },
  };

  // New watcher saved as 'working' with out-of-range TTL clamps to 365
  api.renderWatchersLens(root, ctx);
  findButton(root, '+ New Watcher').onclick();
  let form = walk(root, (n) => n.tagName === 'form')[0];
  findFieldControl(form, 'Watcher ID').value = 'watch-clamp-high';
  findFieldControl(form, 'Name').value = 'Clamp High Watcher';
  findFieldControl(form, 'HTTPS Feed URL').value = 'https://www.cisa.gov/feed.xml';
  findFieldControl(form, 'Allowed Hosts (SSRF guard)').value = 'www.cisa.gov';
  let trustSel = findFieldControl(form, 'Capture Trust Level');
  let ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  trustSel.value = 'working';
  trustSel.onchange();
  ttlInp.value = '999';
  await form.onsubmit({ preventDefault() {} });

  assert.equal(savedCalls.length, 1);
  assert.equal(savedCalls[0].name, 'thoughtknot_save_watcher');
  assert.equal(savedCalls[0].args.watcher.trust_level, 'working');
  assert.equal(savedCalls[0].args.watcher.working_ttl_days, 365);
  assert.equal(normaliseWatcherRecord(savedCalls[0].args.watcher).working_ttl_days, 365);

  // New watcher saved as 'working' with blank TTL defaults to 30
  findButton(root, '+ New Watcher').onclick();
  form = walk(root, (n) => n.tagName === 'form')[0];
  findFieldControl(form, 'Watcher ID').value = 'watch-default-ttl';
  findFieldControl(form, 'Name').value = 'Default TTL Watcher';
  findFieldControl(form, 'HTTPS Feed URL').value = 'https://www.cisa.gov/feed.xml';
  findFieldControl(form, 'Allowed Hosts (SSRF guard)').value = 'www.cisa.gov';
  trustSel = findFieldControl(form, 'Capture Trust Level');
  ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  trustSel.value = 'working';
  trustSel.onchange();
  ttlInp.value = '   ';
  await form.onsubmit({ preventDefault() {} });

  assert.equal(savedCalls[1].args.watcher.trust_level, 'working');
  assert.equal(savedCalls[1].args.watcher.working_ttl_days, 30);

  // New watcher saved as 'working' with 0 clamps to 1
  findButton(root, '+ New Watcher').onclick();
  form = walk(root, (n) => n.tagName === 'form')[0];
  findFieldControl(form, 'Watcher ID').value = 'watch-clamp-low';
  findFieldControl(form, 'Name').value = 'Clamp Low Watcher';
  findFieldControl(form, 'HTTPS Feed URL').value = 'https://www.cisa.gov/feed.xml';
  findFieldControl(form, 'Allowed Hosts (SSRF guard)').value = 'www.cisa.gov';
  trustSel = findFieldControl(form, 'Capture Trust Level');
  ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  trustSel.value = 'working';
  trustSel.onchange();
  ttlInp.value = '0';
  await form.onsubmit({ preventDefault() {} });

  assert.equal(savedCalls[2].args.watcher.working_ttl_days, 1);

  // Toggling an existing 'working' watcher back to 'not checked' omits working_ttl_days and normalises cleanly
  const existing = normaliseWatcherRecord({
    id: 'watch-existing-work',
    topic: 'topic-alpha',
    name: 'Existing Working',
    trust_level: 'working',
    working_ttl_days: 15,
    source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
  });
  ctx.watchers = [existing];
  ctx.onRerender();
  findButton(root, '✎ Edit').onclick();
  form = walk(root, (n) => n.tagName === 'form')[0];
  trustSel = findFieldControl(form, 'Capture Trust Level');
  ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  assert.equal(trustSel.value, 'working');
  assert.equal(ttlInp.value, '15');
  assert.equal(ttlInp.disabled, false);

  trustSel.value = 'not checked';
  trustSel.onchange();
  assert.equal(ttlInp.disabled, true);
  await form.onsubmit({ preventDefault() {} });

  assert.equal(savedCalls[3].args.watcher.trust_level, 'not checked');
  assert.equal(Object.prototype.hasOwnProperty.call(savedCalls[3].args.watcher, 'working_ttl_days'), false);
  const toggled = normaliseWatcherRecord(savedCalls[3].args.watcher, existing);
  assert.equal(toggled.trust_level, 'not checked');
  assert.equal(toggled.working_ttl_days, 15);
  assert.equal(statuses.length, 4);
});

test('Watcher cards render Working badge and template cloning preserves trust settings', () => {
  const { api, document } = loadWatchersUi();
  let root = document.createElement('div');
  const ctx = {
    activeTopic: 'topic-alpha',
    watchers: [
      {
        id: 'watch-w1',
        name: 'Working Custom TTL',
        enabled: true,
        trust_level: 'working',
        working_ttl_days: 14,
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
        schedule: { cadence: 'daily' },
      },
      {
        id: 'watch-w2',
        name: 'Working Default TTL',
        enabled: false,
        trust_level: 'working',
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
        schedule: { cadence: 'daily' },
      },
      {
        id: 'watch-nc',
        name: 'Not Checked Watcher',
        enabled: false,
        trust_level: 'not checked',
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
        schedule: { cadence: 'daily' },
      },
    ],
    templates: [
      {
        template_id: 'tpl-work',
        name: 'Trusted Feed Template',
        description: 'Starts with working trust settings',
        trust_level: 'working',
        working_ttl_days: 21,
        schedule: { cadence: 'daily', interval_minutes: 1440 },
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
        applicability: { use_assets: true, keywords: [], min_severity: 'medium' },
        analysis: { mode: 'deterministic' },
      },
    ],
    items: [],
    sources: [],
    risks: [],
    callTool: async () => ({}),
    onSnapshot: async () => {},
    setStatus: () => {},
    onRerender: () => {
      root = document.createElement('div');
      api.renderWatchersLens(root, ctx);
    },
  };

  api.renderWatchersLens(root, ctx);
  const badgeTexts = walk(root, (n) => String(n.className).includes('mm-badge')).map((n) => n.textContent);
  assert.equal(badgeTexts.filter((t) => t === 'Working · 14d').length, 1);
  assert.equal(badgeTexts.filter((t) => t === 'Working · 30d').length, 1);
  assert.equal(badgeTexts.filter((t) => t.startsWith('Working · ')).length, 2);

  // Template cloning preserves trust_level and working_ttl_days
  findButton(root, '+ Trusted Feed Template').onclick();
  const form = walk(root, (n) => n.tagName === 'form')[0];
  const trustSel = findFieldControl(form, 'Capture Trust Level');
  const ttlInp = findFieldControl(form, 'Working Auto-Fade (days)');
  assert.equal(trustSel.value, 'working');
  assert.equal(ttlInp.value, '21');
  assert.equal(ttlInp.disabled, false);
});

test('Watchers form sets cve_delta defaults on adapter change and shows Areas of Interest hint', async () => {
  const savedCalls = [];
  const { api, document } = loadWatchersUi();
  let root = document.createElement('div');
  const ctx = {
    activeTopic: 'topic-alpha',
    watchers: [
      normaliseWatcherRecord({
        id: 'watch-rss-existing',
        topic: 'topic-alpha',
        name: 'Existing RSS',
        schedule: { cadence: 'daily', interval_minutes: 1440 },
        source: {
          adapter: 'rss',
          url: 'https://www.cisa.gov/feed.xml',
          allowed_hosts: ['www.cisa.gov'],
          max_items: 20,
        },
      }),
    ],
    templates: [],
    items: [],
    sources: [],
    risks: [],
    callTool: async (name, args) => {
      savedCalls.push({ name, args });
      return {};
    },
    onSnapshot: async () => {},
    setStatus: () => {},
    onRerender: () => {
      root = document.createElement('div');
      api.renderWatchersLens(root, ctx);
    },
  };

  api.renderWatchersLens(root, ctx);
  findButton(root, '+ New Watcher').onclick();
  let form = walk(root, (n) => n.tagName === 'form')[0];
  assert.ok(
    walk(form, (n) => String(n.textContent || '').includes('Keywords: / Stack:')).length > 0,
    'Expected Areas of Interest format hint',
  );
  findFieldControl(form, 'Watcher ID').value = 'watch-cve-new';
  findFieldControl(form, 'Name').value = 'New CVE Stream';
  findFieldControl(form, 'HTTPS Feed URL').value =
    'https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json';
  findFieldControl(form, 'Allowed Hosts (SSRF guard)').value = 'raw.githubusercontent.com, www.cisa.gov';
  let adapterSel = findFieldControl(form, 'Source Adapter');
  let cadenceSel = findFieldControl(form, 'Schedule Cadence');
  adapterSel.value = 'cve_delta';
  adapterSel.onchange();
  assert.equal(cadenceSel.value, '15m');
  await form.onsubmit({ preventDefault() {} });
  assert.equal(savedCalls[0].args.watcher.schedule.cadence, '15m');
  assert.equal(savedCalls[0].args.watcher.source.max_items, 100);
  assert.equal(savedCalls[0].args.watcher.applicability.use_interests, false);

  // Switching an existing watcher to cve_delta updates max_items (20 -> 100) and cadence (daily -> 15m)
  findButton(root, '✎ Edit').onclick();
  form = walk(root, (n) => n.tagName === 'form')[0];
  adapterSel = findFieldControl(form, 'Source Adapter');
  cadenceSel = findFieldControl(form, 'Schedule Cadence');
  adapterSel.value = 'cve_delta';
  adapterSel.onchange();
  assert.equal(cadenceSel.value, '15m');
  await form.onsubmit({ preventDefault() {} });
  assert.equal(savedCalls[1].args.watcher.schedule.cadence, '15m');
  assert.equal(savedCalls[1].args.watcher.source.max_items, 100);
});
