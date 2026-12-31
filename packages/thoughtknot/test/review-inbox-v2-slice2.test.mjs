process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { PAGE_WORDS } from './page-words.mjs';

const FIXED_NOW = Date.parse('2026-12-30T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function loadReviewInbox(innerWidth = 1024) {
  const code = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const makeEl = (tag) => ({
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    style: {},
    children: [],
    open: false,
    appendChild(c) {
      this.children.push(c);
      return c;
    },
  });
  let rerenderCount = 0;
  const sandbox = {
    window: {
      ...PAGE_WORDS,
      innerWidth,
      __TK_RERENDER__: () => {
        rerenderCount += 1;
      },
    },
    document: { createElement: makeEl },
  };
  vm.runInNewContext(code, sandbox);
  return { api: sandbox.window.__TK_REVIEW_INBOX__, code, getRerenderCount: () => rerenderCount };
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

function makeMixedDataset() {
  return {
    feeds: [
      { id: 'sig-1', title: 'Urgent outage', status: 'open', priority: 'urgent', channel: 'alerts' },
      { id: 'sig-done', title: 'Closed alert', status: 'resolved' },
    ],
    items: [
      { id: 'conf-1', name: 'Conflicting spec', trust_status: 'not checked', conflict: true },
      { id: 'goal-1', name: 'Milestone review', trust_status: 'not checked', goal: 'Q1 Launch', priority: 'medium' },
      {
        id: 'w-1',
        name: 'Watcher capture 1',
        trust_status: 'not checked',
        priority: 'low',
        control: { source: 'watcher_artefact' },
      },
      {
        id: 'w-2',
        name: 'Watcher capture 2',
        trust_status: 'not checked',
        priority: 'low',
        control: { source: 'watcher_artefact' },
      },
      {
        id: 'w-3',
        name: 'Watcher capture 3',
        trust_status: 'not checked',
        priority: 'low',
        control: { source: 'watcher_artefact' },
      },
      {
        id: 'w-4',
        name: 'Watcher capture 4',
        trust_status: 'not checked',
        priority: 'low',
        control: { source: 'watcher_artefact' },
      },
    ],
    files: [{ id: 'f-1', name: 'brief.pdf', trust_status: 'not checked', priority: 'low' }],
    sources: [{ id: 's-1', name: 'Ref doc', trust_status: 'not checked', priority: 'low' }],
    relations: [
      {
        id: 'rel-cite',
        from: 'items/conf-1',
        to: 'sources/s-1',
        kind: 'cites',
        label: 'cites reference',
        trust_status: 'not checked',
      },
    ],
    comments: [
      { id: 'c-1', itemId: 'goal-1', kind: 'action', status: 'open', body: 'Check timeline' },
      { id: 'c-done', itemId: 'goal-1', kind: 'note', status: 'dismissed', body: 'Done' },
    ],
  };
}

test('Review Inbox v2 Slice 2: backward-compatible summary keys and new cluster/snooze keys', () => {
  const { api } = loadReviewInbox();
  const data = makeMixedDataset();
  const summary = api.computeInboxSummary({ ...data, nowMs: FIXED_NOW });

  const requiredKeys = [
    'openSignals',
    'needsCheck',
    'openComments',
    'totalOpen',
    'foldedEdgeCount',
    'foldedEdgesByParent',
    'handledCount',
    'handledSignals',
    'handledComments',
    'handledNeedsCheck',
    'perCollectionCounts',
    'clusters',
    'snoozedCount',
    'snoozedItems',
    'actionableClusterCount',
  ];
  for (const key of requiredKeys) {
    assert.ok(key in summary, `Missing summary key: ${key}`);
  }

  assert.equal(summary.openSignals.length, 1);
  assert.equal(summary.openComments.length, 1);
  assert.equal(summary.foldedEdgeCount, 1);
  assert.equal(summary.handledCount, 2);
  assert.equal(summary.snoozedCount, 0);
  // 4 watcher items collapse into 1 bundle; conf-1, sig-1, c-1, goal-1, f-1 = 5 + 1 bundle = 6 units
  assert.equal(summary.actionableClusterCount, 6);
  assert.ok(summary.actionableClusterCount < summary.totalOpen);
});

test('Review Inbox v2 Slice 2: Clustered Queue lanes, grouping axes, and max-2 auto-expand', () => {
  const { api } = loadReviewInbox();
  const data = makeMixedDataset();

  const defaultTree = api.renderReviewInbox({ ...data, nowMs: FIXED_NOW });
  const defaultGroups = findAll(defaultTree, (n) => n.className === 'tk-pub-card mm-rv-group');
  assert.deepEqual(
    defaultGroups.map((g) => g.children[0].children[0].textContent.replace(/\s*\(\d+\)$/, '')),
    ['⚠ Conflicts & Checks', '🔥 Urgent', '🎯 Goal / topic', '📦 Routine Bundles'],
  );
  // Max 2 auto-expanded on load: Conflicts & Checks + Urgent
  assert.deepEqual(
    defaultGroups.map((g) => g.open),
    [true, true, false, false],
  );

  // Switch to Urgency axis
  const urgencySummary = api.computeInboxSummary({ ...data, groupBy: 'urgency', nowMs: FIXED_NOW });
  assert.deepEqual(
    Array.from(urgencySummary.clusters, (c) => c.key),
    ['u_critical', 'u_high', 'u_medium', 'u_low'],
  );

  // Switch to Source axis
  const sourceSummary = api.computeInboxSummary({ ...data, groupBy: 'source', nowMs: FIXED_NOW });
  assert.ok(sourceSummary.clusters.some((c) => c.key === 'source:watcher'));
  const watcherCluster = sourceSummary.clusters.find((c) => c.key === 'source:watcher');
  assert.equal(watcherCluster.units.length, 1);
  assert.equal(watcherCluster.units[0].kind, 'bundle');
  assert.equal(watcherCluster.units[0].count, 4);

  // Mode & group buttons trigger rerender
  const groupBtns = findAll(defaultTree, (n) => n.tagName === 'BUTTON' && n.textContent === 'Source');
  assert.equal(groupBtns.length, 1);
  groupBtns[0].onclick();
  assert.equal(api.getGroupBy(), 'source');
});

test('Review Inbox v2 Slice 2: Focus Deck Next 3 mode shows top 3 cards and collapsed backlog counter', () => {
  const { api } = loadReviewInbox();
  const data = makeMixedDataset();
  const tree = api.renderReviewInbox({ ...data, mode: 'focus', nowMs: FIXED_NOW });

  const cards = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-card');
  assert.equal(cards.length, 3);
  assert.ok(collectText(cards[0]).includes('Conflicting spec'));

  const backlog = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-backlog');
  assert.equal(backlog.length, 1);
  assert.equal(backlog[0].open, false);
  const backlogText = collectText(backlog[0]);
  // 9 active unsnoozed items total -> 3 shown, 6 in backlog
  assert.ok(backlogText.includes('Backlog (6 more waiting)'));
});

test('Review Inbox v2 Slice 2: 5/3 card caps with inline Show next 5 of N and narrow pane support', () => {
  const { api } = loadReviewInbox(1024);
  // 12 urgent items with distinct sources so they do not bundle
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: `urg-${i}`,
    name: `Urgent item ${i}`,
    trust_status: 'not checked',
    priority: 'urgent',
  }));

  const desktopTree = api.renderReviewInbox({ items, nowMs: FIXED_NOW });
  const desktopGroup = findAll(desktopTree, (n) => n.className === 'tk-pub-card mm-rv-group')[0];
  const desktopCards = findAll(desktopGroup, (n) => n.className === 'tk-pub-card mm-rv-card');
  assert.equal(desktopCards.length, 5);
  assert.ok(collectText(desktopGroup).includes('Show next 5 of 7'));

  // Click Show next 5 of 7 -> 10 cards shown, 2 remaining
  const moreBtn = findAll(desktopGroup, (n) => n.className === 'mm-icon-btn mm-rv-more-btn')[0];
  moreBtn.onclick({ stopPropagation() {} });
  const expandedTree = api.renderReviewInbox({ items, nowMs: FIXED_NOW });
  const expandedGroup = findAll(expandedTree, (n) => n.className === 'tk-pub-card mm-rv-group')[0];
  assert.equal(findAll(expandedGroup, (n) => n.className === 'tk-pub-card mm-rv-card').length, 10);
  assert.ok(collectText(expandedGroup).includes('Show next 2 of 2'));

  // Narrow pane (< 640px) caps at 3 cards per open group
  const narrow = loadReviewInbox(480);
  const narrowTree = narrow.api.renderReviewInbox({ items, nowMs: FIXED_NOW });
  const narrowGroup = findAll(narrowTree, (n) => n.className === 'tk-pub-card mm-rv-group')[0];
  assert.equal(findAll(narrowGroup, (n) => n.className === 'tk-pub-card mm-rv-card').length, 3);
  assert.ok(collectText(narrowGroup).includes('Show next 3 of 9'));
});

test('Review Inbox v2 Slice 2: snooze presets, collapsed Snoozed (N), auto re-surface, and 3x nudge badge', () => {
  const { api } = loadReviewInbox();
  const futureIso = new Date(FIXED_NOW + 3 * DAY_MS).toISOString();
  const pastIso = new Date(FIXED_NOW - DAY_MS).toISOString();

  const items = [
    {
      id: 'snz-active',
      name: 'Quiet until next week',
      trust_status: 'not checked',
      properties: { review: { snoozed_until: futureIso, snooze_count: 1 } },
    },
    {
      id: 'snz-due',
      name: 'Re-surfaced repeat',
      trust_status: 'not checked',
      properties: { review: { snoozed_until: pastIso, snooze_count: 3 } },
    },
    {
      id: 'snz-fresh',
      name: 'Fresh item',
      trust_status: 'not checked',
    },
  ];

  const summary = api.computeInboxSummary({ items, nowMs: FIXED_NOW });
  assert.equal(summary.snoozedCount, 1);
  assert.equal(summary.snoozedItems[0].rec.id, 'snz-active');
  // snz-due auto-resurfaced, snz-fresh active -> 2 open
  assert.equal(summary.totalOpen, 2);
  assert.equal(summary.actionableClusterCount, 2);

  const calls = [];
  const tree = api.renderReviewInbox({
    items,
    nowMs: FIXED_NOW,
    onSnoozeReviewItem: (col, rec, info) => calls.push({ col, id: rec.id, info }),
  });

  const fullText = collectText(tree);
  assert.ok(fullText.includes('Snoozed (1)'));
  assert.ok(fullText.includes('↻ 3× snoozed — decide?'));

  // Trigger a snooze preset button ("Next week")
  const weekBtn = findAll(tree, (n) => n.tagName === 'BUTTON' && n.textContent === 'Next week')[0];
  assert.ok(weekBtn);
  weekBtn.onclick({ stopPropagation() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].info.preset, 'week');
  assert.equal(calls[0].info.snoozed_until, new Date(FIXED_NOW + 7 * DAY_MS).toISOString());
  assert.ok(calls[0].info.snooze_count >= 1);

  // Trigger Unsnooze inside collapsed Snoozed section
  const snoozedEl = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-snoozed')[0];
  assert.equal(snoozedEl.open, false);
  const unsnoozeBtn = findAll(snoozedEl, (n) => n.tagName === 'BUTTON' && n.textContent === '↺ Unsnooze')[0];
  assert.ok(unsnoozeBtn);
  unsnoozeBtn.onclick({ stopPropagation() {} });
  assert.equal(calls[1].id, 'snz-active');
  assert.equal(calls[1].info.snoozed_until, null);
  assert.equal(calls[1].info.snooze_count, 1);
});

test('Review Inbox v2 Slice 2: mcp-app header badge uses the count of what is to be looked at and no unsafe sinks exist', () => {
  const { code } = loadReviewInbox();
  const stripped = code.replace(/\/\/.*$/gm, '');
  assert.equal(/\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|window\.prompt\s*\(/.test(stripped), false);

  const mcpAppJs = fs.readFileSync(new URL('../web/mcp-app.js', import.meta.url), 'utf8');
  assert.ok(mcpAppJs.includes('reviewSummary.toLookAt'));
  assert.ok(mcpAppJs.includes('onSnoozeReviewItem'));
  assert.ok(mcpAppJs.includes('snoozed_until'));
  assert.ok(mcpAppJs.includes('snooze_count'));
  // Ensure snooze handler does not promote to official
  const snoozeBlock = mcpAppJs.slice(mcpAppJs.indexOf('onSnoozeReviewItem:'), mcpAppJs.indexOf('onOpenRecord:'));
  assert.equal(snoozeBlock.includes("'official'"), false);
  assert.equal(snoozeBlock.includes('"official"'), false);
});
