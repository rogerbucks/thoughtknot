process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { PAGE_WORDS } from './page-words.mjs';

const FIXED_NOW = Date.parse('2026-12-30T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function makeClassList(el) {
  const tokens = () =>
    new Set(
      String(el.className || '')
        .split(/\s+/)
        .filter(Boolean),
    );
  const write = (set) => {
    el.className = Array.from(set).join(' ');
  };
  return {
    add(...names) {
      const s = tokens();
      for (const n of names) if (n) s.add(n);
      write(s);
    },
    remove(...names) {
      const s = tokens();
      for (const n of names) s.delete(n);
      write(s);
    },
    toggle(name, force) {
      const s = tokens();
      const shouldAdd = force === undefined ? !s.has(name) : Boolean(force);
      if (shouldAdd) s.add(name);
      else s.delete(name);
      write(s);
      return shouldAdd;
    },
    contains(name) {
      return tokens().has(name);
    },
  };
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  if (sel.startsWith('.')) return el.classList && el.classList.contains(sel.slice(1));
  if (sel.startsWith('#')) return el.getAttribute && el.getAttribute('id') === sel.slice(1);
  return String(el.tagName || '').toUpperCase() === sel.toUpperCase();
}

function makeEl(tag) {
  const attrs = {};
  const el = {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    type: '',
    checked: false,
    disabled: false,
    open: false,
    style: {},
    attrs,
    children: [],
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    removeAttribute(k) {
      delete attrs[k];
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (matchesSimpleSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
  };
  el.classList = makeClassList(el);
  return el;
}

function loadShellAgnostic({ withScorer = true } = {}) {
  const scoreCode = fs.readFileSync(new URL('../web/mm-review-scoring.js', import.meta.url), 'utf8');
  const inboxCode = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const doc = {
    activeElement: null,
    createElement: makeEl,
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
  };
  const sandbox = {
    window: { ...PAGE_WORDS, innerWidth: 1024 },
    document: doc,
    URL,
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    JSON,
    Error,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
  };
  if (withScorer) vm.runInNewContext(scoreCode, sandbox, { filename: 'mm-review-scoring.js' });
  vm.runInNewContext(inboxCode, sandbox, { filename: 'mm-review-inbox.js' });
  return {
    api: sandbox.window.__TK_REVIEW_INBOX__,
    scorer: sandbox.window.__TK_REVIEW_SCORING__ || null,
    doc,
    win: sandbox.window,
    inboxCode,
    scoreCode,
  };
}

function collectText(node) {
  if (!node) return '';
  return [node.textContent, ...(node.children || []).map(collectText)].filter(Boolean).join(' | ');
}

function findAll(node, pred, out = []) {
  if (!node) return out;
  if (pred(node)) out.push(node);
  for (const c of node.children || []) findAll(c, pred, out);
  return out;
}

function hasClass(node, cls) {
  return String(node?.className || '')
    .split(/\s+/)
    .includes(cls);
}

test('Review Inbox v2 Slice 5: shell-agnostic contract works with zero mcp-app globals or __TK_RERENDER__', () => {
  const { api, win } = loadShellAgnostic();
  assert.equal('__TK_RERENDER__' in win, false);
  assert.equal('callTool' in win, false);
  assert.equal('__tkHostApi' in win, false);

  let rerenders = 0;
  const dataset = {
    items: [
      {
        id: 'n-1',
        name: 'First item',
        trust_status: 'not checked',
        source: 'intake',
        updated_at: '2026-12-28T00:00:00Z',
      },
      {
        id: 'n-2',
        name: 'Second item',
        trust_status: 'not checked',
        source: 'intake',
        updated_at: '2026-12-27T00:00:00Z',
      },
    ],
    nowMs: FIXED_NOW,
    onRerender: () => {
      rerenders += 1;
    },
  };

  // Summary keeps all required v1/v2 keys
  const summary = api.computeInboxSummary(dataset);
  for (const k of [
    'openSignals',
    'needsCheck',
    'openComments',
    'workingConflictAlerts',
    'totalOpen',
    'foldedEdgeCount',
    'foldedEdgesByParent',
    'handledCount',
    'perCollectionCounts',
    'clusters',
    'snoozedCount',
    'snoozedItems',
    'actionableClusterCount',
  ]) {
    assert.ok(k in summary, `Missing summary key ${k}`);
  }

  // Checkbox selection triggers host onRerender without global __TK_RERENDER__
  const tree = api.renderReviewInbox(dataset);
  const cbs = findAll(tree, (n) => hasClass(n, 'mm-rv-select-cb'));
  assert.equal(cbs.length, 2);
  cbs[0].onchange({ stopPropagation() {}, target: { checked: true } });
  assert.equal(rerenders, 1);
  assert.deepEqual(api.getSelectedKeys(), ['needs_check:items:n-1']);

  // Also works cleanly with neither onRerender nor __TK_RERENDER__
  api.resetViewState();
  const bareTree = api.renderReviewInbox({ items: dataset.items, nowMs: FIXED_NOW });
  const bareCb = findAll(bareTree, (n) => hasClass(n, 'mm-rv-select-cb'))[0];
  bareCb.onchange({ stopPropagation() {}, target: { checked: true } });
  assert.deepEqual(api.getSelectedKeys(), ['needs_check:items:n-1']);
});

test('Review Inbox v2 Slice 5: batch bar actions, select all/clear, zero official button, zero permanent delete', () => {
  const { api } = loadShellAgnostic();
  const calls = [];
  const dataset = {
    items: [
      {
        id: 'hi',
        name: 'High confidence note',
        trust_status: 'not checked',
        source: 'watcher_capture',
        source_ids: ['src-a', 'src-b'],
        updated_at: '2026-12-29T00:00:00Z',
        sha256: 'abc123',
      },
      {
        id: 'lo',
        name: 'Low confidence note',
        trust_status: 'not checked',
        source: 'ai',
      },
    ],
    feeds: [{ id: 'sig-1', title: 'Incoming feed item', status: 'open', channel: 'manual' }],
    nowMs: FIXED_NOW,
    onAcceptNeedsCheck: (col, rec) => calls.push({ act: 'accept', col, id: rec.id }),
    onMarkWorkingNeedsCheck: (col, rec) => calls.push({ act: 'working', col, id: rec.id }),
    onSnoozeReviewItem: (col, rec, patch) => calls.push({ act: 'snooze', col, id: rec.id, preset: patch.preset }),
    onDismissNeedsCheck: (col, rec) => calls.push({ act: 'dismiss_nc', col, id: rec.id }),
    onDismissSignal: (rec) => calls.push({ act: 'dismiss_sig', id: rec.id }),
    onGroupReviewItem: (col, rec, matches) => calls.push({ act: 'group', col, id: rec.id, matches }),
    onRequestOfficialConfirm: (col, rec) => calls.push({ act: 'official', col, id: rec.id }),
  };

  // Hidden when nothing selected
  const initial = api.renderReviewInbox(dataset);
  assert.equal(findAll(initial, (n) => hasClass(n, 'mm-rv-batch-bar')).length, 0);

  // Select 1 card -> batch bar visible, Select all visible selects remaining cards, zero Official button in bar
  api.setSelectedKeys(['needs_check:items:hi']);
  const oneSelected = api.renderReviewInbox(dataset);
  const bar = findAll(oneSelected, (n) => hasClass(n, 'mm-rv-batch-bar'))[0];
  assert.ok(bar, 'batch bar must appear when 1+ cards selected');
  assert.equal(
    /official/i.test(collectText(bar).replace(/never Official/gi, '')),
    false,
    'batch bar must NEVER expose an Official promotion button',
  );

  const selectAllBtn = findAll(bar, (n) => hasClass(n, 'mm-rv-batch-select-all'))[0];
  selectAllBtn.onclick({ stopPropagation() {} });
  assert.equal(api.getSelectedKeys().length, 3);

  // Group picks highest-confidence primary (hi) and links duplicates (lo, sig-1)
  const groupView = api.renderReviewInbox(dataset);
  const groupBtn = findAll(groupView, (n) => hasClass(n, 'mm-rv-batch-group'))[0];
  groupBtn.onclick({ stopPropagation() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { act: 'group', col: 'items', id: 'hi', matches: ['feeds/sig-1', 'items/lo'] },
  ]);

  // Batch Snooze (3 days)
  calls.length = 0;
  api.setSelectedKeys(['needs_check:items:hi', 'needs_check:items:lo']);
  const snoozeView = api.renderReviewInbox(dataset);
  const snooze3d = findAll(snoozeView, (n) => hasClass(n, 'mm-rv-batch-snooze-opt') && n.textContent === '3 days')[0];
  snooze3d.onclick({ stopPropagation() {} });
  assert.deepEqual(calls, [
    { act: 'snooze', col: 'items', id: 'hi', preset: '3d' },
    { act: 'snooze', col: 'items', id: 'lo', preset: '3d' },
  ]);

  // Batch Dismiss is strictly reversible (never calls permanent delete)
  calls.length = 0;
  api.setSelectedKeys(['needs_check:items:hi', 'signal:feeds:sig-1']);
  const dismissView = api.renderReviewInbox(dataset);
  const dismissBtn = findAll(dismissView, (n) => hasClass(n, 'mm-rv-batch-dismiss'))[0];
  dismissBtn.onclick({ stopPropagation() {} });
  assert.deepEqual(calls, [
    { act: 'dismiss_nc', col: 'items', id: 'hi' },
    { act: 'dismiss_sig', id: 'sig-1' },
  ]);
  assert.equal(
    calls.some((c) => /delete/i.test(c.act)),
    false,
  );
  assert.equal(
    calls.some((c) => c.act === 'official'),
    false,
  );

  // Clear button clears selection
  api.setSelectedKeys(['needs_check:items:hi']);
  const clearView = api.renderReviewInbox(dataset);
  findAll(clearView, (n) => hasClass(n, 'mm-rv-batch-clear'))[0].onclick({ stopPropagation() {} });
  assert.deepEqual(api.getSelectedKeys(), []);
});

test('Review Inbox v2 Slice 5: blocks batch Accept and Working on contradiction, date_clash, and budget_clash', () => {
  const { api } = loadShellAgnostic();
  const accepted = [];
  const worked = [];
  const dataset = {
    items: [
      { id: 'safe-1', name: 'Clean intake note', trust_status: 'not checked', source: 'intake' },
      { id: 'cf-contra', name: 'Release Gate', status: 'rejected', trust_status: 'not checked' },
      {
        id: 'cf-date',
        name: 'Late Launch',
        trust_status: 'not checked',
        due_date: '2026-12-20',
        depends_on: ['dep-late'],
      },
      {
        id: 'cf-budget',
        name: 'Overrun Spend',
        trust_status: 'not checked',
        due_date: '2027-01-15',
        amount: 50000,
        budget: 20000,
      },
    ],
    decisions: [{ id: 'd-off', title: 'Release Gate', status: 'approved', trust_status: 'official' }],
    schedule: [{ id: 'dep-late', title: 'Prerequisite', due_date: '2027-02-01', trust_status: 'working' }],
    derived: { spend_plan: { crunch_months: ['2027-01'] } },
    nowMs: FIXED_NOW,
    onAcceptNeedsCheck: (col, rec) => accepted.push(`${col}/${rec.id}`),
    onMarkWorkingNeedsCheck: (col, rec) => worked.push(`${col}/${rec.id}`),
  };

  // All 3 hard conflict cards blocked when selected alone (batch Accept)
  const conflictKeys = ['needs_check:items:cf-contra', 'needs_check:items:cf-date', 'needs_check:items:cf-budget'];
  api.setSelectedKeys(conflictKeys);
  const allBlockedTree = api.renderReviewInbox(dataset);
  findAll(allBlockedTree, (n) => hasClass(n, 'mm-rv-batch-accept'))[0].onclick({ stopPropagation() {} });
  assert.deepEqual(accepted, []);
  const acceptNotice = api.getBatchNotice();
  assert.equal(acceptNotice.tone, 'risk');
  assert.match(acceptNotice.text, /Blocked batch Accept/i);
  assert.match(acceptNotice.text, /Contradiction/i);
  assert.match(acceptNotice.text, /Date clash/i);
  assert.match(acceptNotice.text, /Budget clash/i);

  // Batch Working also refuses all-conflicting selection
  findAll(api.renderReviewInbox(dataset), (n) => hasClass(n, 'mm-rv-batch-working'))[0].onclick({
    stopPropagation() {},
  });
  assert.deepEqual(worked, []);
  assert.match(api.getBatchNotice().text, /Blocked batch Working/i);

  // Mixed selection: safe card proceeds while conflicting cards are skipped with notice
  api.setSelectedKeys(['needs_check:items:safe-1', ...conflictKeys]);
  const mixedTree = api.renderReviewInbox(dataset);
  findAll(mixedTree, (n) => hasClass(n, 'mm-rv-batch-accept'))[0].onclick({ stopPropagation() {} });
  assert.deepEqual(accepted, ['items/safe-1']);
  assert.equal(api.getBatchNotice().tone, 'warn');
  assert.match(api.getBatchNotice().text, /Skipped 3 card\(s\) with hard conflict/i);
  assert.deepEqual(api.getSelectedKeys().sort(), conflictKeys.sort());

  // Same mixed guard for batch Working
  api.setSelectedKeys(['needs_check:items:safe-1', 'needs_check:items:cf-budget']);
  const mixedWork = api.renderReviewInbox(dataset);
  findAll(mixedWork, (n) => hasClass(n, 'mm-rv-batch-working'))[0].onclick({ stopPropagation() {} });
  assert.deepEqual(worked, ['items/safe-1']);
  assert.match(api.getBatchNotice().text, /Skipped 1 card\(s\) with hard conflict/i);
});

test('Review Inbox v2 Slice 5: keyboard shortcuts, editable focus guard, and 6-second Undo toast', () => {
  const { api, doc } = loadShellAgnostic();
  const events = [];
  const dataset = {
    items: [
      { id: 'k-1', name: 'First urgent', priority: 'urgent', trust_status: 'not checked' },
      { id: 'k-2', name: 'Second urgent', priority: 'urgent', trust_status: 'not checked' },
    ],
    nowMs: FIXED_NOW,
    onAcceptNeedsCheck: (col, rec) => events.push({ act: 'accept', id: rec.id }),
    onMarkWorkingNeedsCheck: (col, rec) => events.push({ act: 'working', id: rec.id }),
    onSnoozeReviewItem: (col, rec, patch) => events.push({ act: 'snooze', id: rec.id, preset: patch.preset }),
    onDismissNeedsCheck: (col, rec) => events.push({ act: 'dismiss', id: rec.id }),
    onOpenRecord: (col, rec) => events.push({ act: 'open', id: rec.id }),
    onUndoAction: (snaps) => events.push({ act: 'undo', ids: snaps.map((s) => s.rec.id) }),
  };

  let tree = api.renderReviewInbox(dataset);
  const fire = (key, target = null, extra = {}) => {
    tree.onkeydown({ key, target, preventDefault() {}, ...extra });
  };

  // Focus guards ignore input, textarea, select, and contenteditable
  for (const editable of [
    { tagName: 'INPUT' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
    { tagName: 'DIV', getAttribute: (k) => (k === 'contenteditable' ? 'true' : null) },
  ]) {
    fire('j', editable);
    assert.equal(api.getFocusedKey(), null, `shortcut must ignore ${editable.tagName}`);
  }
  doc.activeElement = { tagName: 'INPUT' };
  fire('j');
  assert.equal(api.getFocusedKey(), null, 'shortcut must ignore activeElement input');
  doc.activeElement = null;

  const root = doc.documentElement;
  doc.documentElement = { dataset: { letterKeys: 'off' } };
  fire('j');
  assert.equal(api.getFocusedKey(), null, 'letters do nothing while one-letter shortcuts are off');
  doc.documentElement = root;

  // j / k navigate focus ring
  fire('j');
  assert.equal(api.getFocusedKey(), 'needs_check:items:k-1');
  tree = api.renderReviewInbox(dataset);
  const focusedCard = findAll(tree, (n) => hasClass(n, 'is-focused'))[0];
  assert.ok(focusedCard, 'focused card should carry is-focused class');

  fire('j');
  assert.equal(api.getFocusedKey(), 'needs_check:items:k-2');
  fire('k');
  assert.equal(api.getFocusedKey(), 'needs_check:items:k-1');

  // x toggles checkbox selection
  fire('x');
  assert.deepEqual(api.getSelectedKeys(), ['needs_check:items:k-1']);
  fire('x');
  assert.deepEqual(api.getSelectedKeys(), []);

  // o and Enter toggle Preview
  tree = api.renderReviewInbox(dataset);
  const preview = findAll(tree, (n) => hasClass(n, 'mm-rv-preview'))[0];
  assert.equal(preview.open, false);
  fire('o');
  assert.equal(preview.open, true);
  fire('Enter');
  assert.equal(preview.open, false);

  // e opens record drawer/inspector
  fire('e');
  assert.deepEqual(events.at(-1), { act: 'open', id: 'k-1' });

  // a, w, s, d trigger actions and queue 6-second Undo toast
  fire('a');
  assert.deepEqual(events.at(-1), { act: 'accept', id: 'k-1' });
  fire('w');
  assert.deepEqual(events.at(-1), { act: 'working', id: 'k-1' });
  fire('s');
  assert.deepEqual(events.at(-1), { act: 'snooze', id: 'k-1', preset: '3d' });
  fire('d');
  assert.deepEqual(events.at(-1), { act: 'dismiss', id: 'k-1' });

  const toast = api.getUndoToast();
  assert.ok(toast && toast.expiresAt === FIXED_NOW + 6000, 'Undo toast must have 6s TTL');
  tree = api.renderReviewInbox(dataset);
  const undoToastEl = findAll(tree, (n) => hasClass(n, 'mm-rv-undo-toast'))[0];
  assert.ok(undoToastEl);

  // u triggers undo
  fire('u');
  assert.deepEqual(JSON.parse(JSON.stringify(events.at(-1))), { act: 'undo', ids: ['k-1'] });
  assert.equal(api.getUndoToast(), null);

  // Button click also triggers undo
  fire('a');
  tree = api.renderReviewInbox(dataset);
  findAll(tree, (n) => hasClass(n, 'mm-rv-undo-btn'))[0].onclick({ stopPropagation() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(events.at(-1))), { act: 'undo', ids: ['k-1'] });

  // Expired toast cannot undo
  fire('a');
  const didUndoAfterExpiry = api.triggerUndo(FIXED_NOW + 6001 + DAY_MS);
  assert.equal(didUndoAfterExpiry, false);
});

test('Review Inbox v2 Slice 5: / and /app mounting parity, CSP safety, and zero unsafe DOM sinks', () => {
  const indexHtml = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const appJs = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const mcpAppJs = fs.readFileSync(new URL('../web/mcp-app.js', import.meta.url), 'utf8');
  const serverStatic = fs.readFileSync(new URL('../src/server-static.mjs', import.meta.url), 'utf8');
  const inboxJs = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const scoringJs = fs.readFileSync(new URL('../web/mm-review-scoring.js', import.meta.url), 'utf8');

  // Script ordering and Review tab markup on /
  const scorePos = indexHtml.indexOf('src="/mm-review-scoring.js"');
  const inboxPos = indexHtml.indexOf('src="/mm-review-inbox.js"');
  const appPos = indexHtml.indexOf('src="/app.js"');
  assert.ok(scorePos > 0 && inboxPos > scorePos && appPos > inboxPos, 'index.html must load scoring -> inbox -> app');
  assert.ok(indexHtml.includes('href="/review-inbox.css"'), 'index.html must link /review-inbox.css');
  assert.ok(indexHtml.includes('id="btn-view-review"'), 'index.html must include Review tab button');
  assert.ok(indexHtml.includes('id="review-wrap"'), 'index.html must include #review-wrap container');

  // No inline script event handlers added
  assert.equal(/\son[a-z]+\s*=/i.test(indexHtml), false, 'index.html must have zero inline handlers');
  // Root CSP stays strict script-src 'self'
  assert.match(serverStatic, /script-src 'self';/);

  // Both shells wire onRerender and onUndoAction cleanly
  assert.ok(appJs.includes('window.__TK_REVIEW_INBOX__'));
  assert.ok(appJs.includes('onRerender:'));
  assert.ok(appJs.includes('onUndoAction:'));
  assert.ok(appJs.includes('onRequestOfficialConfirm:'));
  assert.ok(appJs.includes('updateReviewBadge'));
  assert.ok(mcpAppJs.includes('onRerender:'));
  assert.ok(mcpAppJs.includes('onUndoAction:'));

  // Zero unsafe HTML/prompt sinks
  for (const [label, src] of [
    ['mm-review-inbox.js', inboxJs],
    ['mm-review-scoring.js', scoringJs],
    ['app.js', appJs],
  ]) {
    const stripped = src.replace(/\/\/.*$/gm, '');
    assert.equal(
      /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|window\.prompt\s*\(/.test(stripped),
      false,
      `unsafe HTML/prompt sink in ${label}`,
    );
  }
});
