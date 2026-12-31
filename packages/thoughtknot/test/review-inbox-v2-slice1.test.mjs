import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { PAGE_WORDS } from './page-words.mjs';

function loadReviewInbox(typeRegistry = null) {
  const code = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const makeEl = (tag) => ({
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    style: {},
    children: [],
    appendChild(c) {
      this.children.push(c);
      return c;
    },
  });
  const sandbox = {
    window: { ...PAGE_WORDS, ...(typeRegistry && { __TK_TYPE_REGISTRY__: typeRegistry }) },
    document: { createElement: makeEl },
  };
  vm.runInNewContext(code, sandbox);
  return { api: sandbox.window.__TK_REVIEW_INBOX__, code };
}

function collectText(node) {
  if (!node) return '';
  return [node.textContent, ...(node.children || []).map(collectText)].filter(Boolean).join(' | ');
}

test('Review Inbox v2 Slice 1: hides handled items from active view and folds cites edges + cited sources', () => {
  const { api, code } = loadReviewInbox();
  const stripped = code.replace(/\/\/.*$/gm, '');
  assert.equal(/\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/.test(stripped), false, 'zero unsafe HTML sinks');

  const input = {
    feeds: [
      { id: 'sig-open', title: 'Open alert', status: 'open', summary: 'Check this' },
      { id: 'sig-closed', title: 'Closed alert', status: 'dismissed', summary: 'Done' },
    ],
    items: [
      { id: 'art-1', name: 'Watcher Brief', trust_status: 'not checked', control: { source: 'watcher_artefact' } },
    ],
    sources: [
      { id: 'ref-cited', name: 'Cited Advisory', trust_status: 'not checked', control: { source: 'watcher_capture' } },
      { id: 'ref-solo', name: 'Standalone PDF', trust_status: 'not checked' },
    ],
    relations: [
      {
        id: 'rel-cite-1',
        from: 'items/art-1',
        to: 'sources/ref-cited',
        kind: 'cites',
        label: 'cites reference',
        trust_status: 'not checked',
      },
      {
        id: 'rel-sup-1',
        from: 'items/art-1',
        to: 'sources/ref-solo',
        kind: 'supports',
        label: 'supports',
        trust_status: 'not checked',
      },
    ],
    comments: [
      { id: 'c-open', itemId: 'art-1', kind: 'action', status: 'open', body: 'Open action' },
      { id: 'c-done', itemId: 'art-1', kind: 'note', status: 'resolved', body: 'Resolved note' },
    ],
  };

  const summary = api.computeInboxSummary(input);
  assert.equal(summary.openSignals.length, 1);
  assert.equal(summary.openComments.length, 1);
  assert.equal(summary.foldedEdgeCount, 1);
  assert.equal(summary.handledCount, 2);
  // Active needsCheck: art-1 + ref-solo + rel-sup-1 (ref-cited and rel-cite-1 folded!)
  assert.equal(summary.needsCheck.length, 3);
  assert.equal(summary.totalOpen, 5);
  assert.equal(summary.needsCheck.find((e) => e.rec.id === 'art-1').foldedCitations, 1);

  const tree = api.renderReviewInbox(input);
  const fullText = collectText(tree);
  assert.ok(fullText.includes('Open alert'));
  assert.ok(fullText.includes('Open action'));
  assert.ok(fullText.includes('Watcher Brief'));
  assert.ok(fullText.includes('Standalone PDF'));
  assert.ok(fullText.includes('📎 1 ref'));
  assert.ok(fullText.includes('Handled (2)'));
  assert.equal(fullText.includes('Cited Advisory'), false, 'folded cited source should not render standalone');
});

test('Review Inbox v2 Slice 1: sweeps all TRUSTED_COLLECTIONS, caps per collection, and supports soft-dismiss restore', () => {
  const fakeReg = {
    listTypes: (filter) => (filter?.trusted ? [{ id: 'items' }, { id: 'risks' }, { id: 'now' }] : []),
  };
  const { api } = loadReviewInbox(fakeReg);
  const manyItems = Array.from({ length: 4 }, (_, i) => ({
    id: `it-${i}`,
    name: `Note ${i}`,
    trust_status: 'not checked',
  }));
  const input = {
    collections: {
      items: manyItems,
      risks: [
        { id: 'r-1', title: 'Critical CVE', trust_status: 'not checked' },
        {
          id: 'r-dismissed',
          title: 'Ignored Risk',
          trust_status: 'not checked',
          properties: { review: { state: 'dismissed' } },
        },
      ],
      now: [{ id: 'n-1', title: 'Workback Step', trust_status: 'not checked', source: 'workback_proposal' }],
    },
  };

  const summary = api.computeInboxSummary(input);
  assert.equal(summary.perCollectionCounts.items, 4);
  assert.equal(summary.perCollectionCounts.risks, 1);
  assert.equal(summary.perCollectionCounts.now, 1);
  assert.equal(summary.handledNeedsCheck.length, 1);
  assert.equal(summary.handledNeedsCheck[0].rec.id, 'r-dismissed');

  let restored = null;
  const tree = api.renderReviewInbox({
    ...input,
    onRestoreNeedsCheck: (col, rec) => {
      restored = `${col}/${rec.id}`;
    },
  });
  const text = collectText(tree);
  // Slice 2 collapses 4 low/medium same-source notes into one routine bundle card.
  assert.ok(text.includes('note bundle (4)'));
  assert.ok(text.includes('Critical CVE'));
  assert.ok(text.includes('Workback Step'));
  assert.ok(text.includes('Handled (1)'));
  assert.ok(text.includes('↺ Restore'));

  // Trigger the Restore button inside Handled
  const findButtons = (n, out = []) => {
    if (n?.tagName === 'BUTTON') out.push(n);
    for (const c of n?.children || []) findButtons(c, out);
    return out;
  };
  const restoreBtn = findButtons(tree).find((b) => b.textContent === '↺ Restore');
  assert.ok(restoreBtn);
  restoreBtn.onclick({ stopPropagation() {} });
  assert.equal(restored, 'risks/r-dismissed');
});
