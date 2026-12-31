process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { PAGE_WORDS } from './page-words.mjs';

const FIXED_NOW = Date.parse('2026-12-30T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function makeEl(tag) {
  const attrs = {};
  const classList = {
    add(...names) {
      const set = new Set((el.className || '').split(/\s+/).filter(Boolean));
      for (const n of names) if (n) set.add(n);
      el.className = Array.from(set).join(' ');
    },
  };
  const el = {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    style: {},
    attrs,
    classList,
    children: [],
    open: false,
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return attrs[k];
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
  };
  return el;
}

function loadFullStack({ withHelpers = true } = {}) {
  const mdCode = fs.readFileSync(new URL('../web/mm-markdown.js', import.meta.url), 'utf8');
  const ctxCode = fs.readFileSync(new URL('../web/mm-note-context.js', import.meta.url), 'utf8');
  const scoreCode = fs.readFileSync(new URL('../web/mm-review-scoring.js', import.meta.url), 'utf8');
  const inboxCode = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const sandbox = {
    window: { ...PAGE_WORDS, innerWidth: 1024 },
    document: {
      createElement: makeEl,
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
    },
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
  };
  if (withHelpers) {
    vm.runInNewContext(mdCode, sandbox, { filename: 'mm-markdown.js' });
    vm.runInNewContext(ctxCode, sandbox, { filename: 'mm-note-context.js' });
  }
  vm.runInNewContext(scoreCode, sandbox, { filename: 'mm-review-scoring.js' });
  vm.runInNewContext(inboxCode, sandbox, { filename: 'mm-review-inbox.js' });
  return {
    api: sandbox.window.__TK_REVIEW_INBOX__,
    inboxCode,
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

test('Review Inbox v2 Slice 4: verb-first action tags, urgency tones, and clamped <=90 char titles', () => {
  const { api } = loadFullStack();
  const veryLongTitle =
    'Extremely detailed operational review note title that intentionally exceeds ninety characters so truncation must kick in cleanly';
  assert.ok(veryLongTitle.length > 90);

  const tree = api.renderReviewInbox({
    items: [
      { id: 'c-1', name: 'Release Gate', status: 'rejected', trust_status: 'not checked' },
      { id: 'd-1', name: veryLongTitle, trust_status: 'not checked', source: 'workback_proposal', priority: 'urgent' },
      { id: 'l-1', name: 'Unanchored alert', trust_status: 'not checked', severity: 'critical' },
      { id: 'v-1', name: 'Vendor spec check', trust_status: 'not checked', priority: 'high', goal_id: 'g-1' },
    ],
    goals: [{ id: 'g-1', title: 'Vendor Governance' }],
    feeds: [{ id: 'f-1', title: 'Digest note', status: 'open', priority: 'low', channel: 'newsletter' }],
    decisions: [{ id: 'dec-off', title: 'Release Gate', status: 'approved', trust_status: 'official' }],
    collections: {
      risks: [{ id: 'rk-1', title: 'Critical unanchored risk', trust_status: 'not checked', severity: 'critical' }],
    },
    nowMs: FIXED_NOW,
  });

  const cards = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-card');
  const getTag = (card) => {
    const tag = findAll(card, (n) => hasClass(n, 'mm-rv-action-tag'))[0];
    const urg = findAll(card, (n) => hasClass(n, 'mm-rv-urgency-badge'))[0];
    const titleEl = findAll(card, (n) => hasClass(n, 'mm-rv-title-text'))[0];
    return {
      verb: tag?.textContent,
      urgency: urg?.textContent,
      title: titleEl?.textContent,
      fullTitle: titleEl?.title,
    };
  };
  const tagsBySnippet = Object.fromEntries(cards.map((c) => [collectText(c).slice(0, 60), getTag(c)]));
  const verbs = new Set(cards.map((c) => getTag(c).verb));
  assert.ok(verbs.has('Resolve conflict'), `missing Resolve conflict in ${Array.from(verbs).join(', ')}`);
  assert.ok(verbs.has('Decide'), `missing Decide in ${Array.from(verbs).join(', ')}`);
  assert.ok(verbs.has('Link'), `missing Link in ${Array.from(verbs).join(', ')}`);
  assert.ok(verbs.has('Verify'), `missing Verify in ${Array.from(verbs).join(', ')}`);
  assert.ok(verbs.has('Read'), `missing Read in ${Array.from(verbs).join(', ')}`);
  assert.ok(Object.keys(tagsBySnippet).length >= 5);

  const clampedCard = cards.find((c) => getTag(c).fullTitle === veryLongTitle);
  assert.ok(clampedCard, 'expected long-title card to keep full title in tooltip');
  const clampedTitle = getTag(clampedCard).title;
  assert.ok(clampedTitle.length <= 90, `expected <=90 chars, got ${clampedTitle.length}: ${clampedTitle}`);
  assert.ok(clampedTitle.endsWith('…'));

  const conflictCard = cards.find((c) => collectText(c).includes('Release Gate'));
  assert.equal(getTag(conflictCard).urgency, 'conflict');
});

test('Review Inbox v2 Slice 4: Why it matters anchor, Unlinked fallback, and conflict banner navigation', () => {
  const { api } = loadFullStack();
  const opened = [];
  const goals = [{ id: 'g-1', title: 'Q1 Platform Rollout', status: 'active' }];
  const decisions = [{ id: 'dec-off', title: 'Release Gate', status: 'approved', trust_status: 'official' }];

  const tree = api.renderReviewInbox({
    items: [
      {
        id: 'it-linked',
        name: 'Release Gate',
        status: 'rejected',
        trust_status: 'not checked',
        goal_id: 'g-1',
        matched_assets: ['Gateway Cluster'],
      },
      {
        id: 'it-orphan',
        name: 'Orphan scratch note',
        trust_status: 'not checked',
        priority: 'medium',
      },
    ],
    goals,
    decisions,
    onOpenRecord: (col, rec) => opened.push({ col, id: rec.id }),
    nowMs: FIXED_NOW,
  });

  const cards = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-card');
  const linkedCard = cards.find((c) => collectText(c).includes('Release Gate'));
  const orphanCard = cards.find((c) => collectText(c).includes('Orphan scratch note'));
  assert.ok(linkedCard && orphanCard);

  const whyLinked = findAll(linkedCard, (n) => hasClass(n, 'mm-rv-why-line'))[0];
  assert.ok(collectText(whyLinked).includes('Why it matters:'));
  assert.ok(collectText(whyLinked).includes('Q1 Platform Rollout'));
  assert.ok(collectText(whyLinked).includes('Gateway Cluster'));

  const goalBtn = findAll(whyLinked, (n) => n.tagName === 'BUTTON' && hasClass(n, 'mm-rv-why-anchor'))[0];
  assert.ok(goalBtn);
  goalBtn.onclick({ stopPropagation() {} });
  assert.deepEqual(opened.pop(), { col: 'goals', id: 'g-1' });

  const whyOrphan = findAll(orphanCard, (n) => hasClass(n, 'mm-rv-why-line'))[0];
  assert.ok(collectText(whyOrphan).includes('Unlinked — no goal yet'));

  const conflictBtn = findAll(linkedCard, (n) => n.tagName === 'BUTTON' && hasClass(n, 'mm-rv-conflict-link'))[0];
  assert.ok(conflictBtn, 'expected direct navigation button to clashing record');
  conflictBtn.onclick({ stopPropagation() {} });
  assert.deepEqual(opened.pop(), { col: 'decisions', id: 'dec-off' });
});

test('Review Inbox v2 Slice 4: compact chip row (confidence breakdown, working expiry, source/age, refs, similar)', () => {
  const { api } = loadFullStack();
  const expiryIso = new Date(FIXED_NOW + 12 * DAY_MS).toISOString();
  const updatedIso = new Date(FIXED_NOW - 3 * DAY_MS).toISOString();

  const tree = api.renderReviewInbox({
    feeds: [
      {
        id: 'sig-wk',
        title: 'Gateway TLS certificate renewal deadline warning',
        summary: 'Rotate gateway TLS certificate before Friday outage',
        trust_status: 'working',
        working_expires_at: expiryIso,
        channel: 'watcher',
        status: 'open',
        updated_at: updatedIso,
        similar_ids: ['sig-dup-1', 'sig-dup-2'],
      },
    ],
    items: [
      {
        id: 'art-1',
        name: 'Watcher Brief',
        trust_status: 'not checked',
        control: { source: 'watcher_artefact' },
        updated_at: updatedIso,
        source_ids: ['ref-1'],
        duplicate_ids: ['art-dup'],
      },
    ],
    sources: [{ id: 'ref-1', name: 'Cited Advisory', trust_status: 'not checked' }],
    relations: [
      {
        id: 'rel-cite-1',
        from: 'items/art-1',
        to: 'sources/ref-1',
        kind: 'cites',
        label: 'cites reference',
        trust_status: 'not checked',
      },
    ],
    nowMs: FIXED_NOW,
  });

  const cards = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-card');
  const sigCard = cards.find((c) => collectText(c).includes('Gateway TLS certificate'));
  const artCard = cards.find((c) => collectText(c).includes('Watcher Brief'));
  assert.ok(sigCard && artCard);

  // Working · Trusted + expiry cue + source/age + similar chip
  const sigChips = findAll(sigCard, (n) => hasClass(n, 'mm-rv-chip-row'))[0];
  const sigChipText = collectText(sigChips);
  assert.ok(sigChipText.includes('Working · Trusted'), sigChipText);
  assert.ok(sigChipText.includes('expires in 12d'), sigChipText);
  assert.ok(sigChipText.includes('watcher · 3d ago'), sigChipText);
  assert.ok(sigChipText.includes('+2 similar'), sigChipText);

  // Confidence breakdown toggle (collapsed by default)
  const confDetails = findAll(artCard, (n) => hasClass(n, 'mm-rv-conf-details'))[0];
  assert.ok(confDetails);
  assert.equal(confDetails.open, false);
  const factors = findAll(confDetails, (n) => hasClass(n, 'mm-rv-conf-factor'));
  assert.equal(factors.length, 5);
  assert.ok(collectText(artCard).includes('📎 1 ref'));
  assert.ok(collectText(artCard).includes('+1 similar'));
});

test('Review Inbox v2 Slice 4: collapsed Preview renders safe Markdown + Note Context and falls back cleanly', () => {
  const { api } = loadFullStack({ withHelpers: true });
  const tree = api.renderReviewInbox({
    items: [
      {
        id: 'it-md',
        name: 'Markdown Check',
        trust_status: 'not checked',
        goal_id: 'g-1',
        source: 'intake',
        note: 'See **details** and [unsafe](javascript:alert(1)) plus <script>alert(1)</script>',
      },
    ],
    goals: [{ id: 'g-1', title: 'Reliability Target' }],
    nowMs: FIXED_NOW,
  });

  const preview = findAll(tree, (n) => hasClass(n, 'mm-rv-preview'))[0];
  assert.ok(preview);
  assert.equal(preview.open, false, 'Preview must start collapsed');

  const body = findAll(preview, (n) => hasClass(n, 'mm-rv-preview-body'))[0];
  assert.ok(findAll(body, (n) => hasClass(n, 'tk-md')).length === 1);
  assert.ok(findAll(body, (n) => n.tagName === 'STRONG' && collectText(n) === 'details').length === 1);
  assert.equal(findAll(body, (n) => n.tagName === 'A').length, 0, 'javascript: URL must never become <a>');
  assert.equal(findAll(body, (n) => n.tagName === 'SCRIPT').length, 0, 'raw <script> must never become element');
  assert.ok(findAll(body, (n) => hasClass(n, 'tk-note-ctx')).length === 1);
  assert.ok(collectText(body).includes('Reliability Target'));

  // Without markdown/context helpers, card still renders cleanly without throwing
  const bare = loadFullStack({ withHelpers: false });
  const bareTree = bare.api.renderReviewInbox({
    items: [{ id: 'it-bare', name: 'Plain note', note: 'Plain body text', trust_status: 'not checked' }],
    nowMs: FIXED_NOW,
  });
  const barePreview = findAll(bareTree, (n) => hasClass(n, 'mm-rv-preview'))[0];
  assert.equal(barePreview.open, false);
  assert.ok(collectText(barePreview).includes('Plain body text'));
  assert.ok(collectText(bareTree).includes('Unlinked — no goal yet'));
});

test('Review Inbox v2 Slice 4: 1-click actions bar, host-gated Official*, Group visibility, and zero unsafe sinks', () => {
  const { api, inboxCode } = loadFullStack();
  const stripped = inboxCode.replace(/\/\/.*$/gm, '');
  assert.equal(
    /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|window\.prompt\s*\(/.test(stripped),
    false,
    'zero unsafe HTML/prompt sinks',
  );

  const calls = [];
  const tree = api.renderReviewInbox({
    items: [
      {
        id: 'it-dup',
        name: 'Duplicate Candidate',
        trust_status: 'not checked',
        duplicate_ids: ['it-orig'],
      },
      {
        id: 'it-solo',
        name: 'Standalone Item',
        trust_status: 'not checked',
      },
    ],
    onAcceptNeedsCheck: (col, rec) => calls.push({ act: 'accept', col, id: rec.id }),
    onMarkWorkingNeedsCheck: (col, rec) => calls.push({ act: 'working', col, id: rec.id }),
    onRequestOfficialConfirm: (col, rec) => calls.push({ act: 'official_confirm', col, id: rec.id }),
    onDismissNeedsCheck: (col, rec) => calls.push({ act: 'dismiss', col, id: rec.id }),
    onSnoozeReviewItem: (col, rec, info) => calls.push({ act: 'snooze', col, id: rec.id, preset: info.preset }),
    onGroupReviewItem: (col, rec, matches) => calls.push({ act: 'group', col, id: rec.id, matches }),
    nowMs: FIXED_NOW,
  });

  // No multi-column tables inside triage cards
  const cards = findAll(tree, (n) => n.className === 'tk-pub-card mm-rv-card');
  for (const card of cards) {
    assert.equal(findAll(card, (n) => n.tagName === 'TABLE').length, 0, 'no tables inside triage cards');
  }

  const dupCard = cards.find((c) => collectText(c).includes('Duplicate Candidate'));
  const soloCard = cards.find((c) => collectText(c).includes('Standalone Item'));
  assert.ok(dupCard && soloCard);

  // Group button shown ONLY when duplicate/cluster match exists
  assert.equal(findAll(dupCard, (n) => hasClass(n, 'mm-rv-group-btn')).length, 1);
  assert.equal(findAll(soloCard, (n) => hasClass(n, 'mm-rv-group-btn')).length, 0);

  const clickBtn = (card, pred) => {
    const b = findAll(card, (n) => n.tagName === 'BUTTON' && pred(n))[0];
    assert.ok(b, 'expected button missing');
    b.onclick({ stopPropagation() {} });
  };
  clickBtn(dupCard, (b) => b.textContent.includes('Accept (My Link)'));
  clickBtn(dupCard, (b) => b.textContent.includes('Mark Working (30d)'));
  clickBtn(dupCard, (b) => b.textContent.includes('Official*'));
  clickBtn(dupCard, (b) => b.textContent === '3 days');
  clickBtn(dupCard, (b) => b.textContent.includes('Dismiss'));
  clickBtn(dupCard, (b) => hasClass(b, 'mm-rv-group-btn'));

  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { act: 'accept', col: 'items', id: 'it-dup' },
    { act: 'working', col: 'items', id: 'it-dup' },
    { act: 'official_confirm', col: 'items', id: 'it-dup' },
    { act: 'snooze', col: 'items', id: 'it-dup', preset: '3d' },
    { act: 'dismiss', col: 'items', id: 'it-dup' },
    { act: 'group', col: 'items', id: 'it-dup', matches: ['it-orig'] },
  ]);

  // Verify mcp-app.js routes Official* strictly through host API Confirm bar and never calls thoughtknot_app_save
  const mcpApp = fs.readFileSync(new URL('../web/mcp-app.js', import.meta.url), 'utf8');
  const start = mcpApp.indexOf('onRequestOfficialConfirm:');
  const end = mcpApp.indexOf('onGroupReviewItem:');
  assert.ok(start > 0 && end > start, 'mcp-app.js must wire onRequestOfficialConfirm before onGroupReviewItem');
  const officialBlock = mcpApp.slice(start, end);
  assert.ok(officialBlock.includes('/api/zones/research/collections/'));
  assert.ok(officialBlock.includes('__TK_REFRESH_HOST_STATUS__'));
  assert.equal(officialBlock.includes('thoughtknot_app_save'), false, 'Official* must never bypass host Confirm');
});
